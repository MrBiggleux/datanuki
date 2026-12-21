// Rapport des différences entre deux schémas (Markdown) : résumé, objets d'un seul côté,
// objets modifiés colonne par colonne (index, clés, contraintes, définitions), données des
// tables comparées. Pour documenter ce qui change entre deux versions d'une application,
// à côté du script de migration. Pur et testé (`report.test.ts`).

import type { MessageKey, Translate } from '../../i18n';
import type { ColumnInfo, DataDiff } from '../types';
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
  data?: Record<string, { status: string; diff?: DataDiff }>;
}

/** Nom dans le texte : entre accents graves (un accent grave du nom devient une apostrophe). */
const code = (text: string) => `\`${text.replace(/`/g, "'")}\``;
/**
 * Cellule de tableau : barres obliques inverses et barres verticales échappées (une barre
 * oblique laissée seule devant une barre verticale l'échapperait à la place de la nôtre, et
 * la cellule se fermerait), retours à la ligne remplacés par un espace.
 */
const cell = (text: string) => text.replace(/[\\|]/g, '\\$&').replace(/\r?\n/g, ' ');

function columnText(c: ColumnInfo | undefined) {
  if (!c) return '';
  const parts = [c.dataType, c.nullable ? 'NULL' : 'NOT NULL'];
  if (c.default) parts.push(`DEFAULT ${c.default}`);
  if (c.autoIncrement) parts.push('AUTO');
  if (c.primaryKey) parts.push('PK');
  return code(parts.join(' '));
}

const byKind = (objects: ObjectDiff[]) =>
  KIND_ORDER.map((kind) => ({ kind, objects: objects.filter((o) => o.kind === kind) })).filter(
    (g) => g.objects.length,
  );

const objectName = (o: ObjectDiff) => code(o.detail ? `${o.name}(${o.detail})` : o.name);

/** Rapport Markdown ; `labels` : noms des deux côtés (connexion et schéma, ou dossier). */
export function compareReport(
  diff: SchemaDiff,
  labels: { a: string; b: string },
  t: Translate,
  options: ReportOptions = {},
): string {
  const lines: string[] = [];
  const kindLabel = (kind: string) => t(`common.folders.${kind}` as MessageKey);
  const status = (s: string) => t(`compare.status.${s}` as MessageKey);
  lines.push(`# ${t('compare.report.title')}`, '');
  lines.push(`- **A** (${t('compare.sideA')}) — ${labels.a}`);
  lines.push(`- **B** (${t('compare.sideB')}) — ${labels.b}`);
  if (options.date) lines.push(`- ${t('compare.report.date', { date: options.date })}`);
  lines.push('', `## ${t('compare.report.summary')}`, '');
  lines.push(`| | ${t('compare.report.objects')} |`, '|---|---:|');
  for (const s of ['only-a', 'only-b', 'changed', 'same'] as const)
    lines.push(`| ${status(s)} | ${diff.counts[s]} |`);

  for (const s of ['only-a', 'only-b'] as const) {
    const objects = diff.objects.filter((o) => o.status === s);
    if (!objects.length) continue;
    lines.push('', `## ${status(s)}`);
    for (const group of byKind(objects)) {
      lines.push('', `### ${kindLabel(group.kind)}`, '');
      for (const o of group.objects) lines.push(`- ${objectName(o)}`);
    }
  }

  const changed = diff.objects.filter((o) => o.status === 'changed');
  if (changed.length) {
    lines.push('', `## ${status('changed')}`);
    for (const group of byKind(changed)) {
      lines.push('', `### ${kindLabel(group.kind)}`);
      for (const o of group.objects) lines.push('', ...objectSection(o, t));
    }
  }

  const data = Object.entries(options.data ?? {})
    .map(([key, d]) => ({ object: diff.objects.find((o) => o.key === key), diff: d.diff }))
    .filter((d) => d.object && d.diff);
  if (data.length) {
    lines.push('', `## ${t('compare.views.data')}`, '');
    lines.push(
      `| ${t('compare.report.table')} | ${t('compare.data.same')} | ${t('compare.data.changed')} | ${t('compare.data.onlyA')} | ${t('compare.data.onlyB')} |`,
      '|---|---:|---:|---:|---:|',
    );
    for (const d of data)
      lines.push(
        `| ${cell(code(d.object!.name))} | ${d.diff!.same} | ${d.diff!.changed} | ${d.diff!.onlyA} | ${d.diff!.onlyB} |`,
      );
  }
  if (!changed.length && !diff.counts['only-a'] && !diff.counts['only-b'])
    lines.push('', t('compare.report.identical'));
  return `${lines.join('\n')}\n`;
}

/** Détail d'un objet modifié : colonnes, contraintes, commentaire, définition. */
function objectSection(o: ObjectDiff, t: Translate): string[] {
  const out = [`#### ${objectName(o)}`];
  const notes: string[] = [];
  if (o.columns.length) {
    out.push(
      '',
      `| ${t('compare.report.column')} | ${t('compare.report.change')} | A | B |`,
      '|---|---|---|---|',
    );
    for (const c of o.columns)
      out.push(
        `| ${cell(code(c.name))} | ${cell(columnChange(c, t))} | ${cell(columnText(c.a))} | ${cell(columnText(c.b))} |`,
      );
  }
  for (const c of o.constraints) notes.push(constraintChange(c, t));
  if (o.comment) notes.push(t('compare.report.comment'));
  if (o.source) notes.push(t('compare.report.source'));
  if (o.parent) notes.push(t('compare.report.parent'));
  if (notes.length) out.push('', ...notes.map((n) => `- ${n}`));
  return out;
}

function columnChange(c: ColumnChange, t: Translate) {
  if (c.status !== 'changed') return t(`compare.status.${c.status}`);
  return c.fields.map((f) => t(`compare.report.fields.${f}`)).join(', ');
}

function constraintChange(c: ConstraintChange, t: Translate) {
  const what = `${t(`compare.report.constraints.${c.kind}`)} ${code(c.name)}`;
  if (c.status !== 'changed') return `${what} — ${t(`compare.status.${c.status}`).toLowerCase()}`;
  return `${what} — ${c.fields.map((f) => t(`compare.report.constraintFields.${f}`)).join(', ')}`;
}
