import { AzureFirewallDialog } from './AzureFirewallDialog';
import { PrerequisitesDialog } from './PrerequisitesDialog';
import { FileCode2, KeyRound, Network, PenLine, TriangleAlert, Variable } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { useT } from '../../i18n';
import { connectionTarget } from '../../lib/format';
import { isEncryptedFile, type SavedConnection } from '../../lib/types';
import { useConnections } from '../../store/connections';
import { useUi, type Choice } from '../../store/ui';
import { connectionColor, ProviderBadge } from '../objectIcons';
import { Modal } from '../ui';
import { Combobox } from '../Select';
import { CommentsDialog } from '../designer/CommentsDialog';
import { EdmxDialog } from '../designer/EdmxDialog';
import { RoutineRunner } from '../designer/RoutineRunner';
import { SqlPreview } from '../designer/SqlPreview';
import { CompareResultsDialog } from './CompareResultsDialog';
import { PastCompareDialog, RowHistoryDialog } from './TimeTravelDialogs';
import { SnippetDialog } from './SnippetDialog';
import { DependenciesDialog } from './DependenciesDialog';
import { InvalidObjectsDialog } from './InvalidObjectsDialog';
import { UtplsqlSetupDialog } from './UtplsqlSetupDialog';
import { ParamFields } from '../workspace/ParamFields';
import { useParamChoices } from '../../hooks/useParamChoices';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import type { ParamValue } from '../../lib/sql/params';
import { ViewDesigner } from '../designer/ViewDesigner';
import { useTabs } from '../../store/tabs';
import { ConnectionCheckDialog } from './ConnectionCheckDialog';
import { MultiRunDialog } from './MultiRunDialog';
import { ConnectionDialog } from './ConnectionDialog';
import { ImportConnectionsDialog } from './ImportConnectionsDialog';
import { ImportShareDialog } from './ImportShareDialog';
import { BlobViewer } from '../workspace/BlobViewer';
import { EditJournalDialog } from '../workspace/EditJournalView';
import { CollectionDialog } from './CollectionDialog';
import { ShareConnectionsDialog } from './ShareConnectionsDialog';
import { GridFormatDialog } from './GridFormatDialog';
import { ImportDataDialog } from './ImportDataDialog';
import { NewDatabaseDialog } from './NewDatabaseDialog';
import { CopyTablesDialog } from './CopyTablesDialog';
import { SubsetDialog } from './SubsetDialog';
import { ExportDialog } from './ExportDialog';
import { SchemaFilterDialog } from './SchemaFilterDialog';
import { SchemaExportDialog } from './SchemaExportDialog';
import { AttachDatabaseDialog } from './AttachDatabaseDialog';
import { SettingsDialog } from './SettingsDialog';
import { UpdateDialog } from './UpdateDialog';

// Avec les textes des licences, plus d'un mégaoctet : lue à la première ouverture.
const LicensesDialog = lazy(() => import('./LicensesDialog'));

/** Fenêtre de dialogue courante, et confirmation éventuelle par-dessus. */
export function Dialogs() {
  const { dialog, close } = useUi();
  // Base de l'onglet d'une fenêtre de conception (dialecte, types proposés).
  const provider = useConnections((s) => {
    if (!dialog || !('tabId' in dialog)) return undefined;
    const connectionId = useTabs.getState().tabs.find((t) => t.id === dialog.tabId)?.connectionId;
    return s.list.find((c) => c.id === connectionId)?.provider;
  });
  return (
    <>
      {dialog?.kind === 'snippet' && (
        <SnippetDialog
          snippet={dialog.snippet}
          connectionId={dialog.connectionId}
          tabId={dialog.tabId}
          onClose={close}
        />
      )}
      {dialog?.kind === 'grid-format' && (
        <GridFormatDialog
          column={dialog.column}
          columnKind={dialog.columnKind}
          connectionId={dialog.connectionId}
          onClose={close}
        />
      )}
      {dialog?.kind === 'compare-results' && (
        <CompareResultsDialog a={dialog.a} b={dialog.b} onClose={close} />
      )}
      {dialog?.kind === 'prerequisites' && <PrerequisitesDialog onClose={close} />}
      {dialog?.kind === 'update' && <UpdateDialog onClose={close} />}
      {dialog?.kind === 'licenses' && (
        <Suspense fallback={null}>
          {/* Ouverte depuis Réglages › À propos : on y revient. */}
          <LicensesDialog
            onClose={() => useUi.getState().open({ kind: 'settings', section: 'about' })}
          />
        </Suspense>
      )}
      {dialog?.kind === 'azure-firewall' && (
        <AzureFirewallDialog
          connectionId={dialog.connectionId}
          tabId={dialog.tabId}
          block={dialog.block}
          onClose={close}
        />
      )}
      {dialog?.kind === 'edit-journal' && (
        <EditJournalDialog
          tabId={dialog.tabId}
          connectionId={dialog.connectionId}
          table={dialog.table}
          onClose={close}
        />
      )}
      {dialog?.kind === 'row-history' && (
        <RowHistoryDialog
          tabId={dialog.tabId}
          target={dialog.target}
          metas={dialog.metas}
          row={dialog.row}
          onClose={close}
        />
      )}
      {dialog?.kind === 'past-compare' && (
        <PastCompareDialog
          tabId={dialog.tabId}
          provider={dialog.provider}
          current={dialog.current}
          onClose={close}
        />
      )}
      {dialog?.kind === 'dependencies' && provider && (
        <DependenciesDialog
          tabId={dialog.tabId}
          provider={provider}
          object={dialog.object}
          drop={dialog.drop}
          onClose={close}
        />
      )}
      {dialog?.kind === 'utplsql-setup' && (
        <UtplsqlSetupDialog tabId={dialog.tabId} onClose={close} />
      )}
      {dialog?.kind === 'invalid-objects' && (
        <InvalidObjectsDialog
          tabId={dialog.tabId}
          schema={dialog.schema}
          kinds={dialog.kinds}
          only={dialog.only}
          autoRun={dialog.autoRun}
          onClose={close}
        />
      )}
      {dialog?.kind === 'export' && <ExportDialog source={dialog.source} onClose={close} />}
      {dialog?.kind === 'copy-tables' && (
        <CopyTablesDialog tabId={dialog.tabId} origin={dialog.origin} onClose={close} />
      )}
      {dialog?.kind === 'subset' && (
        <SubsetDialog tabId={dialog.tabId} origin={dialog.origin} onClose={close} />
      )}
      {dialog?.kind === 'import-data' && provider && (
        <ImportDataDialog
          tabId={dialog.tabId}
          provider={provider}
          schema={dialog.schema}
          table={dialog.table}
          path={dialog.path}
          onClose={close}
        />
      )}
      {dialog?.kind === 'view' && provider && (
        <ViewDesigner
          tabId={dialog.tabId}
          provider={provider}
          schema={dialog.schema}
          view={dialog.view}
          onClose={close}
        />
      )}
      {dialog?.kind === 'new-database' && (
        <NewDatabaseDialog folder={dialog.folder} onClose={close} />
      )}
      {dialog?.kind === 'attach-database' && (
        <AttachDatabaseDialog tabId={dialog.tabId} onClose={close} />
      )}
      {dialog?.kind === 'schema-export' && (
        <SchemaExportDialog tabId={dialog.tabId} schema={dialog.schema} onClose={close} />
      )}
      {dialog?.kind === 'comments' && provider && (
        <CommentsDialog
          tabId={dialog.tabId}
          provider={provider}
          schema={dialog.schema}
          object={dialog.object}
          onClose={close}
        />
      )}
      {dialog?.kind === 'edmx' && provider && (
        <EdmxDialog
          tabId={dialog.tabId}
          provider={provider}
          schema={dialog.schema}
          diagramId={dialog.diagramId}
          onClose={close}
        />
      )}
      {dialog?.kind === 'routine' && provider && (
        <RoutineRunner
          tabId={dialog.tabId}
          provider={provider}
          routine={dialog.routine}
          onClose={close}
        />
      )}
      {dialog?.kind === 'connection' && (
        // Astuce React : `key` remet le formulaire à zéro quand on change de connexion.
        <ConnectionDialog
          key={dialog.connection?.id ?? 'new'}
          connection={dialog.connection}
          folder={dialog.folder}
          openAfter={dialog.open}
          onClose={close}
        />
      )}
      {dialog?.kind === 'import-connections' && <ImportConnectionsDialog onClose={close} />}
      {dialog?.kind === 'share-connections' && (
        <ShareConnectionsDialog connections={dialog.connections} onClose={close} />
      )}
      {dialog?.kind === 'import-share' && <ImportShareDialog text={dialog.text} onClose={close} />}
      {dialog?.kind === 'collection' && (
        <CollectionDialog publish={dialog.publish} onClose={close} />
      )}
      {dialog?.kind === 'blob' && (
        <BlobViewer
          resultId={dialog.resultId}
          row={dialog.row}
          column={dialog.column}
          columnName={dialog.columnName}
          typeName={dialog.typeName}
          fileName={dialog.fileName}
          onClose={close}
        />
      )}
      {dialog?.kind === 'check-connections' && (
        <ConnectionCheckDialog ids={dialog.ids} onClose={close} />
      )}
      {dialog?.kind === 'multi-run' && (
        <MultiRunDialog sql={dialog.sql} target={dialog.target} dir={dialog.dir} onClose={close} />
      )}
      {dialog?.kind === 'schema-filter' && (
        <SchemaFilterDialog
          connectionId={dialog.connectionId}
          schemas={dialog.schemas}
          onClose={close}
        />
      )}
      <SettingsDialog
        open={dialog?.kind === 'settings'}
        section={dialog?.kind === 'settings' ? dialog.section : undefined}
        onClose={close}
      />
      {dialog?.kind === 'prompt' && (
        <PromptDialog
          key={dialog.nonce}
          title={dialog.title}
          label={dialog.label}
          initial={dialog.value}
          confirmLabel={dialog.confirm}
          raw={dialog.raw}
          suggestions={dialog.suggestions}
          alternative={
            dialog.alternative && {
              label: dialog.alternative.label,
              onSelect: () => {
                close();
                dialog.resolve(null);
                dialog.alternative?.onSelect();
              },
            }
          }
          onDone={(value) => {
            close();
            dialog.resolve(value);
          }}
        />
      )}
      {dialog?.kind === 'choose' && (
        <ChooseDialog
          title={dialog.title}
          message={dialog.message}
          choices={dialog.choices}
          cancel={dialog.cancel}
          warning={dialog.warning}
          onDone={(value) => {
            close();
            dialog.resolve(value);
          }}
        />
      )}
      {dialog?.kind === 'pick-connection' && (
        <PickConnectionDialog
          title={dialog.title}
          message={dialog.message}
          onDone={(id) => {
            close();
            dialog.resolve(id);
          }}
        />
      )}
      {dialog?.kind === 'password' && (
        <PasswordDialog
          connection={dialog.connection}
          onDone={(answer) => {
            close();
            dialog.resolve(answer);
          }}
        />
      )}
      {dialog?.kind === 'parameters' && (
        <ParametersDialog
          tabId={dialog.tabId}
          sql={dialog.sql}
          names={dialog.names}
          initial={dialog.values}
          onDone={(values) => {
            close();
            dialog.resolve(values);
          }}
        />
      )}
      <ConfirmDialog />
    </>
  );
}

/** Valeurs des paramètres d'une instruction, demandées avant de l'exécuter. */
function ParametersDialog({
  tabId,
  sql,
  names,
  initial,
  onDone,
}: {
  tabId?: string;
  sql: string;
  names: string[];
  initial: Record<string, ParamValue>;
  onDone: (values: Record<string, ParamValue> | null) => void;
}) {
  const t = useT();
  const [values, setValues] = useState(initial);
  const submit = () => onDone(values);
  const provider = useConnections((s) => {
    const id = tabId ? useTabs.getState().tabs.find((tab) => tab.id === tabId)?.connectionId : null;
    return s.list.find((c) => c.id === id)?.provider;
  });
  const choices = useParamChoices(tabId, sql, provider ? PROVIDER_DIALECTS[provider] : 'sql');
  return (
    <Modal
      open
      onClose={() => onDone(null)}
      title={t('params.title')}
      icon={<Variable size={18} />}
      width={560}
      className="params-dialog"
      footer={
        <>
          <button type="button" className="btn" onClick={() => onDone(null)}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" onClick={submit}>
            {t('params.run')}
          </button>
        </>
      }
    >
      <pre className="param-sql">{sql.length > 600 ? `${sql.slice(0, 600)}…` : sql}</pre>
      <p className="muted">{t('params.body')}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <ParamFields
          names={names}
          values={values}
          onChange={setValues}
          autoFocus
          tabId={tabId}
          choices={choices}
        />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** Saisie d'un texte (nom d'une feuille…), validée par Entrée. */
function PromptDialog({
  title,
  label,
  initial,
  confirmLabel,
  alternative,
  raw = false,
  suggestions,
  onDone,
}: {
  title: string;
  label: string;
  initial: string;
  confirmLabel: string;
  alternative?: { label: string; onSelect: () => void };
  raw?: boolean;
  suggestions?: string[];
  onDone: (value: string | null) => void;
}) {
  const t = useT();
  const [value, setValue] = useState(initial);
  const valid = raw || value.trim() !== '';
  const submit = () => valid && onDone(raw ? value : value.trim());
  return (
    <Modal
      open
      onClose={() => onDone(null)}
      title={title}
      icon={<PenLine size={18} />}
      width={440}
      className="prompt-dialog"
      footer={
        <>
          {alternative && (
            <button type="button" className="btn ghost footer-start" onClick={alternative.onSelect}>
              <FileCode2 size={14} /> {alternative.label}
            </button>
          )}
          <button type="button" className="btn" onClick={() => onDone(null)}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" disabled={!valid} onClick={submit}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <label className="field">
        <span className="field-label">{label}</span>
        {suggestions ? (
          <Combobox
            autoFocus
            value={value}
            suggestions={suggestions}
            onChange={setValue}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
        ) : (
          <input
            className="input"
            autoFocus
            value={value}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
        )}
      </label>
    </Modal>
  );
}

/** Choix d'une connexion (fichiers .sql ouverts depuis l'accueil), les plus récentes d'abord. */
function PickConnectionDialog({
  title,
  message,
  onDone,
}: {
  title: string;
  message: string;
  onDone: (id: string | null) => void;
}) {
  const t = useT();
  const { list, lastUsed } = useConnections();
  const sorted = [...list].sort(
    (a, b) => (lastUsed[b.id] ?? 0) - (lastUsed[a.id] ?? 0) || a.name.localeCompare(b.name),
  );
  return (
    <Modal
      open
      onClose={() => onDone(null)}
      title={title}
      icon={<FileCode2 size={18} />}
      width={460}
      className="pick-connection-dialog"
      footer={
        <button type="button" className="btn" onClick={() => onDone(null)}>
          {t('common.cancel')}
        </button>
      }
    >
      <p className="dialog-lead muted">{message}</p>
      <div className="pick-connections modal-grow">
        {sorted.map((c, i) => {
          const color = connectionColor(c.color);
          return (
            <button
              key={c.id}
              type="button"
              className="pick-connection"
              autoFocus={i === 0}
              style={color ? ({ '--conn': color } as React.CSSProperties) : undefined}
              onClick={() => onDone(c.id)}
            >
              <ProviderBadge provider={c.provider} size={28} />
              <span className="pick-connection-text">
                <span className="ellipsis">{c.name}</span>
                <span className="mono faint ellipsis">{connectionTarget(c)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

/** Choix parmi quelques possibilités, une par bouton (le premier a le focus). */
function ChooseDialog({
  title,
  message,
  choices,
  cancel,
  warning,
  onDone,
}: {
  title: string;
  message: string;
  choices: Choice[];
  cancel?: string;
  warning?: boolean;
  onDone: (value: string | null) => void;
}) {
  const t = useT();
  return (
    <Modal
      open
      onClose={() => onDone(null)}
      title={title}
      icon={warning ? <TriangleAlert size={18} /> : <Network size={18} />}
      width={460}
      className="choose-dialog"
      footer={
        <button type="button" className="btn" onClick={() => onDone(null)}>
          {cancel ?? t('common.cancel')}
        </button>
      }
    >
      <p className="dialog-lead muted">{message}</p>
      <div className="pick-connections modal-grow">
        {choices.map((c, i) => (
          <button
            key={c.value}
            type="button"
            className="pick-connection"
            autoFocus={i === 0}
            onClick={() => onDone(c.value)}
          >
            <span className="pick-connection-text">
              <span className="ellipsis">{c.label}</span>
              {c.detail && <span className="faint ellipsis">{c.detail}</span>}
            </span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function PasswordDialog({
  connection,
  onDone,
}: {
  connection: SavedConnection;
  onDone: (answer: { password: string; remember: boolean } | null) => void;
}) {
  const t = useT();
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const submit = () => onDone({ password, remember });
  const encrypted = isEncryptedFile(connection);
  return (
    <Modal
      open
      onClose={() => onDone(null)}
      title={t(encrypted ? 'connection.encrypted.key' : 'connection.prompt.title')}
      icon={<KeyRound size={18} />}
      width={420}
      className="password-dialog"
      footer={
        <>
          <button type="button" className="btn" onClick={() => onDone(null)}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" onClick={submit}>
            {t('connection.prompt.connect')}
          </button>
        </>
      }
    >
      <p className="muted">
        {encrypted
          ? t('connection.encrypted.prompt', { name: connection.name })
          : t('connection.prompt.body', {
              user: connection.username || '?',
              name: connection.name,
            })}
      </p>
      <input
        className="input"
        type="password"
        autoFocus
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && submit()}
      />
      <label className="check prompt-remember">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        {t('connection.prompt.remember')}
      </label>
    </Modal>
  );
}

function ConfirmDialog() {
  const t = useT();
  const { confirmation, closeConfirmation } = useUi();
  // Confirmation dont l'action est en cours : celle qu'elle ouvre à son tour reste utilisable.
  const [busy, setBusy] = useState<typeof confirmation>(null);
  const cancel = () => {
    confirmation?.onCancel?.();
    closeConfirmation();
  };
  return (
    <Modal
      open={!!confirmation}
      onClose={cancel}
      title={confirmation?.title ?? ''}
      icon={confirmation?.danger ? <TriangleAlert size={18} /> : undefined}
      width={confirmation?.script ? 600 : 440}
      className={confirmation?.script ? 'confirm-dialog with-script' : 'confirm-dialog'}
      resizable={confirmation?.script ? 'confirm-script' : 'confirm-dialog'}
      footer={
        <>
          <button type="button" className="btn" onClick={cancel}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className={`btn ${confirmation?.danger ? 'danger' : 'primary'}`}
            disabled={!!confirmation && busy === confirmation}
            onClick={async () => {
              if (!confirmation) return;
              setBusy(confirmation);
              try {
                await confirmation.onConfirm();
              } finally {
                setBusy((b) => (b === confirmation ? null : b));
                // Une autre confirmation a pu suivre aussitôt (garde-fous) : gardée ouverte.
                if (useUi.getState().confirmation === confirmation) closeConfirmation();
              }
            }}
          >
            {confirmation?.confirm ?? t('dialogs.confirm')}
          </button>
        </>
      }
    >
      <p className="muted">{confirmation?.message}</p>
      {confirmation?.script && (
        <SqlPreview
          id="confirmation-script"
          dialect={confirmation.script.dialect}
          statements={confirmation.script.statements}
          warnings={confirmation.script.warnings}
        />
      )}
    </Modal>
  );
}
