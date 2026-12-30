// « Modéliser avec l'IA » : changements d'un schéma proposés par le modèle, lus strictement.
// L'IA ne rend jamais de SQL à exécuter : une liste d'opérations sur des tables, des colonnes,
// des clés et des index (JSON), que `apply.ts` contrôle et que `script.ts` écrit dans la syntaxe
// de la base. Les seuls bouts de SQL admis (types, valeurs par défaut, conditions CHECK) passent
// par `safeFragment` : ni séparateur, ni commentaire, ni parenthèse qui déborde.

import type { ReferentialAction } from '../types';

export interface ModelColumn {
  name: string;
  type: string;
  nullable: boolean;
  /** Expression SQL, vide s'il n'y en a pas. */
  default: string;
  primaryKey: boolean;
  autoIncrement: boolean;
  comment: string;
}

export interface ModelForeignKey {
  name?: string;
  columns: string[];
  refTable: string;
  refColumns: string[];
  onDelete: ReferentialAction;
  onUpdate: ReferentialAction;
}

export interface ModelIndex {
  name?: string;
  columns: string[];
  unique: boolean;
}

export interface ModelCheck {
  name?: string;
  expression: string;
}

/** Une opération sur le schéma. */
export type ModelOperation =
  | {
      op: 'create-table';
      table: string;
      comment: string;
      columns: ModelColumn[];
      foreignKeys: ModelForeignKey[];
      indexes: ModelIndex[];
      checks: ModelCheck[];
    }
  | { op: 'drop-table'; table: string }
  | { op: 'rename-table'; table: string; to: string }
  | { op: 'set-table-comment'; table: string; comment: string }
  | { op: 'add-column'; table: string; column: ModelColumn }
  | { op: 'change-column'; table: string; column: string; changes: Partial<ModelColumn> }
  | { op: 'drop-column'; table: string; column: string }
  | { op: 'add-foreign-key'; table: string; foreignKey: ModelForeignKey }
  | { op: 'drop-foreign-key'; table: string; name: string }
  | { op: 'add-index'; table: string; index: ModelIndex }
  | { op: 'drop-index'; table: string; name: string }
  | { op: 'add-check'; table: string; check: ModelCheck }
  | { op: 'drop-check'; table: string; name: string };

/** Changement proposé : l'opération, pourquoi, et ce qu'en a fait l'utilisateur. */
export interface ModelChange {
  id: string;
  operation: ModelOperation;
  reason: string;
  /** Retenu pour le script. */
  on: boolean;
  /** Déjà appliqué à la base. */
  done?: boolean;
}

/** Une demande à l'IA et ses changements. */
export interface ModelRequest {
  id: string;
  text: string;
  /** Réponse de l'IA en une ou deux phrases. */
  note: string;
  changes: ModelChange[];
  /** Opérations illisibles, écartées. */
  ignored?: number;
}

/** Changements au plus par réponse : au-delà, la relecture n'en serait plus une. */
export const MAX_CHANGES = 200;

/** Efface des données : jamais coché d'avance. */
export const isDestructive = (operation: ModelOperation) =>
  operation.op === 'drop-table' || operation.op === 'drop-column';

/**
 * Bout de SQL sans danger pour l'instruction qui le reçoit : chaînes fermées, parenthèses
 * équilibrées, ni `;`, ni commentaire hors des chaînes. MySQL lit aussi `\` et `#` à sa façon :
 * refusés tous les deux.
 */
export function safeFragment(text: string): boolean {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "'" || c === '"' || c === '`') {
      const end = text.indexOf(c, i + 1);
      if (end < 0 || text.slice(i, end).includes('\\')) return false;
      i = end;
    } else if (c === '(') depth++;
    else if (c === ')') {
      if (--depth < 0) return false;
    } else if (c === ';' || c === '\\' || c === '#' || c === '\u0000') return false;
    else if ((c === '-' && text[i + 1] === '-') || (c === '/' && text[i + 1] === '*')) return false;
    // `$$ … $$` de PostgreSQL : une chaîne que cette lecture ne suivrait pas.
    else if (c === '$' && /^\$\w*\$/.test(text.slice(i))) return false;
  }
  return depth === 0;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const textOf = (value: unknown) =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Noms : un tableau, ou un seul nom. */
const names = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).map(textOf).filter(Boolean);

/** Nom d'un objet, sans guillemets ni schéma devant (`"public"."orders"` → `orders`). */
export function bareName(value: unknown): string {
  const text = textOf(value);
  const parts = text.match(/"(?:[^"]|"")*"|\[[^\]]*\]|`[^`]*`|[^.]+/g) ?? [];
  const last = parts[parts.length - 1] ?? '';
  const quoted = /^(?:"(.*)"|\[(.*)\]|`(.*)`)$/s.exec(last);
  return (quoted ? (quoted[1] ?? quoted[2] ?? quoted[3]).replace(/""/g, '"') : last).trim();
}

const ACTIONS: ReferentialAction[] = [
  'no-action',
  'restrict',
  'cascade',
  'set-null',
  'set-default',
];
const action = (value: unknown): ReferentialAction => {
  const text = textOf(value)
    .toLowerCase()
    .replace(/[\s_]+/g, '-');
  return ACTIONS.find((a) => a === text) ?? 'no-action';
};

const FLAGS = {
  primaryKey: /\s+primary\s+key\b/i,
  notNull: /\s+not\s+null\b/i,
  autoIncrement:
    /\s+(?:auto_?increment|identity(?:\s*\(\s*\d+\s*,\s*\d+\s*\))?|generated\s+(?:by\s+default|always)\s+as\s+identity)\b(?:\s*\([^)]*\))?/i,
};

const boolean = (value: unknown): boolean | undefined =>
  typeof value === 'boolean' ? value : undefined;

const defaultOf = (value: unknown): string =>
  typeof value === 'boolean' ? String(value) : value === null ? '' : textOf(value);

/**
 * Colonne d'une réponse ; seuls les champs donnés sont rendus. Ce que le modèle glisse dans le
 * type (`integer PRIMARY KEY`, `serial`) est remis à sa place.
 */
function columnPatch(raw: Json): Partial<ModelColumn> {
  const patch: Partial<ModelColumn> = {};
  if (raw.name !== undefined) patch.name = bareName(raw.name);
  if (raw.type !== undefined) {
    let type = textOf(raw.type).replace(/\s+/g, ' ');
    const take = (flag: RegExp) => {
      if (!flag.test(type)) return false;
      type = type.replace(flag, '').trim();
      return true;
    };
    if (take(FLAGS.primaryKey)) patch.primaryKey = true;
    if (take(FLAGS.notNull)) patch.nullable = false;
    if (take(FLAGS.autoIncrement)) patch.autoIncrement = true;
    patch.type = type;
  }
  const nullable = boolean(raw.nullable);
  if (nullable !== undefined) patch.nullable = nullable;
  if (raw.default !== undefined) patch.default = defaultOf(raw.default);
  const primaryKey = boolean(raw.primaryKey);
  if (primaryKey !== undefined) patch.primaryKey = primaryKey;
  const auto = boolean(raw.autoIncrement);
  if (auto !== undefined) patch.autoIncrement = auto;
  if (raw.comment !== undefined) patch.comment = textOf(raw.comment).replace(/\s+/g, ' ');
  if (patch.primaryKey) patch.nullable = false;
  return patch;
}

function columnOf(value: unknown): ModelColumn | null {
  if (!isObject(value)) return null;
  const patch = columnPatch(value);
  if (!patch.name || !patch.type) return null;
  return {
    name: patch.name,
    type: patch.type,
    nullable: patch.nullable ?? true,
    default: patch.default ?? '',
    primaryKey: patch.primaryKey ?? false,
    autoIncrement: patch.autoIncrement ?? false,
    comment: patch.comment ?? '',
  };
}

function foreignKeyOf(value: unknown): ModelForeignKey | null {
  if (!isObject(value)) return null;
  const key: ModelForeignKey = {
    columns: names(value.columns).map(bareName),
    refTable: bareName(value.refTable),
    refColumns: names(value.refColumns).map(bareName),
    onDelete: action(value.onDelete),
    onUpdate: action(value.onUpdate),
  };
  const name = bareName(value.name);
  if (name) key.name = name;
  return key.columns.length && key.refTable ? key : null;
}

function indexOf(value: unknown): ModelIndex | null {
  if (!isObject(value)) return null;
  const index: ModelIndex = {
    columns: names(value.columns),
    unique: boolean(value.unique) ?? false,
  };
  const name = bareName(value.name);
  if (name) index.name = name;
  return index.columns.length ? index : null;
}

function checkOf(value: unknown): ModelCheck | null {
  if (!isObject(value)) return null;
  const check: ModelCheck = { expression: textOf(value.expression) };
  const name = bareName(value.name);
  if (name) check.name = name;
  return check.expression ? check : null;
}

/** Éléments lus d'une liste ; `null` si l'un d'eux est illisible (jamais perdu en silence). */
function every<T>(value: unknown, read: (item: unknown) => T | null): T[] | null {
  const items = list(value).map(read);
  return items.includes(null) ? null : (items as T[]);
}

/** Opération lue, ou `null` si elle est incomplète ou inconnue. */
export function parseOperation(raw: unknown): ModelOperation | null {
  if (!isObject(raw)) return null;
  const table = bareName(raw.table);
  const op = textOf(raw.op);
  if (!table) return null;
  switch (op) {
    case 'create-table': {
      const columns = every(raw.columns, columnOf);
      const foreignKeys = every(raw.foreignKeys, foreignKeyOf);
      const indexes = every(raw.indexes, indexOf);
      const checks = every(raw.checks, checkOf);
      if (!columns?.length || !foreignKeys || !indexes || !checks) return null;
      // Clé primaire donnée à part (`"primaryKey": ["a", "b"]`).
      const keys = names(raw.primaryKey === true ? [] : raw.primaryKey).map((n) =>
        bareName(n).toLowerCase(),
      );
      return {
        op,
        table,
        comment: textOf(raw.comment).replace(/\s+/g, ' '),
        columns: columns.map((c) =>
          keys.includes(c.name.toLowerCase()) ? { ...c, primaryKey: true, nullable: false } : c,
        ),
        foreignKeys,
        indexes,
        checks,
      };
    }
    case 'drop-table':
      return { op, table };
    case 'rename-table': {
      const to = bareName(raw.to);
      return to ? { op, table, to } : null;
    }
    case 'set-table-comment':
      return { op, table, comment: textOf(raw.comment).replace(/\s+/g, ' ') };
    case 'add-column': {
      const column = columnOf(raw.column);
      return column && { op, table, column };
    }
    case 'change-column': {
      const column = bareName(raw.column);
      const changes = isObject(raw.changes) ? columnPatch(raw.changes) : {};
      if (changes.name === '' || changes.type === '') return null;
      return column && Object.keys(changes).length ? { op, table, column, changes } : null;
    }
    case 'drop-column': {
      const column = bareName(raw.column);
      return column ? { op, table, column } : null;
    }
    case 'add-foreign-key': {
      const foreignKey = foreignKeyOf(raw.foreignKey);
      return foreignKey && { op, table, foreignKey };
    }
    case 'add-index': {
      const index = indexOf(raw.index);
      return index && { op, table, index };
    }
    case 'add-check': {
      const check = checkOf(raw.check);
      return check && { op, table, check };
    }
    case 'drop-foreign-key':
    case 'drop-index':
    case 'drop-check': {
      const name = bareName(raw.name);
      return name ? { op, table, name } : null;
    }
    default:
      return null;
  }
}

/**
 * Réponse du modèle (`{"changes": […], "note": "…"}`) ; `null` si elle n'est pas lisible. Les
 * suppressions de tables et de colonnes arrivent décochées.
 */
export function parseModel(
  text: string,
  newId: () => string,
): { note: string; changes: ModelChange[]; ignored: number } | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let json: unknown;
  try {
    json = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!isObject(json) || !Array.isArray(json.changes)) return null;
  const changes: ModelChange[] = [];
  let ignored = 0;
  for (const raw of json.changes) {
    const operation = changes.length < MAX_CHANGES ? parseOperation(raw) : null;
    if (!operation) {
      ignored++;
      continue;
    }
    changes.push({
      id: newId(),
      operation,
      reason: textOf((raw as Json).reason),
      on: !isDestructive(operation),
    });
  }
  return { note: textOf(json.note), changes, ignored };
}
