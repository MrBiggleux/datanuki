// Noms d'objets reconnus dans le texte d'une feuille (réglage « Noms des objets ») : chacun
// prend la couleur, et au choix l'icône, de son type dans l'arborescence. Seules les lignes
// visibles sont lues, et tout vient de ce que l'arborescence a déjà chargé : aucune requête par
// frappe. Au moindre doute (colonne, alias, paramètre nommé), le nom reste comme il est.
// Module sans état, testé (objectNames.test.ts) ; éditeur : `workspace/objectMarks.ts`.

import type { ObjectKind } from '../types';
import { unquote, type NamePart } from './definition';
import type { Dialect } from './dialect';

/** Ce que l'éditeur sait des objets de la base (`hooks/useObjectNames.ts`). */
export interface ObjectNames {
  /**
   * Nature d'un objet du schéma (`null` : celui de la feuille) ; `null` : inconnu ;
   * `undefined` : schéma pas encore lu.
   */
  object: (schema: string | null, name: NamePart) => ObjectKind | null | undefined;
  /** Nom exact d'un schéma de la base (`base.schema` d'une base rattachée : deux parties). */
  schema: (parts: NamePart[]) => string | null;
  /** Une table du schéma de la feuille a-t-elle une colonne de ce nom ? */
  column: (name: NamePart) => boolean;
}

export interface NameMark {
  from: number;
  to: number;
  kind: ObjectKind;
}

/** Ce que l'analyseur de l'éditeur voit à un endroit. */
export type TokenAt = 'text' | 'keyword' | 'name';

const BARE = String.raw`[\p{L}_][\p{L}\p{N}_$#]*`;
// Chaînes et commentaires d'abord : un guillemet qu'ils contiennent n'ouvre pas un nom.
const IGNORED = String.raw`'(?:[^']|'')*'|--.*|/\*.*?(?:\*/|$)`;

/** Délimiteurs de noms : `"` est une chaîne pour MySQL, `[ ]` un indice hors SQL Server et SQLite. */
function delimited(dialect: Dialect): string {
  const forms = ['`[^`]+`'];
  if (dialect !== 'mysql') forms.push('"(?:[^"]|"")+"');
  if (dialect === 'tsql' || dialect === 'sqlite') forms.push(String.raw`\[(?:[^\]]|\]\])+\]`);
  return forms.join('|');
}

const patterns = new Map<Dialect, { token: RegExp; part: RegExp }>();

function patternsOf(dialect: Dialect) {
  let found = patterns.get(dialect);
  if (!found) {
    const part = `(?:${delimited(dialect)}|${BARE})`;
    found = {
      // Texte ignoré, nom avec ses qualificatifs, nombre, puis tout autre signe.
      token: new RegExp(
        String.raw`${IGNORED}${dialect === 'mysql' ? '|"[^"]*"' : ''}|(?<name>${part}(?:\s*\.\s*${part})*)|\d[\p{L}\p{N}_.]*|::|\S`,
        'gu',
      ),
      part: new RegExp(part, 'gu'),
    };
    patterns.set(dialect, found);
  }
  return found;
}

/** Mots suivis d'un nom de table ou de vue : là, un nom qui est aussi une colonne est l'objet. */
const BEFORE_TABLE = /^(?:from|join|into|update|table|view|references|truncate|desc|describe)$/i;
/** Signes devant un paramètre, une variable, une table temporaire, un lien de base ou un champ. */
const NOT_A_NAME = /^[:&@#$%.]$/;

/** Noms donnés dans le texte lui-même, en minuscules : ils passent devant ceux de la base. */
export interface LocalNames {
  /** Alias, curseurs, variables, paramètres : l'objet reste reconnu là où une table est attendue. */
  names: ReadonlySet<string>;
  /** Requêtes nommées (`WITH x AS (…)`) : jamais l'objet du même nom. */
  queries: ReadonlySet<string>;
}

export const NO_LOCALS: LocalNames = { names: new Set(), queries: new Set() };

const WORD = String.raw`(?<![\p{L}\p{N}_$#.:@&"])[\p{L}_][\p{L}\p{N}_$#]*(?![\p{L}\p{N}_$#])`;
const PATH = String.raw`(?:[\p{L}\p{N}_$#."\[\]` + '`]+)';
const DECLARED = [
  // Boucle et curseur : FOR emp IN (…), CURSOR emp IS.
  String.raw`\b(?:for|cursor)\s+(${WORD})`,
  // Variable, paramètre ou colonne : son mode ou son type la suit.
  String.raw`(${WORD})\s+(?:in|out|constant|exception|number|n?varchar2?|n?char|date|timestamp|int|integer|bigint|smallint|numeric|decimal|pls_integer|binary_integer|boolean|bit|text|[cb]lob|sys_refcursor|xmltype|uuid|money)\b`,
  String.raw`(${WORD})\s+${PATH}%(?:row)?type\b`,
  // Alias d'une table : FROM employees emp, UPDATE employees emp, « , departments dep ».
  String.raw`\b(?:from|join|using|update|into)\s+${PATH}\s+(?:as\s+)?(${WORD})`,
  String.raw`,\s*${PATH}\s+(${WORD})\s*(?=[,;)]|where\b|$)`,
].map((source) => new RegExp(source, 'giu'));
const NAMED_QUERY = new RegExp(
  String.raw`(?:\bwith\s+(?:recursive\s+)?|\)\s*,\s*)(${WORD})\s*(?:\([^()]*\)\s*)?as\s+(?:(?:not\s+)?materialized\s+)?\(`,
  'giu',
);

/**
 * Noms donnés dans tout le texte, sans chercher leur portée exacte : un alias `emp` quelque part
 * et `emp.salary` n'est plus pris pour l'objet EMP. Un mot-clé ramassé au passage ne gêne pas.
 */
export function localNames(text: string): LocalNames {
  const collect = (patterns: RegExp[]) => {
    const found = new Set<string>();
    for (const pattern of patterns)
      for (const match of text.matchAll(pattern)) found.add(match[1].toLowerCase());
    return found;
  };
  return { names: collect(DECLARED), queries: collect([NAMED_QUERY]) };
}

function partsOf(text: string, from: number, part: RegExp): NamePart[] {
  return [...text.matchAll(part)].map((m) => ({
    ...unquote(m[0]),
    from: from + m.index,
    to: from + m.index + m[0].length,
  }));
}

/**
 * Noms d'objets d'une portion de texte (des lignes entières) qui commence à `offset`.
 * `tokenAt` écarte les commentaires et les chaînes sur plusieurs lignes ; `unread` reçoit les
 * schémas cités dont les objets ne sont pas encore lus ; `locals` : noms donnés dans le texte.
 */
export function findObjectNames(
  text: string,
  offset: number,
  dialect: Dialect,
  names: ObjectNames,
  tokenAt: (pos: number) => TokenAt = () => 'name',
  unread?: Set<string>,
  locals: LocalNames = NO_LOCALS,
): NameMark[] {
  const { token, part } = patternsOf(dialect);
  const marks: NameMark[] = [];
  let before = '';
  let lineStart = offset;
  for (const line of text.split('\n')) {
    for (const match of line.matchAll(token)) {
      const written = match.groups?.name;
      const previous = before;
      before = match[0];
      if (!written || NOT_A_NAME.test(previous)) continue;
      const parts = partsOf(written, lineStart + match.index, part);
      const found = resolve(parts, names, unread);
      if (!found) continue;
      const [name, kind] = found;
      const at = tokenAt(name.from);
      if (at === 'text') continue;
      const table = parts.length === 1 && BEFORE_TABLE.test(previous);
      if (name === parts[0] && !name.quoted) {
        const written = name.text.toLowerCase();
        if (locals.queries.has(written) || (!table && locals.names.has(written))) continue;
      }
      if (parts.length === 1) {
        // Mot-clé ou type du langage (`date`, `name`…), colonne d'une table : l'objet
        // seulement là où un nom de table est attendu.
        if (!table && ((at === 'keyword' && !name.quoted) || names.column(name))) continue;
        // Alias (`AS orders`, `count(*) orders`) ; `CAST(x AS mon_type)` reste un type.
        if (kind !== 'type' && (previous === ')' || /^as$/i.test(previous))) continue;
        // Paramètre nommé : `calcul(orders => 1)`.
        if (/^\s*=>/.test(line.slice(match.index + written.length))) continue;
      }
      marks.push({ from: name.from, to: name.to, kind });
    }
    lineStart += line.length + 1;
  }
  return marks;
}

/** Partie d'un nom qui désigne un objet : `schéma.objet`, `base.schéma.objet`, `objet.membre`. */
function resolve(
  parts: NamePart[],
  names: ObjectNames,
  unread?: Set<string>,
): [NamePart, ObjectKind] | null {
  const within = (schema: string | null, name: NamePart): [NamePart, ObjectKind] | null => {
    if (!schema) return null;
    const kind = names.object(schema, name);
    if (kind === undefined) unread?.add(schema);
    return kind ? [name, kind] : null;
  };
  const [a, b, c] = parts;
  const kind = names.object(null, a);
  return (
    (c && within(names.schema([a, b]), c)) ||
    (b && within(names.schema([a]), b)) ||
    (c && within(names.schema([b]), c)) ||
    (kind ? [a, kind] : null)
  );
}
