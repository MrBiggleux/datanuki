/**
 * Paquet iPad pour TestFlight et l'App Store (`npm run ios:testflight`, sur un Mac ; docs/IOS.md) :
 * `tauri ios build`, signé pour App Store Connect. Rien n'est envoyé : la commande d'envoi est
 * affichée à la fin.
 *
 * App Store Connect refuse deux envois de même numéro : celui-ci est l'heure de la compilation
 * (UTC), `20261231.1504`, toujours plus grande que la précédente. La version affichée reste celle de
 * package.json.
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

if (process.platform !== 'darwin') {
  console.error('Le paquet iPad ne se compile que sur un Mac, avec Xcode (docs/IOS.md).');
  process.exit(1);
}

const [day, time] = new Date().toISOString().split('T');
// Entiers sans zéro de tête : « 0904 » se lirait 904, dans le même ordre au cours d'une journée.
const bundleVersion = `${day.replaceAll('-', '')}.${Number(time.slice(0, 5).replace(':', ''))}`;
const { status } = spawnSync(
  process.execPath,
  [
    join('node_modules', '@tauri-apps', 'cli', 'tauri.js'),
    ...['ios', 'build', '--target', 'aarch64', '--export-method', 'app-store-connect'],
    ...['--config', JSON.stringify({ bundle: { iOS: { bundleVersion } } })],
    ...process.argv.slice(2),
  ],
  { stdio: 'inherit' },
);
if (status !== 0) process.exit(status ?? 1);
console.log(`
Compilation ${bundleVersion} prête. Pour l'envoyer (clé d'API d'App Store Connect, docs/IOS.md) :

xcrun altool --upload-app --type ios --file src-tauri/gen/apple/build/arm64/Datanuki.ipa --apiKey "$APPLE_API_KEY_ID" --apiIssuer "$APPLE_API_ISSUER"`);
