import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronRight,
  CopyPlus,
  FileCode2,
  FileDown,
  Folder,
  FolderInput,
  FolderOpen,
  Pencil,
  Pin,
  PinOff,
  Search,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { relativeTime } from '../../lib/format';
import type { SavedWorksheet } from '../../lib/types';
import {
  deleteWorksheet,
  exportWorksheets,
  moveWorksheet,
  openWorksheet,
  pinWorksheet,
  renameWorksheet,
  renameWorksheetFolder,
} from '../../lib/worksheetActions';
import { cleanFolder, groupWorksheets, hiddenBy } from '../../lib/worksheetGroups';
import { useSettings } from '../../store/settings';
import { useTabs, type SheetShape, type TabShape } from '../../store/tabs';
import { useWorksheets } from '../../store/worksheets';
import { useAnimations } from '../../hooks/useTheme';
import { openMenu } from '../Menu';
import { Empty, Keys } from '../ui';
import { isMobile } from '../../store/platform';

/**
 * Feuilles enregistrées de la connexion de l'onglet : épinglées en tête, puis rangées par
 * dossier ; ouvrir, épingler, ranger, renommer, dupliquer, exporter en .sql, supprimer.
 */
export function WorksheetList({ tab }: { tab: TabShape }) {
  const t = useT();
  const all = useWorksheets((s) => s.list);
  const [filter, setFilter] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  // Astuce React : on s'abonne à la langue pour que les dates relatives soient retraduites.
  useSettings((s) => s.language);
  const groups = useMemo(
    () => groupWorksheets(all, tab.connectionId, filter),
    [all, filter, tab.connectionId],
  );
  const openSheets = new Map(tab.sheets.filter((s) => s.savedId).map((s) => [s.savedId!, s]));
  const hasAny = all.some((w) => w.connectionId === tab.connectionId);
  // Filtre actif : tous les dossiers dépliés, pour voir ce qui correspond.
  const isCollapsed = (path: string) => !filter && collapsed.has(path);
  const toggle = (path: string) =>
    setCollapsed((set) => {
      const next = new Set(set);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const menu = (e: React.MouseEvent, worksheet: SavedWorksheet) =>
    openMenu(e, [
      {
        label: t('worksheets.open'),
        icon: <FolderOpen size={15} />,
        onClick: () => openWorksheet(worksheet),
      },
      {
        label: t(worksheet.pinned ? 'worksheets.unpin' : 'worksheets.pin'),
        icon: worksheet.pinned ? <PinOff size={15} /> : <Pin size={15} />,
        onClick: () => void pinWorksheet(worksheet, !worksheet.pinned),
      },
      {
        label: t('worksheets.move'),
        icon: <FolderInput size={15} />,
        onClick: () => void moveWorksheet(worksheet),
      },
      {
        label: t('worksheets.rename'),
        icon: <Pencil size={15} />,
        onClick: () => void renameWorksheet(worksheet),
      },
      {
        label: t('worksheets.duplicate'),
        icon: <CopyPlus size={15} />,
        onClick: () =>
          useTabs.getState().addSheet(tab.id, {
            title: t('worksheets.copyName', { name: worksheet.name }),
            sql: worksheet.sql,
          }),
      },
      {
        label: t('worksheets.export'),
        icon: <FileDown size={15} />,
        onClick: () => void exportWorksheets([worksheet]),
      },
      '-',
      {
        label: t('common.delete'),
        icon: <Trash2 size={15} />,
        danger: true,
        onClick: () => deleteWorksheet(worksheet),
      },
    ]);

  const folderMenu = (e: React.MouseEvent, path: string) => {
    // Feuilles du dossier et de ses sous-dossiers (épinglées comprises).
    const inside = all.filter((w) => {
      const folder = cleanFolder(w.folder);
      return (
        w.connectionId === tab.connectionId &&
        !!folder &&
        (folder === path || folder.startsWith(`${path}/`))
      );
    });
    openMenu(e, [
      {
        label: t('worksheets.renameFolder'),
        icon: <Pencil size={15} />,
        onClick: () => tab.connectionId && void renameWorksheetFolder(tab.connectionId, path),
      },
      !isMobile() && {
        label: t('worksheets.exportFolder'),
        icon: <FileDown size={15} />,
        onClick: () => void exportWorksheets(inside),
      },
    ]);
  };

  if (!hasAny)
    return (
      <Empty icon={<FileCode2 size={26} />} title={t('worksheets.empty')}>
        <Keys name="save" /> {t('worksheets.emptyHint')}
      </Empty>
    );

  const item = (worksheet: SavedWorksheet, depth = 0) => (
    <WorksheetItem
      key={worksheet.id}
      worksheet={worksheet}
      depth={depth}
      open={openSheets.get(worksheet.id)}
      active={openSheets.get(worksheet.id)?.id === tab.activeSheet}
      onMenu={menu}
    />
  );

  return (
    <div className="worksheet-list">
      <div className="tree-toolbar">
        <label className="tree-filter">
          <Search size={13} />
          <input
            value={filter}
            placeholder={t('worksheets.filter')}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
      </div>
      <div className="worksheet-scroll">
        <AnimatePresence initial={false}>
          {groups.pinned.length > 0 && (
            <div key="#pinned" className="worksheet-group-title">
              <Pin size={12} /> {t('worksheets.pinned')}
            </div>
          )}
          {groups.pinned.map((w) => item(w))}
          {groups.folders.map((folder) => {
            if (!filter && hiddenBy(folder.path, collapsed)) return null;
            const closed = isCollapsed(folder.path);
            return [
              <button
                key={`#f${folder.path}`}
                type="button"
                className="worksheet-folder"
                style={{ paddingLeft: 8 + folder.depth * 14 }}
                aria-expanded={!closed}
                onClick={() => toggle(folder.path)}
                onContextMenu={(e) => folderMenu(e, folder.path)}
              >
                <ChevronRight size={13} className={`tree-chevron${closed ? '' : ' open'}`} />
                {closed ? <Folder size={14} /> : <FolderOpen size={14} />}
                <span className="ellipsis">{folder.path.split('/').pop()}</span>
                <span className="faint">{folder.total}</span>
              </button>,
              ...(closed ? [] : folder.items.map((w) => item(w, folder.depth + 1))),
            ];
          })}
          {groups.folders.length > 0 && groups.root.length > 0 && (
            <div key="#root" className="worksheet-group-title">
              {t('worksheets.unfiled')}
            </div>
          )}
          {groups.root.map((w) => item(w))}
        </AnimatePresence>
      </div>
    </div>
  );
}

function WorksheetItem({
  worksheet,
  depth,
  open,
  active,
  onMenu,
}: {
  worksheet: SavedWorksheet;
  depth: number;
  open: SheetShape | undefined;
  active: boolean;
  onMenu: (e: React.MouseEvent, worksheet: SavedWorksheet) => void;
}) {
  const t = useT();
  const animations = useAnimations();
  return (
    <motion.button
      type="button"
      layout="position"
      className={`worksheet-item${active ? ' active' : ''}${worksheet.pinned ? ' pinned' : ''}`}
      style={depth ? { paddingLeft: 8 + depth * 14 } : undefined}
      initial={animations ? { opacity: 0, x: -6 } : false}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, height: 0 }}
      onClick={() => openWorksheet(worksheet)}
      onContextMenu={(e) => onMenu(e, worksheet)}
      title={worksheet.sql.slice(0, 600)}
    >
      {worksheet.pinned ? (
        <Pin size={15} className="worksheet-icon" />
      ) : (
        <FileCode2 size={15} className="worksheet-icon" />
      )}
      <span className="worksheet-text">
        <span className="worksheet-name ellipsis">
          {worksheet.name}
          {open?.dirty && <span className="sheet-dirty" aria-hidden />}
        </span>
        <span className="worksheet-preview mono ellipsis">
          {worksheet.sql.replace(/\s+/g, ' ').trim()}
        </span>
        <span className="worksheet-meta faint">
          {t('worksheets.modified', { when: relativeTime(worksheet.updatedAt) })}
          {worksheet.pinned && worksheet.folder && ` · ${cleanFolder(worksheet.folder)}`}
          {open && ` · ${t('worksheets.isOpen')}`}
        </span>
      </span>
    </motion.button>
  );
}
