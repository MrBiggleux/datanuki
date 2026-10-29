import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useT } from '../i18n';

/** Option à bascule de la barre (casse, mot entier, expression régulière, filtre…). */
export interface SearchToggle {
  id: string;
  /** Contenu du bouton : icône ou petit texte (« Aa », « .* »). */
  label: ReactNode;
  title: string;
  on: boolean;
  onToggle: () => void;
}

/**
 * Barre de recherche commune à l'éditeur SQL et à la grille de résultats : champ, compteur
 * (« 3 / 12 »), précédent / suivant, options, fermeture. Entrée : suivant ; Maj+Entrée :
 * précédent ; Échap : fermer. `children` : ligne en plus (remplacement, colonne…).
 */
export function SearchBar({
  query,
  onQuery,
  current,
  total,
  invalid,
  toggles = [],
  onNext,
  onPrevious,
  onClose,
  focusKey,
  inputProps,
  extra,
  onKey,
  children,
}: {
  query: string;
  onQuery: (query: string) => void;
  /** Rang de la correspondance active (1…total), 0 s'il n'y en a pas. */
  current: number;
  total: number;
  /** Texte cherché invalide (expression régulière) : message à la place du compteur. */
  invalid?: string;
  toggles?: SearchToggle[];
  onNext: () => void;
  onPrevious: () => void;
  onClose: () => void;
  /** Change quand la barre est redemandée (raccourci) : le champ reprend le focus. */
  focusKey?: unknown;
  /** Attributs du champ (CodeMirror cherche `main-field` pour lui rendre le focus). */
  inputProps?: Record<string, string>;
  /** Contrôles placés après les options (choix de la colonne…). */
  extra?: ReactNode;
  /** Touches propres à l'appelant (afficher le remplacement…), vues avant Échap. */
  onKey?: (e: React.KeyboardEvent) => void;
  children?: ReactNode;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);

  // Astuce React : un effet qui dépend de `focusKey` s'exécute à chaque nouvelle demande,
  // même si la barre était déjà ouverte.
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focusKey]);

  return (
    <div
      className="search-bar"
      role="search"
      onKeyDown={(e) => {
        onKey?.(e);
        if (e.defaultPrevented) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="search-bar-row">
        <label className={`search-bar-field${invalid ? ' invalid' : ''}`}>
          <Search size={13} />
          <input
            ref={input}
            {...inputProps}
            value={query}
            placeholder={t('search.placeholder')}
            aria-label={t('search.placeholder')}
            spellCheck={false}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'F3') {
                e.preventDefault();
                if (e.shiftKey) onPrevious();
                else onNext();
              }
            }}
          />
          <span className={`search-bar-count${query && !total ? ' none' : ''}`} aria-live="polite">
            {invalid
              ? invalid
              : !query
                ? ''
                : total
                  ? t('search.count', { current, total })
                  : t('search.none')}
          </span>
        </label>
        {toggles.map((toggle) => (
          <button
            key={toggle.id}
            type="button"
            className={`search-bar-toggle${toggle.on ? ' on' : ''}`}
            title={toggle.title}
            aria-label={toggle.title}
            aria-pressed={toggle.on}
            onClick={toggle.onToggle}
          >
            {toggle.label}
          </button>
        ))}
        {extra}
        <span className="search-bar-sep" />
        <button
          type="button"
          className="icon-btn small"
          title={t('search.previous')}
          aria-label={t('search.previous')}
          disabled={!total}
          onClick={onPrevious}
        >
          <ChevronUp size={15} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('search.next')}
          aria-label={t('search.next')}
          disabled={!total}
          onClick={onNext}
        >
          <ChevronDown size={15} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('search.close')}
          aria-label={t('search.close')}
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </div>
      {children}
    </div>
  );
}
