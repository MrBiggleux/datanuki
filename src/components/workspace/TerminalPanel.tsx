import '@xterm/xterm/css/xterm.css';
import '../../../vendor/bestiaire/packages/terminal/src/terminal.css';
import { TerminalHost } from '@bestiaire/terminal';
import {
  ChevronDown,
  Database,
  Download,
  Eraser,
  Plus,
  RotateCcw,
  ShieldOff,
  SquareTerminal,
  X,
} from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useT, type Translate } from '../../i18n';
import {
  choiceLabel,
  shellName,
  terminalChoices,
  terminalLabels,
  type TerminalChoice,
} from '../../lib/terminal';
import {
  clearTerminal,
  closeTerminal,
  installSqlplus,
  loadTerminalProfiles,
  openTerminal,
  refreshTerminalLook,
  restartTerminal,
  viewOf,
} from '../../lib/terminalActions';
import { shortcutText } from '../../lib/shortcuts';
import type { SavedConnection } from '../../lib/types';
import { useHighContrast, useLiteMode, useThemeKind } from '../../hooks/useTheme';
import { useConnections } from '../../store/connections';
import { useSettings } from '../../store/settings';
import { useTabs } from '../../store/tabs';
import { useTerminals } from '../../store/terminals';
import { notify } from '../../store/toasts';
import { openMenuBelow, type MenuItem } from '../Menu';
import { Empty } from '../ui';

/**
 * Relit couleurs, police et rendu des terminaux quand l'apparence change. Une image plus
 * tard : les variables du thème sont alors posées sur <html> (`useTheme`, effet du parent,
 * qui passe après celui-ci).
 */
function useTerminalLook() {
  const kind = useThemeKind();
  const contrast = useHighContrast();
  const lite = useLiteMode();
  const look = useSettings(
    (s) => `${s.darkTheme}|${s.lightTheme}|${s.accent}|${s.codeFont}|${s.codeSize}`,
  );
  useEffect(() => {
    const frame = requestAnimationFrame(refreshTerminalLook);
    return () => cancelAnimationFrame(frame);
  }, [kind, contrast, lite, look]);
}

/** Raison d'un choix refusé (infobulle), sinon le programme lancé. */
const choiceTitle = (t: Translate, choice: TerminalChoice) =>
  choice.refusal && choice.connection
    ? t(`terminal.refused.${choice.refusal}`, { name: choice.connection.name })
    : choice.profile.program;

/** Connexion enregistrée de l'onglet (SQL*Plus connecté), s'il en a une. */
function useTabConnection(tabId: string): SavedConnection | undefined {
  // astuce React : un sélecteur qui rend une valeur simple (ici l'identifiant) ne fait
  // redessiner le composant que quand cette valeur change, pas à chaque frappe d'une feuille.
  const connectionId = useTabs((s) => s.tabs.find((tab) => tab.id === tabId)?.connectionId);
  return useConnections((s) => s.list.find((c) => c.id === connectionId));
}

/**
 * Téléchargement de SQL*Plus : bouton, puis barre d'avancement ; `progressOnly` : rien tant
 * qu'il n'a pas commencé (barre des onglets, lancé depuis le menu).
 */
function SqlplusInstall({ size, progressOnly }: { size: number; progressOnly?: boolean }) {
  const t = useT();
  const installing = useTerminals((s) => s.installing);
  if (installing) {
    const part = installing.total ? installing.received / installing.total : 0;
    return (
      <div className="terminal-install">
        <span className="faint">{t('terminal.sqlplusInstalling')}</span>
        <div className="prereq-progress" role="progressbar" aria-valuenow={Math.round(part * 100)}>
          <span style={{ width: `${Math.round(part * 100)}%` }} />
        </div>
      </div>
    );
  }
  if (progressOnly) return null;
  return (
    <button
      type="button"
      className="btn small"
      title={t('terminal.sqlplusInstallHint')}
      onClick={() => void installSqlplus()}
    >
      <Download size={14} />
      {t('terminal.sqlplusInstall', { size: Math.round(size / 1_000_000) })}
    </button>
  );
}

/**
 * Panneau « Terminal » (#112) : interpréteurs du système (PowerShell, cmd, zsh, bash…) et
 * SQL*Plus (connecté à la base de l'onglet, ou sans connexion) dans des onglets, propres à
 * l'onglet de connexion. Chaque émulateur vit hors de React (`lib/terminalActions.ts`) :
 * seul celui affiché est accroché à l'écran.
 */
export default function TerminalPanel({ tabId }: { tabId: string }) {
  const t = useT();
  const info = useTerminals((s) => s.info);
  const all = useTerminals((s) => s.items);
  const activeKey = useTerminals((s) => s.active[tabId]);
  const connection = useTabConnection(tabId);
  const items = useMemo(() => all.filter((i) => i.tabId === tabId), [all, tabId]);
  const active = items.find((i) => i.key === activeKey) ?? items[items.length - 1];
  const labels = terminalLabels(items, (shell) => shellName(t, shell));
  useTerminalLook();

  useEffect(() => {
    loadTerminalProfiles().catch((error: unknown) => notify.error(t('terminal.failed'), error));
  }, [t]);

  const open = (profile?: string, connected?: SavedConnection | null) =>
    void openTerminal(tabId, profile, connected).catch((error: unknown) =>
      notify.error(t('terminal.failed'), error),
    );

  if (!info) return null;
  if (!info.allowed)
    return (
      <Empty icon={<ShieldOff size={26} />} title={t('terminal.disabled')}>
        <span className="faint">
          {info.policy.disabled ? t('terminal.disabledPolicy') : t('terminal.unsupported')}
        </span>
      </Empty>
    );

  const choices = terminalChoices(info, connection);
  const icon = (choice: TerminalChoice) =>
    choice.profile.kind === 'sqlplus' ? <Database size={14} /> : <SquareTerminal size={14} />;
  const openChoice = (choice: TerminalChoice) =>
    open(choice.profile.id, choice.connection && connection);

  const profileMenu = (anchor: HTMLElement) =>
    openMenuBelow(anchor, [
      ...choices.flatMap((choice, i): MenuItem[] => [
        // Séparateur avant les outils des bases.
        choice.profile.kind === 'sqlplus' && choices[i - 1]?.profile.kind === 'shell' && '-',
        {
          label: choiceLabel(t, choice),
          title: choiceTitle(t, choice),
          icon: icon(choice),
          disabled: !!choice.refusal,
          onClick: () => openChoice(choice),
        },
      ]),
      ...(info.sqlplusDownload
        ? [
            '-' as const,
            {
              label: t('terminal.sqlplusInstall', {
                size: Math.round(info.sqlplusDownload / 1_000_000),
              }),
              title: t('terminal.sqlplusInstallHint'),
              icon: <Download size={14} />,
              onClick: () => void installSqlplus(),
            },
          ]
        : []),
    ]);

  if (!active)
    return (
      <div className="terminal-panel">
        <Empty icon={<SquareTerminal size={26} />} title={t('terminal.empty')}>
          <div className="terminal-profiles">
            {choices.map((choice) => (
              <button
                key={`${choice.profile.id}|${choice.connection?.id ?? ''}`}
                type="button"
                className={choice.profile.default ? 'btn small primary' : 'btn small'}
                title={choiceTitle(t, choice)}
                disabled={!!choice.refusal}
                onClick={() => openChoice(choice)}
              >
                {icon(choice)}
                {choiceLabel(t, choice)}
              </button>
            ))}
            {!!info.sqlplusDownload && <SqlplusInstall size={info.sqlplusDownload} />}
          </div>
          <span className="faint">
            {info.profiles.length
              ? t('terminal.emptyHint', { key: shortcutText('toggleTerminal', t) })
              : t('terminal.noShell')}
          </span>
        </Empty>
      </div>
    );

  const ended = active.status === 'exited' || active.status === 'failed';
  return (
    <div className="terminal-panel">
      <div className="terminal-bar" role="tablist" aria-label={t('terminal.panel')}>
        {items.map((item, i) => (
          <div
            key={item.key}
            role="tab"
            tabIndex={0}
            aria-selected={item.key === active.key}
            className={`terminal-tab${item.key === active.key ? ' active' : ''}`}
            title={info.profiles.find((p) => p.id === item.profile)?.program}
            onClick={() => useTerminals.getState().activate(tabId, item.key)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                useTerminals.getState().activate(tabId, item.key);
              }
            }}
            onAuxClick={(e) => {
              if (e.button === 1) closeTerminal(item.key);
            }}
          >
            <span className={`terminal-dot ${item.status}`} />
            <span className="terminal-tab-label">{labels[i]}</span>
            <button
              type="button"
              className="icon-btn terminal-tab-close"
              title={t('terminal.close')}
              aria-label={t('terminal.close')}
              onClick={(e) => {
                e.stopPropagation();
                closeTerminal(item.key);
              }}
            >
              <X size={12} />
            </button>
          </div>
        ))}
        <div className="terminal-new">
          <button
            type="button"
            className="icon-btn"
            title={t('terminal.new')}
            aria-label={t('terminal.new')}
            onClick={() => open()}
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title={t('terminal.choose')}
            aria-label={t('terminal.choose')}
            onClick={(e) => profileMenu(e.currentTarget)}
          >
            <ChevronDown size={14} />
          </button>
        </div>
        <span className="grow" />
        {!!info.sqlplusDownload && <SqlplusInstall size={info.sqlplusDownload} progressOnly />}
        {ended && (
          <button
            type="button"
            className="btn small"
            onClick={() => void restartTerminal(active.key)}
          >
            <RotateCcw size={13} />
            {t('terminal.restart')}
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          title={t('terminal.clear')}
          aria-label={t('terminal.clear')}
          onClick={() => clearTerminal(active.key)}
        >
          <Eraser size={14} />
        </button>
      </div>
      {viewOf(active.key) && (
        <TerminalHost
          key={active.key}
          view={viewOf(active.key)!}
          className="terminal-screen"
          autoFocus
        />
      )}
    </div>
  );
}
