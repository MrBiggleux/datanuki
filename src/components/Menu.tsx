import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { create } from 'zustand';

export interface MenuEntry {
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  /** Infobulle (chemin d'un fichier…), le libellé par défaut. */
  title?: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

/** `'-'` : séparateur ; une chaîne commençant par `#` : titre de section. */
export type MenuItem = MenuEntry | '-' | `#${string}` | false | null | undefined | '';

interface MenuState {
  menu: { x: number; y: number; items: MenuItem[] } | null;
  show: (x: number, y: number, items: MenuItem[]) => void;
  hide: () => void;
}

const useMenu = create<MenuState>()((set) => ({
  menu: null,
  show: (x, y, items) => set({ menu: { x, y, items } }),
  hide: () => set({ menu: null }),
}));

/** Ouvre un menu contextuel à la position de l'évènement (clic droit). */
export function openMenu(
  event: { clientX: number; clientY: number; preventDefault: () => void },
  items: MenuItem[],
) {
  event.preventDefault();
  useMenu.getState().show(event.clientX, event.clientY, items);
}

/** Ouvre un menu sous un bouton. */
export function openMenuBelow(element: HTMLElement, items: MenuItem[]) {
  const rect = element.getBoundingClientRect();
  useMenu.getState().show(rect.left, rect.bottom + 4, items);
}

/** Menu contextuel unique de l'application (placé une fois dans App). */
export function ContextMenu() {
  const { menu, hide } = useMenu();
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ x: 0, y: 0 });

  // Garde le menu dans la fenêtre.
  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const { width, height } = ref.current.getBoundingClientRect();
    setPosition({
      x: Math.max(4, Math.min(menu.x, window.innerWidth - width - 6)),
      y: Math.max(4, Math.min(menu.y, window.innerHeight - height - 6)),
    });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e.type === 'mousedown' && ref.current?.contains(e.target as Node)) return;
      hide();
    };
    window.addEventListener('mousedown', close, true);
    window.addEventListener('keydown', close, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('mousedown', close, true);
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, [menu, hide]);

  const items = (menu?.items ?? []).filter(Boolean) as Exclude<
    MenuItem,
    false | null | undefined | ''
  >[];

  return (
    <AnimatePresence>
      {menu && (
        <motion.div
          ref={ref}
          className="menu"
          role="menu"
          style={{ left: position.x, top: position.y }}
          initial={{ opacity: 0, scale: 0.96, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.08 } }}
          transition={{ duration: 0.12, ease: [0.2, 0.8, 0.2, 1] }}
          onContextMenu={(e) => e.preventDefault()}
        >
          {items.map((item, i) => {
            if (item === '-') return <div key={i} className="menu-sep" />;
            if (typeof item === 'string') {
              return (
                <div key={i} className="menu-title">
                  {item.slice(1)}
                </div>
              );
            }
            return (
              <button
                key={i}
                type="button"
                role="menuitem"
                className={`menu-item${item.danger ? ' danger' : ''}`}
                disabled={item.disabled}
                onClick={() => {
                  hide();
                  item.onClick();
                }}
              >
                <span className="menu-icon">{item.icon}</span>
                <span className="menu-label" title={item.title ?? item.label}>
                  {item.label}
                </span>
                {item.shortcut && <span className="menu-shortcut">{item.shortcut}</span>}
              </button>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
