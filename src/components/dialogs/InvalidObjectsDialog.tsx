import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronRight,
  CircleCheck,
  FileCode2,
  Hammer,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { allowStatements } from '../../lib/safeguards';
import { backend } from '../../lib/backend';
import { refreshSchema } from '../../lib/ddlActions';
import { errorLine, invalidKey, recompileAll } from '../../lib/invalidObjects';
import type { InvalidObject, ObjectKind } from '../../lib/types';
import { useSessions } from '../../store/sessions';
import { errorText, notify } from '../../store/toasts';
import { ObjectIcon } from '../objectIcons';
import { openInvalid } from '../../lib/invalidActions';
import { Empty, Modal, Spinner } from '../ui';

type Load = { status: 'loading' } | { status: 'error'; error: string } | { status: 'done' };

/**
 * Objets invalides d'un schéma Oracle (ALL_OBJECTS, statut INVALID) avec leurs erreurs de
 * compilation (ALL_ERRORS) : recompilés un à un ou tous ensemble, en plusieurs passes (un
 * objet se compile parfois après celui dont il dépend). Le moteur recompile sur une connexion
 * à part : la transaction de la feuille n'est jamais validée par le DDL.
 */
export function InvalidObjectsDialog({
  tabId,
  schema,
  kinds,
  only,
  autoRun = false,
  onClose,
}: {
  tabId: string;
  schema: string;
  /** Dossier de l'arborescence (Packages, Types, Déclencheurs…) : ces objets seulement. */
  kinds?: ObjectKind[];
  /** Objets montrés par le filtre de l'arborescence (`sorte|nom`) : eux seulement. */
  only?: string[];
  /** « Recompiler les objets invalides » : « Tout recompiler » lancé dès la lecture. */
  autoRun?: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const [objects, setObjects] = useState<InvalidObject[]>([]);
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  // Objet en cours de recompilation, et passe de « Tout recompiler ».
  const [compiling, setCompiling] = useState<{ key: string; pass?: number } | null>(null);
  const [reloads, setReloads] = useState(0);

  const sessionId = () => useSessions.getState().byTab[tabId]?.info?.sessionId;

  // Astuce React : l'effet ne fait que lancer la lecture ; l'état n'est écrit qu'à l'arrivée
  // de la réponse (ou de l'erreur), et `reloads` relance la lecture (« Actualiser »).
  useEffect(() => {
    let live = true;
    void useSessions
      .getState()
      .ensure(tabId)
      .then((info) => {
        if (!info) throw new Error('session');
        return backend.invalidObjects(info.sessionId, schema);
      })
      .then((list) => {
        if (!live) return;
        setObjects(
          list.filter(
            ({ object }) =>
              (!kinds || kinds.includes(object.kind)) &&
              (!only || only.includes(`${object.kind}|${object.name}`)),
          ),
        );
        setLoad({ status: 'done' });
      })
      .catch((error: unknown) => live && setLoad({ status: 'error', error: errorText(error) }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dossier fixé à l'ouverture
  }, [tabId, schema, reloads]);

  const reload = () => {
    setLoad({ status: 'loading' });
    setReloads((n) => n + 1);
  };

  const compile = useCallback(
    async (o: InvalidObject) => {
      // Connexion en lecture seule : modifications autorisées d'abord (une fois pour toutes).
      const sql = `ALTER ${o.objectType} ${o.object.schema}.${o.object.name} COMPILE`;
      if (!(await allowStatements(tabId, [sql], { confirmRisky: false })))
        throw new Error(t('safeguards.cancelled'));
      return backend.recompile(sessionId() ?? '', o.object.schema, o.object.name, o.objectType);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tabId],
  );

  /** Après des recompilations : l'arborescence relit les catégories touchées. */
  const refreshTree = (list: InvalidObject[]) => {
    const kinds = [...new Set(list.map((o) => o.object.kind))] as ObjectKind[];
    if (kinds.length) refreshSchema(tabId, schema, kinds);
  };

  const recompileOne = async (o: InvalidObject) => {
    const key = invalidKey(o);
    setCompiling({ key });
    try {
      const outcome = await compile(o);
      if (outcome.valid) {
        setObjects((list) => list.filter((x) => invalidKey(x) !== key));
        notify.flash(t('invalid.valid', { name: o.object.name }));
      } else {
        setObjects((list) =>
          list.map((x) => (invalidKey(x) === key ? { ...x, errors: outcome.errors } : x)),
        );
        setOpen((s) => new Set(s).add(key));
      }
      refreshTree([o]);
    } catch (error) {
      notify.error(t('invalid.recompile'), error);
    } finally {
      setCompiling(null);
    }
  };

  const recompileEverything = async () => {
    const report = await recompileAll(objects, compile, (o, outcome, pass) => {
      if (!outcome) setCompiling({ key: invalidKey(o), pass });
    });
    setCompiling(null);
    setObjects(report.remaining);
    setOpen(new Set(report.remaining.filter((o) => o.errors.length).map(invalidKey)));
    refreshTree([...report.fixed, ...report.remaining]);
    if (report.fixed.length) notify.success(t('invalid.fixed', { count: report.fixed.length }));
    if (report.remaining.length)
      notify.flash(t('invalid.remaining', { count: report.remaining.length }));
  };

  // Lancement automatique, une seule fois : à la première lecture terminée.
  const started = useRef(false);
  useEffect(() => {
    if (!autoRun || started.current || load.status !== 'done') return;
    started.current = true;
    // Hors du rendu de l'effet : la recompilation met l'état à jour dès son premier objet.
    if (objects.length) queueMicrotask(() => void recompileEverything());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRun, load.status]);

  const toggle = (key: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const busy = !!compiling;
  const current = compiling && objects.find((o) => invalidKey(o) === compiling.key);

  return (
    <Modal
      open
      onClose={onClose}
      title={t('invalid.title', { schema })}
      icon={<TriangleAlert size={18} />}
      width={760}
      className="invalid-dialog"
      footer={
        <>
          <span className="faint invalid-hint">
            {current && compiling?.pass
              ? t('invalid.progress', { pass: compiling.pass, name: current.object.name })
              : t('invalid.hint')}
          </span>
          <span className="grow" />
          <button type="button" className="btn" disabled={busy} onClick={reload}>
            <RefreshCw size={14} /> {t('invalid.refresh')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || !objects.length || load.status !== 'done'}
            onClick={() => void recompileEverything()}
          >
            {busy && compiling?.pass ? <Spinner size={13} /> : <Hammer size={14} />}{' '}
            {t('invalid.recompileAll')}
          </button>
        </>
      }
    >
      {load.status === 'loading' ? (
        <div className="blob-state faint">
          <Spinner size={16} /> {t('invalid.loading')}
        </div>
      ) : load.status === 'error' ? (
        <div className="blob-state error">
          <TriangleAlert size={16} /> {t('invalid.failed')} {load.error}
        </div>
      ) : !objects.length ? (
        <Empty icon={<CircleCheck size={26} />} title={t('invalid.none', { schema })}>
          {t('invalid.noneHint')}
        </Empty>
      ) : (
        <ul className="invalid-list modal-grow">
          <AnimatePresence initial={false}>
            {objects.map((o) => {
              const key = invalidKey(o);
              const expanded = open.has(key);
              return (
                <motion.li
                  key={key}
                  layout
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, height: 0 }}
                  className="invalid-item"
                >
                  <div className="invalid-row">
                    <button
                      type="button"
                      className="icon-btn small"
                      aria-expanded={expanded}
                      aria-label={t('invalid.errors', { count: o.errors.length })}
                      onClick={() => toggle(key)}
                    >
                      <ChevronRight size={14} className={expanded ? 'rotated' : ''} />
                    </button>
                    <ObjectIcon kind={o.object.kind} size={15} />
                    <span className="invalid-name">{o.object.name}</span>
                    <span className="badge">{o.objectType}</span>
                    <span className={`invalid-count${o.errors.length ? ' has-errors' : ''}`}>
                      {o.errors.length ? t('invalid.errors', { count: o.errors.length }) : ''}
                    </span>
                    <span className="grow" />
                    <button
                      type="button"
                      className="btn small ghost"
                      title={t('invalid.open')}
                      onClick={() => void openInvalid(tabId, o.object, o).then(onClose)}
                    >
                      <FileCode2 size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn small"
                      disabled={busy}
                      onClick={() => void recompileOne(o)}
                    >
                      {compiling?.key === key ? <Spinner size={12} /> : <Hammer size={13} />}{' '}
                      {t('invalid.recompile')}
                    </button>
                  </div>
                  {expanded && (
                    <div className="invalid-errors mono">
                      {o.errors.length ? (
                        o.errors.map((e, i) => (
                          <button
                            key={i}
                            type="button"
                            className={`invalid-error ${e.warning ? 'warning' : 'error'}`}
                            title={t('compile.goTo')}
                            onClick={() => void openInvalid(tabId, o.object, o, e).then(onClose)}
                          >
                            {errorLine(e)}
                            {e.warning && <span className="faint"> ({t('invalid.warning')})</span>}
                          </button>
                        ))
                      ) : (
                        <div className="faint">{t('invalid.noErrors')}</div>
                      )}
                    </div>
                  )}
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      )}
    </Modal>
  );
}
