// Thème et coloration de l'éditeur SQL (variables du thème), partagés avec les vues en
// lecture seule (comparaison de définitions).

import { HighlightStyle, LanguageSupport, syntaxHighlighting } from '@codemirror/language';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, lineNumbers } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { DIALECTS } from '../../lib/sql/codemirror';
import type { Dialect } from '../../lib/sql/dialect';

/** Couleurs de la coloration : variables du thème (styles/themes.css). */
export const sqlHighlight = HighlightStyle.define([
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
  // Textes longs (visionneuse) : balises XML et HTML, attributs.
  { tag: tags.tagName, color: 'var(--syn-keyword)' },
  { tag: tags.attributeName, color: 'var(--syn-key)' },
  { tag: tags.attributeValue, color: 'var(--syn-string)' },
  {
    tag: [tags.punctuation, tags.bracket, tags.operator, tags.angleBracket],
    color: 'var(--text-muted)',
  },
]);

export const sqlTheme = EditorView.theme({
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
  // Sélection marquée quand l'éditeur a le focus, plus légère sinon (variables des thèmes).
  '.cm-selectionBackground': {
    backgroundColor: 'var(--selection-inactive) !important',
  },
  '&.cm-focused .cm-selectionBackground, ::selection': {
    backgroundColor: 'var(--selection) !important',
  },
  '.cm-selectionMatch': {
    backgroundColor: 'color-mix(in srgb, var(--highlight) 22%, transparent)',
  },
  '.cm-matchingBracket': {
    backgroundColor: 'var(--accent-soft)',
    outline: '1px solid var(--accent)',
  },
  // Instructions repérées (statementHighlight.ts) : la courante, celle qui partira, avec une
  // bordure épaisse et un léger fond ; les autres, une fine bordure (début et fin visibles).
  '.cm-statement-current': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 9%, transparent)',
    boxShadow: 'inset 4px 0 0 var(--accent)',
  },
  '.cm-statement': {
    boxShadow: 'inset 2px 0 0 color-mix(in srgb, var(--text-faint) 45%, transparent)',
  },
  // Coins arrondis à droite : chaque instruction se lit comme un bloc.
  '.cm-statement-current.cm-statement-start': { borderTopRightRadius: '6px' },
  '.cm-statement-current.cm-statement-end': { borderBottomRightRadius: '6px' },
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

/** Rendu des feuilles pour une vue en lecture seule, dans la langue d'une base. */
export const readOnlySql = (dialect: Dialect): Extension[] => [
  sqlTheme,
  syntaxHighlighting(sqlHighlight),
  new LanguageSupport(DIALECTS[dialect].language),
  lineNumbers(),
  EditorState.readOnly.of(true),
  EditorView.editable.of(false),
];
