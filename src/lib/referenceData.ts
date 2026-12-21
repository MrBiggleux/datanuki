// Données de référence d'un dossier de schéma (tables de paramètres, de nomenclature) : un
// fichier `data/<table>.json` par table, lignes triées par leur clé, une ligne de la table
// par ligne de texte : un `git diff` montre les lignes ajoutées, retirées ou modifiées. Relues
// pour être comparées à une base (script INSERT / UPDATE / DELETE) ou à un autre dossier.

import { dataPlan, selectSql, type DataPlan } from './compare/data';
import { compareValues } from './compare/rows';
import type { ColumnMeta, Provider, Row, SnapshotTable, ValueKind } from './types';

/** Lignes au plus par table de référence (au-delà, ce n'en est pas une). */
export const MAX_REFERENCE_ROWS = 10_000;

export interface ReferenceData {
  table: string;
  columns: string[];
  /** Nature de chaque colonne (`number` : comparée comme un nombre, « 10.50 » = « 10.5 »). */
  kinds: ValueKind[];
  /** Colonnes de la clé, en tête. */
  key: number;
  rows: Row[];
  /** Chemin du fichier dans le dossier relu (jamais écrit dans le fichier). */
  path?: string;
}

/**
 * Table de référence refusée : valeurs masquées (jamais écrites dans un fichier), clé binaire,
 * trop de lignes, ou aucune colonne lisible.
 */
export type ReferenceRefusal = 'masked' | 'binary-key' | 'too-many' | 'no-columns';

/** Requête qui lit une table : clé (primaire, sinon unique, sinon la ligne) d'abord, triée. */
export function referenceQuery(provider: Provider, schema: string, table: SnapshotTable) {
  const side = { provider, schema, table };
  const plan = dataPlan([side, side], false);
  return plan ? { sql: plan.sqlA, columns: plan.columns, key: plan.keyColumns } : null;
}

/** Lignes lues d'une table : données de référence (colonnes binaires laissées), ou refus. */
export function referenceFrom(
  table: string,
  columns: ColumnMeta[],
  key: number,
  rows: Row[],
  truncated: boolean,
): ReferenceData | { refused: ReferenceRefusal } {
  if (truncated || rows.length > MAX_REFERENCE_ROWS) return { refused: 'too-many' };
  if (columns.some((c) => c.masked)) return { refused: 'masked' };
  const binary = columns.flatMap((c, i) => (c.kind === 'binary' ? [i] : []));
  if (binary.some((i) => i < key)) return { refused: 'binary-key' };
  const keep = columns.flatMap((_, i) => (binary.includes(i) ? [] : [i]));
  if (!keep.length) return { refused: 'no-columns' };
  return sortRows({
    table,
    columns: keep.map((i) => columns[i].name),
    kinds: keep.map((i) => columns[i].kind),
    key,
    rows: rows.map((row) => keep.map((i) => row[i] ?? null)),
  });
}

/** Lignes triées par leur clé, puis par la ligne entière (clé absente ou en double). */
export function sortRows(data: ReferenceData): ReferenceData {
  const number = data.kinds.map((k) => k === 'number');
  const order = [
    ...Array.from({ length: Math.min(data.key, data.columns.length) }, (_, i) => i),
    ...data.columns.map((_, i) => i),
  ];
  const rows = [...data.rows].sort((x, y) => {
    for (const i of order) {
      const c = compareValues(x[i] ?? null, y[i] ?? null, number[i]);
      if (c) return c;
    }
    return 0;
  });
  return { ...data, rows };
}

/** Texte du fichier : JSON, une ligne de la table par ligne de texte, lignes triées. */
export function referenceText(data: ReferenceData): string {
  const { rows } = sortRows(data);
  const lines = [
    '{',
    `  "table": ${JSON.stringify(data.table)},`,
    `  "columns": ${JSON.stringify(data.columns)},`,
    `  "kinds": ${JSON.stringify(data.kinds)},`,
    `  "key": ${data.key},`,
    ...(rows.length
      ? [
          '  "rows": [',
          ...rows.map((r, i) => `    ${JSON.stringify(r)}${i < rows.length - 1 ? ',' : ''}`),
          '  ]',
        ]
      : ['  "rows": []']),
    '}',
  ];
  return `${lines.join('\n')}\n`;
}

const isValue = (v: unknown) =>
  v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';

/** Fichier de données relu ; erreur codée (`schemaFolder`) s'il est illisible. */
export function readReference(text: string, path: string): ReferenceData {
  const invalid = { code: 'schemaFolder', subject: path };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw invalid;
  }
  const d = data as Partial<ReferenceData> | null;
  const width = Array.isArray(d?.columns) ? d.columns.length : 0;
  if (
    !d ||
    typeof d.table !== 'string' ||
    !Array.isArray(d.columns) ||
    !d.columns.every((c) => typeof c === 'string') ||
    !Array.isArray(d.rows) ||
    !d.rows.every((r) => Array.isArray(r) && r.length === width && r.every(isValue)) ||
    typeof d.key !== 'number'
  )
    throw invalid;
  const kinds =
    Array.isArray(d.kinds) && d.kinds.length === width
      ? d.kinds
      : (Array.from({ length: width }, () => 'other') as ValueKind[]);
  return { table: d.table, columns: d.columns, kinds, key: d.key, rows: d.rows };
}

/**
 * Lignes d'un fichier dans l'ordre des colonnes demandées (noms comparés sans la casse sur
 * demande), avec leur nature ; `null` s'il manque une colonne au fichier.
 */
export function referenceRows(
  data: ReferenceData,
  names: string[],
  ignoreCase: boolean,
): { rows: Row[]; kinds: ValueKind[] } | null {
  const fold = ignoreCase ? (s: string) => s.toLowerCase() : (s: string) => s;
  const index = names.map((n) => data.columns.findIndex((c) => fold(c) === fold(n)));
  if (index.some((i) => i < 0)) return null;
  return {
    rows: data.rows.map((row) => index.map((i) => row[i] ?? null)),
    kinds: index.map((i) => data.kinds[i] ?? 'other'),
  };
}

/** Côté d'une comparaison de données ; `folder` : côté dossier, avec le fichier de la table. */
export interface ReferenceSide {
  provider: Provider;
  schema: string;
  table: SnapshotTable;
  folder?: { data?: ReferenceData };
}

/**
 * Plan des données d'une table quand un côté au moins est un dossier : colonnes communes que
 * les fichiers contiennent (une colonne binaire n'y est jamais), la clé gardée entière ;
 * requête des côtés base, chemin du fichier des côtés dossier. `null` : pas de fichier de
 * données, plus de colonne commune, ou clé incomplète dans un fichier.
 */
export function referencePlan(
  sides: [ReferenceSide, ReferenceSide],
  ignoreCase: boolean,
): DataPlan | null {
  if (sides.some((s) => s.folder && !s.folder.data)) return null;
  const plan = dataPlan(sides, ignoreCase);
  if (!plan) return null;
  const fold = ignoreCase ? (s: string) => s.toLowerCase() : (s: string) => s;
  const has = (side: ReferenceSide, name: string) =>
    !side.folder?.data || side.folder.data.columns.some((c) => fold(c) === fold(name));
  const keep = plan.columns.flatMap((name, i) =>
    has(sides[0], name) && has(sides[1], plan.columnsB[i]) ? [i] : [],
  );
  const keyKept = keep.filter((i) => i < plan.keyColumns).length;
  if (!keep.length || (plan.keyKind !== 'row' && keyKept < plan.keyColumns)) return null;
  const columns = keep.map((i) => plan.columns[i]);
  const columnsB = keep.map((i) => plan.columnsB[i]);
  const keyColumns = plan.keyKind === 'row' ? keep.length : plan.keyColumns;
  const sql = (side: ReferenceSide, names: string[]) =>
    side.folder?.data
      ? `-- ${side.folder.data.path ?? side.folder.data.table}`
      : selectSql(side.provider, side.schema, side.table.name, names, keyColumns);
  return {
    ...plan,
    columns,
    columnsB,
    keyColumns,
    sqlA: sql(sides[0], columns),
    sqlB: sql(sides[1], columnsB),
  };
}
