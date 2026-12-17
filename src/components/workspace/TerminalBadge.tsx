import { useTerminals } from '../../store/terminals';

/**
 * Pastille de l'onglet du panneau Terminal : terminaux en cours dans l'onglet (hors du
 * panneau, chargé à la demande avec xterm.js).
 */
export function TerminalBadge({ tabId }: { tabId: string }) {
  const count = useTerminals(
    (s) => s.items.filter((i) => i.tabId === tabId && i.status === 'running').length,
  );
  return count ? <span className="results-badge">{count}</span> : null;
}
