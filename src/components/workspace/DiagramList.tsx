import { AnimatePresence, motion } from 'motion/react';
import { Boxes, FolderOpen, Network, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import {
  deleteDiagram,
  diagramFromEdmx,
  newDiagram,
  openDiagram,
  renameDiagram,
} from '../../lib/diagramActions';
import { relativeTime } from '../../lib/format';
import type { Diagram } from '../../lib/types';
import { useAnimations } from '../../hooks/useTheme';
import { useDiagrams } from '../../store/diagrams';
import { useSettings } from '../../store/settings';
import type { SessionTab } from '../../store/tabs';
import { openMenu } from '../Menu';
import { Empty } from '../ui';

/** Diagrammes de la connexion de l'onglet : ouvrir, renommer, supprimer, créer. */
export function DiagramList({ tab }: { tab: SessionTab }) {
  const t = useT();
  const all = useDiagrams((s) => s.list);
  const [filter, setFilter] = useState('');
  const animations = useAnimations();
  useSettings((s) => s.language);
  const diagrams = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return all.filter(
      (d) => d.connectionId === tab.connectionId && (!q || d.name.toLowerCase().includes(q)),
    );
  }, [all, filter, tab.connectionId]);
  const active = tab.sheets.find((s) => s.id === tab.activeSheet)?.diagramId;
  const hasAny = all.some((d) => d.connectionId === tab.connectionId);

  const menu = (e: React.MouseEvent, diagram: Diagram) =>
    openMenu(e, [
      {
        label: t('diagram.open'),
        icon: <FolderOpen size={15} />,
        onClick: () => openDiagram(diagram),
      },
      {
        label: t('diagram.rename'),
        icon: <Pencil size={15} />,
        onClick: () => void renameDiagram(diagram),
      },
      '-',
      {
        label: t('common.delete'),
        icon: <Trash2 size={15} />,
        danger: true,
        onClick: () => deleteDiagram(diagram),
      },
    ]);

  const create = (
    <div className="empty-actions">
      <button
        type="button"
        className="btn small"
        onClick={() => void newDiagram(tab.id, tab.schema)}
      >
        <Plus size={14} /> {t('diagram.new')}
      </button>
      <button type="button" className="btn small" onClick={() => void diagramFromEdmx(tab.id)}>
        <Boxes size={14} /> {t('diagram.fromEdmx')}
      </button>
    </div>
  );
  // « + » : diagramme vide (ou du schéma courant), ou d'un EDMX existant.
  const createMenu = (e: React.MouseEvent) =>
    openMenu(e, [
      {
        label: t('diagram.new'),
        icon: <Plus size={15} />,
        onClick: () => void newDiagram(tab.id, tab.schema),
      },
      {
        label: t('diagram.fromEdmx'),
        icon: <Boxes size={15} />,
        onClick: () => void diagramFromEdmx(tab.id),
      },
    ]);

  if (!hasAny)
    return (
      <Empty icon={<Network size={26} />} title={t('diagram.empty')}>
        <p>{t('diagram.emptyHint')}</p>
        {create}
      </Empty>
    );

  return (
    <div className="worksheet-list">
      <div className="tree-toolbar">
        <label className="tree-filter">
          <Search size={13} />
          <input
            value={filter}
            placeholder={t('diagram.filter')}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="icon-btn small"
          title={t('diagram.fromEdmx')}
          onClick={() => void diagramFromEdmx(tab.id)}
        >
          <Boxes size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('diagram.new')}
          onClick={createMenu}
        >
          <Plus size={14} />
        </button>
      </div>
      <div className="worksheet-scroll">
        <AnimatePresence initial={false}>
          {diagrams.map((diagram) => (
            <motion.button
              key={diagram.id}
              type="button"
              layout="position"
              className={`worksheet-item${active === diagram.id ? ' active' : ''}`}
              initial={animations ? { opacity: 0, x: -6 } : false}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, height: 0 }}
              onClick={() => openDiagram(diagram)}
              onContextMenu={(e) => menu(e, diagram)}
            >
              <Network size={15} className="worksheet-icon diagram-icon" />
              <span className="worksheet-text">
                <span className="worksheet-name ellipsis">{diagram.name}</span>
                <span className="worksheet-meta faint">
                  {t('diagram.tables', { count: diagram.nodes.length })} ·{' '}
                  {t('diagram.modified', { when: relativeTime(diagram.updatedAt) })}
                </span>
              </span>
            </motion.button>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
