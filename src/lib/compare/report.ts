// Rapport des différences entre deux schémas, en Markdown ou en HTML : résumé, objets d'un
// seul côté, objets modifiés colonne par colonne (index, clés, contraintes, définitions),
// données des tables comparées (compteurs, puis lignes différentes : clé et valeurs de A et
// de B). Pour documenter ce qui change entre deux versions d'une application, à côté du
// script de migration. Le contenu est décrit une fois par des blocs, rendus par
// `markdownOf` ou `htmlOf`. Pur et testé (`report.test.ts`).

import type { MessageKey, Translate } from '../../i18n';
import type { CellValue, ColumnInfo, DataDiff, RowDiff } from '../types';
import type { DataPlan } from './data';
import {
  KIND_ORDER,
  type ColumnChange,
  type ConstraintChange,
  type ObjectDiff,
  type SchemaDiff,
} from './diff';

export interface ReportOptions {
  /** Date affichée sous le titre (absente : rapport stable, pour un dépôt Git). */
  date?: string;
  /** Données comparées, par objet (clé de `ObjectDiff`). */
  data?: Record<string, { status: string; diff?: DataDiff; plan?: DataPlan }>;
  /** Langue du document HTML (`lang`). */
  lang?: string;
}

/** Lignes différentes détaillées par table (les compteurs, eux, comptent tout). */
export const REPORT_ROWS = 50;
/** Longueur d'une valeur dans le rapport, au-delà coupée. */
const VALUE_LENGTH = 80;

/** Morceau de texte : brut, nom ou valeur (code), mis en avant. */
type Inline = string | { code: string } | { strong: string };
type Text = Inline[];

type Block =
  | { h: 1 | 2 | 3 | 4; text: Text }
  | { p: Text }
  | { list: Text[] }
  | { table: { head: Text[]; right?: number[]; rows: Text[][] } };

const c = (text: string): Inline => ({ code: text });

function columnText(col: ColumnInfo | undefined): Text {
  if (!col) return [];
  const parts = [col.dataType, col.nullable ? 'NULL' : 'NOT NULL'];
  if (col.default) parts.push(`DEFAULT ${col.default}`);
  if (col.autoIncrement) parts.push('AUTO');
  if (col.primaryKey) parts.push('PK');
  return [c(parts.join(' '))];
}

const byKind = (objects: ObjectDiff[]) =>
  KIND_ORDER.map((kind) => ({ kind, objects: objects.filter((o) => o.kind === kind) })).filter(
    (g) => g.objects.length,
  );

const objectName = (o: ObjectDiff): Inline => c(o.detail ? `${o.name}(${o.detail})` : o.name);

/** Valeur lue, coupée au besoin ; NULL en toutes lettres. */
function valueText(value: CellValue | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  const text = String(value).replace(/\s+/g, ' ');
  return text.length > VALUE_LENGTH ? `${text.slice(0, VALUE_LENGTH - 1)}…` : text;
}

/** Blocs du rapport ; `labels` : noms des deux côtés (connexion et schéma, ou dossier). */
function reportBlocks(
  diff: SchemaDiff,
  labels: { a: string; b: string },
  t: Translate,
  options: ReportOptions,
): Block[] {
  const out: Block[] = [];
  const kindLabel = (kind: string) => t(`common.folders.${kind}` as MessageKey);
  const status = (s: string) => t(`compare.status.${s}` as MessageKey);
  out.push({ h: 1, text: [t('compare.report.title')] });
  out.push({
    list: [
      [{ strong: 'A' }, ` (${t('compare.sideA')}) — ${labels.a}`],
      [{ strong: 'B' }, ` (${t('compare.sideB')}) — ${labels.b}`],
      ...(options.date ? [[t('compare.report.date', { date: options.date })]] : []),
    ],
  });
  out.push({ h: 2, text: [t('compare.report.summary')] });
  out.push({
    table: {
      head: [[], [t('compare.report.objects')]],
      right: [1],
      rows: (['only-a', 'only-b', 'changed', 'same'] as const).map((s) => [
        [status(s)],
        [String(diff.counts[s])],
      ]),
    },
  });

  if (!diff.counts.changed && !diff.counts['only-a'] && !diff.counts['only-b'])
    out.push({ p: [t('compare.report.identical')] });

  for (const s of ['only-a', 'only-b'] as const) {
    const objects = diff.objects.filter((o) => o.status === s);
    if (!objects.length) continue;
    out.push({ h: 2, text: [status(s)] });
    for (const group of byKind(objects)) {
      out.push({ h: 3, text: [kindLabel(group.kind)] });
      out.push({ list: group.objects.map((o) => [objectName(o)]) });
    }
  }

  const changed = diff.objects.filter((o) => o.status === 'changed');
  if (changed.length) {
    out.push({ h: 2, text: [status('changed')] });
    for (const group of byKind(changed)) {
      out.push({ h: 3, text: [kindLabel(group.kind)] });
      for (const o of group.objects) out.push(...objectSection(o, t));
    }
  }

  const data = Object.entries(options.data ?? {})
    .map(([key, d]) => ({ object: diff.objects.find((o) => o.key === key), ...d }))
    .filter((d) => d.object && d.diff);
  if (data.length) {
    out.push({ h: 2, text: [t('compare.views.data')] });
    out.push({
      table: {
        head: [
          [t('compare.report.table')],
          [t('compare.data.same')],
          [t('compare.data.changed')],
          [t('compare.data.onlyA')],
          [t('compare.data.onlyB')],
        ],
        right: [1, 2, 3, 4],
        rows: data.map((d) => [
          [c(d.object!.name)],
          [String(d.diff!.same)],
          [String(d.diff!.changed)],
          [String(d.diff!.onlyA)],
          [String(d.diff!.onlyB)],
        ]),
      },
    });
    for (const d of data)
      if (d.plan && d.diff!.differences.length)
        out.push(...dataSection(d.object!, d.diff!, d.plan, t));
  }
  return out;
}

/** Détail d'un objet modifié : colonnes, contraintes, commentaire, définition. */
function objectSection(o: ObjectDiff, t: Translate): Block[] {
  const out: Block[] = [{ h: 4, text: [objectName(o)] }];
  if (o.columns.length)
    out.push({
      table: {
        head: [[t('compare.report.column')], [t('compare.report.change')], ['A'], ['B']],
        rows: o.columns.map((col) => [
          [c(col.name)],
          [columnChange(col, t)],
          columnText(col.a),
          columnText(col.b),
        ]),
      },
    });
  const notes: Text[] = o.constraints.map((x) => constraintChange(x, t));
  if (o.comment) notes.push([t('compare.report.comment')]);
  if (o.source) notes.push([t('compare.report.source')]);
  if (o.parent) notes.push([t('compare.report.parent')]);
  if (notes.length) out.push({ list: notes });
  return out;
}

function columnChange(col: ColumnChange, t: Translate) {
  if (col.status !== 'changed') return t(`compare.status.${col.status}`);
  return col.fields.map((f) => t(`compare.report.fields.${f}`)).join(', ');
}

function constraintChange(x: ConstraintChange, t: Translate): Text {
  const what: Text = [`${t(`compare.report.constraints.${x.kind}`)} `, c(x.name)];
  if (x.status !== 'changed')
    return [...what, ` — ${t(`compare.status.${x.status}`).toLowerCase()}`];
  return [
    ...what,
    ` — ${x.fields.map((f) => t(`compare.report.constraintFields.${f}`)).join(', ')}`,
  ];
}

/**
 * Lignes différentes d'une table : état, clé (valeurs de la clé, sinon de la ligne), colonnes
 * modifiées avec leurs valeurs dans A et dans B, ou valeurs de la ligne d'un seul côté.
 */
function dataSection(o: ObjectDiff, diff: DataDiff, plan: DataPlan, t: Translate): Block[] {
  const keyLen = Math.max(1, Math.min(plan.keyColumns, plan.columns.length));
  const pairs = (names: string[], from: number, row: CellValue[], sep: string): Text =>
    names.flatMap((name, i): Text => [
      ...(i ? [sep] : []),
      `${name} = `,
      c(valueText(row[from + i])),
    ]);
  const values = (d: RowDiff): Text => {
    if (d.kind === 'changed')
      return (d.changed ?? []).flatMap((i, n): Text => [
        ...(n ? ['; '] : []),
        `${plan.columns[i]} : `,
        c(valueText(d.a?.[i])),
        ' → ',
        c(valueText(d.b?.[i])),
      ]);
    return pairs(plan.columns.slice(keyLen), keyLen, (d.kind === 'only-a' ? d.a : d.b) ?? [], '; ');
  };
  const state = (d: RowDiff) =>
    t(
      d.kind === 'changed'
        ? 'compare.data.changed'
        : d.kind === 'only-a'
          ? 'compare.data.onlyA'
          : 'compare.data.onlyB',
    );
  const shown = diff.differences.slice(0, REPORT_ROWS);
  const total = diff.changed + diff.onlyA + diff.onlyB;
  const out: Block[] = [
    { h: 3, text: [c(o.name)] },
    {
      table: {
        head: [
          [t('compare.report.rowState')],
          [t('compare.report.key')],
          [t('compare.report.values')],
        ],
        rows: shown.map((d) => [
          [state(d)],
          pairs(plan.columns.slice(0, keyLen), 0, (d.kind === 'only-b' ? d.b : d.a) ?? [], ', '),
          values(d),
        ]),
      },
    },
  ];
  if (total > shown.length)
    out.push({ p: [t('compare.report.moreRows', { count: total - shown.length })] });
  return out;
}

// --- Markdown ---------------------------------------------------------------------------

/** Nom dans le texte : entre accents graves (un accent grave du nom devient une apostrophe). */
const mdCode = (text: string) => `\`${text.replace(/`/g, "'")}\``;
/**
 * Cellule de tableau : barres obliques inverses et barres verticales échappées (une barre
 * oblique laissée seule devant une barre verticale l'échapperait à la place de la nôtre, et
 * la cellule se fermerait), retours à la ligne remplacés par un espace.
 */
const cell = (text: string) => text.replace(/[\\|]/g, '\\$&').replace(/\r?\n/g, ' ');

const mdText = (text: Text) =>
  text
    .map((x) => (typeof x === 'string' ? x : 'code' in x ? mdCode(x.code) : `**${x.strong}**`))
    .join('');

function markdownOf(blocks: Block[]): string {
  const parts = blocks.map((b) => {
    if ('h' in b) return `${'#'.repeat(b.h)} ${mdText(b.text)}`;
    if ('p' in b) return mdText(b.p);
    if ('list' in b) return b.list.map((item) => `- ${mdText(item)}`).join('\n');
    // Cellules entourées d'espaces ; une case d'en-tête vide reste `| |`.
    const row = (cells: string[]) => `|${cells.map((x) => ` ${x} `).join('|')}|`;
    const { head, right = [], rows } = b.table;
    return [
      `|${head.map((x) => (x.length ? ` ${mdText(x)} ` : ' ')).join('|')}|`,
      `|${head.map((_, i) => (right.includes(i) ? '---:' : '---')).join('|')}|`,
      ...rows.map((r) => row(r.map((x) => cell(mdText(x))))),
    ].join('\n');
  });
  return `${parts.join('\n\n')}\n`;
}

/** Rapport Markdown ; `labels` : noms des deux côtés (connexion et schéma, ou dossier). */
export function compareReport(
  diff: SchemaDiff,
  labels: { a: string; b: string },
  t: Translate,
  options: ReportOptions = {},
): string {
  return markdownOf(reportBlocks(diff, labels, t, options));
}

// --- HTML -------------------------------------------------------------------------------

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Texte échappé pour HTML (contenu et attributs). */
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (ch) => ENTITIES[ch]);

const htmlText = (text: Text) =>
  text
    .map((x) =>
      typeof x === 'string'
        ? escapeHtml(x)
        : 'code' in x
          ? `<code>${escapeHtml(x.code)}</code>`
          : `<strong>${escapeHtml(x.strong)}</strong>`,
    )
    .join('');

/**
 * Styles du document : couleurs du système (Canvas, CanvasText) et `color-scheme`, le rapport
 * suit le thème clair ou sombre de qui le lit, sans couleur écrite en dur.
 */
const STYLE = [
  ':root{color-scheme:light dark;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.5}',
  'body{max-width:1100px;margin:2rem auto;padding:0 1.5rem;background:Canvas;color:CanvasText}',
  'h1{font-size:1.6rem;margin-bottom:.5rem}',
  'h2{margin-top:2rem;padding-bottom:.25rem;border-bottom:1px solid color-mix(in srgb,CanvasText 20%,transparent)}',
  'h3{margin-top:1.5rem}h4{margin:1.25rem 0 .5rem}',
  'table{border-collapse:collapse;margin:.5rem 0;font-size:.9rem}',
  'th,td{border:1px solid color-mix(in srgb,CanvasText 18%,transparent);padding:.3rem .6rem;text-align:left;vertical-align:top}',
  'th{background:color-mix(in srgb,CanvasText 6%,transparent)}',
  '.num{text-align:right;font-variant-numeric:tabular-nums}',
  'code{font-family:ui-monospace,"Cascadia Code",Consolas,monospace;font-size:.85em;padding:.05rem .3rem;border-radius:4px;background:color-mix(in srgb,CanvasText 7%,transparent);overflow-wrap:anywhere}',
  'ul{padding-left:1.25rem}',
].join('\n');

function htmlOf(blocks: Block[], title: string, lang: string): string {
  const body = blocks.map((b) => {
    if ('h' in b) return `<h${b.h}>${htmlText(b.text)}</h${b.h}>`;
    if ('p' in b) return `<p>${htmlText(b.p)}</p>`;
    if ('list' in b)
      return `<ul>\n${b.list.map((item) => `<li>${htmlText(item)}</li>`).join('\n')}\n</ul>`;
    const { head, right = [], rows } = b.table;
    const cls = (i: number) => (right.includes(i) ? ' class="num"' : '');
    const tr = (cells: Text[], tag: 'th' | 'td') =>
      `<tr>${cells.map((x, i) => `<${tag}${cls(i)}>${htmlText(x)}</${tag}>`).join('')}</tr>`;
    return [
      '<table>',
      `<thead>${tr(head, 'th')}</thead>`,
      '<tbody>',
      ...rows.map((r) => tr(r, 'td')),
      '</tbody>',
      '</table>',
    ].join('\n');
  });
  return [
    '<!DOCTYPE html>',
    `<html lang="${escapeHtml(lang)}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(title)}</title>`,
    `<style>\n${STYLE}\n</style>`,
    '</head>',
    '<body>',
    ...body,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

/** Rapport HTML autonome (styles inclus, aucune ressource externe ni script). */
export function compareReportHtml(
  diff: SchemaDiff,
  labels: { a: string; b: string },
  t: Translate,
  options: ReportOptions = {},
): string {
  return htmlOf(
    reportBlocks(diff, labels, t, options),
    t('compare.report.title'),
    options.lang ?? 'en',
  );
}
