// Libellés des codes d'une colonne (« énumérations » stockées en nombres ou en codes courts :
// statut 0, 1, 2…), relevés là où les bases les décrivent : le commentaire de la colonne
// (`0 = Brouillon, 1 = Validé`) ou sa contrainte CHECK (`statut IN (0 /* Brouillon */, …)`).
// La grille les montre à côté de la valeur, comme elle mène à l'enregistrement d'une clé
// étrangère. Module sans état, testé (`enumLabels.test.ts`).

import type { CheckInfo, ColumnInfo, ColumnMeta } from './types';

/** Code → libellé d'une colonne. */
export type EnumLabels = Record<string, string>;

/** Code : un entier (signé), ou un code court de lettres et de chiffres (`A`, `EN_COURS`). */
const NUMBER_KEY = String.raw`-?\d{1,9}`;
const WORD_KEY = String.raw`[\p{L}][\p{L}\p{N}_]{0,11}`;
/** Séparateurs entre un code et son libellé. */
const ARROW = String.raw`\s*(?:=>|->|→|=|:|\s-\s|–|—)\s*`;
/** Paires `code = libellé`, le libellé s'arrêtant au prochain séparateur de liste. */
const pairs = (key: string) =>
  new RegExp(
    String.raw`(?:^|[\s,;/|(\[{])(['"]?)(${key})\1${ARROW}([^,;/|\n()\[\]{}=]+?)(?=\s*(?:[,;/|\n)\]}]|$))`,
    'gu',
  );
const NUMBER_PAIR = pairs(NUMBER_KEY);
const WORD_PAIR = pairs(WORD_KEY);
/**
 * Paires écrites dans l'autre sens, `libellé:code` (« Brouillon:0, Validé:1 », « ACTIF:A ») :
 * le libellé commence après un séparateur de liste (ou un « : » d'introduction). Pas de « = »
 * dans ce sens : « Seuil = 10, plafond = 20 » décrit des valeurs, pas une énumération.
 */
const reversed = (key: string) =>
  new RegExp(
    String.raw`(?:^|[,;/|\n(\[{:])\s*([^,;/|\n()\[\]{}=:<>]+?)\s*(?:=>|->|→|:)\s*(['"]?)(${key})\2(?=\s*(?:[,;/|\n)\]}]|$))`,
    'gu',
  );
const NUMBER_REVERSED = reversed(NUMBER_KEY);
const WORD_REVERSED = reversed(WORD_KEY);
/** Libellés gardés au plus (au-delà, ce n'est plus une énumération). */
const MAX_LABELS = 60;
const MAX_LABEL = 60;

const clean = (label: string) => {
  const text = label
    .replace(/\s+/g, ' ')
    .replace(/[.\s]+$/, '')
    .trim();
  return text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 1)}…` : text;
};

/**
 * Correspondances `code = libellé` d'un texte libre (commentaire de colonne) : au moins deux,
 * pour ne pas prendre « Format : JJ/MM » pour une énumération ; codes tous numériques, ou
 * tous des codes courts.
 */
export function commentLabels(comment: string | null | undefined): EnumLabels {
  if (!comment?.trim()) return {};
  const keep = (found: [string, string][]) =>
    found.length >= 2 && found.length <= MAX_LABELS ? found : null;
  const collect = (pattern: RegExp, code: number, text: number) => {
    const found: [string, string][] = [];
    for (const m of comment.matchAll(pattern)) {
      const label = clean(m[text]);
      if (label && !/^-?[\d.,]+$/.test(label)) found.push([m[code], label]);
    }
    return keep(found);
  };
  // Codes numériques d'abord : « Statut : 0 = Brouillon » n'est pas la paire « Statut » ;
  // `code = libellé`, puis `libellé:code` (« Brouillon:0, Validé:1 »).
  const numbers = collect(NUMBER_PAIR, 2, 3) ?? collect(NUMBER_REVERSED, 3, 1);
  if (numbers) return Object.fromEntries(numbers);
  // Codes courts : les deux sens se lisent pareil (« A = Actif » / « Actif:A ») ; le code est
  // le côté le plus court.
  const forward = collect(WORD_PAIR, 2, 3);
  const backward = collect(WORD_REVERSED, 3, 1);
  const spread = (found: [string, string][] | null) =>
    found
      ? found.reduce((sum, [code, label]) => sum + label.length - code.length, 0) / found.length
      : -Infinity;
  const best = spread(backward) > spread(forward) ? backward : forward;
  return best ? Object.fromEntries(best) : {};
}

/** Commentaires (`-- …`, `/* … *\/`) d'une expression SQL, et l'expression sans eux. */
function splitComments(expression: string): { comments: string[]; code: string } {
  const comments: string[] = [];
  const code = expression.replace(/\/\*([\s\S]*?)\*\/|--([^\n]*)/g, (_, block, line) => {
    comments.push(((block ?? line) as string).trim());
    return ' ';
  });
  return { comments, code };
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Libellés d'une colonne tirés de ses contraintes CHECK : une valeur suivie d'un commentaire
 * (`IN (0 /* Brouillon *\/, 1 -- Validé`), ou une correspondance écrite dans un commentaire de
 * la contrainte. Seules les contraintes qui citent la colonne (et elle seule) comptent.
 */
export function checkLabels(checks: CheckInfo[], column: string): EnumLabels {
  const name = new RegExp(
    String.raw`(^|[^\p{L}\p{N}_$#"])"?${escapeRegExp(column)}"?(?![\p{L}\p{N}_$#])`,
    'iu',
  );
  const out: EnumLabels = {};
  for (const check of checks) {
    const { comments, code } = splitComments(check.expression);
    if (!name.test(code)) continue;
    // Une autre colonne citée (comparaison entre colonnes) : la contrainte n'est pas une liste.
    const words = code
      .replace(/'(?:[^']|'')*'/g, ' ')
      .match(/[\p{L}_][\p{L}\p{N}_$#]*/gu)
      ?.filter((w) => !/^(in|or|and|not|null|is|between)$/i.test(w));
    if (words?.some((w) => w.toLowerCase() !== column.toLowerCase())) continue;
    // Valeur suivie de son commentaire, dans le texte d'origine.
    for (const m of check.expression.matchAll(
      /('(?:[^']|'')*'|-?\d+)\s*(?:\/\*\s*([^*]+?)\s*\*\/|--\s*([^\n]+))/g,
    )) {
      const key = m[1].startsWith("'") ? m[1].slice(1, -1).replace(/''/g, "'") : m[1];
      const label = clean(m[2] ?? m[3] ?? '');
      if (label) out[key] = label;
    }
    if (!Object.keys(out).length) Object.assign(out, commentLabels(comments.join('\n')));
  }
  return Object.keys(out).length >= 2 ? out : {};
}

/** Colonne d'une table de la requête, avec ses contraintes CHECK. */
export interface EnumSource {
  columns: Pick<ColumnInfo, 'name' | 'comment'>[];
  checks: CheckInfo[];
}

/**
 * Libellés des colonnes d'un résultat : chaque colonne (nom unique dans le résultat) prend ceux
 * de la première table de la requête qui a une colonne de ce nom, d'après son commentaire,
 * sinon ses contraintes CHECK. Les colonnes binaires, dates et booléens n'en ont pas.
 */
export function resultEnums(
  columns: Pick<ColumnMeta, 'name' | 'kind'>[],
  sources: EnumSource[],
): Record<number, EnumLabels> {
  const counts = new Map<string, number>();
  for (const c of columns)
    counts.set(c.name.toLowerCase(), (counts.get(c.name.toLowerCase()) ?? 0) + 1);
  const out: Record<number, EnumLabels> = {};
  columns.forEach((c, index) => {
    if (c.kind !== 'number' && c.kind !== 'text' && c.kind !== 'other') return;
    if (counts.get(c.name.toLowerCase()) !== 1) return;
    for (const source of sources) {
      const column = source.columns.find((x) => x.name.toLowerCase() === c.name.toLowerCase());
      if (!column) continue;
      const labels = commentLabels(column.comment);
      const found = Object.keys(labels).length ? labels : checkLabels(source.checks, column.name);
      if (Object.keys(found).length) out[index] = found;
      break;
    }
  });
  return out;
}

/** Libellé d'une valeur de la colonne (`2`, `2.0` et `'2'` désignent le même code). */
export function enumLabel(labels: EnumLabels | undefined, value: unknown): string | undefined {
  if (!labels || value === null || value === undefined || typeof value === 'boolean')
    return undefined;
  const text = String(value).trim();
  return labels[text] ?? (/^-?\d+\.0+$/.test(text) ? labels[text.replace(/\.0+$/, '')] : undefined);
}

/** Infobulle d'une colonne : toutes ses correspondances, une par ligne. */
export const enumSummary = (labels: EnumLabels) =>
  Object.entries(labels)
    .map(([k, v]) => `${k} = ${v}`)
    .join('\n');
