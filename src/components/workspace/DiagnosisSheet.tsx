import { AnimatePresence, motion } from 'motion/react';
import {
  Ban,
  Check,
  ChevronRight,
  CircleDashed,
  ClipboardCopy,
  Play,
  ShieldAlert,
  SkipForward,
  Sparkles,
  Square,
  Stethoscope,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocale, useT } from '../../i18n';
import { findingText } from '../../lib/checkup/report';
import { toolLabel } from '../../lib/diagnosis/report';
import { diagnosisSupported, looksLikeRequest } from '../../lib/diagnosis/tools';
import {
  answerStep,
  copyDiagnosis,
  diagnosisKey,
  openDiagnosisSql,
  startDiagnosis,
  stopDiagnosis,
} from '../../lib/diagnosisActions';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import { openAiSettings, useAiEnabled } from '../../store/assist';
import { useDiagnosis, type DiagnosisStep, type ToolRun } from '../../store/diagnosis';
import { useSessions } from '../../store/sessions';
import { useSheetValue } from '../../store/tabs';
import { AiAnswerView } from '../AiAnswerView';
import { Spinner } from '../ui';

/** Exemples de symptômes proposés sous le champ (texte de l'interface). */
const EXAMPLES = ['slow', 'locks', 'storage', 'jobs'] as const;

/**
 * Feuille « Diagnostic guidé » (#110) : un symptôme, puis les étapes de l'agent (ce qu'il veut
 * vérifier, les lectures faites et leur résultat, ce qui a été envoyé au modèle) et son
 * diagnostic. Sur une connexion de production, chaque étape attend l'accord de l'utilisateur.
 */
export function DiagnosisSheet({
  tabId,
  sheetId,
  schema,
}: {
  tabId: string;
  sheetId: string;
  schema: string;
}) {
  const t = useT();
  const locale = useLocale();
  const key = diagnosisKey(tabId, sheetId);
  const run = useDiagnosis((s) => s.runs[key]);
  const provider = useSessions((s) => s.byTab[tabId]?.info?.provider);
  const saved = useSheetValue(tabId, sheetId, (s) => s.diagnosis?.symptom) ?? '';
  const ai = useAiEnabled();
  // Astuce React : l'état local part du symptôme gardé avec la feuille, puis vit sa vie ; il
  // n'est réécrit dans la feuille qu'au lancement du diagnostic.
  const [symptom, setSymptom] = useState(saved);
  const busy = !!run?.op;
  const dialect = provider ? PROVIDER_DIALECTS[provider] : 'sql';

  // Feuille fermée : diagnostic arrêté et oublié.
  useEffect(() => {
    return () => {
      void stopDiagnosis(tabId, sheetId);
      useDiagnosis.getState().clear(diagnosisKey(tabId, sheetId));
    };
  }, [tabId, sheetId]);

  const start = () => void startDiagnosis(tabId, sheetId, symptom);
  const streaming = run?.phase === 'thinking' ? run.streaming : '';
  const choosing = run?.phase === 'thinking' && looksLikeRequest(streaming);
  const elapsed =
    run?.finishedAt !== undefined
      ? Math.round((run.finishedAt - run.startedAt) / 100) / 10
      : undefined;

  return (
    <div className="designer-sheet diagnosis-sheet">
      <div className="designer-sheet-title">
        <Stethoscope size={16} />
        <span className="ellipsis">{t('diagnosis.title')}</span>
        <span className="faint ellipsis">{schema}</span>
      </div>
      <div className="designer-sheet-body">
        {provider && !diagnosisSupported(provider) ? (
          <p className="faint">{t('diagnosis.unsupported')}</p>
        ) : (
          <>
            <p className="faint diagnosis-intro">{t('diagnosis.intro')}</p>
            {!ai && (
              <div className="diagnosis-notice">
                <Sparkles size={14} />
                <span>{t('diagnosis.aiOff')}</span>
                <button type="button" className="btn small" onClick={openAiSettings}>
                  {t('diagnosis.openSettings')}
                </button>
              </div>
            )}
            <div className="diagnosis-symptom">
              <textarea
                className="textarea"
                value={symptom}
                rows={3}
                placeholder={t('diagnosis.placeholder')}
                aria-label={t('diagnosis.report.symptom')}
                disabled={busy}
                onChange={(e) => setSymptom(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && symptom.trim() && ai) {
                    e.preventDefault();
                    start();
                  }
                }}
              />
              <div className="diagnosis-symptom-bar">
                <span className="faint">{t('diagnosis.examplesLabel')}</span>
                {EXAMPLES.map((example) => (
                  <button
                    key={example}
                    type="button"
                    className="chip"
                    disabled={busy}
                    onClick={() => setSymptom(t(`diagnosis.examples.${example}`))}
                  >
                    {t(`diagnosis.examples.${example}`)}
                  </button>
                ))}
                <span className="grow" />
                {busy ? (
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => void stopDiagnosis(tabId, sheetId)}
                  >
                    <Square size={13} /> {t('diagnosis.stop')}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn small primary"
                    disabled={!symptom.trim() || !ai}
                    onClick={start}
                  >
                    <Play size={13} /> {t(run ? 'diagnosis.restart' : 'diagnosis.start')}
                  </button>
                )}
              </div>
              {run?.production && (
                <p className="diagnosis-production">
                  <ShieldAlert size={13} /> {t('diagnosis.production')}
                </p>
              )}
            </div>

            {run && (
              <ol className="diagnosis-steps">
                <AnimatePresence initial={false}>
                  {run.steps.map((step, i) => (
                    <motion.li
                      key={step.id}
                      layout
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.22 }}
                    >
                      <StepCard step={step} n={i + 1} onAnswer={(ok) => answerStep(key, ok)} />
                    </motion.li>
                  ))}
                  {run.phase === 'thinking' && (
                    <motion.li
                      key="thinking"
                      layout
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                    >
                      {choosing ? (
                        <p className="diagnosis-thinking">
                          <Spinner size={13} /> {t('diagnosis.thinking')}
                        </p>
                      ) : (
                        <div className="diagnosis-answer writing">
                          <p className="diagnosis-thinking">
                            <Spinner size={13} /> {t('diagnosis.writing')}
                          </p>
                          <AiAnswerView text={streaming} dialect={dialect} />
                        </div>
                      )}
                    </motion.li>
                  )}
                </AnimatePresence>
              </ol>
            )}

            {run?.answer && (
              <motion.section
                className="diagnosis-answer"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
              >
                <header>
                  <Sparkles size={14} />
                  <h3>{t('diagnosis.diagnosis')}</h3>
                  <span className="faint">
                    {t('diagnosis.steps', { count: run.steps.length })}
                    {elapsed !== undefined &&
                      ` · ${t('diagnosis.seconds', { seconds: elapsed.toLocaleString(locale) })}`}
                  </span>
                  <span className="grow" />
                  <button
                    type="button"
                    className="icon-btn"
                    title={t('diagnosis.copy')}
                    aria-label={t('diagnosis.copy')}
                    onClick={() => void copyDiagnosis(tabId, sheetId)}
                  >
                    <ClipboardCopy size={14} />
                  </button>
                </header>
                <AiAnswerView
                  text={run.answer}
                  dialect={dialect}
                  actions={{ insert: (sql) => openDiagnosisSql(tabId, sql) }}
                />
              </motion.section>
            )}
            {run?.phase === 'stopped' && <p className="faint">{t('diagnosis.stopped')}</p>}
            {run?.phase === 'failed' && (
              <p className="diagnosis-error">
                <TriangleAlert size={13} /> {t('diagnosis.failed', { error: run.error ?? '' })}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Une étape : ce que l'IA veut vérifier, l'accord attendu (production), les lectures. */
function StepCard({
  step,
  n,
  onAnswer,
}: {
  step: DiagnosisStep;
  n: number;
  onAnswer: (ok: boolean) => void;
}) {
  const t = useT();
  return (
    <div className={`diagnosis-step state-${step.state}`}>
      <div className="diagnosis-step-head">
        <span className="diagnosis-step-n">{t('diagnosis.step', { n })}</span>
        {step.reason && <span className="diagnosis-reason">{step.reason}</span>}
      </div>
      <ul className="diagnosis-tools">
        {step.tools.map((tool) => (
          <ToolRow key={tool.tool} tool={tool} declined={step.state === 'declined'} />
        ))}
      </ul>
      {step.unknown.length > 0 && (
        <p className="faint diagnosis-unknown">
          <Ban size={12} /> {t('diagnosis.unknown', { tools: step.unknown.join(', ') })}
        </p>
      )}
      {step.state === 'approval' && (
        <div className="diagnosis-approval">
          <ShieldAlert size={14} />
          <span>{t('diagnosis.approvalHint')}</span>
          <button type="button" className="btn small" onClick={() => onAnswer(false)}>
            {t('diagnosis.conclude')}
          </button>
          <button type="button" className="btn small primary" onClick={() => onAnswer(true)}>
            <Play size={13} /> {t('diagnosis.approve')}
          </button>
        </div>
      )}
      {step.state === 'declined' && <p className="faint">{t('diagnosis.declined')}</p>}
    </div>
  );
}

/** Une lecture : état, nom, résumé ; déplier montre les constats et ce qui a été envoyé. */
function ToolRow({ tool, declined }: { tool: ToolRun; declined: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const findings = (tool.checks ?? []).flatMap((r) => r.findings);
  const detail = !!tool.sent;
  const icon =
    tool.state === 'reading' ? (
      <Spinner size={12} />
    ) : tool.state === 'done' ? (
      <Check size={13} />
    ) : tool.state === 'failed' ? (
      <TriangleAlert size={13} />
    ) : tool.state === 'skipped' ? (
      <SkipForward size={13} />
    ) : (
      <CircleDashed size={13} />
    );
  return (
    <li className={`diagnosis-tool state-${declined ? 'declined' : tool.state}`}>
      <button
        type="button"
        className="diagnosis-tool-head"
        disabled={!detail}
        aria-expanded={detail ? open : undefined}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight size={12} className={open ? 'rotated' : detail ? '' : 'hidden'} />
        <span className="diagnosis-tool-icon">{icon}</span>
        <span className="diagnosis-tool-name">{toolLabel(t, tool.tool)}</span>
        <span className="faint ellipsis">
          {tool.already !== undefined
            ? t('diagnosis.already', { n: tool.already })
            : (tool.summary ?? '')}
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && detail && (
          <motion.div
            className="diagnosis-tool-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            {findings.length > 0 && (
              <ul className="diagnosis-findings">
                {findings.map((f, i) => (
                  <li key={i} className={`severity-${f.severity}`}>
                    {findingText(t, f)}
                  </li>
                ))}
              </ul>
            )}
            <p className="faint diagnosis-sent-label" title={t('diagnosis.sentHint')}>
              {t('diagnosis.sent')}
            </p>
            <pre className="diagnosis-sent">{tool.sent}</pre>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}
