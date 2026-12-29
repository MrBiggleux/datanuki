import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { AI_PROVIDERS, type AiProvider } from '../../lib/assist';
import { allowedProvider, useAssist } from '../../store/assist';
import { useSettings } from '../../store/settings';
import { AiProviderMark } from '../AiProviderMark';
import { useMobile } from '../../store/platform';

/**
 * Choix du fournisseur IA : liste déroulante avec le logo et l'accès de chaque fournisseur
 * (un <select> natif ne peut pas afficher d'image) ; un nouveau fournisseur s'ajoute à
 * `AI_PROVIDERS` sans toucher à la mise en page. Mêmes styles et même clavier que le choix de
 * la langue (`LanguageSelect`) : ↑/↓, Entrée, Échap. Les fournisseurs refusés par la règle du
 * poste restent visibles, grisés, et sont sautés au clavier.
 */
export function AiProviderSelect() {
  const t = useT();
  const provider = useSettings((s) => s.aiProvider);
  const policy = useAssist((s) => s.policy);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const listId = useId();
  // Copilot passe par sa ligne de commande, absente d'une tablette.
  const mobile = useMobile();
  const providers = AI_PROVIDERS.filter((p) => !mobile || p !== 'copilot');
  const allowed = (p: AiProvider) => allowedProvider(policy, p);

  // Fermeture au clic en dehors (l'effet ne s'abonne que liste ouverte).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const choose = (p: AiProvider) => {
    if (!allowed(p)) return;
    useSettings.getState().set({ aiProvider: p });
    setOpen(false);
  };

  const toggle = () => {
    setActive(Math.max(0, providers.indexOf(provider)));
    setOpen(!open);
  };

  /** Fournisseur permis suivant (ou précédent), en boucle. */
  const next = (from: number, step: number) => {
    for (let n = 1; n <= providers.length; n++) {
      const i = (from + step * n + providers.length) % providers.length;
      if (allowed(providers[i])) return i;
    }
    return from;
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
      setActive((i) => next(i, e.key === 'ArrowDown' ? 1 : -1));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      choose(providers[active]);
    } else if (e.key === 'Escape') {
      // Ne ferme que la liste : `data-own-escape` demande à la fenêtre (Modal) d'ignorer Échap.
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div
      className="lang-select ai-provider-select"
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
        aria-label={t('assist.provider')}
        onClick={toggle}
      >
        <AiProviderMark provider={provider} size={16} />
        <span className="lang-name">{t(`assist.providers.${provider}`)}</span>
        <ChevronDown size={14} className="lang-chevron" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul
            id={listId}
            className="lang-list"
            role="listbox"
            aria-label={t('assist.provider')}
            aria-activedescendant={`${listId}-${providers[active]}`}
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.1 } }}
            transition={{ type: 'spring', stiffness: 520, damping: 34 }}
          >
            {providers.map((p, i) => (
              <li
                key={p}
                id={`${listId}-${p}`}
                role="option"
                aria-selected={p === provider}
                aria-disabled={!allowed(p) || undefined}
                className={`lang-option ai-provider-option${i === active ? ' active' : ''}`}
                onMouseEnter={() => allowed(p) && setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(p)}
              >
                <AiProviderMark provider={p} size={18} />
                <span className="ai-provider-text">
                  <span className="lang-name">{t(`assist.providers.${p}`)}</span>
                  <span className="ai-provider-hint faint">{t(`assist.providerHints.${p}`)}</span>
                </span>
                {p === provider && <Check size={14} className="lang-check" />}
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
