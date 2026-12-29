import {
  acceptCompletion,
  autocompletion,
  type Completion,
  type CompletionSource,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  snippetCompletion,
  startCompletion,
} from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  keywordCompletionSource,
  schemaCompletionSource,
  type SQLNamespace,
} from '@codemirror/lang-sql';
import { DIALECTS, editorLanguage } from '../../lib/sql/codemirror';
import {
  bracketMatching,
  LanguageSupport,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import { highlightSelectionMatches } from '@codemirror/search';
import { Compartment, EditorState, type Extension, type Text } from '@codemirror/state';
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder,
  tooltips,
} from '@codemirror/view';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useT } from '../../i18n';
import { currentKeymap, editorKeys, shortcutText, type ShortcutName } from '../../lib/shortcuts';
import { formatInEditor, registerEditor, statementsToRun } from '../../lib/editors';
import { useSoftKeyboard, visibleBottom } from '../../store/softKeyboard';
import { clampSelection, normalizeLineEndings } from '../../lib/lineEndings';
import { definitionAtCursor, definitionLinks, type DefinitionHandlers } from './definitionLinks';
import { splitStatements, statementAt, type Statement } from '../../lib/sql/split';
import type { Dialect } from '../../lib/sql/dialect';
import type { Snippet } from '../../lib/types';
import {
  clauseCompletion,
  completionQuote,
  dotCompletion,
  neededSchemas,
  type OtherSchema,
  joinConditions,
  packageAfterDot,
} from '../../lib/sql/complete';
import { phraseCompletion } from '../../lib/sql/phrases';
import { insideString, valueTarget, valueText, type ValueTarget } from '../../lib/sql/values';
import type { ColumnValues } from '../../lib/valueCompletionActions';
import type { ConstantPackage } from '../../lib/sql/packages';
import { uppercaseKeywordsOnType } from '../../lib/sql/keywordCase';
import type { Relation, RoutineName, TableColumns } from '../../lib/types';
import { registerDropTarget } from '../../store/objectDrag';
import type { ObjectNames } from '../../lib/sql/objectNames';
import { ObjectIcon, OBJECT_ICONS } from '../objectIcons';
import type { LocatedError } from '../../lib/sql/compileMarks';
import { compileErrorGutter, compileErrorMarks, showCompileErrors } from './compileMarks';
import { openReplace, sqlSearch } from './editorSearch';
import {
  foldDialect,
  foldEverything,
  sqlFolding,
  toggleFoldAt,
  unfoldEverything,
} from './sqlFolding';
import { statementHighlight } from './statementHighlight';
import { objectMarks } from './objectMarks';
import { sqlHighlight as highlight, sqlTheme as theme } from './sqlTheme';
import { useSettings } from '../../store/settings';

export interface EditorActions {
  /** `allRows` : toutes les lignes des résultats, sans la limite des réglages. */
  run: (statements: Statement[], allRows?: boolean) => void;
  explain: (sql: string, analyze: boolean) => void;
  cancel: () => void;
  /** Aller à la définition d'un objet (Ctrl+clic, raccourci `definition`). */
  definition?: DefinitionHandlers;
  /** Valider, annuler la transaction (F11, F12). */
  commit?: () => void;
  rollback?: () => void;
  /** Écrire avec l'IA (mod+K), si les fonctions IA sont activées. */
  aiWrite?: () => void;
}

/**
 * Éditeur SQL d'une feuille. Astuce React : CodeMirror vit hors de React ; on le crée une
 * fois dans un effet (ref sur le conteneur) et on change sa configuration par des
 * `Compartment` quand les props changent, sans recréer l'éditeur (historique d'annulation
 * et position du curseur conservés).
 */
const NO_RELATIONS: Relation[] = [];

/** Place des suggestions et infobulles : au-dessus du clavier à l'écran et de sa barre. */
const tooltipSpace = () => ({
  left: 0,
  right: window.innerWidth,
  top: useSoftKeyboard.getState().top,
  bottom: document.querySelector('.key-bar')?.getBoundingClientRect().top ?? visibleBottom(),
});

const NO_SNIPPETS: Snippet[] = [];
const NO_ROUTINES: RoutineName[] = [];
const NO_CONSTANTS: ConstantPackage[] = [];
const NO_ERRORS: LocatedError[] = [];

/** Appel d'une routine : ses paramètres en champs à remplir (Tab), sinon des parenthèses. */
function routineOption(routine: RoutineName, dialect: Dialect, boost = 0): Completion {
  const name = quoted(routine.name, dialect) ?? routine.name;
  const fields = routine.arguments.map((a) => `\${${a.replace(/[{}]/g, '')}}`).join(', ');
  return snippetCompletion(`${name}(${fields || '${}'})`, {
    label: routine.name,
    detail: routine.arguments.length ? `(${routine.arguments.join(', ')})` : '()',
    type: routine.kind === 'function' ? 'function' : 'method',
    boost,
  });
}

/**
 * Fonctions, procédures et packages : par leur nom (packages, routines autonomes), et après
 * « package. » ses fonctions, procédures et constantes (packages de constantes, avec leur
 * valeur) ; après « schéma. » (schéma courant) les packages et routines autonomes.
 */
function routineSources(
  routines: RoutineName[],
  constants: ConstantPackage[],
  dialect: Dialect,
  defaultSchema?: string,
): { afterDot: CompletionSource; bare: CompletionSource } {
  const standalone = routines.filter((r) => !r.package);
  const topLevel = (boost: number): Completion[] =>
    standalone.map((r) =>
      r.kind === 'package'
        ? { label: r.name, type: 'namespace', apply: quoted(r.name, dialect), boost }
        : routineOption(r, dialect, boost),
    );
  const packages = [
    ...new Set([
      ...standalone.filter((r) => r.kind === 'package').map((r) => r.name),
      ...routines.flatMap((r) => (r.package ? [r.package] : [])),
      ...constants.filter((p) => p.schema === defaultSchema).map((p) => p.name),
    ]),
  ];
  const bareOptions = topLevel(-5);
  return {
    afterDot: (context) => {
      const doc = context.state.doc;
      const { start } = statementBounds(doc, context.pos, dialect);
      const found = packageAfterDot(doc.sliceString(start, context.pos), packages, defaultSchema);
      if (!found) return null;
      const pkg =
        constants.find((p) => p.name === found.package && p.schema === defaultSchema) ??
        constants.find((p) => p.name === found.package);
      const options: Completion[] = found.schema
        ? topLevel(0)
        : [
            ...routines
              .filter((r) => r.package === found.package)
              .map((r) => routineOption(r, dialect, 10)),
            ...(pkg?.constants ?? []).map((c) => ({
              label: c.name,
              detail: `= ${c.value}`,
              info: c.type,
              type: 'constant',
              boost: 20,
            })),
          ];
      return options.length
        ? { from: start + found.from, options, validFor: /^[\p{L}\p{N}_$#]*$/u }
        : null;
    },
    bare: (context) => {
      if (!bareOptions.length) return null;
      const word = context.matchBefore(/[\p{L}\p{N}_$#]{2,}$/u);
      return word ? { from: word.from, options: bareOptions } : null;
    },
  };
}

/**
 * Snippets proposés par leur nom, après les mots-clés ; choisis, leurs champs `${nom}` se
 * remplissent l'un après l'autre (Tab).
 */
function snippetSource(snippets: Snippet[]): CompletionSource {
  const options = snippets.map((s) =>
    snippetCompletion(s.sql, {
      label: s.name,
      detail: s.folder ?? undefined,
      info: s.sql,
      type: 'text',
      boost: -10,
    }),
  );
  return (context) => {
    if (!options.length) return null;
    const word = context.matchBefore(/[\p{L}\p{N}_]{2,}$/u);
    return word ? { from: word.from, options } : null;
  };
}

export function SqlEditor({
  sheetId,
  sql: text,
  initialSelection,
  dialect,
  tables,
  relations = NO_RELATIONS,
  snippets = NO_SNIPPETS,
  routines = NO_ROUTINES,
  constants = NO_CONSTANTS,
  defaultSchema,
  otherSchema,
  loadSchema,
  reloadTables,
  loadValues,
  objects,
  readOnly = false,
  errors = NO_ERRORS,
  actions,
  onChange,
}: {
  sheetId: string;
  /** Texte de la feuille (store) : un changement venu d'ailleurs est reporté dans l'éditeur. */
  sql: string;
  initialSelection?: [number, number];
  dialect: Dialect;
  tables: TableColumns[];
  /** Clés étrangères du schéma : conditions proposées après un JOIN. */
  relations?: Relation[];
  /** Snippets proposés par l'auto-complétion (ceux de la connexion). */
  snippets?: Snippet[];
  /** Fonctions, procédures, packages et leurs membres du schéma courant. */
  routines?: RoutineName[];
  /** Packages de constantes lus (membres proposés après « package. »). */
  constants?: ConstantPackage[];
  defaultSchema?: string;
  /** Tables d'un autre schéma déjà lu (lues dans le store : toujours à jour). */
  otherSchema?: OtherSchema;
  /** Lit un autre schéma cité dans la feuille (`HR.`, `FROM hr.employees`). */
  loadSchema?: (schema: string) => Promise<void>;
  /** Relit les tables du schéma courant, appelée quand la complétion n'en a aucune. */
  reloadTables?: () => void;
  /** Valeurs d'une colonne (`WHERE Brand = '|`), lues dans la table. */
  loadValues?: (target: ValueTarget) => Promise<ColumnValues>;
  /** Objets de la base à colorer (réglage « Noms des objets ») ; `names` nul : aucun. */
  objects?: {
    names: ObjectNames | null;
    icons: boolean;
    onUnread: (schemas: string[]) => void;
  };
  readOnly?: boolean;
  /** Erreurs de compilation situées dans ce texte (Oracle), soulignées. */
  errors?: LocatedError[];
  actions: EditorActions;
  onChange: (sql: string, selection: [number, number]) => void;
}) {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const language = useRef(new Compartment());
  const options = useRef(new Compartment());
  // Touches des commandes (profil et touches personnelles des réglages, `lib/shortcuts.ts`).
  const commands = useRef(new Compartment());
  // Marge des erreurs de compilation, seulement quand il y en a.
  const errorGutter = useRef(new Compartment());
  // Noms d'objets en couleurs (réglage) et modèles de leurs icônes.
  const objectColors = useRef(new Compartment());
  const icons = useRef<HTMLDivElement>(null);
  const keymapSetting = useSettings((s) => s.keymap);
  // Autres schémas déjà demandés par l'auto-complétion (une seule lecture chacun).
  const requested = useRef(new Set<string>());
  // Dernières actions et callbacks, lus par les raccourcis sans recréer l'éditeur.
  const latest = useRef({ actions, onChange, dialect, readOnly });
  useLayoutEffect(() => {
    latest.current = { actions, onChange, dialect, readOnly };
  });
  const {
    uppercaseKeywords,
    highlightStatement,
    statementGuides,
    blankLineSplit,
    lineNumbers: showLines,
  } = useSettings();

  /** Commandes de l'éditeur, chacune sur ses touches en vigueur (deux formes : ce système et l'autre). */
  const commandKeymap = (): Extension => {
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
    const bind = (name: ShortcutName, command: (v: EditorView) => boolean, prevent = true) =>
      editorKeys(name).map((key) => ({ key, run: command, preventDefault: prevent }));
    const { profile, custom } = currentKeymap();
    return keymap.of([
      ...bind('run', run(false)),
      ...bind('runAll', run(false, true)),
      // Maj+Entrée exécute aussi l'instruction avec les touches de Datanuki.
      ...(profile === 'datanuki' && !custom.run
        ? [{ key: 'Shift-Enter', run: run(false), preventDefault: true }]
        : []),
      ...bind('runScript', run(true)),
      ...bind('explain', explain(false)),
      ...bind('analyze', explain(true)),
      ...bind('definition', (v) => definitionAtCursor(v, latest.current.actions.definition)),
      ...bind('format', (v) => {
        void formatInEditor(v, latest.current.dialect);
        return true;
      }),
      ...bind(
        'cancel',
        () => {
          latest.current.actions.cancel();
          return true;
        },
        false,
      ),
      ...bind('aiWrite', () => {
        latest.current.actions.aiWrite?.();
        return !!latest.current.actions.aiWrite;
      }),
      ...bind('commit', () => {
        latest.current.actions.commit?.();
        return !!latest.current.actions.commit;
      }),
      ...bind('rollback', () => {
        latest.current.actions.rollback?.();
        return !!latest.current.actions.rollback;
      }),
      ...bind('foldToggle', toggleFoldAt),
      ...bind('foldAll', foldEverything),
      ...bind('unfoldAll', unfoldEverything),
      ...bind('complete', startCompletion),
      ...(latest.current.readOnly ? [] : bind('replace', openReplace)),
    ]);
  };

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
    // La source de lang-sql délimite tout nom qui n'est pas en minuscules (« "EMPLOYEES" »
    // sous Oracle) : ses propositions suivent la même règle que les autres sources.
    const schemaSource = requoted(schemaCompletionSource(config), dialect);
    const others = otherSchemas(tables, defaultSchema, otherSchema, loadSchema, requested.current);
    const keywords = keywordCompletionSource(sqlDialect, uppercaseKeywords);
    // Dans une chaîne (`'Ap`), seules les valeurs de la colonne sont proposées.
    const unlessInString =
      (source: CompletionSource): CompletionSource =>
      (context) => {
        const { start } = statementBounds(context.state.doc, context.pos, dialect);
        return insideString(context.state.doc.sliceString(start, context.pos))
          ? null
          : source(context);
      };
    const unlessAfterDot =
      (source: CompletionSource): CompletionSource =>
      (context) =>
        context.matchBefore(/\.[\p{L}\p{N}_$#]*$/u) ? null : unlessInString(source)(context);
    // Après FROM… les tables viennent de `columnsForClause` (mises en avant), pas en double.
    const unlessTableClause =
      (source: CompletionSource): CompletionSource =>
      (context) =>
        clauseAt(context.state.doc, context.pos, tables, dialect, defaultSchema)?.kind === 'tables'
          ? null
          : source(context);
    const language = editorLanguage(dialect);
    const { data } = language;
    const routine = routineSources(routines, constants, dialect, defaultSchema);
    // Aucune table connue (lecture encore en cours, vide ou en échec) : relecture demandée
    // (le store la limite à une toutes les 30 s), les tables arrivent à la frappe suivante.
    const retry: CompletionSource = () => {
      if (!tables.length) reloadTables?.();
      return null;
    };
    return [
      foldDialect.of(dialect),
      new LanguageSupport(language, [
        data.of({ autocomplete: retry }),
        data.of({
          autocomplete: columnValues(loadValues, tables, dialect, defaultSchema, others),
        }),
        data.of({
          autocomplete: joinCompletion(relations, dialect, uppercaseKeywords, defaultSchema),
        }),
        data.of({
          autocomplete: unlessInString(columnsAfterDot(tables, dialect, defaultSchema, others)),
        }),
        data.of({
          autocomplete: unlessAfterDot(columnsForClause(tables, dialect, defaultSchema, others)),
        }),
        data.of({ autocomplete: unlessAfterDot(unlessTableClause(schemaSource)) }),
        // Expressions en plusieurs mots (ORDER BY, INNER JOIN…), devant le mot-clé seul.
        data.of({ autocomplete: unlessAfterDot(phraseCompletion(dialect, uppercaseKeywords)) }),
        data.of({ autocomplete: unlessAfterDot(keywords) }),
        data.of({ autocomplete: unlessAfterDot(snippetSource(snippets)) }),
        data.of({ autocomplete: unlessInString(routine.afterDot) }),
        data.of({ autocomplete: unlessAfterDot(unlessTableClause(routine.bare)) }),
      ]),
      highlightStatement
        ? statementHighlight(dialect, statementGuides, { blankLines: blankLineSplit })
        : [],
      uppercaseKeywords ? uppercaseKeywordsOnType() : [],
    ];
  };
  const names = objects?.names ?? null;
  const withIcons = !!names && !!objects?.icons;
  const onUnread = objects?.onUnread;
  const objectExtension = (): Extension =>
    names
      ? objectMarks({
          names,
          dialect,
          icon: withIcons
            ? (kind) => icons.current?.querySelector(`[data-kind='${kind}'] svg`) ?? null
            : undefined,
          onUnread: (schemas) => onUnread?.(schemas),
        })
      : [];
  const optionExtension = (): Extension => [
    showLines ? [lineNumbers(), highlightActiveLineGutter()] : [],
    EditorState.readOnly.of(readOnly),
  ];

  useEffect(() => {
    if (!host.current) return;
    // Positions sur le document de CodeMirror (fins de ligne ramenées à `\n`), jamais sur le
    // texte brut : une source SQL Server en `\r\n` est plus longue que son document.
    const doc = normalizeLineEndings(text);
    const state = EditorState.create({
      doc,
      selection: clampSelection(initialSelection, doc.length),
      extensions: [
        commands.current.of(commandKeymap()),
        definitionLinks(() => latest.current.actions.definition),
        history(),
        drawSelection(),
        // Plusieurs curseurs : les champs d'un snippet portant le même nom se modifient ensemble.
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        sqlSearch({ ownReplace: true }),
        autocompletion({ activateOnTyping: true, icons: true }),
        tooltips({ tooltipSpace }),
        syntaxHighlighting(highlight),
        placeholder(t('workspace.editor.placeholder', { keys: shortcutText('run', t) })),
        keymap.of([
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          ...completionKeymap.filter((binding) => binding.run !== startCompletion),
          // Tab valide la suggestion affichée ; sans suggestion, il indente.
          { key: 'Tab', run: acceptCompletion },
          indentWithTab,
        ]),
        theme,
        language.current.of(languageExtension()),
        options.current.of(optionExtension()),
        objectColors.current.of(objectExtension()),
        // Après les numéros de ligne : la flèche de repli est au bord du texte.
        sqlFolding({ fold: t('workspace.editor.fold'), unfold: t('workspace.editor.unfold') }),
        errorGutter.current.of([]),
        compileErrorMarks,
        EditorView.updateListener.of((update) => {
          if (!update.docChanged && !update.selectionSet) return;
          const { main } = update.state.selection;
          latest.current.onChange(update.state.doc.toString(), [main.anchor, main.head]);
        }),
      ],
    });
    const editor = new EditorView({ state, parent: host.current });
    view.current = editor;
    const unregister = registerEditor(sheetId, editor, () => {
      const statements = statementsToRun(editor, latest.current.dialect, false);
      if (statements.length) latest.current.actions.run(statements);
    });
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
  }, [
    dialect,
    tables,
    relations,
    snippets,
    routines,
    constants,
    defaultSchema,
    otherSchema,
    loadSchema,
    reloadTables,
    loadValues,
    uppercaseKeywords,
    highlightStatement,
    statementGuides,
    blankLineSplit,
  ]);

  // Texte remplacé hors de l'éditeur (code source rechargé, « Afficher les données »).
  useEffect(() => {
    const v = view.current;
    // Comparé au texte normalisé : un `\r\n` ne fait pas remplacer tout le document.
    const doc = normalizeLineEndings(text);
    if (v && v.state.doc.toString() !== doc) {
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: doc } });
    }
  }, [text]);

  // Erreurs de compilation : après l'effet du texte, dont elles donnent les endroits. Liste vide
  // sans erreur déjà montrée : rien à envoyer à l'éditeur.
  const marked = useRef(false);
  useEffect(() => {
    const v = view.current;
    if (!v || (!errors.length && !marked.current)) return;
    marked.current = errors.length > 0;
    v.dispatch({
      effects: errorGutter.current.reconfigure(marked.current ? compileErrorGutter : []),
    });
    showCompileErrors(v, errors);
  }, [errors]);

  useEffect(() => {
    view.current?.dispatch({ effects: options.current.reconfigure(optionExtension()) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showLines, readOnly]);

  useEffect(() => {
    view.current?.dispatch({ effects: objectColors.current.reconfigure(objectExtension()) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [names, withIcons, dialect, onUnread]);

  // Profil ou touches changés dans les réglages : clavier de l'éditeur refait sur place.
  useEffect(() => {
    view.current?.dispatch({ effects: commands.current.reconfigure(commandKeymap()) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keymapSetting, readOnly]);

  // Astuce React : l'éditeur vit hors de React, mais ses icônes sont celles de React ; rendues
  // une fois, cachées, elles servent de modèles que CodeMirror copie (`cloneNode`).
  return (
    <>
      <div className="sql-editor" ref={host} data-drop-target={`editor:${sheetId}`} />
      {withIcons && (
        <div ref={icons} hidden>
          {(Object.keys(OBJECT_ICONS) as (keyof typeof OBJECT_ICONS)[]).map((kind) => (
            <span key={kind} data-kind={kind}>
              <ObjectIcon kind={kind} />
            </span>
          ))}
        </div>
      )}
    </>
  );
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

/** Propositions d'une source dont le texte inséré suit `completionQuote`. */
function requoted(source: CompletionSource, dialect: Dialect): CompletionSource {
  return async (context) => {
    const result = await source(context);
    if (!result) return result;
    return {
      ...result,
      options: result.options.map((option) =>
        typeof option.apply === 'string' || option.apply === undefined
          ? { ...option, apply: completionQuote(option.label, dialect) }
          : option,
      ),
    };
  };
}

/** Nom proposé : délimité seulement s'il le faut (`completionQuote`, `lib/sql/complete.ts`). */
const quoted = completionQuote;

/**
 * Colonnes après « table. », « alias. » ou « schéma.table. », tables après « schéma. » :
 * l'instruction sous le curseur donne les alias (`lib/sql/complete.ts`).
 */
function columnsAfterDot(
  tables: TableColumns[],
  dialect: Dialect,
  defaultSchema: string | undefined,
  others: OtherSchemas,
): CompletionSource {
  return async (context) => {
    const doc = context.state.doc;
    const { start, end } = statementBounds(doc, context.pos, dialect);
    const before = doc.sliceString(start, context.pos);
    const statement = doc.sliceString(start, end);
    await others.ensure(before, statement);
    const found = dotCompletion(before, statement, tables, defaultSchema, others.lookup);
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
  other?: OtherSchema,
) {
  const { start, end } = statementBounds(doc, pos, dialect);
  return clauseCompletion(
    doc.sliceString(start, pos),
    doc.sliceString(start, end),
    tables,
    defaultSchema,
    other,
  );
}

/** Autres schémas de l'auto-complétion : tables déjà lues, et lecture de ceux qui manquent. */
interface OtherSchemas {
  lookup?: OtherSchema;
  /** Lit les schémas cités sous le curseur ou dans l'instruction (attente bornée). */
  ensure: (before: string, statement: string) => Promise<void>;
}

/** Délai au-delà duquel la complétion répond sans attendre la lecture d'un schéma. */
const SCHEMA_WAIT = 2500;

function otherSchemas(
  tables: TableColumns[],
  defaultSchema: string | undefined,
  lookup: OtherSchema | undefined,
  load: ((schema: string) => Promise<void>) | undefined,
  requested: Set<string>,
): OtherSchemas {
  return {
    lookup,
    async ensure(before, statement) {
      if (!lookup || !load) return;
      const missing = neededSchemas(before, statement, tables, defaultSchema).filter(
        (name) => !lookup(name) && !requested.has(name.toLowerCase()),
      );
      if (!missing.length) return;
      for (const name of missing) requested.add(name.toLowerCase());
      // Astuce : une source de complétion peut être asynchrone ; CodeMirror attend sa réponse.
      await Promise.race([
        Promise.all(missing.map((name) => load(name).catch(() => undefined))),
        new Promise((resolve) => setTimeout(resolve, SCHEMA_WAIT)),
      ]);
    },
  };
}

/**
 * Valeurs de la colonne comparée sous le curseur (`WHERE Brand = '|`, `IN ('a', '|`), lues
 * dans la table (`lib/sql/values.ts`, `lib/valueCompletionActions.ts`), en tête de liste ;
 * proposées dès le guillemet ouvrant. Sans guillemet (`Brand = |`), seulement sur demande
 * (Ctrl+Espace) : le littéral entier est inséré.
 */
function columnValues(
  load: ((target: ValueTarget) => Promise<ColumnValues>) | undefined,
  tables: TableColumns[],
  dialect: Dialect,
  defaultSchema: string | undefined,
  others: OtherSchemas,
): CompletionSource {
  return async (context) => {
    if (!load) return null;
    const doc = context.state.doc;
    const { start, end } = statementBounds(doc, context.pos, dialect);
    const before = doc.sliceString(start, context.pos);
    const statement = doc.sliceString(start, end);
    await others.ensure(before, statement);
    const target = valueTarget(before, statement, tables, defaultSchema, others.lookup);
    if (!target || (!target.inString && !context.explicit)) return null;
    const { values } = await load(target);
    if (context.aborted || values.length === 0) return null;
    // Guillemet fermant déjà là (fermeture automatique des guillemets) : pas un second.
    const closed = doc.sliceString(context.pos, context.pos + 1) === "'";
    return {
      from: start + target.from,
      options: values.map((value) => ({
        label: String(value),
        detail: target.column,
        type: 'text',
        apply: valueText(value, target.inString, closed),
        boost: 99,
      })),
      // Déjà filtrées sans casse ni accents (« elo » trouve « Élodie ») : CodeMirror, qui les
      // distingue, ne refiltre pas ; chaque frappe redemande la liste (gardée en cache, relue
      // dans la base seulement si elle était tronquée).
      filter: false,
    };
  };
}

/**
 * Après `JOIN table [alias]` ou son `ON` : conditions tirées des clés étrangères avec les
 * tables déjà nommées (`ON o.client_id = c.id`), en tête de liste. Proposées dès l'espace
 * qui suit, sans attendre une lettre.
 */
function joinCompletion(
  relations: Relation[],
  dialect: Dialect,
  upper: boolean,
  defaultSchema?: string,
): CompletionSource {
  return (context) => {
    if (relations.length === 0) return null;
    const word = context.matchBefore(/[\p{L}\p{N}_$#]+$/u);
    const { start } = statementBounds(context.state.doc, context.pos, dialect);
    const before = context.state.doc.sliceString(start, context.pos);
    const found = joinConditions(
      before,
      relations,
      (name) => quoted(name, dialect) ?? name,
      upper ? 'ON' : 'on',
      defaultSchema,
    );
    if (found.length === 0) return null;
    return {
      from: word?.from ?? context.pos,
      options: found.map(({ text, relation }) => ({
        label: text,
        detail: relation,
        type: 'keyword',
        boost: 99,
      })),
    };
  };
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
  defaultSchema: string | undefined,
  others: OtherSchemas,
): CompletionSource {
  // Vues du dictionnaire (USER_TABLES, V$SESSION…) : après les tables du schéma.
  const system = new Set(tables.filter((t) => t.system).map((t) => t.table));
  return async (context) => {
    const word = context.matchBefore(/[\p{L}\p{N}_$#]+$/u);
    if (!word && !context.explicit) return null;
    const doc = context.state.doc;
    const { start, end } = statementBounds(doc, context.pos, dialect);
    await others.ensure(doc.sliceString(start, context.pos), doc.sliceString(start, end));
    const found = clauseAt(doc, context.pos, tables, dialect, defaultSchema, others.lookup);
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
              boost: system.has(name) ? 5 : 30,
            })),
      validFor: /^[\p{L}\p{N}_$#]*$/u,
    };
  };
}
