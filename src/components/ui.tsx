import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { useT } from '../i18n';
import { comboKeys, comboOf, isMac, type ShortcutName } from '../lib/shortcuts';

export function Switch({
  on,
  onChange,
  label,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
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
      style={{ width: size, height: size }}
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

/** Fenêtres ouvertes, de la plus ancienne à celle du dessus (Échap ne ferme que celle-ci). */
const openModals: object[] = [];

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
}: {
  open: boolean;
  title: ReactNode;
  icon?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  className?: string;
}) {
  const t = useT();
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
            className={`modal ${className}`}
            role="dialog"
            aria-modal
            style={{ width }}
            initial={{ opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          >
            <header className="modal-header">
              {icon && <span className="modal-icon">{icon}</span>}
              <h2>{title}</h2>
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
