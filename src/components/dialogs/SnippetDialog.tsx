import { Braces } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { isTeamSnippet } from '../../lib/library';
import { snippetFields } from '../../lib/snippets';
import { PROVIDER_DIALECTS, type Dialect } from '../../lib/sql/dialect';
import { PROVIDERS, type Provider, type Snippet } from '../../lib/types';
import { cleanFolder } from '../../lib/worksheetGroups';
import { useConnections } from '../../store/connections';
import { useSessions } from '../../store/sessions';
import { useSettings } from '../../store/settings';
import { useSnippets } from '../../store/snippets';
import { useTabs } from '../../store/tabs';
import { notify } from '../../store/toasts';
import { ProviderBadge } from '../objectIcons';
import { Combobox, Select } from '../Select';
import { Field, Modal } from '../ui';
import { SnippetLook } from './SnippetLook';
import { SqlEditor, type EditorActions } from '../workspace/SqlEditor';

const NO_ACTIONS: EditorActions = {
  run: () => undefined,
  explain: () => undefined,
  cancel: () => undefined,
};
const NO_TABLES: never[] = [];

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
  // Snippet d'équipe : un fichier du dépôt partagé, ses dossiers, jamais une connexion du poste.
  const team = isTeamSnippet(snippet);
  const teamSource = useSettings((s) => s.teamLibrarySource);
  const all = team ? teamList : personal;
  const [draft, setDraft] = useState(snippet);
  const [saving, setSaving] = useState(false);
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
  // Auto-complétion : tables, colonnes et routines du schéma courant de l'onglet, si le
  // snippet vaut pour sa base (toutes les bases, ou le même type).
  const tab = useTabs((s) => s.tabs.find((x) => x.id === tabId));
  const tabProvider = tab?.connectionId
    ? connections.find((c) => c.id === tab.connectionId)?.provider
    : undefined;
  const useTab = !!tabProvider && (!draft.provider || draft.provider === tabProvider);
  const schema = tab?.schema ?? '';
  const session = useSessions((s) => (useTab && tabId ? s.byTab[tabId] : undefined));
  const dialect: Dialect = draft.provider
    ? PROVIDER_DIALECTS[draft.provider]
    : tabProvider
      ? PROVIDER_DIALECTS[tabProvider]
      : 'sql';
  const fields = snippetFields(draft.sql);
  const valid = draft.name.trim() !== '' && draft.sql.trim() !== '';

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
        <div className="field snippet-look-field">
          <span className="field-label">{t('snippets.look.title')}</span>
          <SnippetLook
            value={{ icon: draft.icon ?? null, color: draft.color ?? null }}
            onChange={(look) => setDraft((d) => ({ ...d, ...look }))}
          />
        </div>
      </div>
      <div className="designer-section-title">{t('snippets.sql')}</div>
      <div className="designer-script snippet-sql modal-grow">
        <SqlEditor
          sheetId={`snippet-${snippet.id || 'new'}`}
          sql={draft.sql}
          dialect={dialect}
          tables={session?.completion[schema] ?? NO_TABLES}
          relations={session?.relations?.[schema]}
          routines={session?.routines?.[schema]}
          defaultSchema={useTab ? tab?.schema : undefined}
          actions={NO_ACTIONS}
          onChange={(sql) => setDraft((d) => ({ ...d, sql }))}
        />
      </div>
      <p className="faint snippet-help">
        {team && (
          <>
            <strong>
              {t(teamSource === 'database' ? 'snippets.team.dbHint' : 'snippets.team.gitHint')}
            </strong>
            <br />
          </>
        )}
        {t('snippets.fields', { example: '${table}' })}
        {fields.length > 0 && (
          <>
            <br />
            <strong>{t('snippets.fieldsFound', { names: fields.join(', ') })}</strong>
          </>
        )}
      </p>
    </Modal>
  );
}
