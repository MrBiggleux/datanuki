import { ChevronDown, ChevronUp, Info, ListChecks, Table2, TriangleAlert, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useT } from '../../i18n';
import type { ValidationIssue } from '../../lib/diagram/validation';

/**
 * Panneau des écarts d'un diagramme créé depuis un EDMX : tables absentes de la base,
 * colonnes absentes, colonnes de la base absentes de l'EDMX. Un clic (ou ↑ ↓ puis Entrée,
 * Précédent / Suivant) sélectionne la table et centre la vue sur elle.
 */
export function ValidationPanel({
  issues,
  current,
  onGo,
  onSelectAll,
  onClose,
}: {
  issues: ValidationIssue[];
  /** Écart affiché (index dans `issues`), -1 avant la première navigation. */
  current: number;
  onGo: (index: number) => void;
  onSelectAll: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const listRef = useRef<HTMLUListElement>(null);
  const errors = issues.filter((i) => i.kind !== 'columns-added').length;

  // Écart courant gardé visible dans la liste (navigation au clavier ou par les flèches).
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${current}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  const step = (delta: number) => {
    if (!issues.length) return;
    onGo((current + delta + issues.length) % issues.length);
  };
  const name = (key: string) => key.slice(key.indexOf('.') + 1);

  return (
    <div className="validation-panel">
      <div className="add-tables-head">
        <ListChecks size={14} className="validation-panel-icon" />
        <strong className="grow">{t('diagram.validation.panel.title')}</strong>
        <span className="faint validation-panel-count">
          {current >= 0
            ? t('diagram.validation.panel.position', { index: current + 1, count: issues.length })
            : t('diagram.validation.panel.count', { count: errors })}
        </span>
        <button
          type="button"
          className="icon-btn small"
          title={t('diagram.validation.panel.previous')}
          aria-label={t('diagram.validation.panel.previous')}
          disabled={!issues.length}
          onClick={() => step(-1)}
        >
          <ChevronUp size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('diagram.validation.panel.next')}
          aria-label={t('diagram.validation.panel.next')}
          disabled={!issues.length}
          onClick={() => step(1)}
        >
          <ChevronDown size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          onClick={onClose}
          aria-label={t('common.close')}
          title={t('common.close')}
        >
          <X size={14} />
        </button>
      </div>
      {issues.length === 0 ? (
        <p className="faint validation-panel-empty">{t('diagram.validation.ok')}</p>
      ) : (
        <ul
          ref={listRef}
          className="validation-list"
          role="listbox"
          aria-label={t('diagram.validation.panel.title')}
          tabIndex={0}
          aria-activedescendant={current >= 0 ? `validation-issue-${current}` : undefined}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              step(e.key === 'ArrowDown' ? 1 : -1);
            }
          }}
        >
          {issues.map((issue, index) => {
            const info = issue.kind === 'columns-added';
            const Icon = info ? Info : issue.kind === 'table-missing' ? TriangleAlert : Table2;
            return (
              <li
                key={`${issue.kind}|${issue.key}`}
                id={`validation-issue-${index}`}
                data-index={index}
                role="option"
                aria-selected={index === current}
                className={`validation-issue ${issue.kind}${index === current ? ' current' : ''}`}
                title={issue.key}
                onClick={() => onGo(index)}
              >
                <Icon size={13} className="validation-issue-icon" />
                <span className="validation-issue-body">
                  <span className="mono ellipsis">{name(issue.key)}</span>
                  <span className="faint validation-issue-detail">
                    {issue.kind === 'table-missing'
                      ? t('diagram.validation.panel.tableMissing')
                      : t(
                          info
                            ? 'diagram.validation.panel.columnsAdded'
                            : 'diagram.validation.panel.columnsMissing',
                          { count: issue.columns.length, columns: issue.columns.join(', ') },
                        )}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <div className="add-tables-actions">
        <span className="grow faint">{t('diagram.validation.panel.hint')}</span>
        <button type="button" className="btn small ghost" disabled={!errors} onClick={onSelectAll}>
          {t('diagram.validation.panel.selectAll')}
        </button>
      </div>
    </div>
  );
}
