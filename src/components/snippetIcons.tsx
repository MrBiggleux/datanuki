import { Braces } from 'lucide-react';
import { createElement } from 'react';
import { lucideIcon } from '../lib/snippetIcons';
import type { Snippet } from '../lib/types';
import { connectionColor } from './objectIcons';

const LUCIDE = 'lucide:';

/**
 * Icône d'un snippet dans le panneau : l'icône choisie (emoji ou icône de la liste) dans sa
 * couleur, sinon les accolades.
 */
export function SnippetIcon({
  snippet,
  size = 15,
  className = 'worksheet-icon',
}: {
  snippet: Pick<Snippet, 'icon' | 'color'>;
  size?: number;
  className?: string;
}) {
  const color = connectionColor(snippet.color);
  const icon = snippet.icon?.trim();
  // Emoji : sa couleur ne change pas ; la couleur choisie teinte une pastille derrière lui.
  if (icon && !icon.startsWith(LUCIDE))
    return (
      <span
        className={`${className} snippet-emoji${color ? ' colored' : ''}`}
        style={{
          fontSize: size - 2,
          width: size + 2,
          height: size + 2,
          ...(color ? { '--snippet-color': color } : {}),
        }}
        aria-hidden
      >
        {icon}
      </span>
    );
  // Astuce React : `createElement` avec le composant choisi plutôt qu'une variable en
  // majuscule créée pendant le rendu (que le compilateur de React refuse).
  return createElement(lucideIcon(icon) ?? Braces, {
    size,
    className: `${className}${color ? ' colored' : ''}`,
    style: color ? { color } : undefined,
    'aria-hidden': true,
  });
}
