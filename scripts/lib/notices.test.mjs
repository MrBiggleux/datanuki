import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  collectLicenses,
  duckdbVersion,
  gradleLibraries,
  licenseProblems,
  noticeFiles,
  rustStdNotices,
  shareTexts,
  standardNotice,
  tarNames,
} from './notices.ts';

describe('composants livrés', () => {
  let data;
  // Première exécution (CI) : Cargo télécharge les sources des crates.
  beforeAll(() => {
    data = collectLicenses();
  }, 600_000);

  const find = (name) => data.components.find((c) => c.name === name);
  const textOf = (name) =>
    find(name)
      ?.notices.map((n) => data.texts[n.text])
      .join('\n') ?? '';

  it('ont tous une licence et son texte', () => {
    expect(licenseProblems(data)).toEqual([]);
  });

  it('viennent de chaque origine', () => {
    const count = (kind) => data.components.filter((c) => c.kind === kind).length;
    expect(count('rust')).toBeGreaterThan(400);
    expect(count('npm')).toBeGreaterThan(40);
    expect(count('native')).toBeGreaterThan(25);
    expect(count('android')).toBeGreaterThan(5);
    expect(count('images')).toBeGreaterThan(0);
    // Un seul système en a besoin : la liste les couvre tous.
    for (const name of ['webkit2gtk', 'webview2-com', 'objc2-app-kit', 'ndk-context'])
      expect(find(name), name).toBeDefined();
  });

  it('comprennent le code C / C++ et le kit, avec leur version', () => {
    for (const name of ['SQLite', 'SQLCipher', 'OpenSSL', 'DuckDB', 'Bestiaire kit'])
      expect(find(name)?.version, name).toMatch(/^\d+\.\d+/);
    expect(textOf('SQLCipher')).toContain('ZETETIC');
    expect(textOf('OpenSSL')).toContain('Apache License');
    expect(textOf('Bestiaire kit')).toContain('Mozilla Public License');
    expect(find('RE2')?.via).toBe('DuckDB');
  });

  it('ne comprennent ni notre code ni les outils de développement', () => {
    for (const name of [
      'datanuki',
      'datanuki-core',
      'bestiaire-terminal',
      'vitest',
      '@types/react',
    ])
      expect(find(name), name).toBeUndefined();
  });

  it('partagent les textes identiques', () => {
    const used = data.components.reduce((sum, c) => sum + c.notices.length, 0);
    expect(data.texts.length).toBeLessThan(used / 2);
    expect(data.texts.join('\n')).not.toContain('{copyright}');
  });
});

describe('licenseProblems', () => {
  const component = (license, notices) => ({
    ...{ name: 'x', version: '1.0', kind: 'rust', url: '' },
    ...{ license, notices },
  });
  const problems = (license, notices) =>
    licenseProblems({
      texts: ['MIT License… '.repeat(40), 'See LICENSE-MIT'],
      components: [component(license, notices)],
    });

  it('signale une licence absente, un texte absent ou réduit à un renvoi', () => {
    expect(problems('MIT', [{ file: 'LICENSE', text: 0 }])).toEqual([]);
    expect(problems('', [{ file: 'LICENSE', text: 0 }])).toEqual(['x 1.0 (licence inconnue)']);
    expect(problems('MIT', [])).toEqual(['x 1.0 (MIT)']);
    expect(problems('MIT', [{ file: 'LICENSE', text: 1 }])).toEqual(['x 1.0 (MIT)']);
  });

  it('ne se contente pas d’une liste d’auteurs', () => {
    expect(problems('MIT', [{ file: 'AUTHORS', text: 0 }])).toHaveLength(1);
    expect(problems('Public domain', [{ file: 'sqlite3.c', text: 1 }])).toEqual([]);
  });
});

describe('noticeFiles', () => {
  const root = mkdtempSync(join(tmpdir(), 'notices-'));
  afterAll(() => rmSync(root, { recursive: true }));

  it('trouve les notices, celles du code repris compris', () => {
    const files = {
      'LICENSE-MIT': 'MIT\r\n',
      'NOTICE.txt': 'notice',
      'license.rs': 'fn main() {}',
      'LICENSE.spdx': 'SPDX',
      'LICENSES/ISC.txt': 'ISC',
      'third_party/fiat/LICENSE': 'fiat',
      'tests/LICENSE': 'essai',
      'src/lib.rs': '',
    };
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    expect(noticeFiles(root, false)).toEqual([
      { file: 'LICENSE-MIT', text: 'MIT' },
      { file: 'LICENSES/ISC.txt', text: 'ISC' },
      { file: 'NOTICE.txt', text: 'notice' },
    ]);
    expect(noticeFiles(root, true).map((n) => n.file)).toContain('third_party/fiat/LICENSE');
    expect(noticeFiles(root, true).map((n) => n.file)).not.toContain('tests/LICENSE');
  });
});

describe('standardNotice', () => {
  it('préfère une licence sans mention de copyright', () => {
    expect(standardNotice('MIT OR Apache-2.0', '')?.file).toBe('Apache-2.0');
    expect(standardNotice('MIT/Apache-2.0', '')?.file).toBe('Apache-2.0');
    expect(standardNotice('MPL-2.0', '')?.text).toContain('Mozilla Public License');
  });

  it('place la mention, ou renonce sans elle', () => {
    expect(standardNotice('MIT', 'Copyright (c) Ada')?.text).toContain('\nCopyright (c) Ada\n');
    expect(standardNotice('MIT', '')).toBeNull();
  });

  it('laisse à la main les licences cumulées ou inconnues', () => {
    expect(standardNotice('(MIT OR Apache-2.0) AND Unicode-3.0', 'Copyright')).toBeNull();
    expect(standardNotice('WTFPL', 'Copyright')).toBeNull();
    expect(standardNotice('', 'Copyright')).toBeNull();
  });
});

it('shareTexts ne garde qu’une copie d’un texte, aux blancs près', () => {
  const component = { version: '1', license: 'MIT', kind: 'npm', url: '' };
  const { texts, components } = shareTexts([
    { ...component, name: 'a', notices: [{ file: 'LICENSE', text: 'MIT\nfoo' }] },
    {
      ...component,
      name: 'b',
      notices: [
        { file: 'LICENSE', text: 'MIT foo ' },
        { file: 'COPYING', text: 'MIT  foo' },
        { file: 'NOTICE', text: 'bar' },
      ],
    },
  ]);
  expect(texts).toEqual(['MIT\nfoo', 'bar']);
  expect(components[1].notices).toEqual([
    { file: 'LICENSE', text: 0 },
    { file: 'NOTICE', text: 1 },
  ]);
});

it('tarNames lit les noms d’une archive', () => {
  const entry = (name, size) => {
    const block = Buffer.alloc(512 + Math.ceil(size / 512) * 512);
    block.write(name, 0);
    block.write(size.toString(8).padStart(11, '0'), 124);
    return block;
  };
  const tar = Buffer.concat([entry('a/b.c', 700), entry('a/c.c', 0), Buffer.alloc(1024)]);
  expect(tarNames(tar)).toEqual(['a/b.c', 'a/c.c']);
});

it('duckdbVersion décode la version de la crate', () => {
  expect(duckdbVersion('1.10502.3')).toBe('1.5.2');
  expect(duckdbVersion('1.20000.2')).toBe('2.0.0');
});

it('gradleLibraries ignore les bibliothèques de test', () => {
  const gradle = [
    'dependencies {',
    '    implementation("androidx.core:core-ktx:1.7.0")',
    '    implementation("com.x:y:2.0") {',
    '    testImplementation("junit:junit:4.13.2")',
    '}',
  ].join('\n');
  expect(gradleLibraries(gradle)).toEqual([
    { group: 'androidx.core', name: 'core-ktx', version: '1.7.0' },
    { group: 'com.x', name: 'y', version: '2.0' },
  ]);
});

it('rustStdNotices lit les crates demandées', () => {
  const section = (name) =>
    `<h3>📦 ${name}</h3><details><summary><code>LICENSE</code></summary><pre>\n(c) A &#60;a&#62; &amp; B\n</pre></details>`;
  const html = `<h1>Copyright</h1>${section('cfg-if-1.0.4')}${section('clap-4.6.0')}`;
  expect(rustStdNotices(html, ['cfg-if'])).toEqual([
    { file: 'LICENSE (cfg-if 1.0.4)', text: '(c) A <a> & B' },
  ]);
});
