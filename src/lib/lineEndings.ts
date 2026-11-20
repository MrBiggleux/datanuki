// Fins de ligne et positions dans l'éditeur. CodeMirror range le texte avec des `\n` seuls (un
// `\r\n` ou un `\r` y devient un caractère) : une position calculée sur le texte brut d'un script
// Windows (source rendue par SQL Server, fichier .sql) dépasse son document, et
// `EditorState.create` refuse alors la sélection (« Selection points outside of document »),
// ce qui faisait tomber toute l'interface. Module testé (`lineEndings.test.ts`).

/** Texte avec des `\n` seuls, comme le document de CodeMirror. */
export const normalizeLineEndings = (text: string) =>
  text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text;

/**
 * Sélection (ancre, tête) ramenée dans un document de `length` caractères ; à la fin du
 * document sans sélection. Une sélection enregistrée peut venir d'un texte plus long (fichier
 * modifié ailleurs, source relue, fins de ligne Windows).
 */
export function clampSelection(
  selection: readonly [number, number] | undefined,
  length: number,
): { anchor: number; head: number } {
  const clamp = (n: number) =>
    Number.isFinite(n) ? Math.min(Math.max(0, Math.trunc(n)), length) : length;
  const [anchor, head] = selection ?? [length, length];
  return { anchor: clamp(anchor), head: clamp(head) };
}
