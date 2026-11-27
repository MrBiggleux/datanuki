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

/** Ordre gardé (préférence de ce poste) ; onglets inconnus ignorés, manquants ajoutés. */
export function storedTabOrder(): ConnectionTab[] {
  try {
    const saved = JSON.parse(localStorage.getItem(ORDER_KEY) ?? '[]') as string[];
    const known = saved.filter((t): t is ConnectionTab =>
      DEFAULT_ORDER.includes(t as ConnectionTab),
    );
    return [...new Set([...known, ...DEFAULT_ORDER])];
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
  // Astuce React : la ref garde l'état du glissement ; l'état, l'onglet survolé à afficher.
  const drag = useRef<{ tab: ConnectionTab; y: number; moved: boolean } | null>(null);
  const [over, setOver] = useState<{ tab: ConnectionTab; target: ConnectionTab } | null>(null);

  const targetAt = (y: number): ConnectionTab | null => {
    for (const tab of tabs) {
      const box = refs.current.get(tab)?.getBoundingClientRect();
      if (box && y >= box.top && y <= box.bottom) return tab;
    }
    return null;
  };

  return (
    <nav className="connection-tabs" role="tablist" aria-orientation="vertical">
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
            title={t('connection.tabs.dragHint')}
            className={`connection-tab${active === tab ? ' active' : ''}${over?.target === tab && over.tab !== tab ? ' drop-target' : ''}${over?.tab === tab ? ' dragging' : ''}`}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              drag.current = { tab, y: e.clientY, moved: false };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              if (!d.moved && Math.abs(e.clientY - d.y) < 4) return;
              d.moved = true;
              const target = targetAt(e.clientY);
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
              const target = targetAt(e.clientY);
              if (target) onReorder(moveTab(tabs, d.tab, target));
            }}
            onKeyDown={(e) => {
              // Clavier : Alt+↑/↓ déplace l'onglet.
              if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
              e.preventDefault();
              const i = tabs.indexOf(tab);
              const j = e.key === 'ArrowUp' ? i - 1 : i + 1;
              if (j >= 0 && j < tabs.length) onReorder(moveTab(tabs, tab, tabs[j]));
            }}
          >
            <GripVertical size={12} className="connection-tab-grip" />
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
