import { X } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { normalizeTag, normalizeTags, tagColor } from '../../lib/connectionList';
import { Combobox } from '../Select';

/** Étiquette d'une connexion, à la couleur stable dérivée de son nom. */
export function TagChip({
  tag,
  active,
  count,
  onClick,
  onRemove,
}: {
  tag: string;
  active?: boolean;
  count?: number;
  onClick?: () => void;
  onRemove?: () => void;
}) {
  const t = useT();
  const style = { '--tag': `var(--tg-${tagColor(tag)})` } as React.CSSProperties;
  const content = (
    <>
      <span className="tag-dot" />
      <span className="ellipsis">{tag}</span>
      {count !== undefined && <span className="tag-count">{count}</span>}
    </>
  );
  if (onClick)
    return (
      <button
        type="button"
        className={`tag-chip clickable${active ? ' active' : ''}`}
        style={style}
        aria-pressed={active}
        onClick={onClick}
      >
        {content}
      </button>
    );
  return (
    <span className="tag-chip" style={style}>
      {content}
      {onRemove && (
        <button
          type="button"
          className="tag-remove"
          aria-label={t('home.tags.remove', { tag })}
          onClick={onRemove}
        >
          <X size={11} />
        </button>
      )}
    </span>
  );
}

/**
 * Saisie des étiquettes : Entrée, virgule ou tabulation ajoutent l'étiquette tapée, retour
 * arrière retire la dernière ; les étiquettes déjà utilisées sont proposées.
 */
export function TagInput({
  tags,
  suggestions,
  onChange,
  autoFocus,
}: {
  tags: string[];
  suggestions: string[];
  onChange: (tags: string[]) => void;
  autoFocus?: boolean;
}) {
  const t = useT();
  const [draft, setDraft] = useState('');
  const add = (text: string) => {
    const tag = normalizeTag(text);
    if (tag) onChange(normalizeTags([...tags, tag]));
    setDraft('');
  };
  const own = new Set(tags.map((tag) => tag.toLowerCase()));
  return (
    <div className="tag-input input">
      {tags.map((tag) => (
        <TagChip key={tag} tag={tag} onRemove={() => onChange(tags.filter((x) => x !== tag))} />
      ))}
      <Combobox
        value={draft}
        suggestions={suggestions.filter((s) => !own.has(s.toLowerCase()))}
        placeholder={tags.length ? '' : t('home.tags.placeholder')}
        aria-label={t('home.tags.label')}
        autoFocus={autoFocus}
        style={{ flex: 1, minWidth: 140, width: 'auto' }}
        onChange={(value) => {
          // Une virgule tapée (ou collée) sépare les étiquettes.
          const parts = value.split(',');
          if (parts.length > 1) {
            onChange(normalizeTags([...tags, ...parts.slice(0, -1)]));
            setDraft(parts.at(-1) ?? '');
          } else setDraft(value);
        }}
        // Suggestion choisie (clic ou Entrée) : ajoutée aussitôt.
        onPick={add}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === 'Tab') && draft.trim()) {
            e.preventDefault();
            add(draft);
          } else if (e.key === 'Backspace' && !draft && tags.length) onChange(tags.slice(0, -1));
        }}
        onBlur={() => draft.trim() && add(draft)}
      />
    </div>
  );
}
