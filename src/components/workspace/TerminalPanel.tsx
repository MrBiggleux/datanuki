import '@xterm/xterm/css/xterm.css';
import '../../../vendor/bestiaire/packages/terminal/src/terminal.css';
import { TerminalHost } from '@bestiaire/terminal';
import {
  ChevronDown,
  ChevronRight,
  Database,
  Download,
  Eraser,
  Plus,
  RotateCcw,
  ShieldOff,
  SquareTerminal,
  X,
} from 'lucide-react';
import { useEffect, useMemo, type CSSProperties, type KeyboardEvent } from 'react';
import { useT } from '../../i18n';
import {
  choiceGroups,
  choiceLabel,
  choiceTitle,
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
import type { SavedConnection, TerminalInfo } from '../../lib/types';
import { useLiteMode, useThemePalette } from '../../hooks/useTheme';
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
 * qui passe après celui-ci). La palette affichée suit la famille, le contraste élevé, le thème
 * choisi et l'occasion des thèmes « Saisons », dont le fond (`--bg`) change à minuit ou avec le
 * réglage « Occasion ».
 */
function useTerminalLook() {
  const palette = useThemePalette();
  const lite = useLiteMode();
  const look = useSettings((s) => `${s.accent}|${s.codeFont}|${s.codeSize}`);
  useEffect(() => {
    const frame = requestAnimationFrame(refreshTerminalLook);
    return () => cancelAnimationFrame(frame);
  }, [palette, lite, look]);
}

/** Connexion enregistrée de l'onglet (outil connecté), s'il en a une. */
function useTabConnection(tabId: string): SavedConnection | undefined {
  // astuce React : un sélecteur qui rend une valeur simple (ici l'identifiant) ne fait
  // redessiner le composant que quand cette valeur change, pas à chaque frappe d'une feuille.
  const connectionId = useTabs((s) => s.tabs.find((tab) => tab.id === tabId)?.connectionId);
  return useConnections((s) => s.list.find((c) => c.id === connectionId));
}

/** Téléchargement de SQL*Plus en cours : barre d'avancement, rien sinon. */
function SqlplusProgress() {
  const t = useT();
  const installing = useTerminals((s) => s.installing);
  if (!installing) return null;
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

const choiceIcon = (choice: TerminalChoice, size = 14) =>
  choice.profile.kind === 'shell' ? <SquareTerminal size={size} /> : <Database size={size} />;

/** Flèches, Début et Fin : passe d'une ligne à l'autre (toutes les listes du panneau). */
function moveFocus(e: KeyboardEvent<HTMLElement>) {
  const rows = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')];
  const at = rows.indexOf(document.activeElement as HTMLButtonElement);
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[e.key];
  if (to === undefined || at < 0) return;
  e.preventDefault();
  rows[Math.min(Math.max(to, 0), rows.length - 1)]?.focus();
}

/**
 * Aucun terminal ouvert : les terminaux de ce poste en listes (interpréteurs, outils des bases),
 * chacun avec le programme lancé, ou la raison d'un refus.
 */
function TerminalStart({
  info,
  choices,
  onOpen,
}: {
  info: TerminalInfo;
  choices: TerminalChoice[];
  onOpen: (choice: TerminalChoice) => void;
}) {
  const t = useT();
  const installing = useTerminals((s) => !!s.installing);
  const groups = choiceGroups(choices, !!info.sqlplusDownload);
  // astuce React : un rang passé au CSS par une variable (`--i`) suffit à décaler l'apparition
  // des lignes ; ni état, ni minuterie, ni nouveau rendu.
  let rank = 0;
  const order = () => ({ '--i': rank++ }) as CSSProperties;
  return (
    <div className="terminal-start" onKeyDown={moveFocus}>
      <div className="terminal-start-head">
        <strong>{t('terminal.empty')}</strong>
        <span className="faint">
          {info.profiles.length
            ? t('terminal.emptyHint', { key: shortcutText('toggleTerminal', t) })
            : t('terminal.noShell')}
        </span>
      </div>
      <div className="terminal-groups">
        {groups.map((group) => (
          <section key={group.kind} aria-labelledby={`terminal-group-${group.kind}`}>
            <h4 id={`terminal-group-${group.kind}`}>{t(`terminal.groups.${group.kind}`)}</h4>
            <ul className="terminal-choices">
              {group.choices.map((choice) => (
                <li key={`${choice.profile.id}|${choice.connection?.id ?? ''}`} style={order()}>
                  <button
                    type="button"
                    className="terminal-choice"
                    title={choiceTitle(t, choice)}
                    disabled={!!choice.refusal}
                    onClick={() => onOpen(choice)}
                  >
                    <span className="terminal-choice-icon">{choiceIcon(choice, 16)}</span>
                    <span className="terminal-choice-text">
                      <span className="terminal-choice-name">{choiceLabel(t, choice)}</span>
                      <span className={choice.refusal ? 'terminal-choice-why' : 'mono'}>
                        {choiceTitle(t, choice)}
                      </span>
                    </span>
                    {choice.profile.default && (
                      <span className="badge accent">{t('terminal.default')}</span>
                    )}
                    {!choice.refusal && <ChevronRight size={14} className="terminal-choice-go" />}
                  </button>
                </li>
              ))}
              {group.kind === 'databases' && !!info.sqlplusDownload && (
                <li style={order()}>
                  {installing ? (
                    <SqlplusProgress />
                  ) : (
                    <button
                      type="button"
                      className="terminal-choice"
                      onClick={() => void installSqlplus()}
                    >
                      <span className="terminal-choice-icon">
                        <Download size={16} />
                      </span>
                      <span className="terminal-choice-text">
                        <span className="terminal-choice-name">
                          {t('terminal.sqlplusInstall', {
                            size: Math.round(info.sqlplusDownload / 1_000_000),
                          })}
                        </span>
                        <span className="terminal-choice-why">
                          {t('terminal.sqlplusInstallHint')}
                        </span>
                      </span>
                    </button>
                  )}
                </li>
              )}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/**
 * Panneau « Terminal » (#112) : interpréteurs du système (PowerShell, cmd, zsh, bash…),
 * SQL*Plus (connecté à la base de l'onglet, ou sans connexion) et l'outil des autres bases
 * (psql, sqlcmd, mysql, sqlite3, connecté à celle de l'onglet) dans des onglets, propres à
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
  const openChoice = (choice: TerminalChoice) =>
    open(choice.profile.id, choice.connection && connection);

  const profileMenu = (anchor: HTMLElement) =>
    openMenuBelow(anchor, [
      ...choices.flatMap((choice, i): MenuItem[] => [
        // Séparateur avant les outils des bases.
        choice.profile.kind !== 'shell' && choices[i - 1]?.profile.kind === 'shell' && '-',
        {
          label: choiceLabel(t, choice),
          title: choiceTitle(t, choice),
          icon: choiceIcon(choice),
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
        <TerminalStart info={info} choices={choices} onOpen={openChoice} />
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
        <SqlplusProgress />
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
