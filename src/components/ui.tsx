import { AnimatePresence, motion } from 'motion/react';
import { Maximize2, Minimize2, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useT } from '../i18n';
import { comboKeys, comboOf, isMac, type ShortcutName } from '../lib/shortcuts';
import { useSettings } from '../store/settings';

export function Switch({
  on,
  onChange,
  label,
  disabled,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={`switch${on ? ' on' : ''}`}
      onClick={() => onChange(!on)}
    />
  );
}

interface SegmentedProps<T extends string> {
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (value: T) => void;
}

export function Segmented<T extends string>({ value, options, onChange }: SegmentedProps<T>) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          title={o.title}
          className={o.value === value ? 'active' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Setting({
  title,
  desc,
  children,
}: {
  title: string;
  desc?: string;
  children: ReactNode;
}) {
  return (
    <div className="setting">
      <div>
        <div>{title}</div>
        {desc && <div className="desc">{desc}</div>}
      </div>
      {children}
    </div>
  );
}

export function Spinner({ size = 14 }: { size?: number }) {
  const t = useT();
  return (
    <span
      className="spinner"
      // Taille fixe même dans une ligne flexible dont les <span> s'étirent.
      style={{ width: size, height: size, flex: 'none' }}
      aria-label={t('common.loading')}
    />
  );
}

export function Empty({
  icon,
  title,
  children,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <div className="empty-title">{title}</div>
      {children && <div className="empty-body">{children}</div>}
    </div>
  );
}

export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="kbd">{children}</kbd>;

/** Touches d'un raccourci nommé, comme sur le clavier du système (⌘↩ ou Ctrl+Entrée). */
export function Keys({ name }: { name: ShortcutName }) {
  const t = useT();
  // Abonné au jeu de touches : redessiné quand il change (réglages › Clavier).
  useSettings((s) => s.keymap);
  const keys = comboKeys(comboOf(name), t);
  return (
    <span className="keys">
      {keys.map((key, i) => (
        <span key={i}>
          {i > 0 && !isMac && '+'}
          <Kbd>{key}</Kbd>
        </span>
      ))}
    </span>
  );
}

/** Taille la plus petite d'une fenêtre redimensionnée (petites fenêtres comprises). */
const MIN_WIDTH = 380;
const MIN_HEIGHT = 240;

/** Fenêtres ouvertes, de la plus ancienne à celle du dessus (Échap ne ferme que celle-ci). */
const openModals: object[] = [];

interface ModalSize {
  width: number;
  height: number;
}

const readSize = (key: string | undefined): { size: ModalSize | null; maximized: boolean } => {
  if (!key) return { size: null, maximized: false };
  try {
    const saved = JSON.parse(localStorage.getItem(`datanuki.modal.${key}`) ?? 'null') as {
      size?: ModalSize | null;
      maximized?: boolean;
    } | null;
    return { size: saved?.size ?? null, maximized: !!saved?.maximized };
  } catch {
    return { size: null, maximized: false };
  }
};

/**
 * Taille d'une fenêtre redimensionnable : poignée (glisser au pointeur), agrandissement,
 * mémorisation. Pendant le glisser, la taille est écrite directement sur l'élément (pas de
 * rendu React à chaque mouvement) et enregistrée au relâchement. Astuce React : l'état
 * initial est lu une seule fois (`useState(() => …)`) dans le stockage local.
 */
function useModalSize(key: string | undefined, ref: React.RefObject<HTMLDivElement | null>) {
  const [stored, setStored] = useState(() => ({ key, ...readSize(key) }));
  // Astuce React : clé changée (fenêtre restée montée qui change de rôle, comme la
  // confirmation avec ou sans script), la taille de la nouvelle clé est relue pendant le
  // rendu, sans effet ni rendu intermédiaire à la mauvaise taille.
  let state = stored;
  if (stored.key !== key) {
    state = { key, ...readSize(key) };
    setStored(state);
  }
  // Hauteur effective (variable CSS `--modal-h` : les pages qui veulent remplir la fenêtre).
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!key || !el) return;
    const observer = new ResizeObserver(() => setHeight(Math.round(el.offsetHeight)));
    observer.observe(el);
    return () => observer.disconnect();
  }, [key, ref, state.maximized]);
  const save = (next: { size: ModalSize | null; maximized: boolean }) => {
    setStored({ key, ...next });
    try {
      localStorage.setItem(`datanuki.modal.${key}`, JSON.stringify(next));
    } catch {
      // Stockage indisponible : la taille vaut pour cette session.
    }
  };
  const startResize = (e: React.PointerEvent<HTMLElement>) => {
    const el = ref.current;
    if (!el || e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const start = { x: e.clientX, y: e.clientY, w: el.offsetWidth, h: el.offsetHeight };
    // La fenêtre est centrée : elle grandit des deux côtés, d'où le double du déplacement.
    const sizeAt = (ev: PointerEvent): ModalSize => ({
      width: Math.round(
        Math.min(window.innerWidth - 32, Math.max(MIN_WIDTH, start.w + (ev.clientX - start.x) * 2)),
      ),
      height: Math.round(
        Math.min(
          window.innerHeight - 32,
          Math.max(MIN_HEIGHT, start.h + (ev.clientY - start.y) * 2),
        ),
      ),
    });
    const move = (ev: PointerEvent) => {
      const size = sizeAt(ev);
      el.style.width = `${size.width}px`;
      el.style.height = `${size.height}px`;
    };
    const up = (ev: PointerEvent) => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      save({ size: sizeAt(ev), maximized: false });
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };
  return {
    size: state.size,
    maximized: state.maximized,
    height,
    toggle: () => save({ size: state.size, maximized: !state.maximized }),
    reset: () => save({ size: null, maximized: false }),
    startResize,
  };
}

/**
 * Fenêtre de dialogue animée (fond assombri, Échap pour fermer). Le contenu est dans
 * `children` ; `footer` reçoit les boutons.
 */
export function Modal({
  open,
  title,
  icon,
  onClose,
  children,
  footer,
  width = 520,
  className = '',
  resizable,
}: {
  open: boolean;
  title: ReactNode;
  icon?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  className?: string;
  /**
   * Fenêtre redimensionnable (poignée en bas à droite) et agrandissable (bouton, ou
   * double-clic sur le titre) ; la taille est mémorisée sous cette clé. Par défaut : toute
   * fenêtre, sous sa première classe ; `false` pour s'en passer. Sa zone principale suit la
   * taille avec `.modal-grow` (styles de `.modal`).
   */
  resizable?: string | false;
}) {
  const t = useT();
  const key = resizable === false ? undefined : (resizable ?? className.split(' ').find(Boolean));
  const box = useRef<HTMLDivElement>(null);
  const sizing = useModalSize(key, box);
  useEffect(() => {
    if (!open) return;
    const token = {};
    openModals.push(token);
    const onKey = (e: KeyboardEvent) => {
      // Seule la fenêtre du dessus (confirmation empilée) réagit ; un élément qui gère
      // lui-même Échap (liste déroulante ouverte) passe en premier.
      if (openModals.at(-1) !== token) return;
      // Un menu ouvert (liste déroulante, menu contextuel) se ferme seul d'abord.
      if (document.querySelector('.menu')) return;
      if (e.key === 'Escape' && !(e.target as Element | null)?.closest?.('[data-own-escape]')) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      openModals.splice(openModals.indexOf(token), 1);
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            ref={box}
            className={`modal ${className}${sizing.maximized ? ' maximized' : ''}${sizing.size ? ' sized' : ''}`}
            role="dialog"
            aria-modal
            style={
              {
                width: sizing.maximized ? undefined : (sizing.size?.width ?? width),
                height: sizing.maximized ? undefined : sizing.size?.height,
                '--modal-h': sizing.height ? `${sizing.height}px` : undefined,
              } as React.CSSProperties
            }
            initial={{ opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          >
            <header
              className="modal-header"
              onDoubleClick={(e) =>
                key && !(e.target as Element).closest('button') && sizing.toggle()
              }
            >
              {icon && <span className="modal-icon">{icon}</span>}
              <h2>{title}</h2>
              {key && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={sizing.toggle}
                  aria-label={t(sizing.maximized ? 'common.restoreSize' : 'common.maximize')}
                  title={t(sizing.maximized ? 'common.restoreSize' : 'common.maximize')}
                >
                  {sizing.maximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                </button>
              )}
              <button
                type="button"
                className="icon-btn"
                onClick={onClose}
                aria-label={t('common.close')}
              >
                <X size={16} />
              </button>
            </header>
            <div className="modal-body">{children}</div>
            {footer && <footer className="modal-footer">{footer}</footer>}
            {key && !sizing.maximized && (
              <span
                className="modal-resize"
                aria-hidden
                onPointerDown={sizing.startResize}
                onDoubleClick={sizing.reset}
                title={t('common.resizeHint')}
              />
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Champ de formulaire avec libellé et aide. */
export function Field({
  label,
  help,
  children,
}: {
  label: string;
  help?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {help && <span className="field-help">{help}</span>}
    </label>
  );
}
