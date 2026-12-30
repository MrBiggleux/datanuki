/**
 * APK à publier (`npm run android:release`, job `android` de release.yml) : compilé, signé avec la clé
 * de l'auteur, contrôlé, puis copié sous son nom de release.
 *
 *   node scripts/android-release.mjs [--sortie dossier] [--essai] [--sans-compilation]
 *
 * Clé : `src-tauri/gen/android/keystore.properties` sur le poste de l'auteur (docs/ANDROID.md) ; en
 * CI, les secrets `ANDROID_KEYSTORE` (fichier .jks en base64), `ANDROID_KEYSTORE_PASSWORD` et, s'il
 * n'est pas « datanuki », `ANDROID_KEY_ALIAS`, écrits le temps de la compilation. Sans clé : refus,
 * sauf `--essai`, qui signe avec la clé de débogage du poste et nomme l'APK en conséquence. Une telle
 * clé change d'un poste à l'autre : un APK publié ainsi ne pourrait plus jamais être mis à jour.
 *
 * `ANDROID_CERT_SHA256` (publique) : empreinte attendue du certificat ; une autre clé est refusée.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  apkName,
  APPLICATION,
  badging,
  problems,
  properties,
  readable,
  signers,
} from './lib/android-release.mjs';

const { values: options } = parseArgs({
  options: {
    sortie: { type: 'string', default: 'target/android' },
    essai: { type: 'boolean', default: false },
    'sans-compilation': { type: 'boolean', default: false },
  },
});

const fail = (text) => {
  console.error(text);
  process.exit(1);
};

const { ANDROID_HOME, ANDROID_KEYSTORE, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS } =
  process.env;
if (!ANDROID_HOME) fail('ANDROID_HOME ne désigne pas de SDK Android (docs/ANDROID.md).');

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const signing = 'src-tauri/gen/android/keystore.properties';
const built =
  'src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk';

/** Écrit la clé reçue en secret ; rend de quoi l'effacer. */
function installKey() {
  if (existsSync(signing)) fail(`${signing} existe déjà : il ne sera pas remplacé.`);
  if (!ANDROID_KEYSTORE_PASSWORD) fail('ANDROID_KEYSTORE_PASSWORD manque.');
  const folder = mkdtempSync(join(tmpdir(), 'datanuki-cle-'));
  const store = join(folder, 'cle.jks');
  const remove = () => {
    rmSync(folder, { recursive: true, force: true });
    rmSync(signing, { force: true });
  };
  try {
    writeFileSync(store, Buffer.from(ANDROID_KEYSTORE, 'base64'), { mode: 0o600 });
    writeFileSync(
      signing,
      properties({
        storeFile: store,
        storePassword: ANDROID_KEYSTORE_PASSWORD,
        keyAlias: ANDROID_KEY_ALIAS || 'datanuki',
        keyPassword: ANDROID_KEYSTORE_PASSWORD,
      }),
      { mode: 0o600 },
    );
  } catch (e) {
    remove();
    throw e;
  }
  return remove;
}

function build() {
  // Un ancien APK ne doit jamais passer pour celui-ci.
  rmSync(built, { force: true });
  // Gradle n'a pas à connaître les secrets : il lit le fichier.
  const env = { ...process.env };
  delete env.ANDROID_KEYSTORE;
  delete env.ANDROID_KEYSTORE_PASSWORD;
  const { status } = spawnSync(
    process.execPath,
    ['scripts/android-build.mjs', '--apk', '--target', 'aarch64', '--ci'],
    { stdio: 'inherit', env },
  );
  if (status !== 0) throw new Error('la compilation a échoué');
}

/** Outils du SDK, dans la version la plus récente installée. */
function tools() {
  const folder = join(ANDROID_HOME, 'build-tools');
  const [latest] = readdirSync(folder).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  return (name, ...args) =>
    execFileSync(join(folder, latest, name), args, { encoding: 'utf8', maxBuffer: 256 << 20 });
}

/** La classe appelée par Rust est-elle restée, sous son nom, avec sa méthode ? */
function keepsNative(tool, apk) {
  const folder = mkdtempSync(join(tmpdir(), 'datanuki-dex-'));
  try {
    execFileSync('unzip', ['-q', resolve(apk), '*.dex', '-d', folder]);
    const wanted = `L${APPLICATION.replaceAll('.', '/')}/Native;`;
    return readdirSync(folder).some((file) => {
      const text = tool('dexdump', join(folder, file));
      const start = text.indexOf(`Class descriptor  : '${wanted}'`);
      if (start < 0) return false;
      const end = text.indexOf('Class descriptor', start + 1);
      return /name\s+: 'run'/.test(text.slice(start, end < 0 ? undefined : end));
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const own = existsSync(signing);
if (!own && !ANDROID_KEYSTORE && !options.essai)
  fail('Pas de clé de signature (docs/ANDROID.md, « Signature ») ; --essai pour s’en passer.');

if (!options['sans-compilation']) {
  const remove = ANDROID_KEYSTORE && !own ? installKey() : () => undefined;
  // Ctrl+C compris : la clé ne reste jamais sur le disque.
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => {
      remove();
      process.exit(130);
    });
  try {
    build();
  } finally {
    remove();
  }
}

const tool = tools();
const certificates = signers(tool('apksigner', 'verify', '--print-certs', built));
// Pages de 16 Ko (Android 15 et suivants) : bibliothèque non alignée, application refusée.
tool('zipalign', '-c', '-P', '16', '4', built);
const info = badging(tool('aapt2', 'dump', 'badging', built));
const found = problems({
  version,
  info,
  certificates,
  classes: keepsNative(tool, built),
  expected: process.env.ANDROID_CERT_SHA256,
}).filter((text) => !(options.essai && text.includes('clé')));
if (found.length) fail(`APK refusé :\n${found.map((text) => `- ${text}`).join('\n')}`);

mkdirSync(options.sortie, { recursive: true });
const debugKey = /CN=Android Debug/i.test(certificates[0].name);
const name = debugKey ? apkName(version).replace('.apk', '-essai.apk') : apkName(version);
copyFileSync(built, join(options.sortie, name));
const summary = [
  `${name} : version ${info.versionName} (${info.versionCode}), ${info.abis.join(', ')}`,
  `Certificat SHA-256 : ${readable(certificates[0].digest)}${debugKey ? ' (clé de débogage)' : ''}`,
];
console.log(summary.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join('\n\n')}\n`);
