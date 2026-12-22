// Couleurs et icônes des objets de la base dans l'éditeur (réglage « Noms des objets ») : les
// mêmes que dans l'arborescence. Seules les lignes visibles sont lues (`lib/sql/objectNames.ts`),
// à chaque frappe ou défilement ; sans le réglage, l'extension n'est pas dans l'éditeur.

import { syntaxTree } from '@codemirror/language';
import { StateEffect, type Extension, type Range, type Text } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  type EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import type { Dialect } from '../../lib/sql/dialect';
import {
  findObjectNames,
  localNames,
  NO_LOCALS,
  type LocalNames,
  type ObjectNames,
  type TokenAt,
} from '../../lib/sql/objectNames';
import type { ObjectKind } from '../../lib/types';
import { OBJECT_ICONS } from '../objectIcons';

export interface ObjectMarkOptions {
  names: ObjectNames;
  dialect: Dialect;
  /** Modèle de l'icône d'un type d'objet, déjà rendu ; absent : couleurs seules. */
  icon?: (kind: ObjectKind) => Element | null;
  /** Schémas cités dont les objets ne sont pas encore lus. */
  onUnread: (schemas: string[]) => void;
}

/** Couleur d'un type d'objet : posée en variable, pour que le style reste dans la feuille CSS. */
const colorOf = (kind: ObjectKind) => `--object-color: ${OBJECT_ICONS[kind].color}`;

const marks = new Map<ObjectKind, Decoration>();
function markOf(kind: ObjectKind) {
  let mark = marks.get(kind);
  if (!mark) {
    mark = Decoration.mark({ class: 'cm-object', attributes: { style: colorOf(kind) } });
    marks.set(kind, mark);
  }
  return mark;
}

class IconWidget extends WidgetType {
  constructor(
    readonly kind: ObjectKind,
    readonly icon: (kind: ObjectKind) => Element | null,
  ) {
    super();
  }
  // Même type : CodeMirror garde l'élément en place au lieu de le redessiner.
  override eq(other: IconWidget) {
    return other.kind === this.kind;
  }
  override toDOM() {
    const element = document.createElement('span');
    element.className = 'cm-object-icon';
    element.setAttribute('aria-hidden', 'true');
    const model = this.icon(this.kind);
    if (model) element.append(model.cloneNode(true));
    return element;
  }
  override ignoreEvent() {
    return false;
  }
}

/** Lignes lues avant la zone visible : un `FROM` seul sur la sienne annonce le nom suivant. */
const LINES_BEFORE = 3;
/** Ligne plus longue (script généré) : laissée sans couleurs plutôt que relue à chaque frappe. */
const MAX_LINE = 20_000;

/** Alias et variables cherchés dans tout le texte : après une pause, et pas au-delà de ceci. */
const LOCALS_DELAY = 300;
const LOCALS_MAX = 400_000;
const localsRead = StateEffect.define<null>();

const readLocals = (doc: Text) =>
  doc.length > LOCALS_MAX ? NO_LOCALS : localNames(doc.toString());

function tokenReader(view: EditorView, dialect: Dialect) {
  const tree = syntaxTree(view.state);
  return (pos: number): TokenAt => {
    const { name } = tree.resolveInner(pos, 1);
    if (name === 'LineComment' || name === 'BlockComment') return 'text';
    // L'analyseur lit `"Nom"` comme une chaîne dans plusieurs dialectes où c'est un nom.
    if (name === 'String')
      return dialect !== 'mysql' && view.state.sliceDoc(pos, pos + 1) === '"' ? 'name' : 'text';
    return name === 'Keyword' || name === 'Type' || name === 'Builtin' ? 'keyword' : 'name';
  };
}

function build(
  view: EditorView,
  options: ObjectMarkOptions,
  locals: LocalNames,
  unread: Set<string>,
): DecorationSet {
  const { doc } = view.state;
  const { names, dialect, icon } = options;
  const tokenAt = tokenReader(view, dialect);
  const ranges: Range<Decoration>[] = [];
  let done = -1;
  for (const { from, to } of view.visibleRanges) {
    const first = Math.max(1, doc.lineAt(from).number - LINES_BEFORE);
    const start = Math.max(done + 1, doc.line(first).from);
    const { to: end } = doc.lineAt(to);
    if (start >= end) continue;
    let text = doc.sliceString(start, end);
    if (text.length > MAX_LINE)
      text = text.replace(/.+/g, (line) =>
        line.length > MAX_LINE ? ' '.repeat(line.length) : line,
      );
    for (const mark of findObjectNames(text, start, dialect, names, tokenAt, unread, locals)) {
      if (icon)
        ranges.push(
          Decoration.widget({ widget: new IconWidget(mark.kind, icon), side: -1 }).range(mark.from),
        );
      ranges.push(markOf(mark.kind).range(mark.from, mark.to));
    }
    done = end;
  }
  return Decoration.set(ranges, true);
}

export function objectMarks(options: ObjectMarkOptions): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      locals: LocalNames;
      timer: ReturnType<typeof setTimeout> | undefined;
      constructor(view: EditorView) {
        this.locals = readLocals(view.state.doc);
        this.decorations = this.read(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged) {
          const { view } = update;
          clearTimeout(this.timer);
          this.timer = setTimeout(() => {
            this.locals = readLocals(view.state.doc);
            view.dispatch({ effects: localsRead.of(null) });
          }, LOCALS_DELAY);
        }
        if (
          update.docChanged ||
          update.viewportChanged ||
          update.transactions.some((tr) => tr.effects.some((e) => e.is(localsRead))) ||
          syntaxTree(update.startState) !== syntaxTree(update.state)
        )
          this.decorations = this.read(update.view);
      }
      destroy() {
        clearTimeout(this.timer);
      }
      read(view: EditorView) {
        const unread = new Set<string>();
        const decorations = build(view, options, this.locals, unread);
        // Après la mise à jour de l'éditeur : la lecture d'un schéma change le store.
        if (unread.size) queueMicrotask(() => options.onUnread([...unread]));
        return decorations;
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}
