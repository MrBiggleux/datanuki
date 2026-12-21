// Démonstration des fichiers de données (issue #15) : pas de DuckDB dans le navigateur, donc la
// connexion « Fichiers de données » ouvre une base sql.js vide, et un CSV ou un JSON y devient
// une table (le moteur crée une vue qui relit le fichier). Parquet et classeurs : refusés.

import type { Database } from 'sql.js';
import { dataFileKind, fileStem, isDataConnection, objectName } from '../dataFiles';
import type { AttachedFile, SavedConnection } from '../types';
import type { DemoDatabase } from './demoData';

/** Base de démonstration d'une connexion DuckDB en mémoire, vide au départ. */
export function dataFilesDatabase(connection: SavedConnection | undefined): DemoDatabase | null {
  if (!connection || !isDataConnection(connection)) return null;
  return {
    connection,
    version: 'DuckDB 1.4.2',
    schema: 'main',
    otherSchemas: [],
    script: () => ({ schema: '', rows: [] }),
    extra: [],
  };
}

type Cell = string | number | null;

/** Lignes d'un JSON : tableau d'objets, objet seul ou une valeur par ligne (JSON Lines). */
export function jsonRecords(text: string): { columns: string[]; rows: Cell[][] } {
  const trimmed = text.trim();
  let values: unknown[];
  if (trimmed.startsWith('[')) values = JSON.parse(trimmed) as unknown[];
  else
    values = trimmed
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as unknown);
  const objects = values.map((v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : { value: v },
  );
  const columns: string[] = [];
  for (const o of objects)
    for (const key of Object.keys(o)) if (!columns.includes(key)) columns.push(key);
  const cell = (v: unknown): Cell => {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'string') return v;
    return JSON.stringify(v);
  };
  return { columns, rows: objects.map((o) => columns.map((c) => cell(o[c]))) };
}

const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;

/** Type SQLite d'une colonne d'après ses valeurs (entiers, décimaux, sinon texte). */
export function columnType(values: Cell[]): 'INTEGER' | 'REAL' | 'TEXT' {
  const filled = values.filter((v) => v !== null && v !== '');
  if (!filled.length || !filled.every((v) => typeof v === 'number' || NUMBER.test(v as string)))
    return 'TEXT';
  return filled.every((v) => Number.isInteger(Number(v))) ? 'INTEGER' : 'REAL';
}

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

/**
 * Crée la table d'un fichier lu (colonnes et lignes) dans la base de démonstration ; nom tiré
 * du fichier, sans collision avec les tables et vues déjà là.
 */
export function attachRecords(
  db: Database,
  path: string,
  columns: string[],
  rows: Cell[][],
): AttachedFile {
  const kind = dataFileKind(path) ?? 'csv';
  const existing = db.exec("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')");
  const taken = (existing[0]?.values ?? []).map((r) => String(r[0]));
  const name = objectName(fileStem(path), taken);
  const types = columns.map((_, i) => columnType(rows.map((r) => r[i] ?? null)));
  db.exec(
    `CREATE TABLE ${quote(name)} (${columns.map((c, i) => `${quote(c)} ${types[i]}`).join(', ')})`,
  );
  const insert = db.prepare(
    `INSERT INTO ${quote(name)} VALUES (${columns.map(() => '?').join(', ')})`,
  );
  for (const row of rows)
    insert.run(
      columns.map((_, i) => {
        const v = row[i] ?? null;
        if (v === null || v === '') return null;
        return types[i] === 'TEXT' ? v : Number(v);
      }),
    );
  insert.free();
  return { path, kind, objects: [name] };
}

const STORE_KEY = 'datanuki.demo.dataFiles';
/** Taille gardée au plus par fichier (stockage local du navigateur). */
const KEEP_LIMIT = 256 * 1024;

/**
 * Garde le texte d'un petit fichier de données déposé : l'onglet le rattache de nouveau après
 * un rechargement de la page, comme le moteur relit le fichier sur le disque.
 */
export async function keepDataFile(path: string, file: File) {
  if (file.size > KEEP_LIMIT) return;
  try {
    const kept = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as Record<string, string>;
    kept[path] = await file.text();
    localStorage.setItem(STORE_KEY, JSON.stringify(kept));
  } catch {
    // Stockage plein ou indisponible : le fichier ne sera pas rattaché après un rechargement.
  }
}

/** Fichier gardé par `keepDataFile`, recréé ; `null` s'il ne l'a pas été. */
export function keptDataFile(path: string): File | null {
  try {
    const kept = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as Record<string, string>;
    const text = kept[path];
    return text === undefined ? null : new File([text], path.replace(/^demo\//, ''));
  } catch {
    return null;
  }
}
