import { KeyRound, Link2, Unplug } from 'lucide-react';
import { memo } from 'react';
import { useT } from '../../i18n';
import { MAX_ROWS, ROW_HEIGHT } from '../../lib/diagram/layout';
import type { ColumnInfo } from '../../lib/types';
import { Spinner } from '../ui';

/**
 * Colonne affichée : celle de la base, sinon celle de l'EDMX en attendant. Comparées, une
 * colonne de l'EDMX absente de la base est `missing`, une colonne de la base absente de
 * l'EDMX `added`.
 */
export type DiagramRow = ColumnInfo & { state?: 'missing' | 'added' };

/** Rond d'une colonne pressé : début d'une nouvelle relation. */
export type StartLink = (
  e: React.PointerEvent,
  nodeKey: string,
  column: string,
  row: number,
) => void;

/**
 * Colonnes d'une table du diagramme.
 *
 * Astuce React : `memo` ne redessine le composant que si ses propriétés changent (comparaison
 * par référence). Déplacer une table change sa position, pas ses colonnes : sur un diagramme
 * de 400 tables, seuls les en-têtes sont recalculés à chaque mouvement. D'où des propriétés
 * stables : tableaux gardés tels quels, rappel `onStartLink` créé une seule fois.
 */
export const NodeBody = memo(function NodeBody({
  nodeKey,
  rows,
  pending,
  linkable,
  connected,
  foreignKeys,
  linkTarget,
  linkSource,
  onStartLink,
}: {
  nodeKey: string;
  rows: DiagramRow[];
  /** Structure pas encore lue (ni base ni EDMX). */
  pending: boolean;
  /** Table (une vue ne peut pas porter de clé étrangère) avec session ouverte. */
  linkable: boolean;
  connected: boolean;
  /** Colonnes clés étrangères (« schéma.table.colonne »). */
  foreignKeys: Set<string>;
  /** Colonne survolée par une nouvelle relation, et celle d'où elle part. */
  linkTarget?: string | null;
  linkSource?: string | null;
  onStartLink: StartLink;
}) {
  const t = useT();
  if (pending)
    return (
      <div className="diagram-node-row faint" style={{ height: ROW_HEIGHT }}>
        {connected ? <Spinner size={10} /> : <Unplug size={11} />}
      </div>
    );
  return (
    <>
      {rows.slice(0, MAX_ROWS).map((c, i) => {
        const fk = foreignKeys.has(`${nodeKey}.${c.name}`);
        const state = c.state ? ` ${c.state}` : '';
        const note = c.state ? ` — ${t(`diagram.validation.column.${c.state}`)}` : '';
        return (
          <div
            key={c.name}
            className={`diagram-node-row${c.primaryKey ? ' pk' : ''}${state}${linkTarget === c.name ? ' link-target' : ''}${linkSource === c.name ? ' link-source' : ''}`}
            data-link-node={nodeKey}
            data-link-column={c.name}
            style={{ height: ROW_HEIGHT }}
            title={`${c.name} ${c.dataType}${c.nullable ? '' : ' NOT NULL'}${c.autoIncrement ? ` (${t('common.autoIncrement')})` : ''}${note}${c.comment ? `\n${c.comment}` : ''}`}
          >
            {linkable && c.state !== 'missing' && (
              <span
                className="diagram-link-handle"
                title={t('diagram.link.handle')}
                onPointerDown={(e) => onStartLink(e, nodeKey, c.name, i)}
              />
            )}
            <span className="diagram-key">
              {c.primaryKey ? <KeyRound size={11} /> : fk ? <Link2 size={11} /> : null}
            </span>
            <span className={`ellipsis${fk ? ' fk' : ''}`}>{c.name}</span>
            <span className="diagram-type mono ellipsis">
              {c.dataType.toLowerCase()}
              {c.nullable ? '' : ' ●'}
            </span>
          </div>
        );
      })}
      {rows.length > MAX_ROWS && (
        <div className="diagram-node-row faint" style={{ height: ROW_HEIGHT }}>
          {t('diagram.node.more', { count: rows.length - MAX_ROWS })}
        </div>
      )}
    </>
  );
});
