/**
 * « Licences tierces » : composants livrés dans l'application (crates Rust de tous les systèmes,
 * paquets npm de l'interface, code C / C++, bibliothèques Android, logos), avec leur licence et leur
 * notice. Composé à la compilation de l'interface (`licensesPlugin`, module `virtual:licenses`, chargé
 * à l'ouverture de la fenêtre) : rien à tenir à jour quand une dépendance change. Un composant sans
 * licence ou sans texte fait échouer la compilation et le test (`notices.test.mjs`).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import type { Plugin } from 'vite';
import type { LicenseComponent, LicenseData, LicenseKind } from '../../src/lib/licenses';
import {
  ANDROID_GROUPS,
  ANDROID_TRANSITIVE,
  COPYRIGHTS,
  DUCKDB_SOURCES,
  DUCKDB_THIRD_PARTY,
  IMAGES,
  RUST_STD_CRATES,
  VITE,
  type Declared,
} from './noticesNative';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** Systèmes livrés (release.yml, docs/IOS.md, docs/ANDROID.md) : une seule liste pour tous. */
const TARGETS = [
  'x86_64-pc-windows-msvc',
  'x86_64-unknown-linux-gnu',
  'aarch64-unknown-linux-gnu',
  'aarch64-apple-darwin',
  'aarch64-apple-ios',
  'aarch64-linux-android',
];

/** Paquets sans code livré : seulement des types TypeScript. */
const TYPES_ONLY = /^(@types\/.*|csstype)$/;

/** SQLite : pas de licence, une simple déclaration. */
const PUBLIC_DOMAIN = 'Public domain';

/** Texte d'une notice et fichier d'où il vient. */
export interface Text {
  file: string;
  text: string;
}

type Found = Omit<LicenseComponent, 'notices'> & { notices: Text[] };

interface Package {
  id: string;
  name: string;
  version: string;
  license: string | null;
  authors: string[];
  repository: string | null;
  source: string | null;
  manifest_path: string;
}

// ── Fichiers de licence ─────────────────────────────────────────────────────

const NOTICE_FILE =
  /^(licen[cs]es?|copying|copyright|notices?|unlicense|patents|authors)([-_.].*)?$/i;
const AUTHORS = /(^|\/)authors/i;
const NOT_TEXT = /\.(rs|[cm]?[jt]s|c|h|cc|cpp|hpp|py|html|rst|json|toml|spdx|sh)$/i;
/** Dossiers d'une crate qui ne sont pas compilés dans l'application. */
const NOT_SHIPPED = /^(tests?|examples?|samples?|benche?s?|docs?|fuzz|tools|\..*)$/i;

function readText(path: string): string {
  const bytes = readFileSync(path);
  const text = bytes.toString('utf8');
  // Quelques vieilles notices sont en Latin-1.
  return (text.includes('\uFFFD') ? bytes.toString('latin1') : text).replace(/\r\n?/g, '\n').trim();
}

/** Code présent dans une crate mais pas compilé : D-Bus vient du système (`vendored` désactivé). */
const NOT_COMPILED: Record<string, RegExp> = { 'libdbus-sys': /^vendor\// };

/** Notices d'un dossier, `deep` : celles du code repris dans ses sous-dossiers aussi. */
export function noticeFiles(directory: string, deep: boolean): Text[] {
  const found: Text[] = [];
  const walk = (current: string, all: boolean) => {
    const entries = readdirSync(current, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = join(current, entry.name);
      // Dossier `LICENSES/` (REUSE) : chaque fichier est une licence.
      if (entry.isDirectory()) {
        const licenses = /^licen[cs]es?$/i.test(entry.name);
        if (licenses || (deep && !NOT_SHIPPED.test(entry.name))) walk(path, licenses);
      } else if ((all || NOTICE_FILE.test(entry.name)) && !NOT_TEXT.test(entry.name)) {
        const text = readText(path);
        if (text) found.push({ file: relative(directory, path).replaceAll('\\', '/'), text });
      }
    }
  };
  walk(directory, false);
  return found;
}

/**
 * Le texte d'une licence est là : ni une liste d'auteurs, ni un simple renvoi (« Licensed under the MIT
 * license, see… ») ne suffisent. La plus courte des licences courantes dépasse 400 caractères.
 */
const hasLicenseText = (notices: Text[]) =>
  notices.some((n) => !AUTHORS.test(n.file) && n.text.trim().length >= 400);

/** Licences dont le texte se suffit, puis celles qui demandent une mention de copyright. */
const STANDALONE = ['Apache-2.0', 'MPL-2.0', 'CC0-1.0'];
const WITH_HOLDER = ['MIT', 'BSD-3-Clause', 'BSD-2-Clause', 'Zlib', 'BSL-1.0'];

/** Texte type d'une licence, avec la mention donnée (`{copyright}`, sinon placée au-dessus). */
export function standardText(license: string, copyright: string): string {
  const file =
    license === 'MPL-2.0' ? 'vendor/bestiaire/LICENSE' : `scripts/notices/${license}.txt`;
  const text = readText(join(ROOT, file));
  if (text.includes('{copyright}')) return text.replace('{copyright}', () => copyright);
  return copyright ? `${copyright}\n\n${text}` : text;
}

/**
 * Notice d'un composant livré sans fichier de licence : texte type de l'une des licences qu'il propose,
 * de préférence une qui n'exige pas de mention de copyright. `null` : à renseigner à la main (licences
 * cumulées, licence inconnue, titulaire introuvable).
 */
export function standardNotice(license: string, copyright: string): Text | null {
  if (/\bAND\b|\bWITH\b|[()]/.test(license)) return null;
  const choices = license.split(/\s+OR\s+|\s*\/\s*/);
  const chosen =
    STANDALONE.find((l) => choices.includes(l)) ??
    (copyright ? WITH_HOLDER.find((l) => choices.includes(l)) : undefined);
  if (!chosen) return null;
  // CC0 : l'auteur renonce à ses droits, pas de mention de copyright.
  return { file: chosen, text: standardText(chosen, chosen === 'CC0-1.0' ? '' : copyright) };
}

const declared = (c: Declared, kind: LicenseKind, version = '', via?: string): Found => ({
  name: c.name,
  version,
  license: c.license,
  kind,
  via,
  url: c.url,
  notices: c.license ? [{ file: c.license, text: standardText(c.license, c.copyright) }] : [],
});

// ── Crates Rust ─────────────────────────────────────────────────────────────

function cargo(...args: string[]): string {
  return execFileSync('cargo', args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 512 << 20,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
}

/** « Nom <adresse> » → « Nom ». */
const people = (authors: string[]) =>
  authors.map((a) => a.replace(/\s*<.*$/, '').trim()).filter(Boolean);

const repositoryOf = (p: Package) =>
  p.repository?.replace(/\/(tree|blob)\/.*$/, '').replace(/(\.git)?\/?$/, '') || null;

/** Dépendances de l'application, sans celles qui ne servent qu'à compiler ou à tester. */
function shippedCrates(packages: Package[], targets: string[]): Package[] {
  const lines = cargo(
    ...['tree', '--locked', '--package', 'datanuki', '--edges', 'normal'],
    ...['--prefix', 'none', '--format', '{p}'],
    ...targets.flatMap((target) => ['--target', target]),
  ).split('\n');
  const keys = new Set(lines.map((line) => /^(\S+) v(\S+)/.exec(line)?.slice(1, 3).join('@')));
  return packages.filter((p) => keys.has(`${p.name}@${p.version}`));
}

function crateNotices(p: Package, all: Package[]): Text[] {
  const own = noticeFiles(dirname(p.manifest_path), true).filter(
    (n) => !NOT_COMPILED[p.name]?.test(n.file),
  );
  if (hasLicenseText(own)) return own;
  // Dépôt de plusieurs crates : l'une a souvent le fichier que les autres ont oublié.
  const repository = repositoryOf(p);
  const siblings = repository
    ? all.filter((o) => o !== p && o.license === p.license && repositoryOf(o) === repository)
    : [];
  for (const sibling of siblings) {
    const texts = noticeFiles(dirname(sibling.manifest_path), false);
    if (hasLicenseText(texts))
      return texts.map((n) => ({ ...n, file: `${n.file} (${sibling.name})` }));
  }
  const authors = [p, ...siblings].map((o) => people(o.authors)).find((names) => names.length);
  const copyright = COPYRIGHTS[p.name] ?? (authors ? `Copyright (c) ${authors.join(', ')}` : '');
  const standard = standardNotice(p.license ?? '', copyright);
  return standard ? [...own, standard] : own;
}

// ── Code C / C++ ────────────────────────────────────────────────────────────

/** Noms des fichiers d'une archive tar, lus dans ses en-têtes. */
export function tarNames(tar: Uint8Array): string[] {
  const names: string[] = [];
  const field = (at: number, length: number) =>
    Buffer.from(tar.buffer, tar.byteOffset + at, length)
      .toString('utf8')
      .replace(/\0.*$/s, '');
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0;) {
    names.push(field(at, 100));
    const size = parseInt(field(at + 124, 12).trim() || '0', 8);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return names;
}

/** Crate `libduckdb-sys` « 1.10502.3 » → DuckDB « 1.5.2 » (majeure, mineure et correctif sur 5 chiffres). */
export function duckdbVersion(crate: string): string {
  const encoded = Number(crate.split('.')[1]);
  return [Math.floor(encoded / 10000), Math.floor(encoded / 100) % 100, encoded % 100].join('.');
}

function nativeComponents(packages: Package[]): Found[] {
  const crate = (name: string) => {
    const found = packages.find((p) => p.name === name);
    if (!found) throw new Error(`Licences tierces : crate ${name} introuvable (notices.ts).`);
    return { version: found.version, directory: dirname(found.manifest_path) };
  };
  const file = (directory: string, path: string): Text => ({
    file: path.split('/').pop()!,
    text: readText(join(directory, path)),
  });

  const cipher = crate('sqlcipher-src');
  const cipherVersion = (name: string) =>
    new RegExp(`${name}-([\\d.]+)`).exec(cipher.version)?.[1] ?? '';
  const openssl = crate('openssl-src');
  const duckdb = crate('libduckdb-sys');
  const libraries = new Set(
    tarNames(gunzipSync(readFileSync(join(duckdb.directory, 'duckdb.tar.gz'))))
      .map((name) => /^duckdb\/third_party\/([^/]+)\/./.exec(name)?.[1])
      .filter((name) => name !== undefined),
  );
  const kit = join(ROOT, 'vendor/bestiaire');

  return [
    {
      name: 'SQLite',
      version: cipherVersion('sqlite'),
      license: PUBLIC_DOMAIN,
      kind: 'native',
      url: 'https://www.sqlite.org/copyright.html',
      notices: [
        {
          file: 'sqlite3.c',
          text: [
            'The author disclaims copyright to this source code.  In place of',
            'a legal notice, here is a blessing:',
            '',
            '   May you do good and not evil.',
            '   May you find forgiveness for yourself and forgive others.',
            '   May you share freely, never taking more than you give.',
          ].join('\n'),
        },
      ],
    },
    {
      name: 'SQLCipher',
      version: cipherVersion('sqlcipher'),
      license: 'BSD-3-Clause',
      kind: 'native',
      url: 'https://github.com/sqlcipher/sqlcipher',
      notices: [file(cipher.directory, 'sqlcipher/LICENSE-sqlcipher')],
    },
    {
      name: 'LibTomCrypt',
      version: cipherVersion('libtomcrypt'),
      license: 'Unlicense OR WTFPL',
      kind: 'native',
      via: 'SQLCipher',
      url: 'https://github.com/libtom/libtomcrypt',
      notices: [file(cipher.directory, 'sqlcipher/LICENSE-libtomcrypt')],
    },
    {
      name: 'OpenSSL',
      version: openssl.version.split('+')[1] ?? openssl.version,
      license: 'Apache-2.0',
      kind: 'native',
      via: 'SQLCipher',
      url: 'https://github.com/openssl/openssl',
      notices: [file(openssl.directory, 'openssl/LICENSE.txt')],
    },
    declared(
      {
        name: 'DuckDB',
        license: 'MIT',
        copyright: 'Copyright 2018-2026 Stichting DuckDB Foundation',
        url: 'https://github.com/duckdb/duckdb',
      },
      'native',
      duckdbVersion(duckdb.version),
    ),
    // Bibliothèque inconnue de la table : sans licence, donc signalée par `licenseProblems`.
    ...[...libraries].map((name) =>
      declared(
        DUCKDB_THIRD_PARTY[name] ?? { name, license: '', copyright: '', url: '' },
        'native',
        '',
        'DuckDB',
      ),
    ),
    ...DUCKDB_SOURCES.map((c) => declared(c, 'native', '', 'DuckDB')),
    {
      name: 'WebView2 Loader',
      version: '',
      license: 'BSD-3-Clause',
      kind: 'native',
      via: 'webview2-com-sys',
      url: 'https://www.nuget.org/packages/Microsoft.Web.WebView2',
      notices: [{ file: 'LICENSE.txt', text: standardText('WebView2', '') }],
    },
    {
      name: 'Bestiaire kit',
      version: (JSON.parse(readFileSync(join(kit, 'package.json'), 'utf8')) as { version: string })
        .version,
      license: 'MPL-2.0',
      kind: 'native',
      url: 'https://github.com/MrBiggleux/bestiaire',
      notices: [file(kit, 'LICENSE')],
    },
    {
      name: 'Entity Framework 6 T4 templates',
      version: '',
      license: 'MIT',
      kind: 'native',
      via: 'Bestiaire kit',
      url: 'https://github.com/dotnet/ef6tools',
      notices: [file(kit, 'packages/ef/src/edmx/templates/LICENSE.txt')],
    },
    rustStandardLibrary(),
  ];
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unescapeHtml = (html: string) =>
  html.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) =>
    name ? (ENTITIES[name] ?? all) : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16)),
  );

/** Notices des crates `names` dans `COPYRIGHT-library.html`, livré avec Rust. */
export function rustStdNotices(html: string, names: string[]): Text[] {
  return html
    .split('<h3>')
    .slice(1)
    .flatMap((section) => {
      const crate = /^\W*([\w-]+?)-(\d[^<]*)<\/h3>/.exec(section);
      if (!crate || !names.includes(crate[1])) return [];
      const notices = section.matchAll(
        /<summary><code>([^<]*)<\/code><\/summary>\s*<pre>([\s\S]*?)<\/pre>/g,
      );
      return [...notices].map(([, file, text]) => ({
        file: `${file} (${crate[1]} ${crate[2]})`,
        text: unescapeHtml(text).trim(),
      }));
    });
}

function rustStandardLibrary(): Found {
  const rustc = (...args: string[]) =>
    execFileSync('rustc', args, { cwd: ROOT, encoding: 'utf8' }).trim();
  const html = join(rustc('--print', 'sysroot'), 'share/doc/rust/COPYRIGHT-library.html');
  const crates = existsSync(html)
    ? rustStdNotices(readFileSync(html, 'utf8'), RUST_STD_CRATES)
    : [];
  const copyright = 'Copyright (c) The Rust Project Developers (see https://thanks.rust-lang.org)';
  return {
    name: 'Rust standard library',
    version: rustc('--version').split(' ')[1],
    license: 'MIT OR Apache-2.0',
    kind: 'native',
    url: 'https://github.com/rust-lang/rust',
    // Notices de ses dépendances introuvables : incomplet, donc signalé.
    notices: crates.length
      ? [
          { file: 'MIT', text: standardText('MIT', copyright) },
          { file: 'Apache-2.0', text: standardText('Apache-2.0', '') },
          ...crates,
        ]
      : [],
  };
}

// ── Paquets npm, Android ────────────────────────────────────────────────────

interface Lock {
  packages: Record<string, { version: string; dev?: boolean; optional?: boolean; link?: boolean }>;
}

/** Paquets npm de l'interface ; optionnels : modules natifs de Node, absents d'une page web. */
function npmComponents(): Found[] {
  const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8')) as Lock;
  return Object.entries(lock.packages).flatMap(([path, entry]) => {
    const name = path.replace(/^.*node_modules\//, '');
    if (!path || entry.dev || entry.optional || entry.link || TYPES_ONLY.test(name)) return [];
    const directory = join(ROOT, path);
    const info = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as {
      license?: string;
      author?: string | { name: string };
    };
    const author = typeof info.author === 'object' ? info.author.name : (info.author ?? '');
    const own = noticeFiles(directory, false);
    const names = people([author.replace(/\s*\(.*\)/, '')]);
    const standard = hasLicenseText(own)
      ? null
      : standardNotice(
          info.license ?? '',
          COPYRIGHTS[name] ?? (names.length ? `Copyright (c) ${names[0]}` : ''),
        );
    return {
      name,
      version: entry.version,
      license: info.license ?? '',
      kind: 'npm' as const,
      url: `https://www.npmjs.com/package/${name}/v/${entry.version}`,
      notices: standard ? [...own, standard] : own,
    };
  });
}

/** Bibliothèques déclarées par un fichier Gradle : `implementation("groupe:nom:version")`. */
export function gradleLibraries(gradle: string) {
  return [...gradle.matchAll(/^\s*(?:implementation|api)\("([^:"]+):([^:"]+):([^"]+)"\)/gm)].map(
    ([, group, name, version]) => ({ group, name, version }),
  );
}

function androidComponents(crates: Package[]): Found[] {
  const files = [
    join(ROOT, 'src-tauri/gen/android/app/build.gradle.kts'),
    ...crates.flatMap((p) =>
      ['mobile/android', 'android'].map((d) =>
        join(dirname(p.manifest_path), d, 'build.gradle.kts'),
      ),
    ),
  ].filter(existsSync);
  const newest = new Map<string, Found>();
  for (const { group, name, version } of files.flatMap((f) =>
    gradleLibraries(readFileSync(f, 'utf8')),
  )) {
    const known = newest.get(`${group}:${name}`);
    // Gradle garde la plus récente des versions demandées.
    if (known && known.version.localeCompare(version, 'en', { numeric: true }) >= 0) continue;
    const rule = ANDROID_GROUPS.find((g) => group.startsWith(g.prefix));
    newest.set(
      `${group}:${name}`,
      declared(
        {
          name: `${group}:${name}`,
          license: rule?.license ?? '',
          copyright: rule?.copyright ?? '',
          url: `https://mvnrepository.com/artifact/${group}/${name}/${version}`,
        },
        'android',
        version,
      ),
    );
  }
  return [...newest.values(), ...ANDROID_TRANSITIVE.map((c) => declared(c, 'android', '', c.via))];
}

// ── Assemblage ──────────────────────────────────────────────────────────────

/** Chaque texte une seule fois : deux copies qui ne diffèrent que par leurs blancs sont la même. */
export function shareTexts(found: Found[]): LicenseData {
  const texts: string[] = [];
  const ranks = new Map<string, number>();
  const components = found.map(({ notices, ...component }) => {
    const seen = new Set<number>();
    return {
      ...component,
      notices: notices.flatMap(({ file, text }) => {
        const key = text.replace(/\s+/g, ' ').trim();
        let rank = ranks.get(key);
        if (rank === undefined) {
          ranks.set(key, (rank = texts.length));
          texts.push(text);
        }
        if (seen.has(rank)) return [];
        seen.add(rank);
        return { file, text: rank };
      }),
    };
  });
  return { texts, components };
}

/** Composants à compléter avant de livrer : sans licence, ou sans son texte. */
export function licenseProblems({ components, texts }: LicenseData): string[] {
  const complete = (c: LicenseComponent) =>
    c.license === PUBLIC_DOMAIN
      ? c.notices.length > 0
      : c.license && hasLicenseText(c.notices.map((n) => ({ file: n.file, text: texts[n.text] })));
  return components
    .filter((c) => !complete(c))
    .map((c) => `${c.name} ${c.version} (${c.license || 'licence inconnue'})`);
}

export function collectLicenses(): LicenseData {
  const { packages, workspace_members: members } = JSON.parse(
    cargo('metadata', '--format-version', '1', '--locked'),
  ) as { packages: Package[]; workspace_members: string[] };
  // Le kit est présenté une fois, avec le code C / C++.
  const kit = /[\\/]vendor[\\/]bestiaire[\\/]/;
  const thirdParty = packages.filter((p) => !members.includes(p.id) && !kit.test(p.manifest_path));
  const crates = shippedCrates(thirdParty, TARGETS);
  const found: Found[] = [
    ...nativeComponents(packages),
    ...crates.map((p) => ({
      name: p.name,
      version: p.version,
      license: p.license ?? '',
      kind: 'rust' as const,
      url: `https://crates.io/crates/${p.name}/${p.version}`,
      notices: crateNotices(p, thirdParty),
    })),
    ...npmComponents(),
    declared(VITE, 'npm'),
    ...androidComponents(crates),
    ...IMAGES.map((c) => declared(c, 'images', c.version)),
  ];
  found.sort(
    (a, b) =>
      a.name.localeCompare(b.name, 'en', { sensitivity: 'base', ignorePunctuation: true }) ||
      a.version.localeCompare(b.version, 'en', { numeric: true }),
  );
  return shareTexts(found);
}

/** Module `virtual:licenses` : composé à la première demande, donc jamais pour un simple `npm run dev`. */
export function licensesPlugin(): Plugin {
  const id = 'virtual:licenses';
  const resolved = `\0${id}`;
  let code: string | undefined;
  return {
    name: 'datanuki:licenses',
    resolveId: (source) => (source === id ? resolved : undefined),
    load(source) {
      if (source !== resolved) return;
      if (code === undefined) {
        const data = collectLicenses();
        const problems = licenseProblems(data);
        if (problems.length)
          throw new Error(`Composants livrés sans licence :\n- ${problems.join('\n- ')}`);
        // Une chaîne lue par JSON.parse : bien plus rapide à charger qu'un littéral de cette taille.
        code = `export default JSON.parse(${JSON.stringify(JSON.stringify(data))});`;
      }
      return code;
    },
  };
}
