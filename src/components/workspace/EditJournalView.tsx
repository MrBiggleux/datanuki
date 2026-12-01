import {
  ChevronRight,
  ClipboardCopy,
  FilePlus2,
  NotebookPen,
  Search,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { useAnimations } from '../../hooks/useTheme';
import { currentLocale, useT } from '../../i18n';
import { filterJournal, undoScript, type JournalEntry } from '../../lib/editJournal';
import { relativeTime } from '../../lib/format';
import { useEditJournal } from '../../store/editJournal';
import { notify } from '../../store/toasts';
import { Empty, Modal } from '../ui';
import { useTabs } from '../../store/tabs';

const EMPTY: JournalEntry[] = [];

/**
 * Journal des modifications d'une connexion (panneau Historique › Modifications) : table,
 * lignes modifiées, ajoutées, supprimées ; déplié, les instructions appliquées et le script
 * d'annulation, à ouvrir dans une feuille pour le relire avant de l'exécuter.
 */
export function EditJournalView({
  connectionId,
  toolbar,
  initialFilter = '',
  onOpen,
}: {
  connectionId: string;
  /** Bascule Requêtes / Modifications, en tête de la barre. */
  toolbar?: React.ReactNode;
  /** Recherche de départ (feuille « Données » : sa table). */
  initialFilter?: string;
  onOpen: (sql: string) => void;
}) {
  const t = useT();
  const entries = useEditJournal((s) => s.byConnection[connectionId]) ?? EMPTY;
  const [filter, setFilter] = useState(initialFilter);
  const [open, setOpen] = useState<string | null>(null);
  const shown = useMemo(() => filterJournal(entries, filter), [entries, filter]);

  const script = (entry: JournalEntry) =>
    undoScript(
      entry.undo,
      {
        'generated-key': t('journal.warnings.generated-key'),
        masked: t('journal.warnings.masked'),
        binary: t('journal.warnings.binary'),
      },
      [
        t('journal.undoHeader', {
          table: entry.table,
          date: new Date(entry.at).toLocaleString(currentLocale()),
        }),
        t('journal.undoReview'),
      ],
    );
  const copy = (text: string, done: string) =>
    void navigator.clipboard.writeText(text).then(() => notify.flash(done));

  return (
    <div className="history">
      <div className="history-toolbar">
        {toolbar}
        <label className="tree-filter">
          <Search size={13} />
          <input
            value={filter}
            placeholder={t('journal.filter')}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="icon-btn small"
          title={t('journal.clear')}
          aria-label={t('journal.clear')}
          disabled={!entries.length}
          onClick={() => useEditJournal.getState().clear(connectionId)}
        >
          <Trash2 size={13} />
        </button>
      </div>
      {!entries.length ? (
        <Empty icon={<NotebookPen size={26} />} title={t('journal.empty')} />
      ) : (
        <div className="history-list">
          {shown.map((entry) => (
            <JournalItem
              key={entry.id}
              entry={entry}
              open={open === entry.id}
              onToggle={() => setOpen((o) => (o === entry.id ? null : entry.id))}
              onOpenUndo={() => onOpen(script(entry))}
              onCopyUndo={() => copy(script(entry), t('journal.undoCopied'))}
              onCopyApplied={() =>
                copy(
                  `${entry.statements.map((s) => `${s};`).join('\n')}\n`,
                  t('journal.appliedCopied'),
                )
              }
              onRemove={() => useEditJournal.getState().remove(connectionId, entry.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function JournalItem({
  entry,
  open,
  onToggle,
  onOpenUndo,
  onCopyUndo,
  onCopyApplied,
  onRemove,
}: {
  entry: JournalEntry;
  open: boolean;
  onToggle: () => void;
  onOpenUndo: () => void;
  onCopyUndo: () => void;
  onCopyApplied: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  const animations = useAnimations();
  const { updated, inserted, deleted } = entry.counts;
  const partial = entry.undo.some((s) => s.warning);
  return (
    <div className={`journal-entry${open ? ' open' : ''}`}>
      <div className="journal-head">
        <button
          type="button"
          className="journal-toggle"
          aria-expanded={open}
          onClick={onToggle}
          title={entry.table}
        >
          <ChevronRight size={13} className="journal-chevron" />
          <strong className="ellipsis">{entry.table}</strong>
          <span className="journal-counts">
            {updated > 0 && (
              <span className="journal-count updated">
                {t('journal.updated', { count: updated })}
              </span>
            )}
            {inserted > 0 && (
              <span className="journal-count inserted">
                {t('journal.inserted', { count: inserted })}
              </span>
            )}
            {deleted > 0 && (
              <span className="journal-count deleted">
                {t('journal.deleted', { count: deleted })}
              </span>
            )}
            {entry.manual && (
              <span className="journal-count manual" title={t('journal.manualHint')}>
                {t('journal.manual')}
              </span>
            )}
            {partial && (
              <span className="journal-count partial" title={t('journal.incomplete')}>
                <TriangleAlert size={11} />
              </span>
            )}
          </span>
          <span className="history-meta faint">{relativeTime(entry.at)}</span>
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('journal.openUndo')}
          aria-label={t('journal.openUndo')}
          onClick={onOpenUndo}
        >
          <FilePlus2 size={13} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('journal.copyUndo')}
          aria-label={t('journal.copyUndo')}
          onClick={onCopyUndo}
        >
          <ClipboardCopy size={13} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('journal.remove')}
          aria-label={t('journal.remove')}
          onClick={onRemove}
        >
          <X size={13} />
        </button>
      </div>
      {/* Astuce React : AnimatePresence laisse le détail se replier avant de le retirer. */}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            className="journal-detail"
            initial={animations ? { height: 0, opacity: 0 } : false}
            animate={{ height: 'auto', opacity: 1 }}
            exit={animations ? { height: 0, opacity: 0 } : undefined}
            transition={{ duration: 0.15 }}
          >
            <div className="journal-block">
              <div className="journal-block-head faint">
                {t('journal.applied')}
                <button
                  type="button"
                  className="icon-btn small"
                  title={t('journal.copyApplied')}
                  aria-label={t('journal.copyApplied')}
                  onClick={onCopyApplied}
                >
                  <ClipboardCopy size={12} />
                </button>
              </div>
              <pre className="journal-sql">{entry.statements.map((s) => `${s};`).join('\n')}</pre>
            </div>
            <div className="journal-block">
              <div className="journal-block-head faint">{t('journal.undo')}</div>
              <pre className="journal-sql">
                {entry.undo.map((step, i) => (
                  <span key={i} className={step.sql ? undefined : 'journal-missing'}>
                    {step.warning && (
                      <span className="journal-warning">
                        -- {t(`journal.warnings.${step.warning}`)}
                        {'\n'}
                      </span>
                    )}
                    {step.sql ? `${step.sql};` : `-- ${(step.original ?? '').replace(/\s+/g, ' ')}`}
                    {'\n'}
                  </span>
                ))}
              </pre>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Journal d'une table ouvert depuis la feuille « Données » (où le panneau Historique n'est pas
 * proposé) : le même journal, filtré sur la table ; l'annulation s'ouvre dans une feuille de
 * l'onglet.
 */
export function EditJournalDialog({
  tabId,
  connectionId,
  table,
  onClose,
}: {
  tabId: string;
  connectionId: string;
  table: string;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Modal
      open
      className="edit-journal-dialog"
      width={760}
      icon={<NotebookPen size={16} />}
      title={t('journal.title', { table })}
      onClose={onClose}
    >
      <div className="modal-grow edit-journal-body">
        <EditJournalView
          connectionId={connectionId}
          initialFilter={table}
          onOpen={(sql) => {
            useTabs.getState().addSheet(tabId, { sql });
            onClose();
          }}
        />
      </div>
    </Modal>
  );
}
