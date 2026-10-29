import { MergeView } from '@codemirror/merge';
import { EditorView } from '@codemirror/view';
import { useEffect, useRef } from 'react';
import { useT } from '../../i18n';
import type { Dialect } from '../../lib/sql/dialect';
import { readOnlySql } from '../workspace/sqlTheme';

/**
 * Définitions côte à côte (A à gauche, B à droite) : lignes et mots qui diffèrent marqués,
 * longues parties identiques repliées. Un côté absent : la définition seule.
 */
export function SourceDiff({ a, b, dialect }: { a?: string; b?: string; dialect: Dialect }) {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);

  // Astuce React : CodeMirror vit hors de React ; l'effet le crée dans le conteneur et le
  // détruit (nettoyage) quand les textes changent ou que le composant disparaît.
  useEffect(() => {
    const parent = host.current;
    if (!parent) return;
    const extensions = [...readOnlySql(dialect), EditorView.lineWrapping];
    if (a === undefined || b === undefined) {
      const view = new EditorView({ doc: a ?? b ?? '', extensions, parent });
      return () => view.destroy();
    }
    const view = new MergeView({
      a: { doc: a, extensions },
      b: { doc: b, extensions },
      parent,
      gutter: true,
      highlightChanges: true,
      collapseUnchanged: { margin: 3, minSize: 6 },
    });
    return () => view.destroy();
  }, [a, b, dialect]);

  return (
    <div className="compare-source">
      <div className="compare-source-head">
        <span className="side-a">
          A{a === undefined && <span className="faint"> — {t('compare.noSource')}</span>}
        </span>
        <span className="side-b">
          B{b === undefined && <span className="faint"> — {t('compare.noSource')}</span>}
        </span>
      </div>
      <div className="compare-source-editors" ref={host} />
    </div>
  );
}
