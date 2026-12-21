// Fichiers de données ouverts comme une base (issue #15) : un CSV, un JSON, un Parquet ou un
// classeur déposé sur la fenêtre s'ouvre dans un onglet DuckDB en mémoire, où il devient une
// vue (ou une table par feuille) nommée d'après le fichier. Miroir de
// `crates/datanuki-core/src/datafile.rs` (nature et noms), pour la démonstration et les
// textes ; testé (`dataFiles.test.ts`).

import { quoteIdent, selectTop } from './sql/ident';
import type { ConnectionConfig, DataFileKind } from './types';

/** Extensions proposées par le sélecteur de fichiers (`.gz` : CSV ou JSON compressés). */
export const DATA_FILE_EXTENSIONS = [
  'csv',
  'tsv',
  'tab',
  'json',
  'jsonl',
  'ndjson',
  'parquet',
  'xlsx',
  'xlsm',
  'xlsb',
  'xls',
  'ods',
  'gz',
];

/** Fichier « Fichiers de données » : base DuckDB en mémoire, rien n'est écrit sur le disque. */
export const MEMORY_FILE = ':memory:';

/** Nature d'un fichier d'après son extension ; `null` : pas un fichier de données. */
export function dataFileKind(path: string): DataFileKind | null {
  const lower = path.toLowerCase();
  const zipped = lower.endsWith('.gz');
  const name = zipped ? lower.slice(0, -3) : lower;
  const ext = /\.([^./\\]+)$/.exec(name)?.[1];
  switch (ext) {
    case 'csv':
    case 'tsv':
    case 'tab':
      return 'csv';
    case 'json':
    case 'jsonl':
    case 'ndjson':
      return 'json';
    case 'parquet':
      return 'parquet';
    case 'xlsx':
    case 'xlsm':
    case 'xlsb':
    case 'xls':
    case 'ods':
      return zipped ? null : 'workbook';
    default:
      return null;
  }
}

export const isDataPath = (path: string) => dataFileKind(path) !== null;

/** Nom du fichier, sans son dossier (séparateurs des deux systèmes). */
export const fileName = (path: string) => path.split(/[/\\]/).pop() || path;

/** Nom de base : sans `.gz` ni la dernière extension (`ventes.csv.gz` → `ventes`). */
export function fileStem(path: string): string {
  const name = fileName(path).replace(/\.gz$/i, '') || 'data';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/**
 * Nom d'objet tiré d'un texte : lettres, chiffres et `_`, jamais vide ni commençant par un
 * chiffre ; sans collision (casse ignorée) avec `taken`, qui le reçoit.
 */
export function objectName(base: string, taken: string[]): string {
  let name = '';
  for (const c of base) {
    if (/[\p{L}\p{N}]/u.test(c)) name += c;
    else if (!name.endsWith('_')) name += '_';
  }
  name = name.replace(/^_+|_+$/g, '');
  if (!name) name = 'data';
  else if (/^[0-9]/.test(name)) name = `t_${name}`;
  const free = (n: string) => !taken.some((x) => x.toLowerCase() === n.toLowerCase());
  let chosen = name;
  for (let i = 2; !free(chosen); i++) chosen = `${name}_${i}`;
  taken.push(chosen);
  return chosen;
}

/** Connexion « Fichiers de données » : toute connexion DuckDB en mémoire en tient lieu. */
export const isDataConnection = (c: Pick<ConnectionConfig, 'provider' | 'file'>) =>
  c.provider === 'duckdb' && c.file.trim() === MEMORY_FILE;

/** Connexion créée au premier fichier ouvert, montrée à l'accueil comme les autres. */
export const dataConnectionDraft = (name: string): ConnectionConfig => ({
  id: '',
  name,
  provider: 'duckdb',
  host: '',
  port: null,
  database: '',
  username: '',
  file: MEMORY_FILE,
  ssl: 'disable',
  integrated: false,
  color: null,
  folder: null,
});

/** Liste des fichiers d'un onglet, les nouveaux ajoutés à la fin sans doublon. */
export function withDataFiles(current: readonly string[] | undefined, added: readonly string[]) {
  const list = [...(current ?? [])];
  for (const path of added) if (!list.includes(path)) list.push(path);
  return list;
}

/** Requête de départ : les premières lignes de chaque objet créé. */
export const starterQuery = (objects: readonly string[], rows = 100) =>
  objects.map((name) => `${selectTop('duckdb', quoteIdent('duckdb', name), rows)};`).join('\n\n');
