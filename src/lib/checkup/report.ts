// Textes du bilan de santé : constats mis en forme (noms d'objets à part, pour l'interface et
// pour Markdown) et rapport Markdown exporté. Sans état, testé (`checkup.test.ts`).

import type { MessageKey, Translate } from '../../i18n';
import {
  CHECKUP_CATEGORIES,
  SEVERITIES,
  findingKey,
  summarize,
  type CheckupSummary,
  withoutIgnored,
  type CheckId,
  type CheckResult,
  type Finding,
  type Severity,
} from './model';
import type { CheckupDiff, FindingMark } from './history';
import { QUERY_CHECKS } from './queries';

/** Morceau d'un texte : texte simple, ou valeur d'un paramètre (nom d'objet, colonnes…). */
export type TextPart = { text: string } | { value: string };

/** Découpe un modèle (« Index {index} sur {table} ») autour de ses paramètres. */
export function textParts(template: string, params: Record<string, string>): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of template.matchAll(/\{(\w+)\}/g)) {
    const value = params[match[1]];
    if (value === undefined) continue;
    if (match.index > last) parts.push({ text: template.slice(last, match.index) });
    parts.push({ value });
    last = match.index + match[0].length;
  }
  if (last < template.length) parts.push({ text: template.slice(last) });
  return parts;
}

/** Clé du texte d'un constat. */
export const findingKeyText = (f: Pick<Finding, 'check' | 'variant'>) =>
  `checkup.checks.${f.check}.${f.variant}` as MessageKey;

/** Texte d'un constat en morceaux (modèle lu sans paramètres, puis rempli ici). */
export const findingParts = (t: Translate, f: Finding) => textParts(t(findingKeyText(f)), f.params);

/** Texte d'un constat en Markdown : noms en `code`. */
export const findingMarkdown = (t: Translate, f: Finding) =>
  findingParts(t, f)
    .map((p) => ('value' in p ? `\`${p.value}\`` : p.text))
    .join('');

/** Constats par gravité (« 2 critiques · 1 avertissement »), ou « Aucun constat ». */
export function summaryText(t: Translate, summary: CheckupSummary): string {
  const parts = SEVERITIES.filter((s) => summary.counts[s]).map((s) =>
    t(`checkup.counts.${s}`, { count: summary.counts[s] }),
  );
  return parts.length ? parts.join(' · ') : t('checkup.noFindings');
}

/**
 * Changements depuis un bilan précédent (« 2 nouveaux · 1 résolu »), « aucun changement », ou
 * rien de comparable.
 */
export function sinceText(t: Translate, diff: CheckupDiff): string {
  if (!diff.compared) return t('checkup.since.notCompared');
  const parts = (['added', 'resolved', 'worse', 'better'] as const)
    .map((k) => [k, k === 'resolved' ? diff.resolved.length : diff[k].length] as const)
    .filter(([, count]) => count > 0)
    .map(([k, count]) => t(`checkup.since.${k}`, { count }));
  return parts.length ? parts.join(' · ') : t('checkup.since.unchanged');
}

/** Marque d'une gravité dans un texte Markdown. */
export const SEVERITY_MARK: Record<Severity, string> = {
  critical: '🔴',
  warning: '🟠',
  info: '🔵',
};

export interface ReportInput {
  connection: string;
  schema: string;
  /** Date du bilan, déjà mise en forme. */
  date: string;
  results: CheckResult[];
  /** Motif d'un constat ignoré (chaîne vide : sans motif), `undefined` s'il ne l'est pas. */
  ignoredReason: (f: Finding) => string | undefined;
  /** Comparaison avec un bilan précédent (date déjà mise en forme). */
  since?: { date: string; diff: CheckupDiff; marks: Map<string, FindingMark> };
}

/** Rapport Markdown du bilan : résumé, constats par catégorie avec leurs scripts, ignorés. */
export function checkupMarkdown(t: Translate, input: ReportInput): string {
  const isIgnored = (f: Finding) => input.ignoredReason(f) !== undefined;
  const summary = summarize(input.results, isIgnored);
  const lines: string[] = [
    `# ${t('checkup.title', { schema: input.schema })}`,
    '',
    `${input.connection} · ${input.date}`,
    '',
    `**${summaryText(t, summary)}** — ${t('checkup.passedCount', { passed: summary.passed, total: summary.total })}${
      summary.unavailable
        ? ` · ${t('checkup.unavailableCount', { count: summary.unavailable })}`
        : ''
    }`,
  ];
  const since = input.since;
  if (since)
    lines.push('', `${t('checkup.since.title', { date: since.date })} ${sinceText(t, since.diff)}`);
  const mark = (f: Finding) => {
    const m = since?.marks.get(findingKey(f));
    return m ? ` _(${t(`checkup.since.marks.${m.kind}`)})_` : '';
  };
  const ignored: Finding[] = [];
  for (const category of CHECKUP_CATEGORIES) {
    const results = input.results.filter((r) => r.category === category);
    if (!results.length) continue;
    lines.push('', `## ${t(`checkup.categories.${category}`)}`);
    for (const r of results) {
      const split = withoutIgnored(r, isIgnored);
      ignored.push(...split.ignored);
      const title = t(`checkup.checks.${r.id}.title`);
      if (r.status === 'failed') {
        lines.push('', `### ⚪ ${title}`, '', `${t('checkup.failed')} ${r.error ?? ''}`.trim());
        continue;
      }
      if (r.status === 'unavailable') {
        lines.push('', `### ⚪ ${title}`, '', unavailableText(t, r));
        continue;
      }
      if (!split.kept.length) {
        lines.push('', `### ✅ ${title}`, '', t('checkup.passed'));
        continue;
      }
      lines.push(
        '',
        `### ${title} (${split.kept.length})`,
        '',
        t(`checkup.checks.${r.id}.why`),
        '',
      );
      for (const f of split.kept)
        lines.push(`- ${SEVERITY_MARK[f.severity]} ${findingMarkdown(t, f)}${mark(f)}`);
      const scripts = split.kept.flatMap((f) => (f.script ? [f.script] : []));
      if (scripts.length) lines.push('', '```sql', ...scripts, '```');
    }
  }
  if (since?.diff.resolved.length) {
    const count = since.diff.resolved.length;
    lines.push('', `## ${t('checkup.since.resolvedCount', { count, date: since.date })}`, '');
    for (const { finding } of since.diff.resolved)
      lines.push(`- ✅ ${findingMarkdown(t, finding)}`);
  }
  if (ignored.length) {
    lines.push('', `## ${t('checkup.ignored.title')}`, '');
    for (const f of ignored) {
      const reason = input.ignoredReason(f);
      lines.push(`- ${findingMarkdown(t, f)}${reason ? ` — ${reason}` : ''}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Pourquoi un contrôle n'a pas été vérifié : version trop ancienne, raison connue de
 * l'évaluation, ou lecture refusée (droits demandés par le contrôle, puis l'erreur lue).
 */
export function unavailableText(t: Translate, r: CheckResult): string {
  const detail =
    r.version !== undefined
      ? t('checkup.minVersion', { version: r.version })
      : r.reason
        ? t(`checkup.checks.${r.id}.${r.reason}` as MessageKey)
        : [
            hasRequires(r.id) ? t(`checkup.checks.${r.id}.requires` as MessageKey) : '',
            r.error ?? '',
          ]
            .filter(Boolean)
            .join(' ');
  return `${t('checkup.unavailable')} ${detail}`.trim();
}

/** Le contrôle déclare-t-il les droits qu'il demande ? (texte `requires`) */
const hasRequires = (id: CheckId) => QUERY_CHECKS.some((c) => c.id === id && c.requires);

/** Texte d'un constat sans mise en forme (commentaire d'un script). */
export const findingText = (t: Translate, f: Finding) =>
  findingParts(t, f)
    .map((p) => ('value' in p ? p.value : p.text))
    .join('');

/** Corrections de constats, en un script à relire : chacune précédée de son constat. */
export function checkScript(t: Translate, findings: Finding[]): string {
  const scripts = findings.flatMap((f) => (f.script ? [`-- ${findingText(t, f)}`, f.script] : []));
  return `-- ${t('checkup.scriptNote')}\n${scripts.join('\n')}\n`;
}
