// Changements dits à l'utilisateur : titre et détails d'une opération.

import type { MessageKey, Translate } from '../../i18n';
import type { ModelColumn, ModelOperation } from './changes';

/** Colonne en une ligne : type, puis ce qui s'écarte d'une colonne ordinaire. */
export function columnText(t: Translate, column: ModelColumn): string {
  return [
    column.type,
    column.primaryKey ? t('modeler.detail.key') : !column.nullable && t('modeler.detail.required'),
    column.autoIncrement && t('modeler.detail.auto'),
    column.default && t('modeler.detail.default', { value: column.default }),
  ]
    .filter(Boolean)
    .join(' · ');
}

export interface OperationText {
  title: string;
  /** Ligne de détail (type d'une colonne, condition d'une contrainte…). */
  detail: string;
  /** Colonnes d'une table créée. */
  columns?: { name: string; text: string; comment: string }[];
}

export function describe(t: Translate, operation: ModelOperation): OperationText {
  const { op, table } = operation;
  const title = (key: string, params: Record<string, string> = {}) =>
    t(`modeler.ops.${key}` as MessageKey, { table, ...params });
  switch (operation.op) {
    case 'create-table':
      return {
        title: title(op),
        detail: [
          t('modeler.detail.columns', { count: operation.columns.length }),
          ...operation.foreignKeys.map((k) => `→ ${k.refTable}`),
        ].join(' · '),
        columns: operation.columns.map((c) => ({
          name: c.name,
          text: columnText(t, c),
          comment: c.comment,
        })),
      };
    case 'rename-table':
      return { title: title(op, { to: operation.to }), detail: '' };
    case 'set-table-comment':
      return { title: title(op), detail: operation.comment };
    case 'add-column':
      return {
        title: title(op, { column: operation.column.name }),
        detail: columnText(t, operation.column),
      };
    case 'change-column': {
      const c = operation.changes;
      const { column } = operation;
      const detail = [
        c.type,
        c.nullable !== undefined &&
          t(c.nullable ? 'modeler.detail.nullable' : 'modeler.detail.required'),
        c.default !== undefined &&
          (c.default
            ? t('modeler.detail.default', { value: c.default })
            : t('modeler.detail.noDefault')),
        c.primaryKey !== undefined &&
          t(c.primaryKey ? 'modeler.detail.key' : 'modeler.detail.noKey'),
        c.autoIncrement !== undefined &&
          t(c.autoIncrement ? 'modeler.detail.auto' : 'modeler.detail.noAuto'),
        c.comment,
      ]
        .filter(Boolean)
        .join(' · ');
      return {
        title: c.name
          ? title('rename-column', { column, to: c.name })
          : title('change-column', { column }),
        detail,
      };
    }
    case 'drop-column':
      return { title: title(op, { column: operation.column }), detail: '' };
    case 'add-foreign-key': {
      const k = operation.foreignKey;
      return {
        title: title(op, { columns: k.columns.join(', '), to: k.refTable }),
        detail: [
          k.onDelete !== 'no-action' && `ON DELETE ${k.onDelete.toUpperCase().replace('-', ' ')}`,
          k.onUpdate !== 'no-action' && `ON UPDATE ${k.onUpdate.toUpperCase().replace('-', ' ')}`,
        ]
          .filter(Boolean)
          .join(' · '),
      };
    }
    case 'add-index':
      return {
        title: title(operation.index.unique ? 'add-unique' : op, {
          columns: operation.index.columns.join(', '),
        }),
        detail: '',
      };
    case 'add-check':
      return { title: title(op), detail: operation.check.expression };
    case 'drop-foreign-key':
    case 'drop-index':
    case 'drop-check':
      return { title: title(op, { name: operation.name }), detail: '' };
    case 'drop-table':
      return { title: title(op), detail: '' };
  }
}
