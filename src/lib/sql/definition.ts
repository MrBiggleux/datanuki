// « Aller à la définition » (Ctrl+clic dans l'éditeur) : nom d'objet sous le pointeur, avec
// ses qualificatifs (`schéma.objet`, `[dbo].[Clients]`, `"Ventes"."Clients"`), et objets
// qu'il peut désigner. Module sans état, testé (definition.test.ts).

/** Partie d'un nom : entre guillemets, crochets ou accents graves, ou identifiant nu. */
const PART =
  String.raw`"(?:[^"]|"")+"|\[(?:[^\]]|\]\])+\]|` +
  '`[^`]+`' +
  String.raw`|[\p{L}_][\p{L}\p{N}_$#@]*`;
const CHAIN = new RegExp(String.raw`(?:${PART})(?:\s*\.\s*(?:${PART}))*`, 'gu');
const PART_ONLY = new RegExp(PART, 'gu');

/** Partie d'un nom, débarrassée de ses délimiteurs. */
export interface NamePart {
  text: string;
  /** Entre délimiteurs : la casse compte. */
  quoted: boolean;
  from: number;
  to: number;
}

/** Nom (éventuellement qualifié) sous une position du texte. */
export interface ObjectRef {
  parts: NamePart[];
  /** Partie sous le pointeur. */
  index: number;
  /** Étendue du nom entier (soulignée au survol). */
  from: number;
  to: number;
}

/** Objet cherché : schéma (nul : celui de la feuille) et nom. */
export interface Candidate {
  schema: NamePart | null;
  name: NamePart;
}

export function unquote(raw: string): { text: string; quoted: boolean } {
  if (raw.startsWith('"')) return { text: raw.slice(1, -1).replace(/""/g, '"'), quoted: true };
  if (raw.startsWith('[')) return { text: raw.slice(1, -1).replace(/\]\]/g, ']'), quoted: true };
  if (raw.startsWith('`')) return { text: raw.slice(1, -1), quoted: true };
  return { text: raw, quoted: false };
}

/** Nom sous la position `pos` (dans le texte ou juste à sa fin), sinon `null`. */
export function objectRefAt(text: string, pos: number): ObjectRef | null {
  // Ligne seulement : un nom ne passe pas à la ligne (et le texte peut être long).
  const start = text.lastIndexOf('\n', pos - 1) + 1;
  const end = text.indexOf('\n', pos);
  const line = text.slice(start, end < 0 ? undefined : end);
  for (const chain of line.matchAll(CHAIN)) {
    const from = start + chain.index;
    const to = from + chain[0].length;
    if (pos < from || pos > to) continue;
    const parts: NamePart[] = [];
    for (const part of chain[0].matchAll(PART_ONLY)) {
      const partFrom = from + part.index;
      parts.push({ ...unquote(part[0]), from: partFrom, to: partFrom + part[0].length });
    }
    const index = Math.max(
      0,
      parts.findIndex((p) => pos >= p.from && pos <= p.to),
    );
    return { parts, index, from, to };
  }
  return null;
}

/**
 * Objets que le nom peut désigner, du plus probable au moins probable :
 * - `objet` : l'objet, dans le schéma de la feuille ;
 * - `schéma.objet` : l'objet du schéma (sinon, pour `alias.colonne`, la partie survolée) ;
 * - `base.schéma.objet` (SQL Server) ou `schéma.table.colonne` : les deux lectures.
 */
export function definitionCandidates(ref: ObjectRef): Candidate[] {
  const { parts, index } = ref;
  const out: Candidate[] = [];
  const add = (schema: NamePart | null, name: NamePart | undefined) => {
    if (name && !out.some((c) => c.schema === schema && c.name === name))
      out.push({ schema, name });
  };
  const n = parts.length;
  if (n === 1) add(null, parts[0]);
  else if (n === 2) add(parts[0], parts[1]);
  else {
    add(parts[n - 2], parts[n - 1]);
    add(parts[n - 3], parts[n - 2]);
  }
  // Partie survolée seule (alias d'une table, nom écrit sans son schéma).
  add(null, parts[index]);
  return out;
}

/** Le nom écrit désigne-t-il ce nom d'objet ? Casse ignorée hors délimiteurs. */
export function sameName(written: NamePart, actual: string) {
  return written.quoted
    ? written.text === actual
    : written.text.toLowerCase() === actual.toLowerCase();
}
