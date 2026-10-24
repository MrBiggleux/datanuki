import { AnimatePresence, motion } from 'motion/react';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { useT } from '../i18n';
import { useToasts } from '../store/toasts';
import { Spinner } from './ui';

const ICONS = {
  info: <Info size={16} />,
  success: <CircleCheck size={16} />,
  error: <CircleAlert size={16} />,
  progress: <Spinner size={14} />,
};

/** Notifications empilées en bas à droite (progression des opérations réseau comprise). */
export function Toasts() {
  const t = useT();
  const { toasts, dismiss } = useToasts();
  return (
    <div className="toasts" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout
            className={`toast ${toast.kind}`}
            initial={{ opacity: 0, x: 40, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40, transition: { duration: 0.15 } }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          >
            <span className="toast-icon">{ICONS[toast.kind]}</span>
            <div className="toast-text">
              <div className="toast-title">{toast.title}</div>
              {toast.detail && <div className="toast-detail">{toast.detail}</div>}
              {toast.kind === 'progress' && (
                <div className="toast-bar">
                  <div
                    className={toast.progress == null ? 'indeterminate' : ''}
                    style={
                      toast.progress == null ? undefined : { width: `${toast.progress * 100}%` }
                    }
                  />
                </div>
              )}
            </div>
            {toast.kind !== 'progress' && (
              <button
                type="button"
                className="icon-btn"
                onClick={() => dismiss(toast.id)}
                aria-label={t('common.close')}
              >
                <X size={14} />
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
