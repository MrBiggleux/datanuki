import { AnimatePresence } from 'motion/react';
import { Braces, ChevronDown, Info, Sparkles, SquarePlus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { draftIn, isTeamSnippet, snippetHome, type SnippetHome } from '../../lib/library';
import { editorOf } from '../../lib/editors';
import { snippetFields } from '../../lib/snippets';
import { PROVIDER_DIALECTS, type Dialect } from '../../lib/sql/dialect';
import { PROVIDERS, type Provider, type Snippet } from '../../lib/types';
import { cleanFolder } from '../../lib/worksheetGroups';
import { useConnections } from '../../store/connections';
import { useSessions } from '../../store/sessions';
import { useAiEnabled } from '../../store/assist';
import { useSettings } from '../../store/settings';
import { useSnippets } from '../../store/snippets';
import { useTabs } from '../../store/tabs';
import { notify } from '../../store/toasts';
import { ProviderBadge } from '../objectIcons';
import { SnippetIcon } from '../snippetIcons';
import { Combobox, Select } from '../Select';
import { Field, Modal, Segmented, Spinner } from '../ui';
import { SnippetAi } from './SnippetAi';
import { SnippetLook } from './SnippetLook';
import { SqlEditor, type EditorActions } from '../workspace/SqlEditor';

const NO_ACTIONS: EditorActions = {
  run: () => undefined,
  explain: () => undefined,
  cancel: () => undefined,
};
const NO_TABLES: never[] = [];
/** Exemples de paramètres dans les textes d'aide (du code : les mêmes dans toutes les langues). */
const PARAMS = { field: '${name}', ordered: '${1:name}' };

/** Portée choisie dans la liste : « all », « provider:oracle » ou « connection ». */
type ScopeValue = string;

/**
 * Création ou modification d'un snippet : nom, dossier, bases auxquelles il est proposé
 * (toutes, celles d'un type, ou la seule connexion de l'onglet), description et requête,
 * avec ses champs `${nom}`.
 */
export function SnippetDialog({
  snippet,
  connectionId,
  tabId,
  onClose,
}: {
  /** Snippet modifié, ou brouillon d'un nouveau (sans identifiant). */
  snippet: Snippet;
  /** Connexion de l'onglet d'où la fenêtre est ouverte (portée « cette connexion »). */
  connectionId: string | null;
  /** Onglet d'où la fenêtre est ouverte : sa session et son schéma pour l'auto-complétion. */
  tabId?: string;
  onClose: () => void;
}) {
  const t = useT();
  const connections = useConnections((s) => s.list);
  const personal = useSnippets((s) => s.list);
  const teamList = useSnippets((s) => s.team);
  const [draft, setDraft] = useState(snippet);
  const [saving, setSaving] = useState(false);
  // « Écrire avec l'IA » ouvert, et rédaction en cours (éditeur en lecture seule).
  const aiEnabled = useAiEnabled();
  const [aiOpen, setAiOpen] = useState(false);
  const [writing, setWriting] = useState(false);
  const [lookOpen, setLookOpen] = useState(false);
  // Snippet d'équipe : un fichier du dépôt partagé, ses dossiers, jamais une connexion du poste.
  // Un nouveau snippet (ou une copie) se range dans l'un ou l'autre, au choix.
  const team = isTeamSnippet(draft);
  const teamSource = useSettings((s) => s.teamLibrarySource);
  const teamActive = useSettings((s) =>
    s.teamLibrarySource === 'database' ? !!s.teamLibraryConnection : !!s.teamLibrary.trim(),
  );
  const all = team ? teamList : personal;
  const sheetId = `snippet-${snippet.id || 'new'}`;
  const bound = draft.connectionId || connectionId;
  const connection = connections.find((c) => c.id === bound);
  const folders = useMemo(
    () => [...new Set(all.flatMap((s) => cleanFolder(s.folder) ?? []))].sort(),
    [all],
  );
  const scope: ScopeValue = draft.connectionId
    ? 'connection'
    : draft.provider
      ? `provider:${draft.provider}`
      : 'all';
  const setScope = (value: ScopeValue) =>
    setDraft((d) =>
      value === 'connection'
        ? { ...d, connectionId: bound ?? '', provider: connection?.provider ?? null }
        : value.startsWith('provider:')
          ? { ...d, connectionId: '', provider: value.slice(9) as Provider }
          : { ...d, connectionId: '', provider: null },
    );
  // Auto-complétion (case « Compléter avec le schéma actuel », gardée dans les réglages) :
  // tables, colonnes et routines du schéma courant de l'onglet d'où la fenêtre est ouverte,
  // quelle que soit la portée du snippet.
  const tab = useTabs((s) => s.tabs.find((x) => x.id === tabId));
  const tabConnection = tab?.connectionId
    ? connections.find((c) => c.id === tab.connectionId)
    : undefined;
  const tabProvider = tabConnection?.provider;
  const schemaCompletion = useSettings((s) => s.snippetCompletion);
  const useTab = !!tabProvider && schemaCompletion;
  // « Écrire avec l'IA » : structure du schéma seulement si le snippet vaut pour cette base.
  const sameBase = !!tabProvider && (!draft.provider || draft.provider === tabProvider);
  const schema = tab?.schema ?? '';
  const session = useSessions((s) => (useTab && tabId ? s.byTab[tabId] : undefined));
  const sessionId = session?.info?.sessionId;
  // Schéma pas encore lu (onglet tout juste connecté, schéma changé) : lu à l'ouverture.
  useEffect(() => {
    if (useTab && tabId && sessionId) void useSessions.getState().loadCompletion(tabId, schema);
  }, [useTab, tabId, sessionId, schema]);
  const dialect: Dialect = draft.provider
    ? PROVIDER_DIALECTS[draft.provider]
    : tabProvider
      ? PROVIDER_DIALECTS[tabProvider]
      : 'sql';
  const fields = snippetFields(draft.sql);
  const valid = draft.name.trim() !== '' && draft.sql.trim() !== '';

  const setHome = (home: SnippetHome) => setDraft((d) => draftIn(d, home, connections));

  /** Insère un paramètre `${param}` au curseur, « param » sélectionné pour le renommer. */
  const insertParameter = () => {
    const view = editorOf(sheetId);
    if (!view) return;
    const { from, to } = view.state.selection.main;
    const name = 'param';
    view.dispatch({
      changes: { from, to, insert: `\${${name}}` },
      selection: { anchor: from + 2, head: from + 2 + name.length },
      scrollIntoView: true,
    });
    view.focus();
  };

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    try {
      await useSnippets.getState().save({
        ...draft,
        folder: cleanFolder(draft.folder),
        description: draft.description?.trim() || null,
      });
      notify.flash(t('snippets.saved'));
      onClose();
    } catch (e) {
      notify.error(t('snippets.title'), e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={
        (snippet.id ? t('snippets.title') : t('snippets.titleNew')) +
        (team ? ` · ${t('snippets.team.title')}` : '')
      }
      icon={<Braces size={18} />}
      width={720}
      className="snippet-dialog"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!valid || saving}
            onClick={() => void save()}
          >
            {t('common.save')}
          </button>
        </>
      }
    >
      {!snippet.id && teamActive && (
        <div className="snippet-home">
          <span className="field-label">{t('snippets.home.title')}</span>
          <Segmented<SnippetHome>
            value={snippetHome(draft)}
            options={[
              { value: 'personal', label: t('snippets.home.personal') },
              { value: 'team', label: t('snippets.home.team') },
            ]}
            onChange={setHome}
          />
        </div>
      )}
      <div className="form-grid snippet-form">
        <Field label={t('snippets.name')}>
          <input
            className="input"
            autoFocus
            value={draft.name}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          />
        </Field>
        <Field label={t('snippets.folder')} help={t('snippets.folderHint')}>
          <Combobox
            value={draft.folder ?? ''}
            suggestions={folders}
            onChange={(folder) => setDraft((d) => ({ ...d, folder }))}
          />
        </Field>
        <Field label={t('snippets.scope')}>
          <Select
            value={scope}
            aria-label={t('snippets.scope')}
            options={[
              { value: 'all', label: t('snippets.scopes.all') },
              ...PROVIDERS.map((p) => ({
                value: `provider:${p}`,
                label: t('snippets.scopes.provider', { provider: t(`common.providers.${p}`) }),
                icon: <ProviderBadge provider={p} size={16} />,
              })),
              ...(bound && !team
                ? [
                    {
                      value: 'connection',
                      label: connection
                        ? t('snippets.scopes.connection', { name: connection.name })
                        : t('snippets.scopes.orphan'),
                    },
                  ]
                : []),
            ]}
            onChange={setScope}
          />
        </Field>
        <Field label={t('snippets.description')}>
          <input
            className="input"
            value={draft.description ?? ''}
            onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
          />
        </Field>
        {/* Apparence repliée sur son aperçu : la place revient à la requête. */}
        <div className="field snippet-look-field">
          <button
            type="button"
            className="snippet-look-toggle"
            aria-expanded={lookOpen}
            onClick={() => setLookOpen((o) => !o)}
          >
            <span className="field-label">{t('snippets.look.title')}</span>
            <SnippetIcon
              snippet={{ icon: draft.icon ?? null, color: draft.color ?? null }}
              size={15}
            />
            <span className="faint">
              {t(lookOpen ? 'snippets.look.hide' : 'snippets.look.change')}
            </span>
            <ChevronDown size={13} className={`chevron${lookOpen ? ' open' : ''}`} />
          </button>
          {lookOpen && (
            <SnippetLook
              value={{ icon: draft.icon ?? null, color: draft.color ?? null }}
              onChange={(look) => setDraft((d) => ({ ...d, ...look }))}
            />
          )}
        </div>
      </div>
      <div className="designer-section-title snippet-sql-head">
        <span>{t('snippets.sql')}</span>
        {tabConnection && tabId ? (
          <SchemaCompletion
            tabId={tabId}
            connection={tabConnection.name}
            schema={schema}
            on={schemaCompletion}
            tables={session?.completion[schema]?.length ?? null}
            connected={!!sessionId}
          />
        ) : (
          <span className="grow" />
        )}
        <button
          type="button"
          className="btn small ghost"
          title={t('snippets.params.insertHint', { param: '${param}' })}
          disabled={writing}
          onClick={insertParameter}
        >
          <SquarePlus size={13} /> {t('snippets.params.insert')}
        </button>
        {aiEnabled && (
          <button
            type="button"
            className={`btn small ghost${aiOpen ? ' active' : ''}`}
            aria-pressed={aiOpen}
            onClick={() => setAiOpen((o) => !o)}
          >
            <Sparkles size={13} /> {t('snippets.ai.open')}
          </button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {aiOpen && (
          <SnippetAi
            tabId={sameBase ? tabId : undefined}
            provider={draft.provider ?? null}
            sql={draft.sql}
            onSql={(sql) => setDraft((d) => ({ ...d, sql }))}
            onWriting={setWriting}
            onDone={(instruction) =>
              setDraft((d) =>
                d.name.trim()
                  ? d
                  : {
                      ...d,
                      name: snippetName(instruction),
                      description: d.description?.trim() ? d.description : instruction,
                    },
              )
            }
            onClose={() => setAiOpen(false)}
          />
        )}
      </AnimatePresence>
      <div className="designer-script snippet-sql modal-grow">
        <SqlEditor
          sheetId={sheetId}
          sql={draft.sql}
          dialect={dialect}
          tables={session?.completion[schema] ?? NO_TABLES}
          relations={session?.relations?.[schema]}
          routines={session?.routines?.[schema]}
          defaultSchema={useTab ? tab?.schema : undefined}
          reloadTables={
            useTab && tabId
              ? () => void useSessions.getState().loadCompletion(tabId, schema)
              : undefined
          }
          readOnly={writing}
          actions={NO_ACTIONS}
          onChange={(sql) => setDraft((d) => ({ ...d, sql }))}
        />
      </div>
      {team && (
        <p className="faint snippet-help">
          <strong>
            {t(teamSource === 'database' ? 'snippets.team.dbHint' : 'snippets.team.gitHint')}
          </strong>
        </p>
      )}
      <div className="snippet-params">
        <Info size={14} />
        <div>
          <strong>{t('snippets.params.title')}</strong> {t('snippets.params.how', PARAMS)}{' '}
          <code>{'WHERE client_id = ${client_id}'}</code> {t('snippets.params.more', PARAMS)}
          {fields.length > 0 && (
            <div className="snippet-params-found">
              {t('snippets.params.found', { count: fields.length })}{' '}
              {fields.map((f) => (
                <code key={f}>{f}</code>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

/**
 * Case « Compléter avec le schéma actuel » de l'en-tête de la requête : connexion et schéma
 * de l'onglet, nombre de tables lues ; onglet déconnecté : « Se connecter » ouvre sa session
 * (mot de passe demandé au besoin), jamais d'office.
 */
function SchemaCompletion({
  tabId,
  connection,
  schema,
  on,
  tables,
  connected,
}: {
  tabId: string;
  connection: string;
  schema: string;
  on: boolean;
  /** Tables lues pour le schéma ; `null` : pas encore lues. */
  tables: number | null;
  connected: boolean;
}) {
  const t = useT();
  const target = schema ? `${connection} · ${schema}` : connection;
  return (
    <span className="snippet-completion grow">
      <label className="check" title={t('snippets.schemaCompletion.hint', { target })}>
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => useSettings.getState().set({ snippetCompletion: e.target.checked })}
        />
        {t('snippets.schemaCompletion.label')}
      </label>
      {on && (
        <span className="snippet-completion-state faint ellipsis" title={target}>
          {target}
          {connected ? (
            tables === null ? (
              <Spinner size={11} />
            ) : (
              ` · ${t('snippets.schemaCompletion.tables', { count: tables })}`
            )
          ) : (
            <button
              type="button"
              className="link-btn"
              onClick={() => void useSessions.getState().ensure(tabId)}
            >
              {t('snippets.schemaCompletion.connect')}
            </button>
          )}
        </span>
      )}
    </span>
  );
}

/** Nom d'un snippet tiré de la demande faite à l'IA : sa première ligne, bornée. */
function snippetName(instruction: string): string {
  const line = instruction.trim().split('\n')[0].trim();
  const name = line.length > 60 ? `${line.slice(0, 59).trimEnd()}…` : line;
  return name.charAt(0).toUpperCase() + name.slice(1);
}
