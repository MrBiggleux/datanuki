import { motion } from 'motion/react';
import { Settings, Sparkles, Square, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';
import { pickObjects, type PickObject } from '../lib/aiActions';
import type { PickResult } from '../lib/aiModel';
import { backend } from '../lib/backend';
import type { AiPickTarget } from '../lib/types';
import { openAiSettings, useAiReady } from '../store/assist';
import { notify } from '../store/toasts';
import { Spinner } from './ui';

/**
 * « Choisir avec l'IA » : on décrit le modèle Entity Framework ou le diagramme voulu, l'IA
 * coche les tables et vues (et, pour un modèle, les fonctions et procédures) parmi celles
 * proposées. Rien n'est enregistré : l'utilisateur relit les cases avant de générer.
 */
export function AiPickForm({
  tabId,
  target,
  candidates,
  current,
  onPick,
  onClose,
}: {
  tabId: string;
  target: AiPickTarget;
  candidates: PickObject[];
  /** Clés déjà cochées. */
  current: string[];
  onPick: (result: PickResult) => void;
  onClose: () => void;
}) {
  const t = useT();
  const ready = useAiReady();
  const [instruction, setInstruction] = useState('');
  const [running, setRunning] = useState<string | null>(null);
  const [done, setDone] = useState<PickResult | null>(null);
  // Astuce React : une ref garde l'opération en cours sans provoquer de rendu ; l'effet sans
  // dépendance l'arrête quand le formulaire disparaît (fenêtre fermée en cours de route).
  const job = useRef<string | null>(null);
  useEffect(() => {
    return () => {
      if (job.current) void backend.aiCancel(job.current);
    };
  }, []);

  const pick = async () => {
    if (running || !instruction.trim() || !candidates.length) return;
    const opId = crypto.randomUUID();
    job.current = opId;
    setRunning(opId);
    setDone(null);
    try {
      const result = await pickObjects(
        tabId,
        { instruction: instruction.trim(), target, candidates, current },
        opId,
      );
      if (result && job.current === opId) {
        onPick(result);
        setDone(result);
      }
    } catch (error) {
      notify.error(t('assist.design.pickFailed'), error);
    } finally {
      if (job.current === opId) job.current = null;
      setRunning(null);
    }
  };

  return (
    <motion.div
      className="ai-write ai-pick"
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.16 }}
    >
      <div className="ai-write-head">
        <Sparkles size={14} />
        <span className="grow">{t('assist.design.pickTitle')}</span>
        <button
          type="button"
          className="icon-btn small"
          title={t('assist.write.close')}
          aria-label={t('assist.write.close')}
          disabled={!!running}
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>
      {!ready ? (
        <div className="ai-write-setup">
          <span className="grow faint">{t('assist.write.setup')}</span>
          <button type="button" className="btn small" onClick={openAiSettings}>
            <Settings size={14} /> {t('assist.write.openSettings')}
          </button>
        </div>
      ) : (
        <>
          <form
            className="ai-write-form"
            onSubmit={(e) => {
              e.preventDefault();
              void pick();
            }}
          >
            <textarea
              className="textarea"
              rows={2}
              autoFocus
              // Échap ferme le formulaire, pas la fenêtre qui le contient.
              data-own-escape
              value={instruction}
              placeholder={t(
                target === 'model'
                  ? 'assist.design.pickPlaceholder'
                  : 'assist.design.pickDiagramPlaceholder',
              )}
              aria-label={t('assist.design.pickTitle')}
              disabled={!!running}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void pick();
                } else if (e.key === 'Escape' && !running) {
                  e.preventDefault();
                  onClose();
                }
              }}
            />
            {running ? (
              <button
                type="button"
                className="btn small"
                onClick={() => void backend.aiCancel(running)}
              >
                <Square size={11} /> {t('assist.write.stop')}
              </button>
            ) : (
              <button
                type="submit"
                className="btn small primary"
                disabled={!instruction.trim() || !candidates.length}
              >
                <Sparkles size={14} /> {t('assist.design.pick')}
              </button>
            )}
          </form>
          {running ? (
            <p className="faint ai-write-note">
              <Spinner size={12} /> {t('assist.design.picking')}
            </p>
          ) : done ? (
            <p className="ai-write-note ai-pick-done">
              {t('assist.design.picked', { count: done.keys.length })}
              {done.note ? ` ${done.note}` : ''}
              {done.unknown.length > 0 &&
                ` ${t('assist.design.unknown', { names: done.unknown.join(', ') })}`}
            </p>
          ) : (
            <p className="faint ai-write-note">{t('assist.design.pickDesc')}</p>
          )}
        </>
      )}
    </motion.div>
  );
}
