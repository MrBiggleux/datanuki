// Bilan de santé (#110) et IA : textes envoyés au modèle pour expliquer un constat ou
// résumer un bilan en plan d'action. Sans état, testé (`ai.test.ts`).
//
// Les règles détectent, l'IA explique et priorise. Rien de ce qui part ne porte de données :
// les contrôles ne rendent que des noms d'objets, des réglages et des mesures, sauf le texte
// des requêtes coûteuses (lu dans le cache du serveur, avec les valeurs de l'application) :
// ses littéraux sont remplacés par `?` (`stripLiterals`). Textes en anglais : la consigne du
// modèle l'est aussi, la réponse vient dans la langue de l'utilisateur.

import { translate, type MessageKey, type Translate } from '../../i18n';
import type { Dialect } from '../sql/dialect';
import { stripLiterals } from '../sql/literals';
import { canApply } from './fixes';
import type { CheckupDiff } from './history';
import {
  findingKey,
  severityRank,
  withoutIgnored,
  type CheckId,
  type CheckResult,
  type CheckupCategory,
  type Finding,
} from './model';
import { findingText, unavailableText } from './report';

const en: Translate = (key, params) => translate('en', key, params);

/** Paramètres de constat qui portent du texte SQL. */
const SQL_PARAMS: readonly string[] = ['excerpt'];
/**
 * Contrôles dont le script reprend le texte d'une requête (EXPLAIN de PostgreSQL) ; ceux de
 * SQL Server et d'Oracle ne citent que son identifiant (query_hash, sql_id), gardé tel quel.
 */
const SQL_SCRIPTS: ReadonlySet<CheckId> = new Set(['pgTopSql']);

/** Constat tel qu'il peut partir vers un modèle : texte des requêtes sans ses littéraux. */
export function withoutData(finding: Finding, dialect: Dialect): Finding {
  const params = Object.fromEntries(
    Object.entries(finding.params).map(([key, value]) => [
      key,
      SQL_PARAMS.includes(key) ? stripLiterals(value, dialect) : value,
    ]),
  );
  const script =
    finding.script && SQL_SCRIPTS.has(finding.check)
      ? stripLiterals(finding.script, dialect)
      : finding.script;
  return { ...finding, params, script };
}

const title = (id: CheckId) => en(`checkup.checks.${id}.title` as MessageKey);

/** Un constat, pour l'expliquer : contrôle, pourquoi il compte, constat, correction proposée. */
export function findingBrief(finding: Finding, category: CheckupCategory, dialect: Dialect) {
  const f = withoutData(finding, dialect);
  const where = [
    `schema \`${f.schema}\``,
    f.table && `table \`${f.table}\``,
    f.object && `object \`${f.object}\``,
  ]
    .filter(Boolean)
    .join(', ');
  const lines = [
    `Check: ${title(f.check)} (category: ${en(`checkup.categories.${category}`)})`,
    `Why it matters: ${en(`checkup.checks.${f.check}.why` as MessageKey)}`,
    `Severity: ${f.severity}`,
    `Where: ${where}`,
    `Finding: ${findingText(en, f)}`,
  ];
  if (f.script)
    lines.push(
      '',
      canApply(finding)
        ? 'Proposed fix (Datanuki can apply it after a confirmation, on a separate auto-commit session):'
        : 'Proposed fix (a script for the user to review and run):',
      f.script,
    );
  else lines.push('', 'No fix script is proposed for this finding.');
  return lines.join('\n');
}

/** Constats envoyés au plus pour un résumé (les plus graves d'abord). */
export const SUMMARY_FINDINGS = 60;

/** Constats résolus cités au plus dans un résumé. */
const SINCE_RESOLVED = 10;

/** Marques des constats nouveaux, aggravés ou améliorés depuis le bilan précédent (par clé). */
function sinceMarks(diff: CheckupDiff): Map<string, string> {
  const marks = new Map<string, string>();
  for (const f of diff.added) marks.set(findingKey(f), ' [new since the previous health check]');
  for (const kind of ['worse', 'better'] as const)
    for (const { finding, before } of diff[kind])
      marks.set(
        findingKey(finding),
        ` [${kind} since the previous health check: was ${before.severity}]`,
      );
  return marks;
}

/** Script sur une ligne, borné : le résumé en cite le début. */
const scriptLine = (script: string, max = 200) => {
  const line = script.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

/**
 * Un bilan, pour le résumer : constats (hors ignorés) du plus grave au moins grave avec leur
 * correction, contrôles sans constat, non vérifiés (et pourquoi), en échec.
 */
export function summaryBrief(
  results: readonly CheckResult[],
  isIgnored: (f: Finding) => boolean,
  dialect: Dialect,
  options: {
    /** Constats envoyés au plus. */
    max?: number;
    /** Comparaison avec le bilan précédent (date ISO) : constats marqués, résolus cités. */
    since?: { date: string; diff: CheckupDiff };
  } = {},
): string {
  const { max = SUMMARY_FINDINGS, since } = options;
  const marks = since ? sinceMarks(since.diff) : null;
  const kept: { finding: Finding; category: CheckupCategory }[] = [];
  let ignored = 0;
  const passed: string[] = [];
  const unavailable: string[] = [];
  const failed: string[] = [];
  for (const r of results) {
    if (r.status === 'failed') failed.push(title(r.id));
    else if (r.status === 'unavailable')
      unavailable.push(`${title(r.id)}: ${unavailableText(en, r)}`);
    else {
      const split = withoutIgnored(r, isIgnored);
      ignored += split.ignored.length;
      if (!split.kept.length) passed.push(title(r.id));
      for (const finding of split.kept) kept.push({ finding, category: r.category });
    }
  }
  // Tri stable : gravité, puis ordre du bilan.
  kept.sort((a, b) => severityRank(a.finding.severity) - severityRank(b.finding.severity));
  const lines: string[] = [`Findings (${kept.length}, most severe first):`];
  for (const { finding, category } of kept.slice(0, max)) {
    const f = withoutData(finding, dialect);
    lines.push(
      `- [${f.severity}] ${title(f.check)} (${category}): ${findingText(en, f)}${marks?.get(findingKey(finding)) ?? ''}`,
    );
    if (f.script)
      lines.push(
        `  Fix${canApply(finding) ? ' (can be applied from Datanuki)' : ''}: ${scriptLine(f.script)}`,
      );
  }
  if (kept.length > max) lines.push(`- … and ${kept.length - max} more, less severe findings.`);
  if (!kept.length) lines.push('- none');
  if (since) {
    const d = since.diff;
    lines.push(
      '',
      d.compared
        ? `Compared with the previous health check (${since.date}): ${d.added.length} new, ${d.resolved.length} resolved, ${d.worse.length} worse, ${d.better.length} better.`
        : `Previous health check (${since.date}): no check was read both times.`,
    );
    for (const { finding } of d.resolved.slice(0, SINCE_RESOLVED))
      lines.push(`- resolved: ${title(finding.check)}: ${findingText(en, finding)}`);
    if (d.resolved.length > SINCE_RESOLVED)
      lines.push(`- … and ${d.resolved.length - SINCE_RESOLVED} more resolved.`);
  }
  if (ignored) lines.push('', `Findings set aside by the user (not listed): ${ignored}.`);
  if (passed.length) lines.push('', `Checks without findings: ${passed.join('; ')}.`);
  if (unavailable.length) lines.push('', 'Checks not run:', ...unavailable.map((u) => `- ${u}`));
  if (failed.length) lines.push('', `Checks that failed: ${failed.join('; ')}.`);
  return lines.join('\n');
}
