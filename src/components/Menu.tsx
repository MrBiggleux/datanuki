import { Check } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { visibleBottom, visibleTop } from '../store/softKeyboard';

export interface MenuEntry {
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  /** Infobulle (chemin d'un fichier…), le libellé par défaut. */
  title?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Case à cocher : coche à droite du libellé quand c'est vrai. */
  checked?: boolean;
  onClick: () => void;
  /** Le menu reste ouvert après le clic, avec ces entrées (plusieurs cases à cocher). */
  stay?: () => MenuItem[];
}

/** Rangée de pastilles de couleur (couleur d'un dossier…) ; `null` : sans couleur. */
export interface MenuColors {
  colors: readonly string[];
  value: string | null;
  /** Couleur CSS d'une pastille (variable du thème). */
  css: (color: string) => string;
  label: (color: string | null) => string;
  onPick: (color: string | null) => void;
}

/** `'-'` : séparateur ; une chaîne commençant par `#` : titre de section. */
export type MenuItem = MenuEntry | MenuColors | '-' | `#${string}` | false | null | undefined | '';

interface MenuState {
  menu: { x: number; y: number; items: MenuItem[] } | null;
  show: (x: number, y: number, items: MenuItem[]) => void;
  /** Remplace les entrées du menu ouvert, sans le déplacer. */
  update: (items: MenuItem[]) => void;
  hide: () => void;
}

const useMenu = create<MenuState>()((set) => ({
  menu: null,
  show: (x, y, items) => set({ menu: { x, y, items } }),
  update: (items) => set((s) => ({ menu: s.menu && { ...s.menu, items } })),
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

/** Referme le menu ouvert (glisser commencé après un appui long). */
export const closeMenu = () => useMenu.getState().hide();

/** Menu contextuel unique de l'application (placé une fois dans App). */
export function ContextMenu() {
  const { menu, hide, update } = useMenu();
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ x: 0, y: 0 });

  // Garde le menu dans la fenêtre.
  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    // Tailles sans l'animation d'ouverture : `getBoundingClientRect` donnerait celles du menu
    // encore réduit, et il dépasserait de quelques pixels (astuce React : un effet de mise en page
    // s'exécute avant la première image de l'animation).
    const { offsetWidth: width, offsetHeight: height } = ref.current;
    setPosition({
      x: Math.max(4, Math.min(menu.x, window.innerWidth - width - 6)),
      y: Math.max(visibleTop() + 4, Math.min(menu.y, visibleBottom() - height - 6)),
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
            if ('colors' in item) {
              const pick = (color: string | null) => {
                hide();
                item.onPick(color);
              };
              return (
                <div key={i} className="menu-colors" role="group">
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={!item.value}
                    className={`color-dot small none${item.value ? '' : ' selected'}`}
                    title={item.label(null)}
                    aria-label={item.label(null)}
                    onClick={() => pick(null)}
                  />
                  {item.colors.map((color) => (
                    <button
                      key={color}
                      type="button"
                      role="menuitemradio"
                      aria-checked={item.value === color}
                      className={`color-dot small${item.value === color ? ' selected' : ''}`}
                      style={{ background: item.css(color) }}
                      title={item.label(color)}
                      aria-label={item.label(color)}
                      onClick={() => pick(color)}
                    />
                  ))}
                </div>
              );
            }
            return (
              <button
                key={i}
                type="button"
                role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                aria-checked={item.checked}
                className={`menu-item${item.danger ? ' danger' : ''}`}
                disabled={item.disabled}
                onClick={() => {
                  if (!item.stay) hide();
                  item.onClick();
                  if (item.stay) update(item.stay());
                }}
              >
                <span className="menu-icon">{item.icon}</span>
                <span className="menu-label" title={item.title ?? item.label}>
                  {item.label}
                </span>
                {item.shortcut && <span className="menu-shortcut">{item.shortcut}</span>}
                {item.checked && <Check size={14} className="menu-check" />}
              </button>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
