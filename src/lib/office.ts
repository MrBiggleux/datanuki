// Aperçu des documents Office et OpenDocument d'une valeur binaire, lus dans l'application :
// Word et Writer en paragraphes (titres, listes, gras, italique, tableaux), Excel et Calc en
// feuilles de cellules, PowerPoint et Impress en texte par diapositive. Mise en page, images et
// formules ignorées : de quoi lire le contenu, pas le reproduire. Module testé
// (`office.test.ts`).

import { elements, find, findAll, parseXml, type XmlNode } from './xml';
import { readText, zipEntries, type ZipEntry, type ZipKind } from './zip';

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export type ParagraphStyle = 'p' | 'title' | 'h1' | 'h2' | 'h3' | 'li';

export type DocBlock =
  | { kind: 'paragraph'; style: ParagraphStyle; runs: Run[] }
  /** Lignes, cellules, texte de chaque cellule. */
  | { kind: 'table'; rows: string[][] };

export interface Sheet {
  name: string;
  rows: string[][];
  /** Lignes ou colonnes au-delà des limites, non lues. */
  truncated: boolean;
}

export type OfficeDocument =
  | { kind: 'text'; blocks: DocBlock[] }
  | { kind: 'sheets'; sheets: Sheet[] }
  | { kind: 'slides'; slides: string[][] };

/** Lignes et colonnes lues au plus par feuille de calcul. */
export const MAX_SHEET_ROWS = 1000;
export const MAX_SHEET_COLUMNS = 100;

/* Texte des nœuds */

/** Texte d'un nœud et de ses descendants. */
export function textOf(node: XmlNode | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

/** Ajoute un morceau de texte, fusionné avec le précédent s'il a la même mise en forme. */
function pushRun(runs: Run[], run: Run) {
  if (!run.text) return;
  const last = runs[runs.length - 1];
  if (
    last &&
    !!last.bold === !!run.bold &&
    !!last.italic === !!run.italic &&
    !!last.underline === !!run.underline
  )
    last.text += run.text;
  else runs.push({ ...run });
}

const runsText = (runs: Run[]) => runs.map((r) => r.text).join('');

/* Word (docx) */

/** Propriété booléenne d'un style de texte Word (`<w:b/>`, `<w:b w:val="0"/>`). */
function wordFlag(props: XmlNode | undefined, name: string) {
  const flag = props && elements(props, name)[0];
  if (!flag) return false;
  const value = flag.attrs['w:val'];
  return value === undefined || !/^(0|false|none)$/i.test(value);
}

function wordRuns(paragraph: XmlNode, runs: Run[] = []): Run[] {
  for (const child of elements(paragraph)) {
    if (child.name === 'w:r') {
      const props = elements(child, 'w:rPr')[0];
      const style = {
        bold: wordFlag(props, 'w:b'),
        italic: wordFlag(props, 'w:i'),
        underline: wordFlag(props, 'w:u'),
      };
      for (const part of elements(child)) {
        if (part.name === 'w:t') pushRun(runs, { ...style, text: textOf(part) });
        else if (part.name === 'w:tab') pushRun(runs, { ...style, text: '\t' });
        else if (part.name === 'w:br' || part.name === 'w:cr')
          pushRun(runs, { ...style, text: '\n' });
      }
    } else if (child.name !== 'w:pPr') {
      // Liens, insertions suivies, champs : leurs morceaux de texte.
      wordRuns(child, runs);
    }
  }
  return runs;
}

function wordStyle(paragraph: XmlNode): ParagraphStyle {
  const props = elements(paragraph, 'w:pPr')[0];
  const style = (props && elements(props, 'w:pStyle')[0]?.attrs['w:val']) ?? '';
  if (/^(title|titre)$/i.test(style)) return 'title';
  const level = /^(heading|titre)\s?(\d)$/i.exec(style)?.[2];
  if (level) return level === '1' ? 'h1' : level === '2' ? 'h2' : 'h3';
  if (props && (elements(props, 'w:numPr').length || /^list/i.test(style))) return 'li';
  return 'p';
}

function wordBlocks(container: XmlNode, blocks: DocBlock[] = []): DocBlock[] {
  for (const child of elements(container)) {
    if (child.name === 'w:p')
      blocks.push({ kind: 'paragraph', style: wordStyle(child), runs: wordRuns(child) });
    else if (child.name === 'w:tbl')
      blocks.push({
        kind: 'table',
        rows: findAll(child, 'w:tr').map((row) =>
          elements(row, 'w:tc').map((cell) =>
            elements(cell, 'w:p')
              .map((p) => runsText(wordRuns(p)))
              .join('\n'),
          ),
        ),
      });
    else if (child.name === 'w:sdt' || child.name === 'w:sdtContent') wordBlocks(child, blocks);
  }
  return blocks;
}

/** Paragraphes et tableaux du document principal d'un .docx. */
export function docxBlocks(documentXml: string): DocBlock[] {
  const body = find(parseXml(documentXml), 'w:body');
  return body ? wordBlocks(body) : [];
}

/* Excel (xlsx) */

/** Indice de colonne d'une référence de cellule (« AB12 » → 27). */
export function columnIndex(reference: string): number {
  let index = 0;
  for (const c of /^[A-Z]+/i.exec(reference)?.[0].toUpperCase() ?? '')
    index = index * 26 + (c.charCodeAt(0) - 64);
  return index - 1;
}

/** Retire les cellules vides en fin de ligne et les lignes vides en fin de feuille. */
function trimRows(rows: string[][]): string[][] {
  const trimmed = rows.map((row) => {
    let end = row.length;
    while (end > 0 && !row[end - 1]) end--;
    return row.slice(0, end);
  });
  let end = trimmed.length;
  while (end > 0 && !trimmed[end - 1].length) end--;
  return trimmed.slice(0, end);
}

/** Cellules d'une feuille Excel (texte partagé, booléens, nombres tels qu'enregistrés). */
export function xlsxSheet(sheetXml: string, shared: string[]): Omit<Sheet, 'name'> {
  const rows: string[][] = [];
  let truncated = false;
  for (const row of findAll(parseXml(sheetXml), 'row')) {
    const at = Number(row.attrs.r ?? rows.length + 1) - 1;
    if (at >= MAX_SHEET_ROWS) {
      truncated = true;
      break;
    }
    const cells: string[] = [];
    for (const cell of elements(row, 'c')) {
      const column = cell.attrs.r ? columnIndex(cell.attrs.r) : cells.length;
      if (column >= MAX_SHEET_COLUMNS) {
        truncated = true;
        continue;
      }
      const value = textOf(elements(cell, 'v')[0] ?? '');
      const type = cell.attrs.t;
      cells[column] =
        type === 's'
          ? (shared[Number(value)] ?? '')
          : type === 'inlineStr'
            ? textOf(elements(cell, 'is')[0] ?? '')
            : type === 'b'
              ? value === '1'
                ? 'TRUE'
                : 'FALSE'
              : value;
    }
    while (rows.length < at) rows.push([]);
    rows[at] = Array.from(cells, (c) => c ?? '');
  }
  return { rows: trimRows(rows), truncated };
}

/** Cible d'une relation (`xl/_rels/workbook.xml.rels`) par son identifiant. */
function relationships(xml: string | null, base: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!xml) return out;
  for (const rel of findAll(parseXml(xml), 'Relationship')) {
    const target = rel.attrs.Target ?? '';
    out[rel.attrs.Id] = target.startsWith('/') ? target.slice(1) : base + target;
  }
  return out;
}

async function xlsxSheets(bytes: Uint8Array, entries: ZipEntry[]): Promise<Sheet[]> {
  const workbook = await readText(bytes, entries, 'xl/workbook.xml');
  if (!workbook) return [];
  const rels = relationships(await readText(bytes, entries, 'xl/_rels/workbook.xml.rels'), 'xl/');
  const sharedXml = await readText(bytes, entries, 'xl/sharedStrings.xml');
  const shared = sharedXml ? findAll(parseXml(sharedXml), 'si').map(textOf) : [];
  const sheets: Sheet[] = [];
  for (const [i, sheet] of findAll(parseXml(workbook), 'sheet').entries()) {
    const path = rels[sheet.attrs['r:id']] ?? `xl/worksheets/sheet${i + 1}.xml`;
    const xml = await readText(bytes, entries, path);
    if (xml) sheets.push({ name: sheet.attrs.name ?? `${i + 1}`, ...xlsxSheet(xml, shared) });
  }
  return sheets;
}

/* PowerPoint (pptx) */

/** Lignes de texte d'une diapositive (un paragraphe par ligne). */
export function slideLines(slideXml: string): string[] {
  return findAll(parseXml(slideXml), 'a:p')
    .map((p) => findAll(p, 'a:t').map(textOf).join(''))
    .filter((line) => line.trim());
}

async function pptxSlides(bytes: Uint8Array, entries: ZipEntry[]): Promise<string[][]> {
  const number = (name: string) => Number(/slide(\d+)\.xml$/.exec(name)?.[1] ?? 0);
  const names = entries
    .map((e) => e.name)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => number(a) - number(b));
  const slides: string[][] = [];
  for (const name of names) slides.push(slideLines((await readText(bytes, entries, name)) ?? ''));
  return slides;
}

/* OpenDocument (odt, ods, odp) */

/** Texte d'un nœud OpenDocument : espaces (`text:s`), tabulations, sauts de ligne. */
function odfText(node: XmlNode | string): string {
  if (typeof node === 'string') return node;
  if (node.name === 'text:s') return ' '.repeat(Number(node.attrs['text:c'] ?? 1));
  if (node.name === 'text:tab') return '\t';
  if (node.name === 'text:line-break') return '\n';
  if (node.name === 'text:note') return '';
  return node.children.map(odfText).join('');
}

function odfBlocks(container: XmlNode, blocks: DocBlock[] = [], inList = false): DocBlock[] {
  for (const child of elements(container)) {
    if (child.name === 'text:h') {
      const level = Number(child.attrs['text:outline-level'] ?? 1);
      const style = level <= 1 ? 'h1' : level === 2 ? 'h2' : 'h3';
      blocks.push({ kind: 'paragraph', style, runs: [{ text: odfText(child) }] });
    } else if (child.name === 'text:p')
      blocks.push({
        kind: 'paragraph',
        style: inList ? 'li' : 'p',
        runs: [{ text: odfText(child) }],
      });
    else if (child.name === 'text:list' || child.name === 'text:list-item')
      odfBlocks(child, blocks, true);
    else if (child.name === 'table:table')
      blocks.push({ kind: 'table', rows: odsRows(child, MAX_SHEET_ROWS).rows });
    else if (child.name === 'text:section') odfBlocks(child, blocks, inList);
  }
  return blocks;
}

/** Lignes d'un tableau OpenDocument (lignes et cellules répétées dépliées, dans les limites). */
function odsRows(table: XmlNode, maxRows: number) {
  const rows: string[][] = [];
  let truncated = false;
  for (const row of findAll(table, 'table:table-row')) {
    const cells: string[] = [];
    for (const cell of elements(row).filter((c) => /^table:(covered-)?table-cell$/.test(c.name))) {
      const text = elements(cell, 'text:p').map(odfText).join('\n');
      const repeat = Number(cell.attrs['table:number-columns-repeated'] ?? 1);
      for (let i = 0; i < repeat && cells.length < MAX_SHEET_COLUMNS; i++) cells.push(text);
      if (cells.length >= MAX_SHEET_COLUMNS && (repeat > 1 || text)) truncated ||= !!text;
    }
    const repeat = Number(row.attrs['table:number-rows-repeated'] ?? 1);
    // Lignes vides répétées jusqu'au bas de la feuille : une seule suffit (retirée ensuite).
    const copies = cells.some(Boolean) ? repeat : 1;
    for (let i = 0; i < copies; i++) {
      if (rows.length >= maxRows) {
        truncated = true;
        break;
      }
      rows.push(cells);
    }
  }
  return { rows: trimRows(rows), truncated };
}

/** Contenu de `content.xml` d'un document OpenDocument. */
export function odfDocument(contentXml: string, kind: 'odt' | 'ods' | 'odp'): OfficeDocument {
  const root = parseXml(contentXml);
  if (kind === 'ods')
    return {
      kind: 'sheets',
      sheets: findAll(root, 'table:table').map((table) => ({
        name: table.attrs['table:name'] ?? '',
        ...odsRows(table, MAX_SHEET_ROWS),
      })),
    };
  if (kind === 'odp')
    return {
      kind: 'slides',
      slides: findAll(root, 'draw:page').map((page) =>
        findAll(page, 'text:p')
          .map(odfText)
          .filter((line) => line.trim()),
      ),
    };
  const body = find(root, 'office:text');
  return { kind: 'text', blocks: body ? odfBlocks(body) : [] };
}

/* Lecture */

/** Contenu lisible d'un document Office ou OpenDocument ; `null` s'il ne se lit pas. */
export async function readOffice(bytes: Uint8Array, kind: ZipKind): Promise<OfficeDocument | null> {
  const entries = zipEntries(bytes);
  if (!entries) return null;
  switch (kind) {
    case 'docx': {
      const xml = await readText(bytes, entries, 'word/document.xml');
      return xml === null ? null : { kind: 'text', blocks: docxBlocks(xml) };
    }
    case 'xlsx':
      return { kind: 'sheets', sheets: await xlsxSheets(bytes, entries) };
    case 'pptx':
      return { kind: 'slides', slides: await pptxSlides(bytes, entries) };
    case 'odt':
    case 'ods':
    case 'odp': {
      const xml = await readText(bytes, entries, 'content.xml');
      return xml === null ? null : odfDocument(xml, kind);
    }
    default:
      return null;
  }
}
