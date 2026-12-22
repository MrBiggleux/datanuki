import { useLayoutEffect, useRef, type RefObject } from 'react';

/** Écart du bas (px) en dessous duquel la liste est considérée comme lue jusqu'à la fin. */
const NEAR = 24;

/**
 * Zone défilante qui suit sa dernière ligne à mesure qu'elle se remplit (Console). Remontée par
 * l'utilisateur pour lire plus haut, elle ne bouge plus ; le suivi reprend une fois
 * redescendue à la fin, ou quand `restart` passe à vrai (nouvelle exécution).
 *
 * Astuce React : `useLayoutEffect` s'exécute après la mise à jour du DOM mais avant l'affichage,
 * la nouvelle ligne apparaît donc déjà défilée, sans à-coup. Le suivi est gardé dans une `ref`
 * et non dans un état : défiler ne redessine rien.
 */
export function useFollowEnd<T extends HTMLElement>(
  content: unknown,
  restart: boolean,
): { ref: RefObject<T | null>; onScroll: () => void } {
  const ref = useRef<T>(null);
  const following = useRef(true);
  const toEnd = () => {
    const element = ref.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  };

  useLayoutEffect(() => {
    if (restart) following.current = true;
  }, [restart]);
  useLayoutEffect(toEnd, [content, restart]);

  // Panneau agrandi, réduit ou affiché de nouveau : la dernière ligne reste visible.
  useLayoutEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(toEnd);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  return {
    ref,
    onScroll: () => {
      const element = ref.current;
      if (element && element.clientHeight > 0)
        following.current = element.scrollHeight - element.scrollTop - element.clientHeight <= NEAR;
    },
  };
}
