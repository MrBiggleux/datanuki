import { AnimatePresence, motion } from 'motion/react';
import {
  Boxes,
  ChevronRight,
  FolderOpen,
  Network,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import {
  deleteDiagram,
  diagramFromEdmx,
  newDiagram,
  openDiagram,
  refreshEdmxGroup,
  renameDiagram,
} from '../../lib/diagramActions';
import { diagramEntries, type DiagramEntry } from '../../lib/diagram/edmxSync';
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
  // Diagrammes d'un même EDMX (un par diagramme du concepteur) regroupés, puis filtrés :
  // un groupe reste un groupe même si le filtre n'en garde qu'un.
  const entries = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const match = (d: Diagram) => !q || d.name.toLowerCase().includes(q);
    return diagramEntries(all.filter((d) => d.connectionId === tab.connectionId)).flatMap<
      DiagramEntry<Diagram>
    >((entry) => {
      if (entry.kind === 'diagram') return match(entry.diagram) ? [entry] : [];
      const diagrams = entry.diagrams.filter(match);
      return diagrams.length ? [{ ...entry, diagrams }] : [];
    });
  }, [all, filter, tab.connectionId]);
  // Groupes repliés (chemins des EDMX) ; tous dépliés par défaut.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (path: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(path)) next.add(path);
      return next;
    });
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
      ...(diagram.edmx
        ? [
            {
              label: t('diagram.group.update'),
              icon: <RefreshCw size={15} />,
              onClick: () => void refreshEdmxGroup(diagram.connectionId, diagram.edmx!),
            },
          ]
        : []),
      '-',
      {
        label: t('common.delete'),
        icon: <Trash2 size={15} />,
        danger: true,
        onClick: () => deleteDiagram(diagram),
      },
    ]);

  const groupMenu = (e: React.MouseEvent, path: string, diagrams: Diagram[]) =>
    openMenu(e, [
      {
        label: t('diagram.group.update'),
        icon: <RefreshCw size={15} />,
        onClick: () => void refreshEdmxGroup(diagrams[0].connectionId, path),
      },
      {
        label: collapsed.has(path) ? t('diagram.group.expand') : t('diagram.group.collapse'),
        icon: <ChevronRight size={15} />,
        onClick: () => toggle(path),
      },
      '-',
      {
        label: t('diagram.group.openAll'),
        icon: <FolderOpen size={15} />,
        onClick: () => diagrams.forEach((d) => openDiagram(d)),
      },
    ]);

  const item = (diagram: Diagram, nested = false) => (
    <motion.button
      key={diagram.id}
      type="button"
      layout="position"
      className={`worksheet-item${nested ? ' nested' : ''}${active === diagram.id ? ' active' : ''}`}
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
  );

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
          {entries.map((entry) => {
            if (entry.kind === 'diagram') return item(entry.diagram);
            const open = !collapsed.has(entry.path);
            const file = entry.path.split(/[\\/]/).pop() ?? entry.path;
            return (
              <motion.div
                key={`edmx|${entry.path}`}
                layout="position"
                className="diagram-group"
                initial={animations ? { opacity: 0, x: -6 } : false}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, height: 0 }}
              >
                <button
                  type="button"
                  className="diagram-group-head"
                  title={entry.path}
                  aria-expanded={open}
                  onClick={() => toggle(entry.path)}
                  onContextMenu={(e) => groupMenu(e, entry.path, entry.diagrams)}
                >
                  <ChevronRight size={13} className={`tree-chevron${open ? ' open' : ''}`} />
                  <Boxes size={14} className="worksheet-icon" />
                  <span className="worksheet-name ellipsis grow">{file}</span>
                  <span className="badge faint">{entry.diagrams.length}</span>
                </button>
                {/* astuce React : AnimatePresence garde l'élément le temps de son animation de
                    sortie (exit), même après son retrait de l'arbre. */}
                <AnimatePresence initial={false}>
                  {open && (
                    <motion.div
                      className="diagram-group-items"
                      initial={animations ? { height: 0, opacity: 0 } : false}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: animations ? 0.16 : 0 }}
                    >
                      {entry.diagrams.map((d) => item(d, true))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}
