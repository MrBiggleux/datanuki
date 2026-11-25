import { TriangleAlert } from 'lucide-react';
import { useT } from '../../i18n';
import type { Dialect } from '../../lib/sql/dialect';
import { joinStatements } from '../../lib/sql/split';
import { SqlEditor, type EditorActions } from '../workspace/SqlEditor';

const NO_ACTIONS: EditorActions = {
  run: () => undefined,
  explain: () => undefined,
  cancel: () => undefined,
};
const NO_TABLES: never[] = [];

/** Script généré par une fenêtre de conception : lecture seule, coloré selon la base. */
export function SqlPreview({
  id,
  dialect,
  statements,
  warnings = [],
}: {
  id: string;
  dialect: Dialect;
  statements: string[];
  warnings?: string[];
}) {
  const t = useT();
  const script = joinStatements(statements, dialect);
  return (
    <div className="designer-preview modal-grow-path">
      <div className="designer-section-title">{t('designer.script')}</div>
      {warnings.map((w) => (
        <div key={w} className="designer-warning">
          <TriangleAlert size={14} /> {w}
        </div>
      ))}
      <div className="designer-script modal-grow">
        {statements.length ? (
          <SqlEditor
            sheetId={id}
            sql={script}
            dialect={dialect}
            tables={NO_TABLES}
            readOnly
            actions={NO_ACTIONS}
            onChange={() => undefined}
          />
        ) : (
          <div className="designer-empty faint">{t('designer.noChange')}</div>
        )}
      </div>
    </div>
  );
}
