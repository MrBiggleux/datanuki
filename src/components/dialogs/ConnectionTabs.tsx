import { GripVertical, Network, Plug, ShieldCheck, Tags, type LucideIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { useT } from '../../i18n';

/** Onglets du formulaire de connexion. */
export type ConnectionTab = 'connection' | 'network' | 'security' | 'organisation';

const DEFAULT_ORDER: ConnectionTab[] = ['connection', 'network', 'security', 'organisation'];
const ORDER_KEY = 'datanuki.connectionTabs';

const ICONS: Record<ConnectionTab, LucideIcon> = {
  connection: Plug,
  network: Network,
  security: ShieldCheck,
  organisation: Tags,
};

/** Onglet épinglé en tête : base, serveur ou chaîne de connexion, à remplir d'abord. */
const PINNED: ConnectionTab = 'connection';

/** Ordre avec l'onglet épinglé en tête, onglets inconnus ignorés, manquants ajoutés. */
export function tabOrder(saved: readonly string[]): ConnectionTab[] {
  const known = saved.filter(
    (t): t is ConnectionTab => DEFAULT_ORDER.includes(t as ConnectionTab) && t !== PINNED,
  );
  return [...new Set([PINNED, ...known, ...DEFAULT_ORDER])];
}

/** Ordre gardé (préférence de ce poste). */
export function storedTabOrder(): ConnectionTab[] {
  try {
    return tabOrder(JSON.parse(localStorage.getItem(ORDER_KEY) ?? '[]') as string[]);
  } catch {
    return DEFAULT_ORDER;
  }
}

export function saveTabOrder(order: ConnectionTab[]) {
  try {
    localStorage.setItem(ORDER_KEY, JSON.stringify(order));
  } catch {
    // Stockage indisponible : l'ordre vaut pour cette fois.
  }
}

/** Ordre après avoir déplacé `moved` à la place de `target`. */
export function moveTab(order: ConnectionTab[], moved: ConnectionTab, target: ConnectionTab) {
  // L'onglet épinglé ne bouge pas et rien ne passe devant lui.
  if (moved === PINNED) return order;
  if (target === PINNED) target = order.find((t) => t !== PINNED && t !== moved) ?? moved;
  if (moved === target) return order;
  const rest = order.filter((t) => t !== moved);
  const at = rest.indexOf(target);
  const before = order.indexOf(moved) > order.indexOf(target);
  rest.splice(before ? at : at + 1, 0, moved);
  return rest;
}

/**
 * Onglets verticaux du formulaire : un clic affiche l'onglet, glisser le déplace (pointeur :
 * le glisser-déposer HTML est intercepté par Tauri sous Windows) ; un point signale un champ
 * à corriger.
 */
export function ConnectionTabs({
  tabs,
  active,
  errors,
  onSelect,
  onReorder,
}: {
  tabs: ConnectionTab[];
  active: ConnectionTab;
  errors: Partial<Record<ConnectionTab, boolean>>;
  onSelect: (tab: ConnectionTab) => void;
  onReorder: (order: ConnectionTab[]) => void;
}) {
  const t = useT();
  const refs = useRef(new Map<ConnectionTab, HTMLButtonElement>());
  const nav = useRef<HTMLElement>(null);
  // Astuce React : la ref garde l'état du glissement ; l'état, l'onglet survolé à afficher.
  const drag = useRef<{ tab: ConnectionTab; x: number; y: number; moved: boolean } | null>(null);
  const [over, setOver] = useState<{ tab: ConnectionTab; target: ConnectionTab } | null>(null);

  // Onglets en colonne, ou en ligne dans une fenêtre étroite (iPhone : `.connection-layout`
  // dans dialogs.css) : la position compte sur l'axe des onglets seulement.
  const horizontal = () =>
    nav.current ? getComputedStyle(nav.current).flexDirection.startsWith('row') : false;

  const targetAt = (x: number, y: number): ConnectionTab | null => {
    const row = horizontal();
    for (const tab of tabs) {
      const box = refs.current.get(tab)?.getBoundingClientRect();
      if (!box) continue;
      if (row ? x >= box.left && x <= box.right : y >= box.top && y <= box.bottom) return tab;
    }
    return null;
  };

  return (
    <nav ref={nav} className="connection-tabs" role="tablist" aria-orientation="vertical">
      {tabs.map((tab) => {
        const Icon = ICONS[tab];
        return (
          <button
            key={tab}
            ref={(el) => {
              if (el) refs.current.set(tab, el);
              else refs.current.delete(tab);
            }}
            type="button"
            role="tab"
            aria-selected={active === tab}
            title={tab === PINNED ? undefined : t('connection.tabs.dragHint')}
            className={`connection-tab${active === tab ? ' active' : ''}${over?.target === tab && over.tab !== tab ? ' drop-target' : ''}${over?.tab === tab ? ' dragging' : ''}`}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              if (tab === PINNED) {
                onSelect(tab);
                return;
              }
              drag.current = { tab, x: e.clientX, y: e.clientY, moved: false };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
              d.moved = true;
              const target = targetAt(e.clientX, e.clientY);
              if (target) setOver({ tab: d.tab, target });
            }}
            onPointerUp={(e) => {
              const d = drag.current;
              drag.current = null;
              e.currentTarget.releasePointerCapture(e.pointerId);
              setOver(null);
              if (!d) return;
              if (!d.moved) {
                onSelect(tab);
                return;
              }
              const target = targetAt(e.clientX, e.clientY);
              if (target) onReorder(moveTab(tabs, d.tab, target));
            }}
            onKeyDown={(e) => {
              // Clavier : Alt+↑/↓ déplace l'onglet.
              if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || tab === PINNED)
                return;
              e.preventDefault();
              const i = tabs.indexOf(tab);
              const j = e.key === 'ArrowUp' ? i - 1 : i + 1;
              if (j >= 0 && j < tabs.length) onReorder(moveTab(tabs, tab, tabs[j]));
            }}
          >
            <GripVertical
              size={12}
              className={`connection-tab-grip${tab === PINNED ? ' pinned' : ''}`}
            />
            <Icon size={15} />
            <span>{t(`connection.tabs.${tab}`)}</span>
            {errors[tab] && (
              <span className="connection-tab-error" aria-label={t('connection.required')} />
            )}
          </button>
        );
      })}
    </nav>
  );
}
