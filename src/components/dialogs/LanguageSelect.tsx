import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { LANGUAGES, languageInfo, useT, type Language } from '../../i18n';
import { useSettings } from '../../store/settings';

/**
 * Choix de la langue : liste déroulante personnalisée, avec le drapeau de chaque langue en SVG
 * (un <select> natif ne peut pas afficher d'image, et les drapeaux emoji ne s'affichent pas
 * sous Windows). Clavier : ↑/↓ pour parcourir, Entrée pour choisir, Échap pour fermer.
 */
export function LanguageSelect() {
  const t = useT();
  const language = useSettings((s) => s.language);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const listId = useId();
  const current = languageInfo(language);
  const Flag = current.flag;

  // Fermeture au clic en dehors (astuce React : l'effet ne s'abonne que liste ouverte).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const choose = (code: Language) => {
    useSettings.getState().set({ language: code });
    setOpen(false);
  };

  const toggle = () => {
    setActive(
      Math.max(
        0,
        LANGUAGES.findIndex((l) => l.code === language),
      ),
    );
    setOpen(!open);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggle();
      }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i + step + LANGUAGES.length) % LANGUAGES.length);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      choose(LANGUAGES[active].code);
    } else if (e.key === 'Escape') {
      // Ne ferme que la liste : `data-own-escape` demande à la fenêtre (Modal) d'ignorer Échap.
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div
      className="lang-select"
      ref={ref}
      onKeyDownCapture={onKey}
      data-own-escape={open || undefined}
    >
      <button
        type="button"
        className={`lang-button${open ? ' open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={t('dialogs.settings.language')}
        onClick={toggle}
      >
        <Flag className="flag" aria-hidden />
        <span className="lang-name">{current.name}</span>
        <ChevronDown size={14} className="lang-chevron" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul
            id={listId}
            className="lang-list"
            role="listbox"
            aria-activedescendant={`${listId}-${LANGUAGES[active].code}`}
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.1 } }}
            transition={{ type: 'spring', stiffness: 520, damping: 34 }}
          >
            {LANGUAGES.map(({ code, name, flag: ItemFlag }, i) => (
              <li
                key={code}
                id={`${listId}-${code}`}
                role="option"
                aria-selected={code === language}
                className={`lang-option${i === active ? ' active' : ''}`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(code)}
              >
                <ItemFlag className="flag" aria-hidden />
                <span className="lang-name">{name}</span>
                {code === language && <Check size={14} className="lang-check" />}
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
