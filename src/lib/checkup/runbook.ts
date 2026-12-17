// Runbook de remédiation d'un bilan de santé (#110, #38) : pour chaque contrôle en défaut, du
// plus grave au moins grave, un document « vérifier, corriger, contrôler » ouvert comme
// runbook (`lib/runbook.ts`) : la requête du contrôle pour vérifier, les corrections des
// constats à relire, puis le contrôle. Rien n'est exécuté ici : sans état, testé
// (`runbook.test.ts`).

import type { Translate } from '../../i18n';
import { RUNBOOK_MARK } from '../runbook';
import type { FindingMark } from './history';
import {
  CHECKUP_CATEGORIES,
  findingKey,
  inlineCheckSql,
  severityRank,
  summarize,
  withoutIgnored,
  type CheckContext,
  type CheckResult,
  type Finding,
} from './model';
import { QUERY_CHECKS } from './queries';
import { SEVERITY_MARK, findingMarkdown, findingText, summaryText } from './report';

export interface RemediationInput {
  connection: string;
  schema: string;
  /** Date du bilan, déjà mise en forme. */
  date: string;
  results: CheckResult[];
  isIgnored: (f: Finding) => boolean;
  /** Base du bilan : requêtes de vérification écrites comme celles du bilan. */
  context: CheckContext;
  /** Marques depuis un bilan précédent (« Nouveau », « Aggravé »…), s'il y en a un. */
  marks?: Map<string, FindingMark>;
}

/** Une étape du runbook : un contrôle et ses constats gardés (ignorés exclus). */
export interface RemediationStep {
  result: CheckResult;
  findings: Finding[];
}

/**
 * Étapes du runbook : contrôles avec des constats gardés, du plus grave au moins grave, puis
 * dans l'ordre des catégories du bilan.
 */
export function remediationSteps(
  results: CheckResult[],
  isIgnored: (f: Finding) => boolean,
): RemediationStep[] {
  const worst = (s: RemediationStep) =>
    Math.min(...s.findings.map((f) => severityRank(f.severity)));
  const category = (s: RemediationStep) => CHECKUP_CATEGORIES.indexOf(s.result.category);
  return results
    .filter((r) => r.status === 'findings')
    .map((result) => ({ result, findings: withoutIgnored(result, isIgnored).kept }))
    .filter((s) => s.findings.length > 0)
    .sort((a, b) => worst(a) - worst(b) || category(a) - category(b));
}

/** Bloc SQL du runbook : clôture plus longue que toute suite d'accents graves du texte. */
export function sqlFence(sql: string): string {
  const longest = Math.max(0, ...[...sql.matchAll(/`{3,}/g)].map((m) => m[0].length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}sql\n${sql.replace(/\n+$/, '')}\n${fence}`;
}

/** Requête de vérification d'un contrôle par requête (marquée comme dans le bilan). */
function verifySql(result: CheckResult, context: CheckContext): string | null {
  const check = QUERY_CHECKS.find((c) => c.id === result.id);
  return check ? inlineCheckSql(check, context) : null;
}

/** Texte du runbook de remédiation (Markdown marqué, ouvert comme runbook). */
export function remediationRunbook(t: Translate, input: RemediationInput): string {
  const steps = remediationSteps(input.results, input.isIgnored);
  const summary = summarize(input.results, input.isIgnored);
  const lines: string[] = [
    RUNBOOK_MARK,
    `# ${t('checkup.runbook.title', { schema: input.schema })}`,
    '',
    `${input.connection} · ${input.date} · **${summaryText(t, summary)}**`,
    '',
    t('checkup.runbook.intro'),
    '',
    `> ${t('checkup.runbook.transaction')}`,
  ];
  const mark = (f: Finding) => {
    const m = input.marks?.get(findingKey(f));
    return m ? ` _(${t(`checkup.since.marks.${m.kind}`)})_` : '';
  };
  steps.forEach(({ result, findings }, i) => {
    const worst = findings.reduce(
      (w, f) => (severityRank(f.severity) < severityRank(w) ? f.severity : w),
      findings[0].severity,
    );
    lines.push(
      '',
      `## ${i + 1}. ${SEVERITY_MARK[worst]} ${t(`checkup.checks.${result.id}.title`)}`,
      '',
      t(`checkup.checks.${result.id}.why`),
      '',
      ...findings.map((f) => `- ${SEVERITY_MARK[f.severity]} ${findingMarkdown(t, f)}${mark(f)}`),
    );
    const verify = verifySql(result, input.context);
    if (verify)
      lines.push(
        '',
        `### ${t('checkup.runbook.check')}`,
        '',
        t('checkup.runbook.checkHint'),
        '',
        sqlFence(verify),
      );
    lines.push('', `### ${t('checkup.runbook.fix')}`, '');
    const fixed = findings.filter((f) => f.script);
    if (fixed.length) {
      if (fixed.length < findings.length) lines.push(t('checkup.runbook.partial'), '');
      lines.push(
        sqlFence(fixed.map((f) => `-- ${findingText(t, f)}\n${f.script ?? ''}`).join('\n')),
      );
    } else lines.push(t('checkup.runbook.manual'));
    lines.push(
      '',
      `### ${t('checkup.runbook.control')}`,
      '',
      t(verify ? 'checkup.runbook.controlQuery' : 'checkup.runbook.controlStructure'),
    );
  });
  lines.push('', '---', '', t('checkup.runbook.end'));
  return `${lines.join('\n')}\n`;
}
