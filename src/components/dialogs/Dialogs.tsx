import { FileCode2, KeyRound, Network, PenLine, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { connectionTarget } from '../../lib/format';
import type { SavedConnection } from '../../lib/types';
import { useConnections } from '../../store/connections';
import { useUi, type Choice } from '../../store/ui';
import { connectionColor, ProviderBadge } from '../objectIcons';
import { Modal } from '../ui';
import { EdmxDialog } from '../designer/EdmxDialog';
import { RoutineRunner } from '../designer/RoutineRunner';
import { SqlPreview } from '../designer/SqlPreview';
import { TableDesigner } from '../designer/TableDesigner';
import { ViewDesigner } from '../designer/ViewDesigner';
import { useTabs } from '../../store/tabs';
import { ConnectionDialog } from './ConnectionDialog';
import { SettingsDialog } from './SettingsDialog';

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
      {dialog?.kind === 'table' && provider && (
        <TableDesigner
          tabId={dialog.tabId}
          provider={provider}
          schema={dialog.schema}
          table={dialog.table}
          foreignKey={dialog.foreignKey}
          initialTab={dialog.tab}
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
          openAfter={dialog.open}
          onClose={close}
        />
      )}
      <SettingsDialog open={dialog?.kind === 'settings'} onClose={close} />
      {dialog?.kind === 'prompt' && (
        <PromptDialog
          key={dialog.nonce}
          title={dialog.title}
          label={dialog.label}
          initial={dialog.value}
          confirmLabel={dialog.confirm}
          raw={dialog.raw}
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
      <ConfirmDialog />
    </>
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
  onDone,
}: {
  title: string;
  label: string;
  initial: string;
  confirmLabel: string;
  alternative?: { label: string; onSelect: () => void };
  raw?: boolean;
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
        <input
          className="input"
          autoFocus
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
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
      footer={
        <button type="button" className="btn" onClick={() => onDone(null)}>
          {t('common.cancel')}
        </button>
      }
    >
      <p className="dialog-lead muted">{message}</p>
      <div className="pick-connections">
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
      footer={
        <button type="button" className="btn" onClick={() => onDone(null)}>
          {cancel ?? t('common.cancel')}
        </button>
      }
    >
      <p className="dialog-lead muted">{message}</p>
      <div className="pick-connections">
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
  return (
    <Modal
      open
      onClose={() => onDone(null)}
      title={t('connection.prompt.title')}
      icon={<KeyRound size={18} />}
      width={420}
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
        {t('connection.prompt.body', { user: connection.username || '?', name: connection.name })}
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
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open={!!confirmation}
      onClose={closeConfirmation}
      title={confirmation?.title ?? ''}
      icon={confirmation?.danger ? <TriangleAlert size={18} /> : undefined}
      width={confirmation?.script ? 600 : 440}
      footer={
        <>
          <button type="button" className="btn" onClick={closeConfirmation}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className={`btn ${confirmation?.danger ? 'danger' : 'primary'}`}
            disabled={busy}
            onClick={async () => {
              if (!confirmation) return;
              setBusy(true);
              try {
                await confirmation.onConfirm();
              } finally {
                setBusy(false);
                closeConfirmation();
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
