import { classHighlighter, highlightCode } from '@lezer/highlight';
import { ClipboardCopy, Replace, TextCursorInput } from 'lucide-react';
import { Fragment, memo, useMemo, type ReactNode } from 'react';
import { useT } from '../i18n';
import { parseBlocks, parseInline } from '../lib/markdown';
import type { Dialect } from '../lib/sql/dialect';
import { notify } from '../store/toasts';
import { DIALECTS } from '../lib/sql/codemirror';

/** Texte avec `code` et **gras** (réponse du modèle). */
function InlineText({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((part, i) =>
        part.kind === 'code' ? (
          <code key={i}>{part.text}</code>
        ) : part.kind === 'bold' ? (
          <strong key={i}>{part.text}</strong>
        ) : (
          <Fragment key={i}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}

/**
 * Bloc SQL coloré par l'analyseur de l'éditeur (dialecte de la feuille) : des `<span>`
 * classés `tok-*`, dont les couleurs viennent du thème (styles/workspace.css).
 */
export const SqlCode = memo(function SqlCode({
  code,
  dialect,
}: {
  code: string;
  dialect: Dialect;
}) {
  // Astuce React : `useMemo` évite de réanalyser le SQL à chaque rendu (flux de la réponse).
  const nodes = useMemo(() => {
    const out: ReactNode[] = [];
    const tree = DIALECTS[dialect].language.parser.parse(code);
    highlightCode(
      code,
      tree,
      classHighlighter,
      (text, classes) =>
        out.push(
          classes ? (
            <span key={out.length} className={classes}>
              {text}
            </span>
          ) : (
            text
          ),
        ),
      () => out.push('\n'),
    );
    return out;
  }, [code, dialect]);
  return <code className="ai-sql-code">{nodes}</code>;
});

/** Actions d'un bloc SQL d'une réponse (insérer, remplacer l'instruction, copier). */
export interface SqlBlockActions {
  insert?: (sql: string) => void;
  replace?: (sql: string) => void;
}

/**
 * Réponse de l'IA en Markdown simple : paragraphes, titres, listes et blocs de code (SQL
 * coloré, avec ses actions une fois complet). Jamais de HTML interprété.
 */
export function AiAnswerView({
  text,
  dialect,
  actions,
}: {
  text: string;
  dialect: Dialect;
  actions?: SqlBlockActions;
}) {
  const t = useT();
  const blocks = useMemo(() => parseBlocks(text), [text]);
  const copy = (sql: string) => {
    void navigator.clipboard.writeText(sql);
    notify.flash(t('common.copied', { what: t('assist.panel.copied') }));
  };
  return (
    <div className="ai-answer">
      {blocks.map((block, i) => {
        switch (block.kind) {
          case 'heading':
            return (
              <h4 key={i}>
                <InlineText text={block.text} />
              </h4>
            );
          case 'paragraph':
            return (
              <p key={i}>
                <InlineText text={block.text} />
              </p>
            );
          case 'list': {
            const List = block.ordered ? 'ol' : 'ul';
            return (
              <List key={i}>
                {block.items.map((item, j) => (
                  <li key={j}>
                    <InlineText text={item} />
                  </li>
                ))}
              </List>
            );
          }
          case 'code': {
            const sql = block.lang === '' || block.lang === 'sql';
            // Index, statistiques… : à exécuter à part, pas à la place de l'instruction.
            const structure = /^\s*(create|alter|drop|analyze|update\s+statistics|exec)\b/i.test(
              block.code,
            );
            return (
              <div key={i} className="ai-code">
                <pre>
                  {sql ? (
                    <SqlCode code={block.code} dialect={dialect} />
                  ) : (
                    <code>{block.code}</code>
                  )}
                </pre>
                {!block.open && block.code.trim() && (
                  <div className="ai-code-actions">
                    {sql && !structure && actions?.replace && (
                      <button
                        type="button"
                        className="btn small ghost"
                        onClick={() => actions.replace!(block.code.trim())}
                      >
                        <Replace size={13} /> {t('assist.panel.replace')}
                      </button>
                    )}
                    {sql && actions?.insert && (
                      <button
                        type="button"
                        className="btn small ghost"
                        onClick={() => actions.insert!(block.code.trim())}
                      >
                        <TextCursorInput size={13} /> {t('assist.panel.insert')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn small ghost"
                      onClick={() => copy(block.code.trim())}
                    >
                      <ClipboardCopy size={13} /> {t('assist.panel.copy')}
                    </button>
                  </div>
                )}
              </div>
            );
          }
        }
        return null;
      })}
    </div>
  );
}
