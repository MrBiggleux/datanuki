import { motion } from 'motion/react';
import { ListChecks, RotateCcw, ShieldCheck, Square, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useT } from '../../i18n';
import type { Dialect } from '../../lib/sql/dialect';
import { AiAnswerView } from '../AiAnswerView';
import { Spinner } from '../ui';

/** Réponse de l'IA sur un modèle : relecture, ou changements de la mise à jour expliqués. */
export interface ModelAnswer {
  kind: 'review-model' | 'explain-changes';
  text: string;
  /** Opération en cours (flux), `null` une fois la réponse complète. */
  opId: string | null;
  cancelled?: boolean;
}

/**
 * Réponse de l'IA dans la fenêtre du modèle Entity Framework : elle arrive au fil de l'eau ;
 * ses blocs SQL (clé étrangère à ajouter…) se copient, rien n'est exécuté.
 */
export function ModelAiAnswer({
  answer,
  dialect,
  onStop,
  onAgain,
  onClose,
}: {
  answer: ModelAnswer;
  dialect: Dialect;
  onStop: () => void;
  onAgain: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const Icon = answer.kind === 'review-model' ? ShieldCheck : ListChecks;
  // Réponse amenée sous les yeux à chaque demande (elle arrive en bas de la fenêtre).
  const ref = useRef<HTMLDivElement>(null);
  const opId = answer.opId;
  useEffect(() => {
    if (opId) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [opId]);
  return (
    <motion.div
      ref={ref}
      className="edmx-ai"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
    >
      <div className="edmx-ai-head">
        <Icon size={14} />
        <strong className="grow">{t(`assist.design.kinds.${answer.kind}`)}</strong>
        {answer.opId ? (
          <button type="button" className="btn small" onClick={onStop}>
            <Square size={11} /> {t('assist.panel.stop')}
          </button>
        ) : (
          <button
            type="button"
            className="icon-btn small"
            title={t('assist.panel.again')}
            aria-label={t('assist.panel.again')}
            onClick={onAgain}
          >
            <RotateCcw size={13} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn small"
          title={t('assist.panel.remove')}
          aria-label={t('assist.panel.remove')}
          disabled={!!answer.opId}
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>
      {answer.text ? (
        <AiAnswerView text={answer.text} dialect={dialect} />
      ) : (
        <p className="faint edmx-ai-note">
          <Spinner size={12} /> {t('assist.panel.writing')}
        </p>
      )}
      {answer.cancelled && <p className="faint edmx-ai-note">{t('assist.panel.cancelled')}</p>}
      <p className="faint edmx-ai-note">{t('assist.design.note')}</p>
    </motion.div>
  );
}
