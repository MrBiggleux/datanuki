/**
 * Compilation de l'application Android (`npm run android:build`, job `android` de la CI) :
 * `tauri android build`, avec l'outil `ranlib` du NDK.
 *
 *   node scripts/android-build.mjs [options de tauri android build]
 *
 * Sans option : APK arm64. OpenSSL (SQLCipher) cherche `<cible>-ranlib`, que le NDK n'a plus : seul
 * `llvm-ranlib` y est, trouvé seulement si un LLVM est installé sur le poste.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ndk = process.env.NDK_HOME;
if (!ndk || !existsSync(ndk)) {
  console.error('NDK_HOME ne désigne pas un NDK installé (docs/ANDROID.md).');
  process.exit(1);
}

// Un seul dossier, au nom du système du poste (`linux-x86_64`, `darwin-x86_64`, `windows-x86_64`).
const prebuilt = join(ndk, 'toolchains', 'llvm', 'prebuilt');
const [host] = readdirSync(prebuilt).filter((name) => !name.startsWith('.'));
const suffix = process.platform === 'win32' ? '.exe' : '';
const ranlib = join(prebuilt, host, 'bin', `llvm-ranlib${suffix}`);

const env = { ...process.env };
for (const target of ['aarch64_linux_android', 'x86_64_linux_android'])
  env[`RANLIB_${target}`] ??= ranlib;

const options = process.argv.slice(2);
const { status } = spawnSync(
  process.execPath,
  [
    join('node_modules', '@tauri-apps', 'cli', 'tauri.js'),
    ...['android', 'build'],
    ...(options.length ? options : ['--apk', '--target', 'aarch64']),
  ],
  { stdio: 'inherit', env },
);
process.exit(status ?? 1);
