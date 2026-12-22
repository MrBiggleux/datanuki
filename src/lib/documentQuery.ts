// Lecture différée des documents : une requête simple sur une table (images, PDF… dans une
// colonne BLOB, bytea, varbinary) est découpée ici pour que le moteur (`documents.rs`) ne lise
// d'abord que la taille et le début de chaque document, le reste à l'ouverture. Seule la liste
// des colonnes sera réécrite : tout le reste (WHERE, ORDER BY, limites) est repris tel quel.
// `null` au moindre doute : la requête est alors exécutée telle qu'elle est écrite. Module sans
// état, testé (`documentQuery.test.ts`).
import { singleTable } from './gridEdit';
import { catalogName } from './sql/ident';
import type { DocumentItem, DocumentQuery, Provider } from './types';

/** Bases dont le moteur sait lire le début d'une valeur binaire. */
const SUPPORTED: readonly Provider[] = [
  'oracle',
  'sql-server',
  'postgres',
  'mysql',
  'mariadb',
  'sqlite',
];

interface Token {
  text: string;
  /** Position dans la requête. */
  at: number;
}

const TOKEN =
  /'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[(?:[^\]]|\]\])*\]|--[^\n]*|\/\*[\s\S]*?\*\/|[\p{L}_][\p{L}\p{N}_$#]*|[\p{N}.]*\p{N}[\p{N}.]*|\s+|[\s\S]/gu;

function tokens(sql: string): Token[] {
  const list: Token[] = [];
  for (const m of sql.matchAll(TOKEN)) if (m[0].trim()) list.push({ text: m[0], at: m.index });
  return list;
}

const isComment = (token: Token) => /^(--|\/\*)/.test(token.text);
const isName = (token: Token | undefined) => !!token && /^(["`[].|[\p{L}_])/u.test(token.text);
const word = (token: Token | undefined) => token?.text.toLowerCase() ?? '';

/** Ce qui peut suivre la table (et son alias) ; autre chose : requête laissée telle quelle. */
const CLAUSES = new Set(['', 'where', 'order', 'limit', 'offset', 'fetch', 'with', 'option']);
/** Verrous, tables créées, écritures particulières des chaînes : jamais réécrits. */
const REFUSED = new Set(['for', 'into']);

/** Élément de la liste : `*`, `t.*`, `colonne`, `t.colonne [AS] alias`, ou une expression. */
function itemOf(sql: string, list: Token[], provider: Provider): DocumentItem | null {
  if (list.length === 0) return null;
  const last = list[list.length - 1];
  const text = sql.slice(list[0].at, last.at + last.text.length);
  const qualified = isName(list[0]) && list[1]?.text === '.';
  const rest = qualified ? list.slice(2) : list;
  const qualifier = qualified ? `${list[0].text}.` : '';
  if (rest.length === 1 && rest[0].text === '*') return { text, qualifier, star: true };
  if (!isName(rest[0])) return { text, qualifier };
  const alias = word(rest[1]) === 'as' ? rest.slice(2) : rest.slice(1);
  if (alias.length > 1 || (alias.length === 1 && !isName(alias[0])) || word(rest.at(-1)) === 'as')
    return { text, qualifier };
  return {
    text,
    qualifier,
    column: catalogName(rest[0].text, provider),
    expression: `${qualifier}${rest[0].text}`,
    ...(alias[0] ? { alias: alias[0].text } : {}),
  };
}

/** Découpe une requête simple pour la lecture différée de ses documents ; sinon `null`. */
export function documentQuery(
  sql: string,
  provider: Provider | undefined,
  defaultSchema: string,
): DocumentQuery | null {
  if (!provider || !SUPPORTED.includes(provider)) return null;
  // Échappements par barre oblique et chaînes q'[…]' ou $$…$$ : non analysés ici.
  if (/\\|\bn?q'|\$\$/i.test(sql) || !singleTable(sql)) return null;
  const list = tokens(sql);
  if (list.at(-1)?.text === ';') list.pop();
  const end = list.at(-1);
  if (!end || word(list[0]) !== 'select') return null;
  if (list.some((token) => REFUSED.has(word(token)) || token.text === ';')) return null;
  let i = 1;
  // Indications de l'optimiseur (`/*+ … */`), TOP de SQL Server : gardés devant la liste.
  while (list[i] && isComment(list[i])) i++;
  if (word(list[i]) === 'all') i++;
  if (word(list[i]) === 'top') {
    i++;
    if (list[i]?.text === '(') {
      while (list[i] && list[i].text !== ')') i++;
      i++;
    } else i++;
    // PERCENT, WITH TIES : rares, laissés à la requête d'origine.
    if (['percent', 'with'].includes(word(list[i]))) return null;
  }
  const first = list[i];
  if (!first) return null;
  const items: DocumentItem[] = [];
  let current: Token[] = [];
  let depth = 0;
  const push = () => {
    const item = itemOf(sql, current, provider);
    if (item) items.push(item);
    current = [];
    return !!item;
  };
  for (; i < list.length; i++) {
    const token = list[i];
    if (isComment(token)) return null;
    if (depth === 0 && word(token) === 'from') break;
    if (token.text === '(') depth++;
    if (token.text === ')') depth--;
    if (depth === 0 && token.text === ',') {
      if (!push()) return null;
    } else current.push(token);
  }
  if (!list[i] || !push()) return null;
  const from = list[i];
  // Table, puis son alias.
  let j = i + 1;
  if (!isName(list[j])) return null;
  const parts = [list[j].text];
  while (list[j + 1]?.text === '.' && isName(list[j + 2])) {
    parts.push(list[j + 2].text);
    j += 2;
  }
  if (parts.length > 2) return null;
  let next = j + 1;
  if (word(list[next]) === 'as') next++;
  if (isName(list[next]) && !CLAUSES.has(word(list[next]))) next++;
  if (!CLAUSES.has(word(list[next]))) return null;
  // Tri : le moteur vérifie qu'il ne porte pas sur un document.
  const order = list.slice(next).find((token) => word(token) === 'order');
  const stop = end.at + end.text.length;
  return {
    schema: parts.length === 2 ? catalogName(parts[0], provider) : defaultSchema,
    table: catalogName(parts[parts.length - 1], provider),
    source: parts.join('.'),
    before: sql.slice(0, first.at),
    items,
    after: sql.slice(from.at, stop),
    ...(order ? { orderBy: sql.slice(order.at, stop) } : {}),
  };
}
