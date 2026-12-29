import { snippet } from '@codemirror/autocomplete';
import { EditorView } from '@codemirror/view';
import { splitStatements, statementAt, type Statement } from './sql/split';
import type { Dialect } from './sql/dialect';
import { tabById, useTabs } from '../store/tabs';
import { t } from '../i18n';
import { useSettings } from '../store/settings';
import { notify } from '../store/toasts';
import { formatScript } from './sql/format';

/** Éditeurs montés, par feuille : pour insérer du texte depuis l'arborescence. */
const editors = new Map<string, EditorView>();
/** « Exécuter » de chaque éditeur, comme sa touche. */
const runners = new Map<string, () => void>();

export function registerEditor(sheetId: string, view: EditorView, run: () => void) {
  editors.set(sheetId, view);
  runners.set(sheetId, run);
  return () => {
    if (editors.get(sheetId) !== view) return;
    editors.delete(sheetId);
    runners.delete(sheetId);
  };
}

/** Exécute l'instruction sous le curseur, ou la sélection, comme la touche de l'éditeur. */
export const runSheet = (sheetId: string) => runners.get(sheetId)?.();

export const editorOf = (sheetId: string) => editors.get(sheetId);

/** Feuille dont l'éditeur a la saisie. */
export function focusedSheet(): string | null {
  for (const [sheetId, view] of editors) if (view.hasFocus) return sheetId;
  return null;
}

/** Ramène le curseur dans la partie visible de l'éditeur. */
export function revealCursor(sheetId: string) {
  const view = editors.get(sheetId);
  view?.dispatch({
    effects: EditorView.scrollIntoView(view.state.selection.main.head, { yMargin: 24 }),
  });
}

/** Insère du texte à la place de la sélection de la feuille active de l'onglet. */
export function insertIntoSheet(tabId: string, text: string) {
  const tab = tabById(tabId);
  if (!tab) return;
  const view = editors.get(tab.activeSheet);
  if (view) {
    view.dispatch(view.state.replaceSelection(text), { scrollIntoView: true });
    view.focus();
    return;
  }
  const sheet = tab.sheets.find((s) => s.id === tab.activeSheet);
  if (sheet) useTabs.getState().updateSheet(tabId, sheet.id, { sql: sheet.sql + text });
}

/**
 * Insère un snippet à la place de la sélection de la feuille active : ses champs `${nom}`
 * se remplissent ensuite l'un après l'autre (Tab, Échap pour finir).
 */
export function insertSnippet(tabId: string, template: string) {
  const tab = tabById(tabId);
  const view = tab && editors.get(tab.activeSheet);
  if (!view) return insertIntoSheet(tabId, template.replace(/\$\{(?:\d+:)?([^}]*)\}/g, '$1'));
  const { from, to } = view.state.selection.main;
  snippet(template)(view, null, from, to);
  view.focus();
}

/** Instructions à exécuter : la sélection, sinon l'instruction sous le curseur. */
export function statementsToRun(view: EditorView, dialect: Dialect, all: boolean): Statement[] {
  const { state } = view;
  const text = state.doc.toString();
  const selection = state.selection.main;
  if (!selection.empty) {
    const chosen = text.slice(selection.from, selection.to);
    return splitStatements(chosen, dialect).map((s) => ({
      ...s,
      from: s.from + selection.from,
      to: s.to + selection.from,
    }));
  }
  const statements = splitStatements(text, dialect);
  if (all) return statements;
  const current = statementAt(statements, text, selection.head);
  return current ? [current] : [];
}

/**
 * Texte de ce qui partirait à l'exécution (sélection, sinon instruction sous le curseur),
 * séparateurs intérieurs compris : « Exécuter sur plusieurs bases » le redécoupe pour chaque
 * base. Vide s'il n'y a rien à exécuter.
 */
export function scriptToRun(view: EditorView, dialect: Dialect): string {
  const statements = statementsToRun(view, dialect, false);
  if (!statements.length) return '';
  return view.state.doc.sliceString(statements[0].from, statements[statements.length - 1].to);
}

/**
 * Met en forme la sélection, sinon l'instruction sous le curseur, ou tout le script (`all`) ;
 * une seule modification de l'éditeur (une annulation la défait). Instructions que le
 * formateur ne comprend pas : laissées telles quelles, et signalées.
 */
export async function formatInEditor(view: EditorView, dialect: Dialect, all = false) {
  const { state } = view;
  if (state.readOnly) return;
  const selection = state.selection.main;
  const text = state.doc.toString();
  let from = 0;
  let to = text.length;
  if (!selection.empty) ({ from, to } = selection);
  else if (!all) {
    const current = statementAt(splitStatements(text, dialect), text, selection.head);
    if (!current) return;
    ({ from, to } = current);
  }
  const uppercase = useSettings.getState().uppercaseKeywords;
  const { text: formatted, skipped } = await formatScript(text.slice(from, to), dialect, {
    uppercase,
  });
  // Texte changé entre-temps (formateur chargé à la première demande) : rien n'est écrit.
  if (view.state.doc !== state.doc) return;
  if (formatted !== text.slice(from, to))
    view.dispatch({
      changes: { from, to, insert: formatted },
      selection: { anchor: from, head: from + formatted.length },
      userEvent: 'input.format',
      scrollIntoView: true,
    });
  if (skipped) notify.flash(t('workspace.editor.formatSkipped', { count: skipped }));
  view.focus();
}
