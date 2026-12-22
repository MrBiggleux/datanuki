// Repli du code dans l'éditeur (flèches de la marge) : sections de `lib/sql/folds.ts`,
// recalculées après une courte pause de frappe et déplacées avec le texte entre-temps, pour
// ne rien analyser à chaque touche.

import {
  codeFolding,
  foldEffect,
  foldGutter,
  foldService,
  toggleFold,
  unfoldAll,
} from '@codemirror/language';
import { Facet, StateEffect, StateField, type Extension } from '@codemirror/state';
import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view';
import type { Dialect } from '../../lib/sql/dialect';
import { foldRanges, type FoldRange } from '../../lib/sql/folds';

/** Pause de frappe avant de relire les sections. */
const DELAY = 250;

/** Dialecte de l'éditeur, donné avec son langage (il peut changer : `Compartment`). */
export const foldDialect = Facet.define<Dialect, Dialect>({ combine: (v) => v[0] ?? 'sql' });

const setRanges = StateEffect.define<FoldRange[]>();

const ranges = StateField.define<FoldRange[]>({
  create: (state) => foldRanges(state.doc.toString(), state.facet(foldDialect)),
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setRanges)) return effect.value;
    if (!tr.docChanged) return value;
    return value
      .map(({ from, to }) => ({ from: tr.changes.mapPos(from, 1), to: tr.changes.mapPos(to, -1) }))
      .filter((r) => r.from < r.to && tr.newDoc.lineAt(r.from).to === r.from);
  },
});

const refresh = ViewPlugin.fromClass(
  class {
    timer: ReturnType<typeof setTimeout> | undefined;
    constructor(readonly view: EditorView) {}
    update(update: ViewUpdate) {
      const dialect = update.state.facet(foldDialect);
      if (!update.docChanged && dialect === update.startState.facet(foldDialect)) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        const { state } = this.view;
        this.view.dispatch({
          effects: setRanges.of(foldRanges(state.doc.toString(), state.facet(foldDialect))),
        });
      }, DELAY);
    }
    destroy() {
      clearTimeout(this.timer);
    }
  },
);

/** Section qui commence à une ligne, par dichotomie (rangées dans l'ordre du texte). */
function rangeAt(list: FoldRange[], lineEnd: number): FoldRange | null {
  let low = 0;
  let high = list.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const { from } = list[middle];
    if (from === lineEnd) return list[middle];
    if (from < lineEnd) low = middle + 1;
    else high = middle - 1;
  }
  return null;
}

/** Flèche de la marge : dessinée par le style (`.cm-fold-marker`), tournée une fois repliée. */
function marker(open: boolean, title: string) {
  const element = document.createElement('span');
  element.className = `cm-fold-marker${open ? ' open' : ''}`;
  element.title = title;
  return element;
}

/** Extensions du repli ; `titles` : infobulles des flèches (textes traduits). */
export const sqlFolding = (titles: { fold: string; unfold: string }): Extension => [
  ranges,
  refresh,
  foldService.of((state, _from, to) => rangeAt(state.field(ranges), to)),
  codeFolding({
    placeholderDOM: (_view, onclick) => {
      const element = document.createElement('span');
      element.className = 'cm-foldPlaceholder';
      element.textContent = '…';
      element.title = titles.unfold;
      element.onclick = onclick;
      return element;
    },
  }),
  foldGutter({
    markerDOM: (open) => marker(open, open ? titles.fold : titles.unfold),
    foldingChanged: (update) =>
      update.transactions.some((tr) => tr.effects.some((e) => e.is(setRanges))),
  }),
];

/** Replie ou déplie la section sous le curseur. */
export const toggleFoldAt = toggleFold;

/**
 * Replie toutes les sections, à tous les niveaux. Une ou deux définitions (un package, sa
 * spécification et son corps) restent ouvertes : on voit leurs membres repliés, pas une seule
 * ligne.
 */
export function foldEverything(view: EditorView): boolean {
  const { state } = view;
  const all = foldRanges(state.doc.toString(), state.facet(foldDialect));
  const top: FoldRange[] = [];
  for (const range of all) if (range.from >= (top.at(-1)?.to ?? 0)) top.push(range);
  const nested = (outer: FoldRange) => all.some((r) => r.from > outer.from && r.to <= outer.to);
  const kept = new Set(top.length <= 2 ? top.filter(nested) : []);
  const folded = all.filter((r) => !kept.has(r));
  if (!folded.length) return true;
  // Curseur dans une section repliée : ramené à sa première ligne, sinon elle se rouvrirait.
  const head = state.selection.main.head;
  const around = folded.find((r) => r.from < head && head < r.to);
  view.dispatch({
    ...(around ? { selection: { anchor: around.from } } : {}),
    effects: [setRanges.of(all), ...folded.map((r) => foldEffect.of(r))],
  });
  return true;
}

export const unfoldEverything = (view: EditorView): boolean => {
  unfoldAll(view);
  return true;
};
