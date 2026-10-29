import { useT } from '../../i18n';
import { isMac, SHORTCUTS, shortcutText, type ShortcutName } from '../../lib/shortcuts';

/**
 * Raccourcis repris dans les textes de l'aide (`{key:build}` → F7, ou ⌘B sur macOS), et
 * `{key:mod}` pour la touche de commande seule.
 */
export function useShortcutNames() {
  const t = useT();
  return (name: string) => {
    if (name === 'mod') return isMac ? '⌘' : t('common.keys.ctrl');
    return name in SHORTCUTS ? shortcutText(name as ShortcutName, t) : undefined;
  };
}
