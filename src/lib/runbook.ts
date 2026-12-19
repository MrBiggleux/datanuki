// Runbooks : un document d'exploitation en Markdown où les blocs ```sql sont des cellules
// exécutables (« vérifier, corriger, contrôler »), lisible tel quel partout (GitHub, éditeur
// de texte, bibliothèque d'équipe dans un dépôt Git). Ici, sans état et testé
// (`runbook.test.ts`) : découpage en cellules, reconnaissance d'un fichier, remplacement du
// texte d'une cellule, modèle d'un nouveau runbook. Vue : `RunbookSheet.tsx`.

/** Langages de bloc reconnus comme SQL exécutable. */
const SQL_FENCE = /^(sql|plsql|pgsql|tsql|mysql|psql|oracle)$/i;

/** Commentaires HTML (la marque…) : invisibles, retirés des cellules Markdown. */
const COMMENTS = /<!--[\s\S]*?-->/g;

/** Texte Markdown affiché d'un passage (sans commentaires HTML), vide s'il n'y a rien. */
const markdownOf = (text: string) => {
  // Jusqu'à ce que rien ne change : retirer `<!-- -->` peut en reformer un (`<!<!-- -->-- -->`).
  let out = text;
  for (let before = ''; before !== out;) {
    before = out;
    out = out.replace(COMMENTS, '');
  }
  return out.trim();
};

export type RunbookCell =
  | { kind: 'markdown'; text: string }
  | {
      kind: 'sql';
      /** Numéro de la cellule SQL (à partir de 1). */
      index: number;
      text: string;
      /** Position du contenu (sans les clôtures) dans le document. */
      from: number;
      to: number;
    };

/** Cellules du document : texte Markdown et blocs ```sql, dans l'ordre. */
export function parseRunbook(text: string): RunbookCell[] {
  const cells: RunbookCell[] = [];
  const fence = /^(`{3,}|~{3,})[ \t]*([\w-]*)[^\n]*\n([\s\S]*?)^\1[ \t]*$/gm;
  let last = 0;
  let index = 0;
  for (const m of text.matchAll(fence)) {
    if (!SQL_FENCE.test(m[2])) continue;
    const start = m.index ?? 0;
    const before = markdownOf(text.slice(last, start));
    if (before) cells.push({ kind: 'markdown', text: before });
    const from = start + m[0].indexOf('\n') + 1;
    const body = m[3].replace(/\n$/, '');
    cells.push({ kind: 'sql', index: ++index, text: body, from, to: from + body.length });
    last = start + m[0].length;
  }
  const rest = markdownOf(text.slice(last));
  if (rest) cells.push({ kind: 'markdown', text: rest });
  return cells;
}

/** Marque d'un runbook (commentaire HTML, invisible une fois le Markdown affiché). */
export const RUNBOOK_MARK = '<!-- datanuki:runbook -->';

/** Texte d'un runbook (feuille enregistrée rouverte) : il porte la marque. */
export const isRunbookText = (text: string) => text.trimStart().startsWith(RUNBOOK_MARK);

/** Fichier à ouvrir comme runbook : `.runbook.md`, marqué, ou Markdown avec un bloc SQL. */
export function isRunbookFile(name: string, text: string): boolean {
  const lower = name.toLowerCase();
  if (lower.endsWith('.runbook.md') || isRunbookText(text)) return true;
  return /\.(md|markdown)$/.test(lower) && parseRunbook(text).some((c) => c.kind === 'sql');
}

/** Document où le texte d'une cellule SQL est remplacé. */
export function replaceCell(
  text: string,
  cell: Extract<RunbookCell, { kind: 'sql' }>,
  sql: string,
) {
  return `${text.slice(0, cell.from)}${sql.replace(/\n+$/, '')}${text.slice(cell.to)}`;
}

/** Modèle d'un nouveau runbook (textes déjà traduits). */
export function newRunbook(texts: { title: string; intro: string; check: string; fix: string }) {
  return `${RUNBOOK_MARK}
# ${texts.title}

${texts.intro}

## 1. ${texts.check}

\`\`\`sql
SELECT 1
\`\`\`

## 2. ${texts.fix}

\`\`\`sql
-- UPDATE …
\`\`\`
`;
}

/** Aperçu d'un résultat de cellule : quelques lignes, valeurs raccourcies. */
export const PREVIEW_ROWS = 20;
