import { Clipboard, Eye, Play } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { COMMENTS } from '../../lib/ddl/comment';
import { viewQuery, viewStatements } from '../../lib/ddl/view';
import { refreshSchema, runScript, type ScriptFailure } from '../../lib/ddlActions';
import { insertIntoSheet } from '../../lib/editors';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import { joinStatements } from '../../lib/sql/split';
import type { Provider } from '../../lib/types';
import { sessionOf, useSessions } from '../../store/sessions';
import { errorText, notify } from '../../store/toasts';
import { Modal, Spinner } from '../ui';
import { SqlEditor, type EditorActions } from '../workspace/SqlEditor';
import { SqlPreview } from './SqlPreview';

const NO_TABLES: never[] = [];

/** Concepteur de vue : nom et requête (éditeur SQL avec auto-complétion), script généré. */
export function ViewDesigner({
  tabId,
  provider,
  schema,
  view,
  onClose,
}: {
  tabId: string;
  provider: Provider;
  schema: string;
  view?: string;
  onClose: () => void;
}) {
  const t = useT();
  const [name, setName] = useState(view ?? '');
  const [query, setQuery] = useState('SELECT ');
  // Commentaire de la vue, et celui qu'elle a déjà (posé ou changé seulement s'il diffère).
  const [comment, setComment] = useState('');
  const [previousComment, setPreviousComment] = useState('');
  const commentable = COMMENTS[provider].view;
  const [loading, setLoading] = useState(!!view);
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState<ScriptFailure | null>(null);
  const tables = useSessions((s) => s.byTab[tabId]?.completion[schema] ?? NO_TABLES);
  const dialect = PROVIDER_DIALECTS[provider];

  useEffect(() => {
    void useSessions.getState().loadCompletion(tabId, schema);
    if (!view) return;
    const sessionId = sessionOf(tabId)?.info?.sessionId;
    if (!sessionId) return;
    let cancelled = false;
    const object = { schema, name: view, kind: 'view' as const };
    Promise.all([
      backend.objectSource(sessionId, object),
      commentable ? backend.objectComment(sessionId, object).catch(() => null) : null,
    ])
      .then(([source, current]) => {
        if (cancelled) return;
        setQuery(viewQuery(source));
        setComment(current ?? '');
        setPreviousComment(current ?? '');
      })
      .catch((error) => notify.error(t('designer.view.edit', { name: view }), error))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [tabId, schema, view, t, commentable]);

  const statements = useMemo(
    () =>
      name.trim() && query.trim()
        ? viewStatements(
            provider,
            { schema, name, query, comment },
            view ? { schema, name: view, comment: previousComment } : undefined,
          )
        : [],
    [provider, schema, name, query, view, comment, previousComment],
  );

  const execute = async () => {
    setRunning(true);
    setFailure(null);
    const failed = await runScript(tabId, statements);
    setRunning(false);
    if (failed) {
      setFailure(failed);
      return;
    }
    refreshSchema(tabId, schema, ['view']);
    notify.success(t('designer.view.saved'), name.trim());
    onClose();
  };

  // L'éditeur de la requête : Ctrl+Entrée exécute le script de la vue.
  const actions: EditorActions = {
    run: () => statements.length && !running && void execute(),
    explain: () => undefined,
    cancel: () => undefined,
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={view ? t('designer.view.edit', { name: view }) : t('designer.view.new')}
      icon={<Eye size={18} />}
      width={920}
      className="designer"
      footer={
        <>
          <button
            type="button"
            className="btn ghost footer-start"
            disabled={!statements.length}
            onClick={() => {
              insertIntoSheet(tabId, `${joinStatements(statements, dialect)}\n`);
              onClose();
            }}
          >
            <Clipboard size={14} /> {t('designer.toSheet')}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!statements.length || running}
            onClick={() => void execute()}
          >
            {running ? <Spinner size={13} /> : <Play size={14} />}
            {running ? t('designer.running') : t('designer.execute')}
          </button>
        </>
      }
    >
      {loading ? (
        <div className="designer-loading">
          <Spinner size={16} /> {t('designer.loading')}
        </div>
      ) : (
        <>
          <div className="designer-head">
            <label className="field">
              <span className="field-label">{t('designer.schema')}</span>
              <input className="input mono" value={schema} disabled />
            </label>
            <label className="field grow">
              <span className="field-label">{t('designer.view.name')}</span>
              <input
                className="input mono"
                autoFocus={!view}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          </div>
          {commentable && (
            <label className="field designer-comment">
              <span className="field-label">{t('designer.comment')}</span>
              <input
                className="input"
                value={comment}
                placeholder={t('designer.view.commentPlaceholder')}
                onChange={(e) => setComment(e.target.value)}
              />
            </label>
          )}
          <div className="designer-section-title">{t('designer.view.query')}</div>
          <div className="designer-query modal-grow">
            <SqlEditor
              sheetId={`designer-view-query-${tabId}`}
              sql={query}
              dialect={dialect}
              tables={tables}
              defaultSchema={schema}
              actions={actions}
              onChange={(sql) => setQuery(sql)}
            />
          </div>
          <SqlPreview id={`designer-view-${tabId}`} dialect={dialect} statements={statements} />
          {failure && (
            <div className="designer-error">
              <strong>{t('designer.failed', { n: failure.index })}</strong>
              <pre>{errorText(failure.error)}</pre>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
