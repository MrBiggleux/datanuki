import { lexer, type Token, type Tokens } from 'marked';
import { useMemo, type ReactNode } from 'react';
import { backend } from '../lib/backend';

/**
 * Markdown dessiné en éléments React (fichier .md d'une valeur binaire, texte long) : marked
 * découpe seulement le texte en blocs ; aucun HTML n'est injecté (une balise HTML du texte
 * reste du texte), les liens s'ouvrent dans le navigateur, une image n'est montrée que si elle
 * est embarquée (`data:`), jamais chargée depuis Internet.
 */
export function MarkdownView({ text }: { text: string }) {
  // Astuce React : le découpage (le plus coûteux) n'est refait que si le texte change.
  const tokens = useMemo(() => lexer(text), [text]);
  return <div className="markdown-view">{blocks(tokens)}</div>;
}

const blocks = (tokens: Token[]): ReactNode[] => tokens.map((token, i) => block(token, i));

function block(token: Token, key: number): ReactNode {
  const t = token as Tokens.Generic;
  switch (t.type) {
    case 'heading': {
      const h = token as Tokens.Heading;
      const Tag = `h${Math.min(6, h.depth)}` as 'h1';
      return <Tag key={key}>{inline(h.tokens)}</Tag>;
    }
    case 'paragraph':
      return <p key={key}>{inline((token as Tokens.Paragraph).tokens)}</p>;
    case 'text':
      return (
        <p key={key}>
          {(token as Tokens.Text).tokens
            ? inline((token as Tokens.Text).tokens!)
            : (token as Tokens.Text).text}
        </p>
      );
    case 'code':
      return (
        <pre key={key} className="markdown-code">
          <code>{(token as Tokens.Code).text}</code>
        </pre>
      );
    case 'blockquote':
      return <blockquote key={key}>{blocks((token as Tokens.Blockquote).tokens)}</blockquote>;
    case 'hr':
      return <hr key={key} />;
    case 'list': {
      const list = token as Tokens.List;
      const items = list.items.map((item, i) => (
        <li key={i} className={item.task ? 'task' : undefined}>
          {item.task && <input type="checkbox" checked={!!item.checked} readOnly disabled />}
          {item.loose
            ? blocks(item.tokens)
            : item.tokens.map((child, j) =>
                child.type === 'text' ? (
                  <span key={j}>
                    {(child as Tokens.Text).tokens
                      ? inline((child as Tokens.Text).tokens!)
                      : (child as Tokens.Text).text}
                  </span>
                ) : child.type === 'checkbox' ? null : (
                  block(child, j)
                ),
              )}
        </li>
      ));
      return list.ordered ? (
        <ol key={key} start={list.start === '' ? undefined : list.start}>
          {items}
        </ol>
      ) : (
        <ul key={key}>{items}</ul>
      );
    }
    case 'table': {
      const table = token as Tokens.Table;
      const align = (i: number) => table.align[i] ?? undefined;
      return (
        <table key={key}>
          <thead>
            <tr>
              {table.header.map((cell, i) => (
                <th key={i} style={{ textAlign: align(i) }}>
                  {inline(cell.tokens)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, i) => (
                  <td key={i} style={{ textAlign: align(i) }}>
                    {inline(cell.tokens)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    case 'html':
      // HTML brut du texte : montré tel quel, jamais interprété.
      return (
        <pre key={key} className="markdown-code">
          <code>{t.text as string}</code>
        </pre>
      );
    case 'space':
    case 'def':
      return null;
    default:
      return t.tokens ? <div key={key}>{blocks(t.tokens)}</div> : null;
  }
}

function inline(tokens: Token[]): ReactNode[] {
  return tokens.map((token, i) => {
    const t = token as Tokens.Generic;
    switch (t.type) {
      case 'strong':
        return <strong key={i}>{inline((token as Tokens.Strong).tokens)}</strong>;
      case 'em':
        return <em key={i}>{inline((token as Tokens.Em).tokens)}</em>;
      case 'del':
        return <del key={i}>{inline((token as Tokens.Del).tokens)}</del>;
      case 'codespan':
        return <code key={i}>{(token as Tokens.Codespan).text}</code>;
      case 'br':
        return <br key={i} />;
      case 'link': {
        const link = token as Tokens.Link;
        const web = /^https?:\/\//i.test(link.href);
        return web ? (
          <a
            key={i}
            href={link.href}
            title={link.title ?? link.href}
            onClick={(e) => {
              e.preventDefault();
              void backend.openUrl(link.href);
            }}
          >
            {inline(link.tokens)}
          </a>
        ) : (
          <span key={i} className="markdown-link" title={link.href}>
            {inline(link.tokens)}
          </span>
        );
      }
      case 'image': {
        const image = token as Tokens.Image;
        return image.href.startsWith('data:image/') ? (
          <img key={i} src={image.href} alt={image.text} title={image.title ?? undefined} />
        ) : (
          <span key={i} className="markdown-image" title={image.href}>
            🖼 {image.text || image.href}
          </span>
        );
      }
      case 'escape':
      case 'text':
        return t.tokens ? (
          <span key={i}>{inline(t.tokens)}</span>
        ) : (
          <span key={i}>{t.text as string}</span>
        );
      case 'html':
        return <span key={i}>{t.text as string}</span>;
      default:
        return t.tokens ? <span key={i}>{inline(t.tokens)}</span> : (t.raw as string);
    }
  });
}
