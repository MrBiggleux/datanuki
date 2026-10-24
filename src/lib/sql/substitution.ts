// Variables de substitution de SQL*Plus (scripts Oracle) : `&nom` remplacé par sa valeur
// avant l'exécution, demandée à l'utilisateur si elle n'est pas définie (DEFINE, ACCEPT,
// `&&nom`, arguments &1, &2… d'un script appelé). Comme SQL*Plus, la substitution vaut aussi
// dans les chaînes (d'où SET DEFINE OFF) ; contrairement à lui, pas dans les commentaires.

/** Variables d'une session : caractère de substitution (`null` : SET DEFINE OFF) et valeurs. */
export interface Substitutions {
  prefix: string | null;
  /** Par nom en majuscules (les noms de SQL*Plus ne tiennent pas compte de la casse). */
  values: Map<string, string>;
}

export const newSubstitutions = (): Substitutions => ({ prefix: '&', values: new Map() });

/** Référence `&nom` (ou `&&nom`) dans une instruction, du préfixe au `.` final compris. */
export interface Reference {
  from: number;
  to: number;
  name: string;
  /** `&&nom` : la valeur demandée reste définie pour la suite. */
  keep: boolean;
}

const NAME = /[\p{L}\p{N}_$#]/u;

/** Références de `text`, hors commentaires (`--`, `/* … *\/`). */
export function references(text: string, prefix: string): Reference[] {
  const found: Reference[] = [];
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === "'" || c === '"') {
      quote = c;
    } else if (c === '-' && text[i + 1] === '-') {
      const end = text.indexOf('\n', i);
      i = end < 0 ? text.length : end;
      continue;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 1;
      continue;
    }
    if (c !== prefix) continue;
    const keep = text[i + 1] === prefix;
    let end = i + (keep ? 2 : 1);
    const start = end;
    while (end < text.length && NAME.test(text[end])) end++;
    // `&` seul (« Tom & Jerry ») : laissé tel quel.
    if (end === start) continue;
    const name = text.slice(start, end);
    // Un `.` termine le nom et disparaît (`&schema..table` → `HR.table`).
    if (text[end] === '.') end++;
    found.push({ from: i, to: end, name, keep });
    i = end - 1;
  }
  return found;
}

/** Remplace les références par leurs valeurs (`value` : valeur d'un nom en majuscules). */
export function replaceReferences(
  text: string,
  refs: Reference[],
  value: (name: string) => string,
): string {
  let out = '';
  let last = 0;
  for (const ref of refs) {
    out += text.slice(last, ref.from) + value(ref.name.toUpperCase());
    last = ref.to;
  }
  return out + text.slice(last);
}

/**
 * Substitue les variables d'une instruction. Une variable non définie est demandée (`ask`,
 * une fois par instruction ; gardée pour la suite avec `&&`). `null` si l'utilisateur
 * renonce.
 */
export async function substitute(
  text: string,
  state: Substitutions,
  ask: (name: string) => Promise<string | null>,
): Promise<string | null> {
  if (!state.prefix) return text;
  const refs = references(text, state.prefix);
  if (refs.length === 0) return text;
  const asked = new Map<string, string>();
  for (const ref of refs) {
    const key = ref.name.toUpperCase();
    if (state.values.has(key)) continue;
    if (asked.has(key)) {
      if (ref.keep) state.values.set(key, asked.get(key)!);
      continue;
    }
    const value = await ask(ref.name);
    if (value === null) return null;
    if (ref.keep) state.values.set(key, value);
    else asked.set(key, value);
  }
  return replaceReferences(text, refs, (key) => state.values.get(key) ?? asked.get(key) ?? '');
}
