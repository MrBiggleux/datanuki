// Lignes de deux tables rapprochées par leur clé, dans l'interface (miroir du `Matcher` du
// moteur, `compare.rs`) : démonstration, et données de référence d'un dossier de schéma
// (`lib/referenceData.ts`) comparées à une base ou à un autre dossier.

import type { CellValue, ColumnMeta, DataDiff, Row, RowDiff } from '../types';

/** « +012.500 » → « 12.5 » ; un texte qui n'est pas un nombre reste tel quel (moteur : `decimal`). */
export function decimal(text: string): string {
  const m = /^\s*([+-]?)(\d*)(?:\.(\d*))?\s*$/.exec(text);
  if (!m || (!m[2] && !m[3])) return text;
  const int = m[2].replace(/^0+/, '') || '0';
  const frac = (m[3] ?? '').replace(/0+$/, '');
  const zero = int === '0' && !frac;
  return `${m[1] === '-' && !zero ? '-' : ''}${int}${frac ? `.${frac}` : ''}`;
}

/** Forme comparable d'une valeur (moteur : `canonical`). */
export function canonical(value: CellValue, number: boolean): string {
  if (value === null) return '\u0000';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') return String(value);
  return number ? decimal(value) : value;
}

/** Lignes des deux côtés rapprochées par leur clé (moteur : `Matcher`). */
export function matchRows(
  columnsA: Pick<ColumnMeta, 'kind'>[],
  rowsA: Row[],
  columnsB: Pick<ColumnMeta, 'kind'>[],
  rowsB: Row[],
  keyColumns: number,
  maxDifferences: number,
): Omit<DataDiff, 'elapsed'> {
  const width = Math.max(columnsA.length, columnsB.length);
  const number = Array.from(
    { length: width },
    (_, i) => columnsA[i]?.kind === 'number' || columnsB[i]?.kind === 'number',
  );
  const keyLen = Math.min(Math.max(keyColumns, 1), Math.max(width, 1));
  const key = (row: Row) =>
    row
      .slice(0, keyLen)
      .map((v, i) => canonical(v, number[i]))
      .join('\u001f');
  const out: Omit<DataDiff, 'elapsed'> = {
    rowsA: rowsA.length,
    rowsB: rowsB.length,
    same: 0,
    changed: 0,
    onlyA: 0,
    onlyB: 0,
    duplicates: 0,
    differences: [],
    truncated: false,
  };
  const keep = (diff: RowDiff) => {
    if (out.differences.length < maxDifferences) out.differences.push(diff);
    else out.truncated = true;
  };
  const byKey = new Map<string, Row>();
  for (const row of rowsB) {
    const k = key(row);
    if (byKey.has(k)) out.duplicates++;
    byKey.set(k, row);
  }
  const seen = new Set<string>();
  const onlyA: [string, Row][] = [];
  for (const a of rowsA) {
    const k = key(a);
    if (seen.has(k)) {
      out.duplicates++;
      continue;
    }
    seen.add(k);
    const b = byKey.get(k);
    if (!b) {
      onlyA.push([k, a]);
      continue;
    }
    byKey.delete(k);
    const changed: number[] = [];
    for (let i = keyLen; i < width; i++)
      if (canonical(a[i] ?? null, number[i]) !== canonical(b[i] ?? null, number[i]))
        changed.push(i);
    if (changed.length) {
      out.changed++;
      keep({ kind: 'changed', a, b, changed });
    } else out.same++;
  }
  const sorted = (list: [string, Row][]) =>
    list.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)).map(([, row]) => row);
  out.onlyA = onlyA.length;
  out.onlyB = byKey.size;
  for (const a of sorted(onlyA)) keep({ kind: 'only-a', a });
  for (const b of sorted([...byKey])) keep({ kind: 'only-b', b });
  return out;
}

/**
 * Ordre de deux valeurs pour trier des lignes : NULL d'abord, nombres (et textes numériques
 * d'une colonne numérique) par valeur, sinon par texte. Déterministe, pour des fichiers stables.
 */
export function compareValues(a: CellValue, b: CellValue, number: boolean): number {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  if (number || (typeof a === 'number' && typeof b === 'number')) {
    const x = Number(typeof a === 'string' ? decimal(a) : a);
    const y = Number(typeof b === 'string' ? decimal(b) : b);
    if (Number.isFinite(x) && Number.isFinite(y) && x !== y) return x < y ? -1 : 1;
  }
  const x = canonical(a, number);
  const y = canonical(b, number);
  return x < y ? -1 : x > y ? 1 : 0;
}
