import { motion } from 'motion/react';
import { Settings, Sparkles, Square, Undo2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { snippetRequest } from '../../lib/aiActions';
import { withoutFence } from '../../lib/assist';
import { backend } from '../../lib/backend';
import type { Provider } from '../../lib/types';
import { openAiSettings, streamAi, useAiReady } from '../../store/assist';
import { notify } from '../../store/toasts';
import { Spinner } from '../ui';

/**
 * « Écrire avec l'IA » dans la fenêtre d'un snippet : on décrit la requête voulue (ou la
 * modification de l'actuelle), l'IA l'écrit au fil de l'eau dans l'éditeur du snippet, avec des
 * champs `${nom}` pour les valeurs à saisir après l'insertion. `tabId` : onglet dont la base
 * correspond au snippet (l'IA voit la structure de son schéma) ; sinon seul le type de base
 * visé lui est donné. Rien n'est enregistré : l'utilisateur relit, puis enregistre.
 */
export function SnippetAi({
  tabId,
  provider,
  sql,
  onSql,
  onWriting,
  onDone,
  onClose,
}: {
  tabId?: string;
  provider: Provider | null;
  sql: string;
  /** Texte reçu, à mettre dans l'éditeur du snippet. */
  onSql: (sql: string) => void;
  /** Rédaction en cours (l'éditeur est alors en lecture seule). */
  onWriting: (on: boolean) => void;
  /** Proposition terminée : la demande, pour nommer un snippet encore sans nom. */
  onDone: (instruction: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const ready = useAiReady();
  const [instruction, setInstruction] = useState('');
  const [running, setRunning] = useState<string | null>(null);
  // Texte d'avant la proposition, pour « Revenir au texte précédent ».
  const [previous, setPrevious] = useState<string | null>(null);
  const job = useRef<string | null>(null);
  useEffect(() => {
    return () => {
      if (job.current) void backend.aiCancel(job.current);
    };
  }, []);

  const generate = async () => {
    const wanted = instruction.trim();
    if (running || !wanted) return;
    const before = sql;
    const opId = crypto.randomUUID();
    job.current = opId;
    setRunning(opId);
    setPrevious(null);
    onWriting(true);
    try {
      const request = await snippetRequest(tabId, provider, wanted, before);
      const result = await streamAi(
        (op) => backend.aiSql(request, op),
        (text) => onSql(withoutFence(text)),
        opId,
      );
      const proposed = withoutFence(result.text).trimEnd();
      if (proposed) {
        onSql(`${proposed}\n`);
        setPrevious(before);
        onDone(wanted);
      } else {
        onSql(before);
      }
    } catch (error) {
      onSql(before);
      notify.error(t('assist.sql.failed'), error);
    } finally {
      job.current = null;
      setRunning(null);
      onWriting(false);
    }
  };

  return (
    // Astuce React : `motion.div` anime l'ouverture (hauteur `auto` comprise).
    <motion.div
      className="ai-write snippet-ai"
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.16 }}
    >
      <div className="ai-write-head">
        <Sparkles size={14} />
        <span className="grow">
          {t(sql.trim() ? 'snippets.ai.titleEdit' : 'snippets.ai.title')}
        </span>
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
              void generate();
            }}
          >
            <textarea
              className="textarea"
              rows={2}
              autoFocus
              value={instruction}
              placeholder={t('snippets.ai.placeholder')}
              aria-label={t('snippets.ai.title')}
              disabled={!!running}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void generate();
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
              <button type="submit" className="btn small primary" disabled={!instruction.trim()}>
                <Sparkles size={14} /> {t('assist.write.generate')}
              </button>
            )}
          </form>
          {running ? (
            <p className="faint ai-write-note">
              <Spinner size={12} /> {t('assist.write.writing')}
            </p>
          ) : previous !== null ? (
            <div className="ai-write-proposed">
              <span className="grow">{t('snippets.ai.proposed')}</span>
              <button
                type="button"
                className="btn small ghost"
                onClick={() => {
                  onSql(previous);
                  setPrevious(null);
                }}
              >
                <Undo2 size={14} /> {t('assist.sql.undo')}
              </button>
            </div>
          ) : (
            <p className="faint ai-write-note">
              {t(tabId ? 'snippets.ai.desc' : 'snippets.ai.descNoSchema', { field: '${name}' })}
            </p>
          )}
        </>
      )}
    </motion.div>
  );
}
