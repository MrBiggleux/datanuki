import { useEffect } from 'react';
import { useTabs } from '../store/tabs';
import { hasMod } from '../lib/shortcuts';
import { openSqlFiles } from '../lib/fileActions';
import { closeSheet, saveSheet } from '../lib/worksheetActions';
import { useUi } from '../store/ui';

/**
 * Raccourcis globaux (voir lib/shortcuts.ts ; « mod » = ⌘ sur macOS, Ctrl ailleurs) :
 * Ctrl+Tab / Ctrl+Maj+Tab (onglet suivant / précédent, Contrôle sur tous les systèmes),
 * mod+1…9 (onglet n), mod+T (nouvelle feuille), mod+W (fermer la feuille), mod+S / mod+Maj+S
 * (enregistrer la feuille / sous un autre nom), mod+O (ouvrir un fichier .sql), mod+, (réglages). Les raccourcis d'exécution
 * (mod+Entrée, F5, F10…) sont ceux de l'éditeur.
 */
export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useUi.getState().dialog || useUi.getState().confirmation) return;
      const tabs = useTabs.getState();
      if (e.key === 'Tab' && e.ctrlKey && !e.metaKey && !e.altKey) {
        tabs.cycle(e.shiftKey ? -1 : 1);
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
