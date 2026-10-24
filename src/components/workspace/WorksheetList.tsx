import { AnimatePresence, motion } from 'motion/react';
import { CopyPlus, FileCode2, FolderOpen, Pencil, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { relativeTime } from '../../lib/format';
import type { SavedWorksheet } from '../../lib/types';
import {
  deleteWorksheet,
  isDirty,
  openWorksheet,
  renameWorksheet,
} from '../../lib/worksheetActions';
import { useSettings } from '../../store/settings';
import { useTabs, type SessionTab } from '../../store/tabs';
import { useWorksheets } from '../../store/worksheets';
import { useAnimations } from '../../hooks/useTheme';
import { openMenu } from '../Menu';
import { Empty, Keys } from '../ui';

/** Feuilles enregistrées de la connexion de l'onglet : ouvrir, renommer, dupliquer, supprimer. */
export function WorksheetList({ tab }: { tab: SessionTab }) {
  const t = useT();
  const all = useWorksheets((s) => s.list);
  const [filter, setFilter] = useState('');
  const animations = useAnimations();
  // Astuce React : on s'abonne à la langue pour que les dates relatives soient retraduites.
  useSettings((s) => s.language);
  const sheets = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return all.filter(
      (w) =>
        w.connectionId === tab.connectionId &&
        (!q || w.name.toLowerCase().includes(q) || w.sql.toLowerCase().includes(q)),
    );
  }, [all, filter, tab.connectionId]);
  const openSheets = new Map(tab.sheets.filter((s) => s.savedId).map((s) => [s.savedId!, s]));
  const hasAny = all.some((w) => w.connectionId === tab.connectionId);

  const menu = (e: React.MouseEvent, worksheet: SavedWorksheet) =>
    openMenu(e, [
      {
        label: t('worksheets.open'),
        icon: <FolderOpen size={15} />,
        onClick: () => openWorksheet(worksheet),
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
      '-',
      {
        label: t('common.delete'),
        icon: <Trash2 size={15} />,
        danger: true,
        onClick: () => deleteWorksheet(worksheet),
      },
    ]);

  if (!hasAny)
    return (
      <Empty icon={<FileCode2 size={26} />} title={t('worksheets.empty')}>
        <Keys name="save" /> {t('worksheets.emptyHint')}
      </Empty>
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
          {sheets.map((worksheet) => {
            const open = openSheets.get(worksheet.id);
            const active = open?.id === tab.activeSheet;
            return (
              <motion.button
                key={worksheet.id}
                type="button"
                layout="position"
                className={`worksheet-item${active ? ' active' : ''}`}
                initial={animations ? { opacity: 0, x: -6 } : false}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, height: 0 }}
                onClick={() => openWorksheet(worksheet)}
                onContextMenu={(e) => menu(e, worksheet)}
                title={worksheet.sql.slice(0, 600)}
              >
                <FileCode2 size={15} className="worksheet-icon" />
                <span className="worksheet-text">
                  <span className="worksheet-name ellipsis">
                    {worksheet.name}
                    {open && isDirty(open) && <span className="sheet-dirty" aria-hidden />}
                  </span>
                  <span className="worksheet-preview mono ellipsis">
                    {worksheet.sql.replace(/\s+/g, ' ').trim()}
                  </span>
                  <span className="worksheet-meta faint">
                    {t('worksheets.modified', { when: relativeTime(worksheet.updatedAt) })}
                    {open && ` · ${t('worksheets.isOpen')}`}
                  </span>
                </span>
              </motion.button>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}
