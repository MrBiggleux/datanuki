// Recherche et remplacement des éditeurs SQL : panneau de CodeMirror remplacé par un panneau
// React thémé et traduit (`EditorSearchPanel.tsx`).

import { openSearchPanel, search, searchKeymap, setSearchQuery } from '@codemirror/search';
import type { Extension } from '@codemirror/state';
import { keymap, type EditorView, type Panel, type ViewUpdate } from '@codemirror/view';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { EditorSearch } from './EditorSearchPanel';

/** Demandes de remplacement par éditeur (raccourci) : le panneau ouvert les suit. */
const replaceRequests = new WeakMap<EditorView, { count: number; render?: () => void }>();

function createPanel(view: EditorView, readOnly: boolean): Panel {
  const dom = document.createElement('div');
  dom.className = 'cm-datanuki-search';
  let root: Root | null = null;
  const state = replaceRequests.get(view) ?? { count: 0 };
  replaceRequests.set(view, state);
  const render = () =>
    root?.render(createElement(EditorSearch, { view, readOnly, replaceRequest: state.count }));
  state.render = render;
  return {
    dom,
    top: true,
    mount() {
      root = createRoot(dom);
      render();
    },
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.selectionSet ||
        update.transactions.some((tr) => tr.effects.some((e) => e.is(setSearchQuery)))
      )
        render();
    },
    destroy() {
      state.render = undefined;
      const current = root;
      root = null;
      // Démonté après l'évènement en cours (le panneau peut se fermer depuis un de ses boutons).
      queueMicrotask(() => current?.unmount());
    },
  };
}

/** Ouvre le panneau avec la ligne de remplacement. */
export function openReplace(view: EditorView) {
  const state = replaceRequests.get(view) ?? { count: 0 };
  state.count++;
  replaceRequests.set(view, state);
  openSearchPanel(view);
  state.render?.();
  return true;
}

/**
 * Recherche et remplacement des éditeurs SQL, panneau thémé et traduit (à la place de celui
 * de CodeMirror) ; raccourcis : ceux de CodeMirror (mod+F, F3…) et mod+H pour remplacer.
 */
export function sqlSearch({ readOnly = false, ownReplace = false } = {}): Extension {
  return [
    search({ top: true, createPanel: (view) => createPanel(view, readOnly) }),
    keymap.of([
      // `ownReplace` : l'éditeur lie lui-même « Remplacer » (touches des réglages).
      ...(readOnly || ownReplace
        ? []
        : [
            { key: 'Mod-h', run: openReplace, preventDefault: true },
            { key: 'Mod-Alt-f', run: openReplace, preventDefault: true },
          ]),
      ...searchKeymap,
    ]),
  ];
}

/** Ouvre la recherche (bouton de la barre d'outils). */
export const openEditorSearch = (view: EditorView) => openSearchPanel(view);
