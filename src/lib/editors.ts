import type { EditorView } from '@codemirror/view';
import { splitStatements, statementAt, type Statement } from './sql/split';
import type { Dialect } from './sql/dialect';
import { tabById, useTabs } from '../store/tabs';

/** Éditeurs montés, par feuille : pour insérer du texte depuis l'arborescence. */
const editors = new Map<string, EditorView>();

export function registerEditor(sheetId: string, view: EditorView) {
  editors.set(sheetId, view);
  return () => {
    if (editors.get(sheetId) === view) editors.delete(sheetId);
  };
}

export const editorOf = (sheetId: string) => editors.get(sheetId);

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
