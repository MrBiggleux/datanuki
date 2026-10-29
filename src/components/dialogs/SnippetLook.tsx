import { Check, RotateCcw } from 'lucide-react';
import { useT } from '../../i18n';
import type { Snippet } from '../../lib/types';
import { CONNECTION_COLORS } from '../objectIcons';
import {
  firstGrapheme,
  lucideValue,
  SNIPPET_ICONS,
  type SnippetIconName,
} from '../../lib/snippetIcons';
import { SnippetIcon } from '../snippetIcons';

/**
 * Apparence d'un snippet dans le panneau : une icône de la liste, ou un emoji tapé (ou collé
 * depuis le sélecteur du système), et une couleur ; par défaut, les accolades.
 */
export function SnippetLook({
  value,
  onChange,
}: {
  value: Pick<Snippet, 'icon' | 'color'>;
  onChange: (patch: Pick<Snippet, 'icon' | 'color'>) => void;
}) {
  const t = useT();
  const icon = value.icon ?? null;
  const emoji = icon && !icon.startsWith('lucide:') ? icon : '';
  return (
    <div className="snippet-look">
      <div className="snippet-look-preview" aria-hidden>
        <SnippetIcon snippet={value} size={22} className="snippet-look-icon" />
      </div>
      <div className="snippet-look-choices">
        <div className="snippet-look-icons" role="radiogroup" aria-label={t('snippets.look.icon')}>
          {(
            Object.entries(SNIPPET_ICONS) as [
              SnippetIconName,
              (typeof SNIPPET_ICONS)[SnippetIconName],
            ][]
          ).map(([name, Icon]) => {
            const selected = name === 'braces' ? !icon : icon === lucideValue(name);
            return (
              <button
                key={name}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`snippet-look-btn${selected ? ' selected' : ''}`}
                title={t(`snippets.look.icons.${name}`)}
                onClick={() =>
                  onChange({ ...value, icon: name === 'braces' ? null : lucideValue(name) })
                }
              >
                <Icon size={15} />
              </button>
            );
          })}
          <input
            className={`input snippet-look-emoji${emoji ? ' selected' : ''}`}
            value={emoji}
            placeholder="😀"
            aria-label={t('snippets.look.emoji')}
            title={t('snippets.look.emojiHint')}
            onChange={(e) => onChange({ ...value, icon: firstGrapheme(e.target.value) || null })}
          />
        </div>
        <div className="color-picker snippet-look-colors">
          <button
            type="button"
            className={`color-dot none${!value.color ? ' selected' : ''}`}
            title={t('snippets.look.noColor')}
            onClick={() => onChange({ ...value, color: null })}
          />
          {CONNECTION_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              className={`color-dot${value.color === color ? ' selected' : ''}`}
              style={{ background: `var(--tg-${color})` }}
              title={t(`common.colors.${color}`)}
              onClick={() => onChange({ ...value, color })}
            >
              {value.color === color && <Check size={12} />}
            </button>
          ))}
          {(value.icon || value.color) && (
            <button
              type="button"
              className="btn small ghost"
              onClick={() => onChange({ icon: null, color: null })}
            >
              <RotateCcw size={13} /> {t('snippets.look.reset')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
