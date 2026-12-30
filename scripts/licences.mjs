/**
 * Licences des dépendances livrées dans les versions tablette (`npm run licences`) : crates Rust de
 * l'iPad et d'Android, paquets npm de l'interface. Échoue si l'une impose la GPL, la LGPL ou l'AGPL, à
 * vérifier avant une publication sur l'App Store (docs/IOS.md). Les nôtres ne comptent pas.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { imposesCopyleft } from './lib/licences.mjs';

const found = new Map();
const note = (license, name) => found.set(license, [...(found.get(license) ?? []), name]);

for (const target of ['aarch64-apple-ios', 'aarch64-linux-android']) {
  const { packages, resolve } = JSON.parse(
    execFileSync(
      'cargo',
      ['metadata', '--format-version', '1', '--locked', '--filter-platform', target],
      { encoding: 'utf8', maxBuffer: 512 << 20, stdio: ['ignore', 'pipe', 'inherit'] },
    ),
  );
  const used = new Set(resolve.nodes.map((n) => n.id));
  const crates = packages.filter((p) => used.has(p.id) && p.source);
  for (const p of crates) note(p.license ?? 'inconnue', `${p.name} (crate)`);
  console.log(`${target} : ${crates.length} crates`);
}

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const shipped = Object.entries(lock.packages).filter(([path, p]) => path && !p.dev && !p.link);
for (const [path, p] of shipped)
  note(p.license ?? 'inconnue', `${path.replace(/^.*node_modules\//, '')} (npm)`);
console.log(`interface : ${shipped.length} paquets npm\n`);

for (const [license, names] of [...found].sort((a, b) => b[1].length - a[1].length)) {
  const list = [...new Set(names)];
  console.log(`${license} : ${list.length > 6 ? list.length : list.join(', ')}`);
}

const refused = [...found].filter(([license]) => imposesCopyleft(license));
if (refused.length) {
  console.error(`\nÀ examiner : ${refused.map(([l, n]) => `${l} (${n.join(', ')})`).join(' ; ')}`);
  process.exit(1);
}
console.log('\nAucune dépendance sous GPL, LGPL ou AGPL.');
