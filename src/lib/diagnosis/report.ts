// Diagnostic guidé : libellés des lectures et rapport en Markdown (copié depuis la feuille).
// Sans état, testé (`report.test.ts`).

import type { MessageKey, Translate } from '../../i18n';
import type { DiagnosisRun } from '../../store/diagnosis';
import { READ_TOOLS, type DiagnosisToolId } from './tools';

/** Nom affiché d'une lecture : titre du contrôle du bilan, ou de la lecture. */
export const toolLabel = (t: Translate, id: DiagnosisToolId) =>
  (READ_TOOLS as readonly string[]).includes(id)
    ? t(`diagnosis.tools.${id}` as MessageKey)
    : t(`checkup.checks.${id}.title` as MessageKey);

/** Rapport d'un diagnostic : symptôme, lectures de chaque étape, puis le diagnostic. */
export function diagnosisMarkdown(
  t: Translate,
  run: Pick<DiagnosisRun, 'symptom' | 'steps' | 'answer' | 'startedAt'>,
  connection: string,
  date: string,
): string {
  const lines = [
    `# ${t('diagnosis.report.title', { connection })}`,
    '',
    t('diagnosis.report.at', { date }),
    '',
    `## ${t('diagnosis.report.symptom')}`,
    '',
    run.symptom,
    '',
    `## ${t('diagnosis.report.readings')}`,
    '',
  ];
  if (!run.steps.length) lines.push(t('diagnosis.report.noReading'), '');
  run.steps.forEach((step, i) => {
    lines.push(
      `### ${t('diagnosis.step', { n: i + 1 })}${step.reason ? ` — ${step.reason}` : ''}`,
      '',
    );
    if (step.state === 'declined') lines.push(t('diagnosis.declined'));
    else
      for (const tool of step.tools)
        lines.push(
          `- ${t('diagnosis.report.line', {
            label: toolLabel(t, tool.tool),
            value:
              tool.already !== undefined
                ? t('diagnosis.already', { n: tool.already })
                : (tool.summary ?? ''),
          })}`,
        );
    if (step.unknown.length)
      lines.push(`- ${t('diagnosis.unknown', { tools: step.unknown.join(', ') })}`);
    lines.push('');
  });
  if (run.answer) lines.push(`## ${t('diagnosis.diagnosis')}`, '', run.answer.trim(), '');
  return `${lines.join('\n').trimEnd()}\n`;
}
