import { motion } from 'motion/react';
import { Layers, Settings, Sparkles, Square, Undo2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { samplesFor, writeRequest } from '../../lib/aiActions';
import { defaultMode, writeTarget, type WriteMode } from '../../lib/aiInsert';
import { withoutFence } from '../../lib/assist';
import { backend } from '../../lib/backend';
import { editorOf } from '../../lib/editors';
import type { Dialect } from '../../lib/sql/dialect';
import { splitStatements, statementAt } from '../../lib/sql/split';
import { setAiWritePanel, setAiWriting, useSamplesOn } from '../../store/aiAnswers';
import { openAiSettings, streamAi, useAiReady } from '../../store/assist';
import { targetConnections, type MultiTarget } from '../../lib/multiRun';
import { useConnections } from '../../store/connections';
import { useMultiRun } from '../../store/multiRun';
import { notify } from '../../store/toasts';
import { useUi } from '../../store/ui';
import { MultiTargetPicker } from '../dialogs/MultiRunDialog';
import { Segmented, Spinner, Switch } from '../ui';
import { AiSampleSwitch } from './AiSampleSwitch';

/** Texte d'avant la proposition, et où elle se trouve (pour « Revenir au texte précédent »). */
interface Proposal {
  from: number;
  to: number;
  inserted: string;
  previous: string;
}

/**
 * « Écrire avec l'IA » (repris de l'aide d'écriture de Makeneko) : on décrit la requête voulue
 * ou la modification de l'instruction, l'IA l'écrit et elle arrive dans l'éditeur au fil de
 * l'eau, sélectionnée. Rien n'est exécuté : l'utilisateur relit, peut revenir au texte
 * précédent, puis exécute (Ctrl+Entrée).
 */
export function SqlAiPanel({
  tabId,
  sheetId,
  dialect,
}: {
  tabId: string;
  sheetId: string;
  dialect: Dialect;
}) {
  const t = useT();
  const ready = useAiReady();
  const [instruction, setInstruction] = useState('');
  const [running, setRunning] = useState<string | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  // Choix proposés d'après l'éditeur à l'ouverture : sélection, instruction sous le curseur.
  // Astuce React : l'initialiseur de `useState` ne s'exécute qu'au premier rendu.
  const [context] = useState(() => {
    const view = editorOf(sheetId);
    if (!view) return { selection: false, statement: false };
    const { from, to, head } = view.state.selection.main;
    const text = view.state.doc.toString();
    return {
      selection: from !== to,
      statement: !!statementAt(splitStatements(text, dialect), text, head)?.text.trim(),
    };
  });
  const [mode, setMode] = useState<WriteMode>(() => {
    const view = editorOf(sheetId);
    return view ? defaultMode(view.state.selection.main) : 'new';
  });
  // Pour plusieurs bases : l'IA écrit pour elles, puis « Exécuter sur N bases… » s'offre.
  const target = useMultiRun((s) => s.bySheet[sheetId] ?? null);
  const lastTarget = useMultiRun((s) => s.last);
  const connections = useConnections((s) => s.list);
  const targets = target ? targetConnections(connections, target) : [];
  const setTarget = (next: MultiTarget | null) => useMultiRun.getState().setForSheet(sheetId, next);
  const sampling = useSamplesOn(sheetId);
  const job = useRef<string | null>(null);
  useEffect(() => {
    return () => {
      if (job.current) void backend.aiCancel(job.current);
    };
  }, []);

  const modes: { value: WriteMode; label: string }[] = [
    { value: 'new', label: t('assist.sql.modeNew') },
    ...(context.statement ? [{ value: 'edit' as const, label: t('assist.sql.modeEdit') }] : []),
    ...(context.selection
      ? [{ value: 'selection' as const, label: t('assist.sql.modeSelection') }]
      : []),
  ];
  const editing = mode !== 'new';

  const generate = async () => {
    const view = editorOf(sheetId);
    if (running || !instruction.trim() || !view) return;
    const { from: selFrom, to: selTo, head } = view.state.selection.main;
    const target = writeTarget(
      view.state.doc.toString(),
      dialect,
      { from: selFrom, to: selTo, head },
      mode,
    );
    const previous = view.state.doc.sliceString(target.from, target.to);
    const opId = crypto.randomUUID();
    job.current = opId;
    setRunning(opId);
    setProposal(null);
    let end = target.to;
    /** Écrit le texte reçu à sa place (et rien d'autre : l'éditeur est en lecture seule). */
    const write = (text: string, select = false) => {
      const insert = `${target.prefix}${text}${target.suffix}`;
      const start = target.from + target.prefix.length;
      view.dispatch({
        changes: { from: target.from, to: end, insert },
        ...(select ? { selection: { anchor: start, head: start + text.length } } : {}),
        scrollIntoView: true,
      });
      end = target.from + insert.length;
    };
    try {
      const request = await writeRequest(
        tabId,
        instruction.trim(),
        target.current,
        targets.length > 1 ? targets : undefined,
        samplesFor(sheetId),
      );
      if (!request) return;
      setAiWriting(sheetId, true);
      const result = await streamAi(
        (op) => backend.aiSql(request, op),
        (text) => write(withoutFence(text)),
        opId,
      );
      const proposed = withoutFence(result.text).trimEnd();
      if (proposed) {
        write(proposed, true);
        setProposal({
          from: target.from,
          to: end,
          inserted: view.state.doc.sliceString(target.from, end),
          previous,
        });
      } else {
        view.dispatch({ changes: { from: target.from, to: end, insert: previous } });
      }
    } catch (error) {
      // Texte d'origine remis, séparateurs compris.
      view.dispatch({ changes: { from: target.from, to: end, insert: previous } });
      notify.error(t('assist.sql.failed'), error);
    } finally {
      job.current = null;
      setRunning(null);
      setAiWriting(sheetId, false);
      view.focus();
    }
  };

  /** Revient au texte d'avant la proposition, si elle n'a pas été modifiée depuis. */
  const undo = () => {
    const view = editorOf(sheetId);
    if (!view || !proposal) return;
    if (view.state.doc.sliceString(proposal.from, proposal.to) === proposal.inserted)
      view.dispatch({
        changes: { from: proposal.from, to: proposal.to, insert: proposal.previous },
      });
    setProposal(null);
    view.focus();
  };

  return (
    // Astuce React : `motion.div` anime l'ouverture (hauteur `auto` comprise).
    <motion.div
      className="ai-write sql-ai"
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.16 }}
    >
      <div className="ai-write-head">
        <Sparkles size={14} />
        <span className="grow">{t(editing ? 'assist.sql.titleEdit' : 'assist.sql.title')}</span>
        {ready && modes.length > 1 && (
          <Segmented
            value={mode}
            options={modes}
            onChange={(value) => !running && setMode(value)}
          />
        )}
        <button
          type="button"
          className="icon-btn small"
          title={t('assist.write.close')}
          aria-label={t('assist.write.close')}
          disabled={!!running}
          onClick={() => setAiWritePanel(sheetId, false)}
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
          <div className="ai-write-targets">
            <label className="ai-write-multi" title={t('multiRun.ai.targetHint')}>
              <Switch
                on={!!target}
                disabled={!!running}
                label={t('multiRun.ai.target')}
                onChange={(on) =>
                  setTarget(
                    on
                      ? (lastTarget ?? firstTarget(connections) ?? { kind: 'manual', ids: [] })
                      : null,
                  )
                }
              />
              <Layers size={14} />
              {t('multiRun.ai.target')}
            </label>
            {target && (
              <>
                <MultiTargetPicker value={target} onChange={setTarget} disabled={!!running} />
                <span className="faint">{t('multiRun.bases', { count: targets.length })}</span>
              </>
            )}
            <span className="grow" />
            <AiSampleSwitch sheetId={sheetId} disabled={!!running} />
          </div>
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
              placeholder={t(editing ? 'assist.sql.placeholderEdit' : 'assist.sql.placeholder')}
              aria-label={t(editing ? 'assist.sql.titleEdit' : 'assist.sql.title')}
              disabled={!!running}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void generate();
                } else if (e.key === 'Escape' && !running) {
                  e.preventDefault();
                  setAiWritePanel(sheetId, false);
                  editorOf(sheetId)?.focus();
                }
              }}
            />
            {running ? (
              <button
                type="button"
                className="btn small"
                title={t('assist.write.writing')}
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
          ) : proposal ? (
            <div className="ai-write-proposed">
              <span className="grow">{t('assist.sql.proposed')}</span>
              <button type="button" className="btn small ghost" onClick={undo}>
                <Undo2 size={14} /> {t('assist.sql.undo')}
              </button>
              {target && targets.length > 0 && (
                <button
                  type="button"
                  className="btn small primary"
                  onClick={() =>
                    useUi
                      .getState()
                      .open({ kind: 'multi-run', sql: proposal.inserted.trim(), target })
                  }
                >
                  <Layers size={14} /> {t('multiRun.ai.runOn', { count: targets.length })}
                </button>
              )}
            </div>
          ) : (
            <p className="faint ai-write-note">
              {t(sampling ? 'assist.sql.descSamples' : 'assist.sql.desc')}
            </p>
          )}
        </>
      )}
    </motion.div>
  );
}

/** Première cible possible : le premier dossier qui a des connexions, sinon la première étiquette. */
function firstTarget(
  connections: ReturnType<typeof useConnections.getState>['list'],
): MultiTarget | null {
  const folder = connections.map((c) => c.folder?.trim()).find(Boolean);
  if (folder) return { kind: 'folder', folder: folder.split('/')[0] };
  const tag = connections.flatMap((c) => c.tags ?? [])[0];
  return tag ? { kind: 'tag', tag } : null;
}
