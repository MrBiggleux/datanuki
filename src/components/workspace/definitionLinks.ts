import { StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import {
  definitionCandidates,
  objectRefAt,
  type Candidate,
  type ObjectRef,
} from '../../lib/sql/definition';
import { isMac } from '../../lib/shortcuts';

/** Ce que l'éditeur demande à la feuille (lib/definition.ts). */
export interface DefinitionHandlers {
  /** L'objet est-il déjà connu (souligné au survol) ? */
  known: (candidates: Candidate[]) => boolean;
  /** Ctrl enfoncé : objets du schéma lus en arrière-plan. */
  prefetch: () => void;
  open: (candidates: Candidate[]) => void;
}

const setLink = StateEffect.define<{ from: number; to: number } | null>();
const link = Decoration.mark({ class: 'cm-definition-link' });

const linkField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, tr) {
    for (const effect of tr.effects)
      if (effect.is(setLink))
        return effect.value
          ? Decoration.set([link.range(effect.value.from, effect.value.to)])
          : Decoration.none;
    return decorations.map(tr.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

const isMod = (e: MouseEvent | KeyboardEvent) => (isMac ? e.metaKey : e.ctrlKey);
const isModKey = (key: string) => key === (isMac ? 'Meta' : 'Control');

/** Nom sous une position du document (lu dans sa ligne seulement). */
export function refAt(view: EditorView, pos: number): ObjectRef | null {
  const line = view.state.doc.lineAt(pos);
  const ref = objectRefAt(line.text, pos - line.from);
  if (!ref) return null;
  const shift = (p: { from: number; to: number }) => ({
    from: p.from + line.from,
    to: p.to + line.from,
  });
  return { ...ref, ...shift(ref), parts: ref.parts.map((p) => ({ ...p, ...shift(p) })) };
}

/**
 * Aller à la définition, comme dans Visual Studio : Ctrl (⌘ sur macOS) enfoncé, le nom
 * d'un objet connu sous le pointeur est souligné ; un clic ouvre sa définition. Un Ctrl+clic
 * ailleurs garde son rôle habituel (curseur supplémentaire).
 */
export function definitionLinks(handlers: () => DefinitionHandlers | undefined): Extension {
  let mouse: { x: number; y: number } | null = null;
  let modDown = false;
  let shown: { from: number; to: number } | null = null;

  const show = (view: EditorView, range: { from: number; to: number } | null) => {
    if (range?.from === shown?.from && range?.to === shown?.to) return;
    shown = range;
    view.dispatch({ effects: setLink.of(range) });
  };
  const refresh = (view: EditorView) => {
    const h = handlers();
    const pos = h && modDown && mouse ? view.posAtCoords(mouse) : null;
    const ref = pos === null || pos === undefined ? null : refAt(view, pos);
    show(view, ref && h!.known(definitionCandidates(ref)) ? ref : null);
  };
  const press = (view: EditorView) => {
    if (!modDown) handlers()?.prefetch();
    modDown = true;
    refresh(view);
  };

  return [
    linkField,
    EditorView.domEventHandlers({
      mousemove(e, view) {
        mouse = { x: e.clientX, y: e.clientY };
        if (isMod(e)) press(view);
        else if (modDown) {
          modDown = false;
          show(view, null);
        }
        return false;
      },
      mouseleave(_e, view) {
        mouse = null;
        show(view, null);
        return false;
      },
      keydown(e, view) {
        if (isModKey(e.key)) press(view);
        return false;
      },
      keyup(e, view) {
        if (isModKey(e.key)) {
          modDown = false;
          show(view, null);
        }
        return false;
      },
      blur(_e, view) {
        modDown = false;
        show(view, null);
        return false;
      },
      mousedown(e, view) {
        if (!isMod(e) || e.button !== 0 || e.shiftKey || e.altKey) return false;
        const h = handlers();
        const pos = h ? view.posAtCoords({ x: e.clientX, y: e.clientY }) : null;
        const ref = pos === null || pos === undefined ? null : refAt(view, pos);
        if (!h || !ref) return false;
        const candidates = definitionCandidates(ref);
        // Nom inconnu (mot-clé, alias…) : Ctrl+clic habituel de l'éditeur.
        if (!h.known(candidates)) return false;
        e.preventDefault();
        show(view, null);
        h.open(candidates);
        return true;
      },
    }),
  ];
}

/** Raccourci `definition` : définition du nom sous le curseur (recherche complète). */
export function definitionAtCursor(view: EditorView, handlers: DefinitionHandlers | undefined) {
  if (!handlers) return false;
  const ref = refAt(view, view.state.selection.main.head);
  if (!ref) return false;
  handlers.open(definitionCandidates(ref));
  return true;
}
