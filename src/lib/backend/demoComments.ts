import type { Provider } from '../types';

/**
 * Commentaires simulés (moteur de démonstration : bases SQLite, qui n'en ont pas) : les
 * instructions COMMENT ON, sp_*extendedproperty de SQL Server et COMMENT de MySQL sont
 * interceptées, les commentaires gardés en mémoire par connexion (« table » ou
 * « table.colonne », en minuscules) et rendus par les lectures de colonnes et de tables.
 */
const store = new Map<string, Map<string, string>>();

const keyOf = (table: string, column?: string) =>
  (column ? `${table}.${column}` : table).toLowerCase();

/** Parties d'un nom qualifié, sans guillemets, crochets ni accents graves. */
function nameParts(text: string): string[] {
  return (text.match(/"(?:[^"]|"")*"|\[[^\]]*\]|`[^`]*`|[^.\s]+/g) ?? []).map((part) =>
    /^["[`]/.test(part) ? part.slice(1, -1).replace(/""/g, '"') : part,
  );
}

function set(connectionId: string, key: string, comment: string | null) {
  const map = store.get(connectionId) ?? new Map<string, string>();
  if (comment?.trim()) map.set(key, comment);
  else map.delete(key);
  store.set(connectionId, map);
}

/** Commentaire d'une table (`column` absent) ou d'une colonne. */
export function demoComment(connectionId: string, table: string, column?: string) {
  return store.get(connectionId)?.get(keyOf(table, column)) ?? null;
}

/** Commentaires de départ d'une base de démonstration. */
export function seedComments(connectionId: string, comments: Record<string, string>) {
  if (store.has(connectionId)) return;
  store.set(
    connectionId,
    new Map(Object.entries(comments).map(([key, value]) => [key.toLowerCase(), value])),
  );
}

const sqlText = (literal: string) => literal.replace(/^N?'|'$/g, '').replace(/''/g, "'");
const mysqlText = (literal: string) =>
  literal.replace(/''/g, "'").replace(/\\(.)/g, (_, c: string) => c);

const COMMENT_ON =
  /^\s*comment\s+on\s+(table|view|materialized\s+view|column)\s+(.+?)\s+is\s+(null|'(?:[^']|'')*')\s*;?\s*$/is;
const EXTENDED_PROPERTY =
  /^\s*exec(?:ute)?\s+(?:sys\.)?sp_(add|update|drop)extendedproperty\b(.*)$/is;
const MYSQL_TABLE = /^\s*alter\s+table\s+(\S+)\s+comment\s*=?\s*'((?:[^'\\]|''|\\.)*)'\s*;?\s*$/is;
const MYSQL_COLUMN = /\s+COMMENT\s+'((?:[^'\\]|''|\\.)*)'/i;

/**
 * Instruction de commentaire : enregistrée, rien à exécuter (`true`). MySQL : les
 * commentaires des définitions de colonnes (CREATE TABLE, ADD et MODIFY COLUMN) sont
 * enregistrés et retirés de l'instruction rendue (`sql`), que SQLite exécute ensuite ;
 * MODIFY COLUMN, que SQLite ne connaît pas, est alors sans autre effet.
 */
export function interceptComment(
  connectionId: string,
  provider: Provider,
  sql: string,
): { handled: true } | { handled: false; sql: string } {
  const on = COMMENT_ON.exec(sql);
  if (on) {
    const parts = nameParts(on[2]);
    const value = on[3].toLowerCase() === 'null' ? null : sqlText(on[3]);
    if (on[1].toLowerCase() === 'column') {
      const [column, table] = [parts.at(-1)!, parts.at(-2) ?? ''];
      set(connectionId, keyOf(table, column), value);
    } else set(connectionId, keyOf(parts.at(-1) ?? ''), value);
    return { handled: true };
  }
  const property = EXTENDED_PROPERTY.exec(sql);
  if (property) {
    const args = Object.fromEntries(
      [...property[2].matchAll(/@(\w+)\s*=\s*(N?'(?:[^']|'')*')/g)].map((m) => [
        m[1].toLowerCase(),
        sqlText(m[2]),
      ]),
    );
    const value = property[1].toLowerCase() === 'drop' ? null : (args.value ?? null);
    set(connectionId, keyOf(args.level1name ?? '', args.level2name), value);
    return { handled: true };
  }
  if (provider !== 'mysql' && provider !== 'mariadb') return { handled: false, sql };
  const table = MYSQL_TABLE.exec(sql);
  if (table) {
    set(connectionId, keyOf(nameParts(table[1]).at(-1) ?? ''), mysqlText(table[2]));
    return { handled: true };
  }
  const create = /^\s*create\s+table\s+(\S+)/i.exec(sql);
  const alter = /^\s*alter\s+table\s+(\S+)\s+(add|modify)\s+column\s+(\S+)/i.exec(sql);
  if (create) {
    const name = nameParts(create[1]).at(-1) ?? '';
    const lines = sql.split('\n').map((line) => {
      const comment = MYSQL_COLUMN.exec(line);
      if (!comment) return line;
      const column = nameParts(line.trim().split(/\s+/)[0]).at(-1) ?? '';
      set(connectionId, keyOf(name, column), mysqlText(comment[1]));
      return line.replace(MYSQL_COLUMN, '');
    });
    // Commentaire de la table, après la parenthèse fermante.
    const last = lines.at(-1) ?? '';
    const tail = /\)\s*COMMENT\s*=\s*'((?:[^'\\]|''|\\.)*)'\s*;?\s*$/i.exec(last);
    if (tail) {
      set(connectionId, keyOf(name), mysqlText(tail[1]));
      lines[lines.length - 1] = last.slice(0, tail.index + 1);
    }
    return { handled: false, sql: lines.join('\n') };
  }
  if (alter) {
    const table = nameParts(alter[1]).at(-1) ?? '';
    const column = nameParts(alter[3]).at(-1) ?? '';
    const comment = MYSQL_COLUMN.exec(sql);
    // MODIFY redonne toute la définition : sans COMMENT, la colonne n'en a plus.
    if (comment || alter[2].toLowerCase() === 'modify')
      set(connectionId, keyOf(table, column), comment ? mysqlText(comment[1]) : null);
    if (alter[2].toLowerCase() === 'modify') return { handled: true };
    return { handled: false, sql: sql.replace(MYSQL_COLUMN, '') };
  }
  return { handled: false, sql };
}
