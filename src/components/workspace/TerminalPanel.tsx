import '@xterm/xterm/css/xterm.css';
import '../../../vendor/bestiaire/packages/terminal/src/terminal.css';
import { TerminalHost } from '@bestiaire/terminal';
import { ChevronDown, Eraser, Plus, RotateCcw, ShieldOff, SquareTerminal, X } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useT } from '../../i18n';
import { shellName, terminalLabels } from '../../lib/terminal';
import {
  clearTerminal,
  closeTerminal,
  loadTerminalProfiles,
  openTerminal,
  refreshTerminalLook,
  restartTerminal,
  viewOf,
} from '../../lib/terminalActions';
import { shortcutText } from '../../lib/shortcuts';
import { useHighContrast, useLiteMode, useThemeKind } from '../../hooks/useTheme';
import { useSettings } from '../../store/settings';
import { useTerminals } from '../../store/terminals';
import { notify } from '../../store/toasts';
import { openMenuBelow } from '../Menu';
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

/**
 * Panneau « Terminal » (#112) : interpréteurs du système (PowerShell, cmd, zsh, bash…) dans
 * des onglets, propres à l'onglet de connexion. Chaque émulateur vit hors de React
 * (`lib/terminalActions.ts`) : seul celui affiché est accroché à l'écran.
 */
export default function TerminalPanel({ tabId }: { tabId: string }) {
  const t = useT();
  const info = useTerminals((s) => s.info);
  const all = useTerminals((s) => s.items);
  const activeKey = useTerminals((s) => s.active[tabId]);
  const items = useMemo(() => all.filter((i) => i.tabId === tabId), [all, tabId]);
  const active = items.find((i) => i.key === activeKey) ?? items[items.length - 1];
  const labels = terminalLabels(items, (shell) => shellName(t, shell));
  useTerminalLook();

  useEffect(() => {
    loadTerminalProfiles().catch((error: unknown) => notify.error(t('terminal.failed'), error));
  }, [t]);

  const open = (profile?: string) =>
    void openTerminal(tabId, profile).catch((error: unknown) =>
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

  const profileMenu = (anchor: HTMLElement) =>
    openMenuBelow(
      anchor,
      info.profiles.map((p) => ({
        label: shellName(t, p.shell),
        title: p.program,
        icon: <SquareTerminal size={14} />,
        onClick: () => open(p.id),
      })),
    );

  if (!active)
    return (
      <div className="terminal-panel">
        <Empty icon={<SquareTerminal size={26} />} title={t('terminal.empty')}>
          <div className="terminal-profiles">
            {info.profiles.map((p) => (
              <button
                key={p.id}
                type="button"
                className={p.default ? 'btn small primary' : 'btn small'}
                title={p.program}
                onClick={() => open(p.id)}
              >
                <SquareTerminal size={14} />
                {shellName(t, p.shell)}
              </button>
            ))}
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
