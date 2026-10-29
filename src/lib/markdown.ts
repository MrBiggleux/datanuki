/**
 * Markdown simple des réponses de l'IA : paragraphes, titres, listes et blocs de code ; dans le
 * texte, `code` et **gras**. Pas de HTML : l'interface dessine les blocs elle-même (sans
 * `dangerouslySetInnerHTML`, la réponse n'est jamais interprétée comme du HTML).
 */

export type Inline = { kind: 'text' | 'code' | 'bold'; text: string };

export type Block =
  | { kind: 'paragraph'; text: string }
  | { kind: 'heading'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'code'; lang: string; code: string; open: boolean };

/** Morceaux d'une ligne : `code`, **gras** et texte. */
export function parseInline(text: string): Inline[] {
  const parts: Inline[] = [];
  const re = /`([^`]+)`|\*\*([^*]+)\*\*/g;
  let at = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > at) parts.push({ kind: 'text', text: text.slice(at, m.index) });
    parts.push(m[1] !== undefined ? { kind: 'code', text: m[1] } : { kind: 'bold', text: m[2] });
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push({ kind: 'text', text: text.slice(at) });
  return parts;
}

/**
 * Blocs d'une réponse. Un bloc de code pas encore fermé (réponse en cours d'arrivée) est
 * rendu tel quel, marqué `open`.
 */
export function parseBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^\s*```\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      const code: string[] = [];
      let open = true;
      for (i++; i < lines.length; i++) {
        if (/^\s*```\s*$/.test(lines[i])) {
          open = false;
          break;
        }
        code.push(lines[i]);
      }
      blocks.push({ kind: 'code', lang: fence[1].toLowerCase(), code: code.join('\n'), open });
      continue;
    }
    if (!line.trim()) continue;
    const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({ kind: 'heading', text: heading[1].trim() });
      continue;
    }
    const item = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/.exec(line);
    const last = blocks.at(-1);
    if (item) {
      const ordered = item[2] !== undefined;
      if (last?.kind === 'list' && last.ordered === ordered) last.items.push(item[3]);
      else blocks.push({ kind: 'list', ordered, items: [item[3]] });
      continue;
    }
    // Suite d'un élément de liste (ligne indentée) ou d'un paragraphe.
    if (last?.kind === 'list' && /^\s{2,}/.test(line)) {
      last.items[last.items.length - 1] += ` ${line.trim()}`;
    } else if (last?.kind === 'paragraph' && !/^\s*$/.test(lines[i - 1] ?? '')) {
      last.text += ` ${line.trim()}`;
    } else {
      blocks.push({ kind: 'paragraph', text: line.trim() });
    }
  }
  return blocks;
}

/** Blocs SQL complets d'une réponse (à insérer dans l'éditeur). */
export const sqlBlocks = (markdown: string) =>
  parseBlocks(markdown)
    .filter(
      (b): b is Extract<Block, { kind: 'code' }> =>
        b.kind === 'code' && !b.open && (b.lang === '' || b.lang === 'sql'),
    )
    .map((b) => b.code.trim())
    .filter(Boolean);
