import { useEffect } from 'react';
import { useTabs } from '../store/tabs';
import { hasMod, matchesShortcut } from '../lib/shortcuts';
import { useLayout } from '../store/layout';
import { openSqlFiles } from '../lib/fileActions';
import { closeSheet, saveSheet } from '../lib/worksheetActions';
import { useUi } from '../store/ui';
import { useHelp } from '../store/help';
import { usePalette } from '../store/palette';

/**
 * Raccourcis globaux (voir lib/shortcuts.ts ; « mod » = ⌘ sur macOS, Ctrl ailleurs) :
 * Ctrl+Tab / Ctrl+Maj+Tab (onglet suivant / précédent, Contrôle sur tous les systèmes),
 * mod+1…9 (onglet n), mod+T (nouvelle feuille), mod+W (fermer la feuille), mod+S / mod+Maj+S
 * (enregistrer la feuille / sous un autre nom), mod+O (ouvrir un fichier .sql), mod+, (réglages),
 * panneaux ancrables (Ctrl+Alt+L, R, O ; ⌘⌃ sur macOS). Les raccourcis d'exécution
 * (mod+Entrée, F5, F10…) sont ceux de l'éditeur. F1 (⌘⇧? sur macOS) : l'aide. mod+Maj+P :
 * palette de commandes ; mod+P : « Aller à… » (components/CommandPalette.tsx).
 */
export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (matchesShortcut(e, 'help')) {
        useHelp.getState().show();
        e.preventDefault();
        return;
      }
      if (useUi.getState().dialog || useUi.getState().confirmation) return;
      // Palette (mod+Maj+P) et « Aller à… » (mod+P) ; ouverte, l'autre raccourci change de mode.
      const palette = matchesShortcut(e, 'palette')
        ? 'commands'
        : matchesShortcut(e, 'goTo')
          ? 'goto'
          : null;
      if (palette) {
        const current = usePalette.getState();
        if (current.mode === palette) current.close();
        else current.show(palette);
        e.preventDefault();
        return;
      }
      if (usePalette.getState().mode) return;
      const tabs = useTabs.getState();
      if (e.key === 'Tab' && e.ctrlKey && !e.metaKey && !e.altKey) {
        tabs.cycle(e.shiftKey ? -1 : 1);
        e.preventDefault();
        return;
      }
      // Panneaux : affichés, ou leur zone repliée s'ils sont déjà à l'écran.
      const panel = matchesShortcut(e, 'toggleObjects')
        ? 'objects'
        : matchesShortcut(e, 'toggleResults')
          ? 'results'
          : matchesShortcut(e, 'toggleConsole')
            ? 'console'
            : null;
      if (panel && tabs.activeId) {
        useLayout.getState().toggle(panel);
        e.preventDefault();
        return;
      }
      if (!hasMod(e) || e.altKey) return;
      const active = tabs.tabs.find((t) => t.id === tabs.activeId);
      const key = e.key.toLowerCase();
      if (/^[1-9]$/.test(e.key) && !e.shiftKey) {
        const index = Number(e.key) - 1;
        tabs.activate(tabs.tabs[index]?.id ?? tabs.activeId);
      } else if (key === 't' && active && !e.shiftKey) {
        tabs.addSheet(active.id);
      } else if (key === 'w' && active) {
        closeSheet(active.id, active.activeSheet);
      } else if (key === 's' && active) {
        void saveSheet(active.id, active.activeSheet, e.shiftKey);
      } else if (key === 'o' && !e.shiftKey) {
        void openSqlFiles();
      } else if (e.key === ',') {
        useUi.getState().open({ kind: 'settings' });
      } else {
        return;
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}
