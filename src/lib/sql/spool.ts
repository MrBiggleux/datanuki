// Sortie texte de SQL*Plus : résultats des requêtes mis en forme comme lui (COLUMN, SET
// LINESIZE, PAGESIZE, HEADING, NULL, COLSEP), recopiés avec la console dans le fichier de
// SPOOL. Fonctions pures, testées à part (`spool.test.ts`) ; l'état d'une session (réglages,
// fichier, texte gardé) est dans `runStatements`.

import type { ColumnMeta, Row } from '../types';

/** COLUMN nom … : présentation d'une colonne (repérée par son nom, sans tenir compte de la casse). */
export interface ColumnFormat {
  /** HEADING : titre (`|` : retour à la ligne). */
  heading?: string;
  /** FORMAT : `A20` (texte sur 20 caractères) ou masque numérique (`999,990.00`, `$9999`). */
  format?: string;
  /** NOPRINT : colonne absente de la sortie. */
  noprint?: boolean;
  /** NULL : texte d'une valeur NULL. */
  null?: string;
  /** NEW_VALUE : variable de substitution qui reçoit la valeur de la dernière ligne. */
  newValue?: string;
  /** TRUNCATED : texte trop long coupé (par défaut, WRAPPED : continué à la ligne). */
  truncated?: boolean;
  /** OFF : réglages gardés mais sans effet jusqu'à COLUMN nom ON. */
  off?: boolean;
}

/** Réglages de la sortie texte d'une session (SET …, COLUMN …). */
export interface TextSettings {
  /** SET LINESIZE : largeur d'une ligne (80, comme SQL*Plus). */
  linesize: number;
  /** SET PAGESIZE : lignes par page, titres répétés ; 0 : sans titres ; `null` : titres une fois. */
  pagesize: number | null;
  /** SET HEADING. */
  heading: boolean;
  /** SET NULL : texte d'une valeur NULL. */
  null: string;
  /** SET COLSEP : séparateur des colonnes. */
  colsep: string;
  /** SET FEEDBACK : lignes « n lignes lues » recopiées dans le fichier. */
  feedback: boolean;
  /** COLUMN : par nom en majuscules. */
  columns: Map<string, ColumnFormat>;
}

export const newTextSettings = (): TextSettings => ({
  linesize: 80,
  pagesize: null,
  heading: true,
  null: '',
  colsep: ' ',
  feedback: true,
  columns: new Map(),
});

/** Largeur d'une colonne texte sans FORMAT au plus (au-delà, continuée à la ligne). */
const MAX_WIDTH = 80;

/** Réglages actifs de la colonne `name`. */
export function columnFormat(settings: TextSettings, name: string): ColumnFormat | undefined {
  const format = settings.columns.get(name.toUpperCase());
  return format && !format.off ? format : undefined;
}

const NUMBER_MASK = /^(FM)?\$?[90,]*(\.[90]*)?$/i;

/**
 * Nombre mis en forme par un masque SQL*Plus : 9 (chiffre), 0 (zéro affiché), `,` (groupe),
 * `.` (décimales), `$` en tête, FM (sans espaces). Trop grand pour le masque : des `#`.
 */
export function formatNumber(value: number | string, mask: string): string {
  const fm = /^FM/i.test(mask);
  const pattern = mask.replace(/^FM/i, '');
  const dollar = pattern.includes('$');
  const [intMask, decMask = ''] = pattern.replace(/\$/g, '').split('.');
  const decimals = decMask.length;
  const width = pattern.length + 1;
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  const [whole, fraction = ''] = Math.abs(n).toFixed(decimals).split('.');
  const digits = intMask.replace(/,/g, '');
  const zeroAt = digits.indexOf('0');
  const minDigits = zeroAt < 0 ? 0 : digits.length - zeroAt;
  let intText = whole === '0' && minDigits === 0 && decimals > 0 ? '' : whole;
  if (intText.length > digits.length) return '#'.repeat(fm ? pattern.length : width);
  intText = intText.padStart(minDigits, '0');
  // Séparateurs de groupe : aux places du masque, s'il y a des chiffres à leur gauche.
  let grouped = '';
  let d = intText.length - 1;
  for (let m = intMask.length - 1; m >= 0 && d >= 0; m--) {
    if (intMask[m] === ',') grouped = `,${grouped}`;
    else grouped = intText[d--] + grouped;
  }
  const text = `${n < 0 ? '-' : ''}${dollar ? '$' : ''}${grouped}${decimals ? `.${fraction}` : ''}`;
  return fm ? text : text.padStart(width);
}

/** Colonne de sortie : titre (lignes), largeur, alignement et texte de chaque valeur. */
interface OutColumn {
  index: number;
  heading: string[];
  width: number;
  right: boolean;
  truncated: boolean;
  text: (value: Row[number]) => string;
}

function outColumns(columns: ColumnMeta[], rows: Row[], settings: TextSettings): OutColumn[] {
  const out: OutColumn[] = [];
  columns.forEach((column, index) => {
    const format = columnFormat(settings, column.name);
    if (format?.noprint) return;
    const heading = (format?.heading ?? column.name).split('|');
    const nullText = format?.null ?? settings.null;
    const mask = format?.format;
    const chars = mask && /^A(\d+)$/i.exec(mask);
    const numeric = mask && !chars && NUMBER_MASK.test(mask) ? mask : undefined;
    const text = (value: Row[number]) =>
      value === null
        ? nullText
        : numeric && typeof value !== 'boolean'
          ? formatNumber(value, numeric)
          : String(value).replace(/\r\n?/g, '\n');
    const right = column.kind === 'number' || numeric !== undefined;
    // Texte sur plusieurs lignes : écrit tel quel, comme SQL*Plus (largeur : sa plus longue
    // ligne). Des scripts s'en servent pour générer plusieurs commandes d'une seule valeur.
    const longest = rows.reduce(
      (w, row) =>
        Math.max(
          w,
          ...text(row[index])
            .split('\n')
            .map((line) => line.length),
        ),
      0,
    );
    // Sans titres (HEADING OFF, PAGESIZE 0), la largeur ne dépend que des valeurs.
    const titled = settings.heading && settings.pagesize !== 0;
    // Texte borné pour rester lisible avec des titres ; sans titres (sortie qui sert de script),
    // seulement par LINESIZE, comme SQL*Plus.
    const limit = titled ? MAX_WIDTH : Math.max(MAX_WIDTH, settings.linesize);
    const headingWidth = titled ? Math.max(...heading.map((h) => h.length)) : 0;
    // A20 : largeur imposée, titre compris ; nombres : leur largeur, titre compris ; texte :
    // la plus longue valeur, bornée.
    const width = chars
      ? Math.max(1, Number(chars[1]))
      : right
        ? Math.max(longest, headingWidth)
        : Math.max(Math.min(longest, limit), Math.min(headingWidth, limit), 1);
    out.push({
      index,
      heading: heading.map((h) => h.slice(0, width)),
      width,
      right,
      truncated: format?.truncated ?? false,
      text,
    });
  });
  return out;
}

/** Colonnes regroupées pour tenir dans LINESIZE (au moins une par ligne). */
function groupColumns(columns: OutColumn[], settings: TextSettings): OutColumn[][] {
  const groups: OutColumn[][] = [];
  let current: OutColumn[] = [];
  let used = 0;
  for (const column of columns) {
    const needed = (current.length ? settings.colsep.length : 0) + column.width;
    if (current.length && used + needed > settings.linesize) {
      groups.push(current);
      current = [];
      used = 0;
    }
    used += (current.length ? settings.colsep.length : 0) + column.width;
    current.push(column);
  }
  if (current.length) groups.push(current);
  return groups;
}

/** Lignes d'un groupe de cellules (chacune découpée à sa largeur, ou coupée). */
function renderCells(group: OutColumn[], cells: string[], settings: TextSettings): string[] {
  const parts = cells.map((text, i) => {
    const { width, truncated } = group[i];
    // Chaque ligne d'un texte sur plusieurs lignes, puis chacune découpée à la largeur.
    return text.split('\n').flatMap((line) => {
      if (line.length <= width || group[i].right) return [line];
      if (truncated) return [line.slice(0, width)];
      const chunks: string[] = [];
      for (let at = 0; at < line.length; at += width) chunks.push(line.slice(at, at + width));
      return chunks;
    });
  });
  const height = Math.max(1, ...parts.map((p) => p.length));
  const lines: string[] = [];
  for (let line = 0; line < height; line++) {
    lines.push(
      group
        .map((column, i) => {
          const text = parts[i][line] ?? '';
          if (column.right && text.length > column.width) return '#'.repeat(column.width);
          return column.right ? text.padStart(column.width) : text.padEnd(column.width);
        })
        .join(settings.colsep)
        .trimEnd(),
    );
  }
  return lines;
}

/**
 * Résultat en texte, comme SQL*Plus : titres et soulignement, puis une ligne par
 * enregistrement (plusieurs si les colonnes dépassent LINESIZE ou si un texte est continué) ;
 * titres répétés à chaque page avec PAGESIZE.
 */
export function formatTable(
  columns: ColumnMeta[],
  rows: Row[],
  settings: TextSettings = newTextSettings(),
): string {
  const out = outColumns(columns, rows, settings);
  if (out.length === 0) return '';
  const groups = groupColumns(out, settings);
  const header = groups.flatMap((group) => {
    const height = Math.max(...group.map((c) => c.heading.length));
    const lines = Array.from({ length: height }, (_, line) =>
      renderCells(
        group,
        group.map((c) => c.heading[line] ?? ''),
        settings,
      ),
    ).flat();
    return [...lines, group.map((c) => '-'.repeat(c.width)).join(settings.colsep)];
  });
  const records = rows.map((row) =>
    groups.flatMap((group) =>
      renderCells(
        group,
        group.map((c) => c.text(row[c.index])),
        settings,
      ),
    ),
  );
  const titled = settings.heading && settings.pagesize !== 0;
  if (!titled) return records.flat().join('\n');
  // Page : titres puis enregistrements, au plus PAGESIZE lignes ; pages séparées d'une ligne vide.
  const capacity = settings.pagesize
    ? Math.max(1, settings.pagesize - header.length - 1)
    : Infinity;
  const pages: string[][] = [];
  let page: string[] = [];
  let used = 0;
  for (const record of records) {
    if (page.length && used + record.length > capacity) {
      pages.push(page);
      page = [];
      used = 0;
    }
    page.push(...record);
    used += record.length;
  }
  if (page.length || pages.length === 0) pages.push(page);
  return pages.map((lines) => [...header, ...lines].join('\n')).join('\n\n');
}

/** Fichier de SPOOL ouvert : chemin et texte à y écrire. */
export interface SpoolState {
  path: string;
  /** Texte déjà écrit (contenu existant pour APPEND) et sortie depuis SPOOL. */
  lines: string[];
}
