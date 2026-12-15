// Instructions repérées dans la feuille (découpage de `lib/sql/split.ts`, celui de
// Ctrl+Entrée) : l'instruction sous le curseur, celle qui partira, a une bordure épaisse à
// gauche et un léger fond ; les autres, si on le veut, une fine bordure qui montre où chacune
// commence et finit. Seules les lignes affichées sont décorées (longs scripts).

import { RangeSetBuilder, type Extension, type Text } from '@codemirror/state';
import {
  Decoration,
  ViewPlugin,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from '@codemirror/view';
import type { Dialect } from '../../lib/sql/dialect';
import {
  splitStatements,
  statementAt,
  type SplitOptions,
  type Statement,
} from '../../lib/sql/split';

/** Au-delà, pas de découpage à chaque frappe (script énorme collé). */
const MAX_LENGTH = 500_000;

/** Lignes (numéros de CodeMirror, à partir de 1) d'une instruction. */
interface Span {
  statement: Statement;
  first: number;
  last: number;
}

const spansOf = (doc: Text, statements: Statement[]): Span[] =>
  statements.map((statement) => ({
    statement,
    first: doc.lineAt(statement.from).number,
    last: doc.lineAt(statement.to).number,
  }));

/** Décoration d'une ligne selon son instruction (courante ou non) et sa place dans elle. */
const decorations = new Map<string, Decoration>();
function lineDecoration(current: boolean, start: boolean, end: boolean) {
  const classes = [
    current ? 'cm-statement-current' : 'cm-statement',
    start && 'cm-statement-start',
    end && 'cm-statement-end',
  ]
    .filter(Boolean)
    .join(' ');
  let decoration = decorations.get(classes);
  if (!decoration) decorations.set(classes, (decoration = Decoration.line({ class: classes })));
  return decoration;
}

/**
 * `guides` : toutes les instructions délimitées, pas seulement la courante. Avec une
 * sélection, c'est elle qui partira : pas d'instruction courante. `split` : options du
 * découpage (réglage de la ligne vide), passées pour que l'extension soit refaite quand il change.
 */
export function statementHighlight(
  dialect: Dialect,
  guides: boolean,
  split: SplitOptions,
): Extension {
  return ViewPlugin.fromClass(
    class {
      spans: Span[] = [];
      decorations: DecorationSet = Decoration.none;
      constructor(view: EditorView) {
        this.split(view);
        this.decorations = this.build(view);
      }
      split(view: EditorView) {
        const { doc } = view.state;
        this.spans =
          doc.length > MAX_LENGTH
            ? []
            : spansOf(doc, splitStatements(doc.toString(), dialect, split));
      }
      update(update: ViewUpdate) {
        if (update.docChanged) this.split(update.view);
        if (update.docChanged || update.selectionSet || update.viewportChanged)
          this.decorations = this.build(update.view);
      }
      build(view: EditorView): DecorationSet {
        const { state } = view;
        if (this.spans.length === 0) return Decoration.none;
        const selection = state.selection.main;
        const current = selection.empty
          ? statementAt(
              this.spans.map((s) => s.statement),
              state.doc.toString(),
              selection.head,
            )
          : null;
        const builder = new RangeSetBuilder<Decoration>();
        let index = 0;
        for (const range of view.visibleRanges) {
          const from = state.doc.lineAt(range.from).number;
          const to = state.doc.lineAt(range.to).number;
          for (let n = from; n <= to; n++) {
            // Instructions et lignes dans l'ordre : on avance dans les deux à la fois.
            while (index < this.spans.length && this.spans[index].last < n) index++;
            // Une ligne peut porter la fin d'une instruction et le début de la suivante : la
            // courante l'emporte.
            let span = this.spans[index];
            const next = this.spans[index + 1];
            if (next && next.first <= n && next.statement === current) span = next;
            if (!span || span.first > n) continue;
            const isCurrent = span.statement === current;
            if (!isCurrent && !guides) continue;
            builder.add(
              state.doc.line(n).from,
              state.doc.line(n).from,
              lineDecoration(isCurrent, n === span.first, n === span.last),
            );
          }
        }
        return builder.finish();
      }
    },
    { decorations: (v) => v.decorations },
  );
}
