// Erreurs de compilation dans l'éditeur : mot en cause souligné, ligne teintée, pastille dans
// la marge et message au survol. Les endroits suivent le texte modifié ; ils sont remplacés à la
// compilation suivante (`store/compile.ts`).

import { RangeSet, StateEffect, StateField, type Extension, type Range } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  gutter,
  GutterMarker,
  hoverTooltip,
  type DecorationSet,
} from '@codemirror/view';
import type { LocatedError, MarkSeverity } from '../../lib/sql/compileMarks';

/** Erreur montrée dans l'éditeur, retrouvée par son objet (liste sous l'éditeur). */
interface Mark {
  error: LocatedError;
  from: number;
  to: number;
}

const setMarks = StateEffect.define<readonly LocatedError[]>();

const marks = StateField.define<Mark[]>({
  create: () => [],
  update(value, tr) {
    let next = value;
    if (tr.docChanged && next.length)
      next = next.map((m) => ({
        ...m,
        from: tr.changes.mapPos(m.from, 1),
        to: tr.changes.mapPos(m.to, -1),
      }));
    for (const effect of tr.effects)
      if (effect.is(setMarks)) {
        const { length } = tr.newDoc;
        next = effect.value.flatMap((error) =>
          error.from === undefined
            ? []
            : [{ error, from: Math.min(error.from, length), to: Math.min(error.to!, length) }],
        );
      }
    return next;
  },
  provide: (field) => [
    EditorView.decorations.from(field, (list) => (view) => decorate(list, view)),
    EditorView.editorAttributes.from(field, (list): Record<string, string> =>
      list.length ? { class: 'cm-has-errors' } : {},
    ),
  ],
});

/** La plus grave d'une ligne donne sa couleur. */
const RANK: Record<MarkSeverity, number> = { error: 2, warning: 1, ignored: 0 };

function decorate(list: Mark[], view: EditorView): DecorationSet {
  const { doc } = view.state;
  const lines = new Map<number, MarkSeverity>();
  const ranges: Range<Decoration>[] = [];
  for (const { error, from, to } of list) {
    const { severity } = error;
    if (severity !== 'ignored' && to > from)
      ranges.push(Decoration.mark({ class: `cm-compile-${severity}` }).range(from, to));
    // Cause : sa ligne ; instruction laissée de côté : toutes les siennes, à peine teintées.
    const last = severity === 'ignored' ? doc.lineAt(Math.max(from, to)).number : 0;
    for (let n = doc.lineAt(from).number, first = true; first || n <= last; n++, first = false) {
      const known = lines.get(n);
      if (!known || RANK[known] < RANK[severity]) lines.set(n, severity);
    }
  }
  for (const [n, severity] of lines)
    ranges.push(Decoration.line({ class: `cm-compile-line-${severity}` }).range(doc.line(n).from));
  return Decoration.set(ranges, true);
}

class ErrorMarker extends GutterMarker {
  constructor(
    readonly severity: MarkSeverity,
    readonly text: string,
  ) {
    super();
  }
  override eq(other: ErrorMarker) {
    return other.severity === this.severity && other.text === this.text;
  }
  override toDOM() {
    const element = document.createElement('span');
    element.className = `cm-compile-marker ${this.severity}`;
    element.title = this.text;
    return element;
  }
}

const errorGutter = gutter({
  class: 'cm-compile-gutter',
  markers: (view) => {
    const { doc } = view.state;
    const lines = new Map<number, Mark[]>();
    for (const mark of view.state.field(marks)) {
      if (mark.error.severity === 'ignored') continue;
      const { from } = doc.lineAt(mark.from);
      lines.set(from, [...(lines.get(from) ?? []), mark]);
    }
    return RangeSet.of(
      [...lines].map(([from, list]) =>
        new ErrorMarker(
          list.some((m) => m.error.severity === 'error') ? 'error' : 'warning',
          list.map((m) => m.error.error.text).join('\n'),
        ).range(from),
      ),
      true,
    );
  },
});

const messages = hoverTooltip((view, pos) => {
  const found = view.state.field(marks).filter((m) => m.from <= pos && pos <= m.to);
  if (!found.length) return null;
  // Sur la cause : elle seule ; ailleurs dans l'instruction : ce qu'Oracle en dit.
  const main = found.filter((m) => m.error.severity !== 'ignored');
  const shown = main.length ? main : found;
  return {
    pos: Math.max(...shown.map((m) => m.from)),
    end: Math.min(...shown.map((m) => m.to)),
    above: true,
    create: () => {
      const dom = document.createElement('div');
      dom.className = 'cm-compile-tooltip';
      for (const { error } of shown) {
        const line = dom.appendChild(document.createElement('div'));
        line.className = error.severity;
        line.textContent = error.error.text;
      }
      return { dom };
    },
  };
});

export const compileErrorMarks: Extension = [marks, messages];

/** Marge des erreurs : ajoutée seulement quand il y en a (`Compartment` de l'éditeur). */
export const compileErrorGutter: Extension = errorGutter;

export const showCompileErrors = (view: EditorView, errors: readonly LocatedError[]) =>
  view.dispatch({ effects: setMarks.of(errors) });

/** Va à une erreur (à sa place actuelle, le texte ayant pu bouger). */
export function goToError(view: EditorView, error: LocatedError) {
  const mark = view.state.field(marks, false)?.find((m) => m.error === error);
  if (!mark) return;
  // Curseur seulement, sans sélection : « Exécuter » ne lancerait que le mot en cause.
  view.dispatch({
    selection: { anchor: mark.from },
    effects: EditorView.scrollIntoView(mark.from, { y: 'center' }),
  });
  view.focus();
}
