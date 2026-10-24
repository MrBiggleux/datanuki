import {
  acceptCompletion,
  autocompletion,
  type CompletionSource,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  MSSQL,
  MySQL,
  PLSQL,
  PostgreSQL,
  SQLite,
  StandardSQL,
  keywordCompletionSource,
  schemaCompletionSource,
  type SQLDialect,
  type SQLNamespace,
} from '@codemirror/lang-sql';
import {
  bracketMatching,
  HighlightStyle,
  LanguageSupport,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import {
  Compartment,
  EditorState,
  RangeSetBuilder,
  type Extension,
  type Text,
} from '@codemirror/state';
import {
  Decoration,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useT } from '../../i18n';
import { shortcutText } from '../../lib/shortcuts';
import { registerEditor, statementsToRun } from '../../lib/editors';
import { splitStatements, statementAt, type Statement } from '../../lib/sql/split';
import type { Dialect } from '../../lib/sql/dialect';
import { clauseCompletion, dotCompletion } from '../../lib/sql/complete';
import type { TableColumns } from '../../lib/types';
import { registerDropTarget } from '../../store/objectDrag';
import { useSettings } from '../../store/settings';

/** Dialectes de CodeMirror : mots-clés, types, fonctions et syntaxe des chaînes de chacun. */
const DIALECTS: Record<Dialect, SQLDialect> = {
  sql: StandardSQL,
  plsql: PLSQL,
  tsql: MSSQL,
  postgres: PostgreSQL,
  mysql: MySQL,
  sqlite: SQLite,
};

/** Couleurs de la coloration : variables du thème (styles/themes.css). */
const highlight = HighlightStyle.define([
  {
    tag: [tags.keyword, tags.operatorKeyword, tags.modifier],
    color: 'var(--syn-keyword)',
    fontWeight: '550',
  },
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--syn-string)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--syn-number)' },
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment],
    color: 'var(--syn-comment)',
    fontStyle: 'italic',
  },
  { tag: [tags.typeName, tags.standard(tags.name)], color: 'var(--syn-type)' },
  { tag: [tags.function(tags.variableName), tags.special(tags.name)], color: 'var(--syn-method)' },
  { tag: [tags.special(tags.variableName), tags.labelName], color: 'var(--syn-constant)' },
  { tag: [tags.quote, tags.propertyName], color: 'var(--syn-key)' },
  { tag: [tags.punctuation, tags.bracket, tags.operator], color: 'var(--text-muted)' },
]);

const theme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: 'var(--code-size)',
    backgroundColor: 'var(--bg)',
    color: 'var(--text)',
  },
  '.cm-scroller': { fontFamily: 'var(--font-code)', lineHeight: '1.6' },
  '.cm-content': { caretColor: 'var(--accent)', padding: '8px 0' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '.cm-gutters': {
    backgroundColor: 'var(--bg)',
    color: 'var(--text-faint)',
    border: 'none',
    paddingRight: '4px',
  },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text-muted)' },
  '.cm-activeLine': { backgroundColor: 'var(--row-alt)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: 'var(--accent-soft) !important',
  },
  '.cm-selectionMatch': {
    backgroundColor: 'color-mix(in srgb, var(--highlight) 22%, transparent)',
  },
  '.cm-matchingBracket': {
    backgroundColor: 'var(--accent-soft)',
    outline: '1px solid var(--accent)',
  },
  '.cm-current-statement': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 7%, transparent)',
    boxShadow: 'inset 2px 0 0 var(--accent)',
  },
  '.cm-placeholder': { color: 'var(--text-faint)' },
  '.cm-tooltip': {
    backgroundColor: 'var(--bg-elev)',
    border: '1px solid var(--border-strong)',
    borderRadius: 'var(--radius)',
    boxShadow: 'var(--shadow)',
    overflow: 'hidden',
  },
  '.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--font-code)', maxHeight: '18em' },
  '.cm-tooltip-autocomplete > ul > li': { padding: '2px 8px !important' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: 'var(--accent-soft)',
    color: 'var(--text)',
  },
  '.cm-completionDetail': { color: 'var(--text-faint)', fontStyle: 'normal', marginLeft: '8px' },
  '.cm-completionIcon': { opacity: '0.7' },
  '.cm-panels': { backgroundColor: 'var(--bg-elev)', color: 'var(--text)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border)' },
  '.cm-textfield': {
    backgroundColor: 'var(--bg)',
    border: '1px solid var(--border-strong)',
    borderRadius: '4px',
    color: 'var(--text)',
  },
  '.cm-button': {
    backgroundImage: 'none',
    backgroundColor: 'var(--bg-elev-2)',
    border: '1px solid var(--border-strong)',
    borderRadius: '4px',
    color: 'var(--text)',
  },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--highlight) 35%, transparent)' },
});

/** Surligne les lignes de l'instruction sous le curseur (celle que mod+Entrée exécutera). */
function currentStatement(dialect: Dialect): Extension {
  const mark = Decoration.line({ class: 'cm-current-statement' });
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = this.build(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.focusChanged)
          this.decorations = this.build(update.view);
      }
      build(view: EditorView): DecorationSet {
        const { state } = view;
        const selection = state.selection.main;
        if (!selection.empty || state.doc.length > 500_000) return Decoration.none;
        const text = state.doc.toString();
        const statements = splitStatements(text, dialect);
        // Une seule instruction : pas besoin de la distinguer.
        if (statements.length < 2) return Decoration.none;
        const current = statementAt(statements, text, selection.head);
        if (!current) return Decoration.none;
        const builder = new RangeSetBuilder<Decoration>();
        const first = state.doc.lineAt(current.from).number;
        const last = state.doc.lineAt(current.to).number;
        for (let n = first; n <= last; n++) {
          const line = state.doc.line(n);
          builder.add(line.from, line.from, mark);
        }
        return builder.finish();
      }
    },
    { decorations: (v) => v.decorations },
  );
}

export interface EditorActions {
  /** `allRows` : toutes les lignes des résultats, sans la limite des réglages. */
  run: (statements: Statement[], allRows?: boolean) => void;
  explain: (sql: string, analyze: boolean) => void;
  cancel: () => void;
  /** Valider, annuler la transaction (F11, F12). */
  commit?: () => void;
  rollback?: () => void;
}

/**
 * Éditeur SQL d'une feuille. Astuce React : CodeMirror vit hors de React ; on le crée une
 * fois dans un effet (ref sur le conteneur) et on change sa configuration par des
 * `Compartment` quand les props changent, sans recréer l'éditeur (historique d'annulation
 * et position du curseur conservés).
 */
export function SqlEditor({
  sheetId,
  sql: text,
  initialSelection,
  dialect,
  tables,
  defaultSchema,
  readOnly = false,
  actions,
  onChange,
}: {
  sheetId: string;
  /** Texte de la feuille (store) : un changement venu d'ailleurs est reporté dans l'éditeur. */
  sql: string;
  initialSelection?: [number, number];
  dialect: Dialect;
  tables: TableColumns[];
  defaultSchema?: string;
  readOnly?: boolean;
  actions: EditorActions;
  onChange: (sql: string, selection: [number, number]) => void;
}) {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const language = useRef(new Compartment());
  const options = useRef(new Compartment());
  // Dernières actions et callbacks, lus par les raccourcis sans recréer l'éditeur.
  const latest = useRef({ actions, onChange, dialect, readOnly });
  useLayoutEffect(() => {
    latest.current = { actions, onChange, dialect, readOnly };
  });
  const { uppercaseKeywords, highlightStatement, lineNumbers: showLines } = useSettings();

  const languageExtension = (): Extension => {
    const schema: SQLNamespace = {};
    for (const table of tables) schema[table.table] = table.columns;
    const sqlDialect = DIALECTS[dialect];
    const config = {
      dialect: sqlDialect,
      schema,
      defaultSchema,
      upperCaseKeywords: uppercaseKeywords,
    };
    // Comme `sql()` de lang-sql, mais après un point (« table. », « alias. », « schéma. »)
    // seule `columnsAfterDot` répond : casse indifférente, alias de l'instruction, et ni
    // mots-clés ni doublons. Ailleurs, `columnsForClause` suit la clause : colonnes des tables
    // de l'instruction après SET, WHERE, SELECT…, tables après FROM, JOIN, UPDATE…, devant
    // les mots-clés.
    const schemaSource = schemaCompletionSource(config);
    const keywords = keywordCompletionSource(sqlDialect, uppercaseKeywords);
    const unlessAfterDot =
      (source: CompletionSource): CompletionSource =>
      (context) =>
        context.matchBefore(/\.[\p{L}\p{N}_$#]*$/u) ? null : source(context);
    // Après FROM… les tables viennent de `columnsForClause` (mises en avant), pas en double.
    const unlessTableClause =
      (source: CompletionSource): CompletionSource =>
      (context) =>
        clauseAt(context.state.doc, context.pos, tables, dialect, defaultSchema)?.kind === 'tables'
          ? null
          : source(context);
    const data = sqlDialect.language.data;
    return [
      new LanguageSupport(sqlDialect.language, [
        data.of({ autocomplete: columnsAfterDot(tables, dialect, defaultSchema) }),
        data.of({ autocomplete: unlessAfterDot(columnsForClause(tables, dialect, defaultSchema)) }),
        data.of({ autocomplete: unlessAfterDot(unlessTableClause(schemaSource)) }),
        data.of({ autocomplete: unlessAfterDot(keywords) }),
      ]),
      highlightStatement ? currentStatement(dialect) : [],
    ];
  };
  const optionExtension = (): Extension => [
    showLines ? [lineNumbers(), highlightActiveLineGutter()] : [],
    EditorState.readOnly.of(readOnly),
  ];

  useEffect(() => {
    if (!host.current) return;
    const run =
      (all: boolean, allRows = false) =>
      (v: EditorView) => {
        const statements = statementsToRun(v, latest.current.dialect, all);
        if (statements.length) latest.current.actions.run(statements, allRows);
        return true;
      };
    const explain = (analyze: boolean) => (v: EditorView) => {
      const [statement] = statementsToRun(v, latest.current.dialect, false);
      if (statement) latest.current.actions.explain(statement.text, analyze);
      return true;
    };
    const length = text.length;
    const [anchor, head] = initialSelection ?? [length, length];
    const state = EditorState.create({
      doc: text,
      selection: { anchor: Math.min(anchor, length), head: Math.min(head, length) },
      extensions: [
        keymap.of([
          { key: 'Mod-Enter', run: run(false), preventDefault: true },
          { key: 'Mod-Alt-Enter', run: run(false, true), preventDefault: true },
          { key: 'Shift-Enter', run: run(false), preventDefault: true },
          { key: 'F5', run: run(true), preventDefault: true },
          { key: 'Mod-Shift-Enter', run: run(true), preventDefault: true },
          { key: 'F10', run: explain(false), preventDefault: true },
          { key: 'Mod-e', run: explain(false), preventDefault: true },
          { key: 'F6', run: explain(true), preventDefault: true },
          { key: 'Mod-Shift-e', run: explain(true), preventDefault: true },
          {
            key: 'Mod-.',
            run: () => {
              latest.current.actions.cancel();
              return true;
            },
          },
          ...(['F11', 'Mod-Shift-c'] as const).map((key) => ({
            key,
            run: () => {
              latest.current.actions.commit?.();
              return !!latest.current.actions.commit;
            },
            preventDefault: true,
          })),
          ...(['F12', 'Mod-Shift-r'] as const).map((key) => ({
            key,
            run: () => {
              latest.current.actions.rollback?.();
              return !!latest.current.actions.rollback;
            },
            preventDefault: true,
          })),
        ]),
        history(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        autocompletion({ activateOnTyping: true, icons: true }),
        syntaxHighlighting(highlight),
        placeholder(t('workspace.editor.placeholder', { keys: shortcutText('run', t) })),
        keymap.of([
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...completionKeymap,
          // Tab valide la suggestion affichée ; sans suggestion, il indente.
          { key: 'Tab', run: acceptCompletion },
          indentWithTab,
        ]),
        theme,
        language.current.of(languageExtension()),
        options.current.of(optionExtension()),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged && !update.selectionSet) return;
          const { main } = update.state.selection;
          latest.current.onChange(update.state.doc.toString(), [main.anchor, main.head]);
        }),
      ],
    });
    const editor = new EditorView({ state, parent: host.current });
    view.current = editor;
    const unregister = registerEditor(sheetId, editor);
    // Table ou vue glissée depuis l'arborescence : son nom inséré là où elle est déposée.
    const unregisterDrop = registerDropTarget(
      `editor:${sheetId}`,
      () => !latest.current.readOnly,
      (dragged, x, y) => {
        const at = editor.posAtCoords({ x, y }) ?? editor.state.selection.main.head;
        editor.dispatch({
          changes: { from: at, insert: dragged.text },
          selection: { anchor: at + dragged.text.length },
        });
        editor.focus();
        return true;
      },
    );
    return () => {
      unregister();
      unregisterDrop();
      editor.destroy();
      view.current = null;
    };
    // L'éditeur est créé une seule fois par feuille ; le reste passe par les Compartment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetId]);

  useEffect(() => {
    view.current?.dispatch({ effects: language.current.reconfigure(languageExtension()) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialect, tables, defaultSchema, uppercaseKeywords, highlightStatement]);

  // Texte remplacé hors de l'éditeur (code source rechargé, « Afficher les données »).
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== text) {
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text } });
    }
  }, [text]);

  useEffect(() => {
    view.current?.dispatch({ effects: options.current.reconfigure(optionExtension()) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showLines, readOnly]);

  return <div className="sql-editor" ref={host} data-drop-target={`editor:${sheetId}`} />;
}

/** Bornes de l'instruction sous le curseur, gardées pour les sources de complétion. */
const bounds = new WeakMap<Text, { pos: number; start: number; end: number }>();

function statementBounds(doc: Text, pos: number, dialect: Dialect) {
  const cached = bounds.get(doc);
  if (cached?.pos === pos) return cached;
  const text = doc.toString();
  const statement = statementAt(splitStatements(text, dialect), text, pos);
  const start = statement && statement.from <= pos ? statement.from : 0;
  const end = statement ? Math.max(statement.to, pos) : text.length;
  const found = { pos, start, end };
  bounds.set(doc, found);
  return found;
}

/** Nom proposé : entre guillemets (crochets, accents graves) s'il n'est pas un nom simple. */
function quoted(name: string, dialect: Dialect) {
  if (/^[\p{L}_][\p{L}\p{N}_$#]*$/u.test(name)) return undefined;
  if (dialect === 'tsql') return `[${name.replace(/]/g, ']]')}]`;
  if (dialect === 'mysql') return `\`${name.replace(/`/g, '``')}\``;
  return `"${name.replace(/"/g, '""')}"`;
}

/**
 * Colonnes après « table. », « alias. » ou « schéma.table. », tables après « schéma. » :
 * l'instruction sous le curseur donne les alias (`lib/sql/complete.ts`).
 */
function columnsAfterDot(
  tables: TableColumns[],
  dialect: Dialect,
  defaultSchema?: string,
): CompletionSource {
  return (context) => {
    const doc = context.state.doc;
    const { start, end } = statementBounds(doc, context.pos, dialect);
    const found = dotCompletion(
      doc.sliceString(start, context.pos),
      doc.sliceString(start, end),
      tables,
      defaultSchema,
    );
    if (!found) return null;
    return {
      from: start + found.from,
      options: found.names.map((label) => ({
        label,
        type: found.kind === 'columns' ? 'property' : 'type',
        apply: quoted(label, dialect),
      })),
      validFor: /^[\p{L}\p{N}_$#]*$/u,
    };
  };
}

/** Clause sous le curseur et ce qu'elle attend (`lib/sql/complete.ts`). */
function clauseAt(
  doc: Text,
  pos: number,
  tables: TableColumns[],
  dialect: Dialect,
  defaultSchema?: string,
) {
  const { start, end } = statementBounds(doc, pos, dialect);
  return clauseCompletion(
    doc.sliceString(start, pos),
    doc.sliceString(start, end),
    tables,
    defaultSchema,
  );
}

/**
 * Complétion selon la clause : colonnes des tables de l'instruction (UPDATE t SET …, WHERE,
 * SELECT … FROM t, INSERT INTO t (…), avec leur table en détail) ou tables (FROM, JOIN,
 * UPDATE…), placées avant les mots-clés (le score de CodeMirror pénalise les noms longs de
 * quelques points : la priorité doit être nettement plus forte).
 */
function columnsForClause(
  tables: TableColumns[],
  dialect: Dialect,
  defaultSchema?: string,
): CompletionSource {
  return (context) => {
    const word = context.matchBefore(/[\p{L}\p{N}_$#]+$/u);
    if (!word && !context.explicit) return null;
    const found = clauseAt(context.state.doc, context.pos, tables, dialect, defaultSchema);
    if (!found) return null;
    return {
      from: word?.from ?? context.pos,
      options:
        found.kind === 'columns'
          ? found.columns.map(({ name, table }) => ({
              label: name,
              detail: table,
              type: 'property',
              apply: quoted(name, dialect),
              boost: 50,
            }))
          : found.names.map((name) => ({
              label: name,
              type: 'type',
              apply: quoted(name, dialect),
              boost: 30,
            })),
      validFor: /^[\p{L}\p{N}_$#]*$/u,
    };
  };
}
