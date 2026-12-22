// Extraction d'un sous-ensemble, version démonstration : même parcours des clés étrangères que
// le moteur (`subset.rs`), sur des tables assez petites pour être lues entières, et des valeurs
// inventées plus simplement (`anonymize.rs` fait mieux : IBAN et cartes valides, HMAC).

import { literal } from '../gridEdit';
import type {
  CellValue,
  ColumnMeta,
  FakeColumn,
  FakeMethod,
  MaskingConfig,
  Provider,
  SubsetFound,
  SubsetRequest,
  SubsetWriteRequest,
  SubsetWriteTable,
} from '../types';
import { isEmail, isPhone, maskResult } from './demoMasking';

type Row = CellValue[];

export interface DemoSubset {
  request: SubsetRequest;
  /** Lignes trouvées, par table ; celles qu'une autre de la table désigne d'abord. */
  rows: Row[][];
}

const keyOf = (row: Row, columns: number[]) => {
  const values = columns.map((c) => row[c]);
  return values.includes(null) ? null : values.map(String).join('\n');
};

/** `read` : lignes d'une requête. Rend le sous-ensemble et ce que l'interface en sait. */
export function collectDemo(
  request: SubsetRequest,
  read: (sql: string) => Row[],
  masking?: MaskingConfig | null,
): { subset: DemoSubset; found: Omit<SubsetFound, 'id'> } {
  const { tables, relations, start, maxRows } = request;
  const all = tables.map((t) =>
    read(`SELECT ${t.columns.map((c) => c.name).join(', ')} FROM ${t.name}`),
  );
  const indexes = new Map<string, Map<string, Row[]>>();
  const lookup = (table: number, by: number[], key: string) => {
    const id = `${table}:${by.join(',')}`;
    let index = indexes.get(id);
    if (!index) {
      index = new Map();
      for (const row of all[table]) {
        const k = keyOf(row, by);
        if (k !== null) index.set(k, [...(index.get(k) ?? []), row]);
      }
      indexes.set(id, index);
    }
    return index.get(key) ?? [];
  };
  const found = tables.map(() => new Map<Row, boolean>());
  const linked = tables.map(() => 0);
  const truncated = new Set<number>();
  const pending: { table: number; row: Row; down: boolean }[] = [];
  const add = (table: number, row: Row, down: boolean, first = false) => {
    const known = found[table].get(row);
    if (known !== undefined && (known || !down)) return;
    if (known === undefined && down && !first) {
      if (maxRows !== null && linked[table] >= maxRows) {
        truncated.add(table);
        return;
      }
      linked[table]++;
    }
    found[table].set(row, down);
    pending.push({ table, row, down });
  };
  const own = tables[start].key;
  for (const values of read(request.query))
    for (const row of lookup(start, own, values.map(String).join('\n')))
      add(start, row, true, true);
  for (let one = pending.shift(); one; one = pending.shift())
    for (const r of relations) {
      if (r.table === one.table) {
        const key = keyOf(one.row, r.columns);
        if (key !== null)
          for (const row of lookup(r.refTable, r.refColumns, key)) add(r.refTable, row, false);
      }
      if (r.refTable === one.table && r.down && one.down) {
        const key = keyOf(one.row, r.refColumns);
        if (key !== null)
          for (const row of lookup(r.table, r.columns, key)) add(r.table, row, true);
      }
    }
  const rows = found.map((map, table) => parentsFirst([...map.keys()], table, request));
  const detected: SubsetFound['detected'] = [];
  tables.forEach((table, index) => {
    if (!rows[index].length) return;
    const sample = rows[index].slice(0, 50);
    const metas = table.columns.map((c): ColumnMeta => ({
      name: c.label,
      typeName: '',
      kind: 'text',
    }));
    maskResult(
      masking,
      metas,
      sample.map((row) => [...row]),
    );
    table.columns.forEach((c, column) => {
      if (metas[column].masked) return detected.push({ table: index, column, shape: null });
      const values = sample.map((r) => r[column]).filter((v) => typeof v === 'string');
      if (!c.sample || values.length < 3) return;
      const shape = values.every(isEmail) ? 'email' : values.every(isPhone) ? 'phone' : null;
      if (shape) detected.push({ table: index, column, shape });
    });
  });
  return {
    subset: { request, rows },
    found: { rows: rows.map((r) => r.length), truncated: [...truncated], detected },
  };
}

/** Lignes d'une table qui se désigne elle-même : la désignée avant celle qui la désigne. */
function parentsFirst(rows: Row[], table: number, { relations }: SubsetRequest): Row[] {
  const self = relations.filter((r) => r.table === table && r.refTable === table);
  if (!self.length) return rows;
  const out = new Set<Row>();
  const busy = new Set<Row>();
  const visit = (row: Row) => {
    if (out.has(row) || busy.has(row)) return;
    busy.add(row);
    for (const r of self) {
      const parent = rows.find((p) => keyOf(p, r.refColumns) === keyOf(row, r.columns));
      if (parent) visit(parent);
    }
    out.add(row);
  };
  rows.forEach(visit);
  return [...out];
}

/* ── Valeurs inventées ───────────────────────────────────────────────────── */

const FIRST =
  'Adele,Alice,Camille,Clara,Elena,Felix,Hugo,Ines,Jonas,Lana,Leon,Mila,Nina,Oscar,Paul,Sara,Theo,Vera,Yanis,Zoe'.split(
    ',',
  );
const LAST =
  'Adler,Belmont,Carter,Costa,Dumont,Fabre,Garnier,Hansen,Ilic,Keller,Lambert,Markovic,Mercier,Novak,Olsen,Perrin,Reed,Santos,Turner,Winter'.split(
    ',',
  );
const CITIES =
  'Annecy,Bath,Bergen,Colmar,Dijon,Ghent,Graz,Kotor,Leeds,Lille,Nantes,Novi Sad,Oxford,Porto,Reims,Siena,Tours,York'.split(
    ',',
  );
const STREETS =
  'rue des Lilas,avenue du Lac,rue du Verger,chemin du Moulin,Mill Road,Oak Avenue,Park Row,River Street'.split(
    ',',
  );
const COMPANIES = 'Altair,Boreal,Cobalt,Fjord,Helios,Lumen,Nova,Orion,Quartz,Vega'.split(',');
const KINDS = 'Conseil,Energie,Group,Labs,Partners,Services,Software,Systems'.split(',');
const WORDS = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor'.split(
  ' ',
);

/** Remplacements d'une extraction : stables pendant elle, différents à la suivante. */
export function demoFaker() {
  const salt = Math.floor(Math.random() * 0xffffffff);
  const taken = new Map<number, Map<string, string>>();
  return (column: FakeColumn, value: CellValue): CellValue => {
    const { method } = column;
    if (!method || value === null) return value;
    if (method === 'empty') return column.neutral ?? null;
    const text = String(value);
    if (!text) return value;
    for (let attempt = 0; ; attempt++) {
      let made = invent(method, text, dice(`${method}\n${text}\n${attempt}`, salt));
      if (attempt > 40 && column.kind === 'text') made = `${made}${attempt}`;
      if (column.max) made = made.slice(0, column.max).trimEnd();
      if (made === text && attempt < 30) continue;
      if (column.unique && column.domain != null) {
        const given = taken.get(column.domain) ?? new Map<string, string>();
        taken.set(column.domain, given);
        if (given.has(made) && given.get(made) !== text && attempt < 2000) continue;
        given.set(made, text);
      }
      return column.kind === 'number' ? Number(made) : made;
    }
  };
}

function dice(text: string, salt: number) {
  let h = 0x811c9dc5 ^ salt;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (n: number) => {
    h = (h + 0x9e3779b9) | 0;
    let z = Math.imul(h ^ (h >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    return ((z ^ (z >>> 15)) >>> 0) % n;
  };
}

function invent(method: FakeMethod, text: string, roll: (n: number) => number): string {
  const pick = (list: string[]) => list[roll(list.length)];
  const letters = (alphabet: string, count: number) =>
    Array.from({ length: count }, () => alphabet[roll(alphabet.length)]).join('');
  const two = (n: number) => String(n).padStart(2, '0');
  switch (method) {
    case 'first-name':
      return pick(FIRST);
    case 'last-name':
      return pick(LAST);
    case 'full-name':
      return `${pick(FIRST)} ${pick(LAST)}`;
    case 'company':
      return `${pick(COMPANIES)} ${pick(KINDS)}`;
    case 'city':
      return pick(CITIES);
    case 'address':
      return `${roll(180) + 1} ${pick(STREETS)}`;
    case 'email':
      return `${pick(FIRST)}.${pick(LAST)}.${letters('abcdefghijkmnpqrstuvwxyz0123456789', 6)}@example.org`.toLowerCase();
    case 'random':
      return letters('abcdefghijklmnopqrstuvwxyz0123456789', text.length);
    case 'text': {
      let out = pick(WORDS);
      while (out.length < Math.min(text.length, 400)) out += ` ${pick(WORDS)}`;
      return out.slice(0, text.length).trimEnd();
    }
    case 'birth-date':
      return `${1950 + roll(55)}-${two(roll(12) + 1)}-${two(roll(28) + 1)}`;
    case 'date':
      return `${text.slice(0, 4)}-${two(roll(12) + 1)}-${two(roll(28) + 1)}${text.slice(10)}`;
    default:
      return text
        .replace(/[1-9]/g, () => String(roll(9) + 1))
        .replace(/[a-z]/g, () => letters('abcdefghijklmnopqrstuvwxyz', 1))
        .replace(/[A-Z]/g, () => letters('ABCDEFGHIJKLMNOPQRSTUVWXYZ', 1));
  }
}

/* ── Écriture ────────────────────────────────────────────────────────────── */

/** Lignes anonymisées d'une extraction, dans l'ordre des tables à écrire. */
export function anonymizedRows(subset: DemoSubset, tables: SubsetWriteTable[]): Row[][] {
  const fake = demoFaker();
  return tables.map((t) =>
    subset.rows[t.index].map((row) => row.map((value, i) => fake(t.fakes[i], value))),
  );
}

const meta = (kind: string): ColumnMeta => ({
  name: '',
  typeName: '',
  kind: kind as ColumnMeta['kind'],
});

/** Script d'une extraction, dans la syntaxe de la base. */
export function subsetScript(
  provider: Provider,
  subset: DemoSubset,
  { tables }: SubsetWriteRequest,
  rows: Row[][],
): string {
  const out: string[] = tables.flatMap((t) => t.prepare);
  const updates: string[] = [];
  tables.forEach((table, at) => {
    const names = table.columns.map((c) => c.name).join(', ');
    const written = (row: Row, column: SubsetWriteTable['columns'][number]) =>
      literal(provider, row[column.source], meta(column.kind));
    const late = new Set(table.deferred.flat());
    for (const row of rows[at]) {
      const values = table.columns.map((c) => (late.has(c.source) ? 'NULL' : written(row, c)));
      out.push(`INSERT INTO ${table.table} (${names}) VALUES (${values.join(', ')})`);
      const set = table.columns.filter((c) => late.has(c.source) && row[c.source] !== null);
      if (!set.length) continue;
      const key = subset.request.tables[table.index].key;
      const where = table.columns.filter((c) => key.includes(c.source));
      updates.push(
        `UPDATE ${table.table} SET ${set.map((c) => `${c.name} = ${written(row, c)}`).join(', ')}` +
          ` WHERE ${where.map((c) => `${c.name} = ${written(row, c)}`).join(' AND ')}`,
      );
    }
  });
  out.push(...updates, ...tables.flatMap((t) => t.finish), 'COMMIT');
  return `${out.map((sql) => `${sql.trimEnd()};`).join('\n')}\n`;
}
