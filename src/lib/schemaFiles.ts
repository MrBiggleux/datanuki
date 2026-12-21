// Schéma sous forme de fichiers (issue #9) : un dossier, en pratique dans un dépôt Git,
// avec `datanuki-schema.json` (structure lisible par la machine : tables, colonnes, index,
// clés, commentaires) et un fichier `.sql` par objet dans le sous-dossier de sa sorte.
// Écriture stable (objets triés, ni durée ni date) : deux exports d'un même schéma donnent
// les mêmes fichiers, et un `git diff` ne montre que ce qui a changé.
//
// Les définitions des vues, routines, packages, déclencheurs… vivent dans leurs `.sql`
// (relus pour une comparaison : une modification faite dans le dépôt compte) ; les `.sql`
// des tables sont produits depuis le manifeste, pour la lecture et la revue.

import { alterTable, createStatements, draftColumns, draftDesign } from './ddl/table';
import type { TableDraft } from './ddl/table';
import { readReference, referenceText, type ReferenceData } from './referenceData';
import type {
  CheckInfo,
  ColumnInfo,
  ForeignKeyInfo,
  IndexInfo,
  ObjectKind,
  Provider,
  SchemaFile,
  SchemaSnapshot,
  SnapshotObject,
  SnapshotTable,
  TableDesign,
} from './types';

export const MANIFEST = 'datanuki-schema.json';
/** Sous-dossier des données de référence (miroir de `DATA_FOLDER`, `schema_folder.rs`). */
export const DATA_FOLDER = 'data';
const FORMAT = 'datanuki-schema';
const VERSION = 1;

/** Sous-dossier de chaque sorte d'objet (miroir de `FOLDERS`, `schema_folder.rs`). */
export const KIND_FOLDERS: Partial<Record<ObjectKind, string>> = {
  table: 'tables',
  view: 'views',
  'materialized-view': 'materialized-views',
  function: 'functions',
  procedure: 'procedures',
  package: 'packages',
  trigger: 'triggers',
  sequence: 'sequences',
  type: 'types',
  synonym: 'synonyms',
  event: 'events',
};

/** Ordre des sortes dans le manifeste. */
const KIND_RANK = Object.keys(KIND_FOLDERS) as ObjectKind[];

interface ManifestTable {
  name: string;
  kind: ObjectKind;
  comment?: string;
  columns: ColumnInfo[];
  design?: TableDesign;
  /** Définition d'une vue (fichier) ; tables : leur script de création, pour la lecture. */
  file?: string;
  /** Définition gardée dans le manifeste (sorte sans sous-dossier). */
  source?: string;
  /** Données de référence de la table (`data/<table>.json`, `lib/referenceData.ts`). */
  data?: string;
}

interface ManifestObject {
  name: string;
  kind: ObjectKind;
  parent?: string;
  detail?: string;
  file?: string;
  source?: string;
}

export interface SchemaManifest {
  format: typeof FORMAT;
  version: number;
  provider: Provider;
  schema: string;
  tables: ManifestTable[];
  objects: ManifestObject[];
}

/* ── Noms de fichiers ─────────────────────────────────────────────────────── */

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const MAX_NAME = 120;

/**
 * Nom de fichier sûr sur tous les systèmes : caractères interdits par Windows remplacés,
 * pas de point ni d'espace au début ou à la fin, noms réservés (CON, NUL…) préfixés.
 */
export function fileName(name: string) {
  let base = name
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, MAX_NAME);
  if (!base) base = '_';
  if (RESERVED.test(base.split('.')[0])) base = `_${base}`;
  return base;
}

/** Attribue un fichier par objet, unique sans tenir compte de la casse (macOS, Windows). */
function namer() {
  const used = new Set<string>();
  return (folder: string, name: string, detail?: string, extension = 'sql') => {
    const base = fileName(detail ? `${name}(${detail})` : name);
    let candidate = base;
    for (let n = 2; used.has(`${folder}/${candidate}`.toLowerCase()); n++)
      candidate = `${base}~${n}`;
    used.add(`${folder}/${candidate}`.toLowerCase());
    return `${folder}/${candidate}.${extension}`;
  };
}

/* ── Écriture ─────────────────────────────────────────────────────────────── */

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const kindRank = (kind: ObjectKind) => {
  const i = KIND_RANK.indexOf(kind);
  return i < 0 ? KIND_RANK.length : i;
};
const byKindThenName = <T extends { kind: ObjectKind; name: string; detail?: string }>(
  x: T,
  y: T,
) =>
  kindRank(x.kind) - kindRank(y.kind) ||
  compareText(x.name, y.name) ||
  compareText(x.detail ?? '', y.detail ?? '');
const byName = <T extends { name: string }>(x: T, y: T) => compareText(x.name, y.name);

/** Texte d'une définition : fins de ligne `\n`, une seule à la fin. */
const sourceText = (source: string) =>
  `${source
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trim()}\n`;

const present = (source: string | undefined): source is string => !!source?.trim();

/** Colonne aux champs dans un ordre fixe, sans les champs vides. */
function column(c: ColumnInfo): ColumnInfo {
  const out: ColumnInfo = {
    name: c.name,
    dataType: c.dataType,
    nullable: c.nullable,
    primaryKey: c.primaryKey,
  };
  if (c.default !== undefined && c.default !== null) out.default = c.default;
  if (c.autoIncrement) out.autoIncrement = true;
  if (c.comment) out.comment = c.comment;
  if (c.onUpdate) out.onUpdate = c.onUpdate;
  return out;
}

function design(d: TableDesign): TableDesign {
  return {
    indexes: [...d.indexes].sort(byName).map((i: IndexInfo) => ({
      name: i.name,
      columns: i.columns,
      unique: i.unique,
      constraint: i.constraint,
    })),
    foreignKeys: [...d.foreignKeys].sort(byName).map((k: ForeignKeyInfo) => ({
      name: k.name,
      columns: k.columns,
      refSchema: k.refSchema,
      refTable: k.refTable,
      refColumns: k.refColumns,
      onDelete: k.onDelete,
      onUpdate: k.onUpdate,
    })),
    checks: [...d.checks]
      .sort(byName)
      .map((c: CheckInfo) => ({ name: c.name, expression: c.expression })),
  };
}

/** Script de création d'une table seule (ses clés étrangères comprises). */
export function tableScript(provider: Provider, schema: string, table: SnapshotTable) {
  const draft: TableDraft = {
    schema,
    name: table.name,
    comment: table.comment ?? '',
    columns: draftColumns(table.columns),
    ...draftDesign(table.design ?? { indexes: [], foreignKeys: [], checks: [] }),
  };
  const statements =
    provider === 'sqlite' || provider === 'duckdb'
      ? createStatements(provider, draft)
      : (() => {
          const bare = { ...draft, foreignKeys: [] };
          return [
            ...createStatements(provider, bare),
            ...(draft.foreignKeys?.length ? alterTable(provider, bare, draft).statements : []),
          ];
        })();
  return statements.map((sql) => (provider === 'sql-server' ? `${sql};\nGO\n` : `${sql};\n`));
}

/**
 * Fichiers d'un instantané : le manifeste et un `.sql` par objet (une vue, une routine
 * sans définition lisible n'a pas de fichier), plus les données de référence lues (`data`,
 * un `.json` par table).
 */
export function schemaFiles(snapshot: SchemaSnapshot, data: ReferenceData[] = []): SchemaFile[] {
  const name = namer();
  const files: SchemaFile[] = [];
  const dataFiles: SchemaFile[] = [];
  const dataOf = new Map(data.map((d) => [d.table, d]));
  const tables: ManifestTable[] = [...snapshot.tables].sort(byKindThenName).map((t) => {
    const entry: ManifestTable = {
      name: t.name,
      kind: t.kind,
      ...(t.comment ? { comment: t.comment } : {}),
      columns: t.columns.map(column),
      ...(t.design ? { design: design(t.design) } : {}),
    };
    const folder = KIND_FOLDERS[t.kind];
    if (t.kind === 'table' && folder) {
      entry.file = name(folder, t.name);
      files.push({
        path: entry.file,
        text: tableScript(snapshot.provider, snapshot.schema, t).join('\n'),
      });
      const rows = dataOf.get(t.name);
      if (rows) {
        entry.data = name(DATA_FOLDER, t.name, undefined, 'json');
        dataFiles.push({ path: entry.data, text: referenceText(rows) });
      }
    } else if (present(t.source)) {
      if (folder) {
        entry.file = name(folder, t.name);
        files.push({ path: entry.file, text: sourceText(t.source) });
      } else entry.source = t.source;
    }
    return entry;
  });
  const objects: ManifestObject[] = [...snapshot.objects].sort(byKindThenName).map((o) => {
    const entry: ManifestObject = {
      name: o.name,
      kind: o.kind,
      ...(o.parent ? { parent: o.parent } : {}),
      ...(o.detail ? { detail: o.detail } : {}),
    };
    const folder = KIND_FOLDERS[o.kind];
    if (present(o.source)) {
      if (folder) {
        entry.file = name(folder, o.name, o.detail);
        files.push({ path: entry.file, text: sourceText(o.source) });
      } else entry.source = o.source;
    }
    return entry;
  });
  const manifest: SchemaManifest = {
    format: FORMAT,
    version: VERSION,
    provider: snapshot.provider,
    schema: snapshot.schema,
    tables,
    objects,
  };
  return [
    { path: MANIFEST, text: `${JSON.stringify(manifest, null, 2)}\n` },
    ...files,
    ...dataFiles,
  ];
}

/* ── Lecture ──────────────────────────────────────────────────────────────── */

/** Erreur au format du moteur (`errors.schemaFolder`). */
const invalid = (subject: string) => ({ code: 'schemaFolder', subject });

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Instantané d'un dossier relu par le moteur : le manifeste, les définitions prises dans
 * les `.sql` (`files` : chemin relatif → texte). `folder` sert au message d'erreur.
 */
export function readSchemaFolder(
  manifestText: string,
  files: Record<string, string>,
  folder: string,
): SchemaSnapshot {
  let manifest: unknown;
  try {
    manifest = JSON.parse(manifestText);
  } catch {
    throw invalid(folder);
  }
  if (
    !isObject(manifest) ||
    manifest.format !== FORMAT ||
    typeof manifest.version !== 'number' ||
    manifest.version > VERSION ||
    typeof manifest.provider !== 'string' ||
    typeof manifest.schema !== 'string' ||
    !Array.isArray(manifest.tables) ||
    !Array.isArray(manifest.objects)
  )
    throw invalid(folder);
  const source = (entry: { file?: unknown; source?: unknown }) =>
    typeof entry.file === 'string' && entry.file in files
      ? files[entry.file]
      : typeof entry.source === 'string'
        ? entry.source
        : undefined;
  const named = (entry: unknown): entry is Record<string, unknown> =>
    isObject(entry) && typeof entry.name === 'string' && typeof entry.kind === 'string';
  const tables: SnapshotTable[] = manifest.tables.filter(named).map((t) => {
    const table: SnapshotTable = {
      name: t.name as string,
      kind: t.kind as ObjectKind,
      columns: Array.isArray(t.columns) ? (t.columns as ColumnInfo[]) : [],
    };
    if (typeof t.comment === 'string') table.comment = t.comment;
    if (isObject(t.design))
      table.design = {
        indexes: (t.design.indexes as IndexInfo[]) ?? [],
        foreignKeys: (t.design.foreignKeys as ForeignKeyInfo[]) ?? [],
        checks: (t.design.checks as CheckInfo[]) ?? [],
      };
    // Le script d'une table n'est pas sa définition : seules les vues en ont une.
    if (t.kind !== 'table') {
      const text = source(t);
      if (text !== undefined) table.source = text;
    }
    return table;
  });
  const objects: SnapshotObject[] = manifest.objects.filter(named).map((o) => {
    const object: SnapshotObject = { name: o.name as string, kind: o.kind as ObjectKind };
    if (typeof o.parent === 'string') object.parent = o.parent;
    if (typeof o.detail === 'string') object.detail = o.detail;
    const text = source(o);
    if (text !== undefined) object.source = text;
    return object;
  });
  return {
    provider: manifest.provider as Provider,
    schema: manifest.schema,
    tables,
    objects,
    elapsed: 0,
  };
}

/** Tables dont le manifeste a des données de référence (pour les cocher de nouveau). */
export function manifestDataTables(manifestText: string): string[] {
  try {
    const manifest = JSON.parse(manifestText) as Partial<SchemaManifest>;
    return (manifest.tables ?? []).filter((t) => typeof t.data === 'string').map((t) => t.name);
  } catch {
    return [];
  }
}

/**
 * Données de référence d'un dossier relu, par table ; un fichier cité mais absent est ignoré
 * (retiré à la main), un fichier illisible donne une erreur codée.
 */
export function folderData(
  manifestText: string,
  files: Record<string, string>,
): Record<string, ReferenceData> {
  let manifest: Partial<SchemaManifest>;
  try {
    manifest = JSON.parse(manifestText) as Partial<SchemaManifest>;
  } catch {
    return {};
  }
  const out: Record<string, ReferenceData> = {};
  for (const t of manifest.tables ?? [])
    if (typeof t.data === 'string' && t.data in files)
      out[t.name] = { ...readReference(files[t.data], t.data), table: t.name, path: t.data };
  return out;
}

/**
 * Instantané réduit à ce que la comparaison lit de l'autre côté : sans index ni clés
 * (`design`), sans vues de code ni définitions (`programmable`), comme une base lue ainsi.
 */
export function limitSnapshot(
  snapshot: SchemaSnapshot,
  options: { design: boolean; programmable: boolean },
): SchemaSnapshot {
  return {
    ...snapshot,
    tables: snapshot.tables.map((t) => {
      const out = { ...t };
      if (!options.design) delete out.design;
      if (!options.programmable) delete out.source;
      return out;
    }),
    objects: options.programmable ? snapshot.objects : [],
  };
}

/** Dernier élément d'un chemin (nom du dossier affiché). */
export const folderName = (path: string) =>
  path
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop() || path;
