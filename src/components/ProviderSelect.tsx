import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useT } from '../i18n';
import { PROVIDERS, type Provider } from '../lib/types';
import { useAnimations } from '../hooks/useTheme';
import { ProviderBadge } from './objectIcons';
import { useMobile } from '../store/platform';

/**
 * Choix de la base dans une liste déroulante dessinée (logo, nom, bases compatibles), au
 * clavier comme à la souris : flèches, Début / Fin, première lettre, Entrée, Échap.
 * Astuce React : la liste n'est montée qu'ouverte (`AnimatePresence` anime son départ) ; un
 * écouteur posé sur `window` pendant l'ouverture la ferme au clic à côté.
 */
export function ProviderSelect({
  value,
  onChange,
}: {
  value: Provider;
  onChange: (provider: Provider) => void;
}) {
  const t = useT();
  const animations = useAnimations();
  const mobile = useMobile();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(() => PROVIDERS.indexOf(value));
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [open]);

  // L'option active reste visible quand on la change au clavier.
  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  /** Oracle sur une tablette : montré, avec la raison, mais pas proposé. */
  const refused = (provider: Provider) => mobile && provider === 'oracle';
  const show = () => {
    setActive(PROVIDERS.indexOf(value));
    setOpen(true);
  };
  const choose = (provider: Provider) => {
    if (refused(provider)) return;
    setOpen(false);
    if (provider !== value) onChange(provider);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const last = PROVIDERS.length - 1;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    const move = (index: number) => {
      e.preventDefault();
      setActive(Math.max(0, Math.min(last, index)));
    };
    if (e.key === 'ArrowDown') move(active + 1);
    else if (e.key === 'ArrowUp') move(active - 1);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(last);
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      choose(PROVIDERS[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'Tab') setOpen(false);
    else if (/^\p{L}$/u.test(e.key)) {
      // Première lettre : prochaine base dont le nom commence par elle.
      const letter = e.key.toLowerCase();
      const names = PROVIDERS.map((p) => t(`common.providers.${p}`).toLowerCase());
      for (let step = 1; step <= PROVIDERS.length; step++) {
        const index = (active + step) % PROVIDERS.length;
        if (names[index].startsWith(letter)) return move(index);
      }
    }
  };

  return (
    // Fenêtre modale : Échap ferme d'abord la liste ouverte, pas la fenêtre.
    <div className="provider-select" ref={root} data-own-escape={open ? '' : undefined}>
      <button
        type="button"
        className={`provider-select-button${open ? ' open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={t('connection.provider')}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onClick={(e) => {
          e.preventDefault();
          if (open) setOpen(false);
          else show();
        }}
        onKeyDown={onKeyDown}
      >
        <ProviderBadge provider={value} size={30} />
        <span className="provider-select-text">
          <strong>{t(`common.providers.${value}`)}</strong>
          <span className="faint ellipsis">{t(`connection.compatible.${value}`)}</span>
        </span>
        <ChevronDown size={16} className="provider-select-chevron" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul
            ref={list}
            id={listId}
            role="listbox"
            aria-label={t('connection.provider')}
            className="provider-select-list"
            initial={animations ? { opacity: 0, y: -6, scale: 0.98 } : false}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={animations ? { opacity: 0, y: -6, scale: 0.98 } : undefined}
            transition={{ duration: 0.14 }}
          >
            {PROVIDERS.map((provider, index) => (
              <li
                key={provider}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={provider === value}
                aria-disabled={refused(provider) || undefined}
                className={`provider-select-option${refused(provider) ? ' refused' : ''}${index === active ? ' active' : ''}${provider === value ? ' selected' : ''}`}
                onPointerEnter={() => setActive(index)}
                // Le bouton garde le focus : le clic choisit sans le lui retirer.
                onPointerDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  // Dans le <label> d'un champ, le clic sur une option serait renvoyé au
                  // bouton, qui rouvrirait la liste : on l'annule.
                  e.preventDefault();
                  choose(provider);
                }}
              >
                <ProviderBadge provider={provider} size={26} />
                <span className="provider-select-text">
                  <strong>{t(`common.providers.${provider}`)}</strong>
                  <span className="faint">
                    {refused(provider)
                      ? t('connection.oracleMobile')
                      : t(`connection.compatible.${provider}`)}
                  </span>
                </span>
                {provider === value && <Check size={15} className="provider-select-check" />}
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
