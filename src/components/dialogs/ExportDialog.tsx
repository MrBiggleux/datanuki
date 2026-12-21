import { Download, Square } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import {
  defaultTable,
  EXPORT_EXTENSIONS,
  newExportId,
  runExport,
  type ExportSource,
} from '../../lib/exportActions';
import { backend, realEngine } from '../../lib/backend';
import { EXPORT_FORMATS, type ExportFormat } from '../../lib/types';
import { connectionById } from '../../store/connections';
import { useSettings } from '../../store/settings';
import { tabById } from '../../store/tabs';
import { errorText, notify, record } from '../../store/toasts';
import { Select } from '../Select';
import { Field, Modal, Segmented, Spinner } from '../ui';

/** Formats proposés : Parquet est écrit par DuckDB, dans le moteur de l'application seulement. */
const FORMATS = EXPORT_FORMATS.filter((format) => realEngine || format !== 'parquet');

/**
 * Export d'un résultat (lignes lues, ou toute la requête relue en flux) ou d'une table de
 * l'arborescence, en Excel, CSV, JSON, Parquet, SQL (INSERT) ou Markdown (issue #8).
 */
export function ExportDialog({ source, onClose }: { source: ExportSource; onClose: () => void }) {
  const t = useT();
  const settings = useSettings();
  const provider = (() => {
    const id = tabById(source.tabId)?.connectionId;
    return id ? connectionById(id)?.provider : undefined;
  })();
  // Format retenu, sauf s'il n'est pas proposé ici (Parquet dans la démonstration).
  const [format, setFormat] = useState<ExportFormat>(() =>
    FORMATS.includes(settings.exportFormat) ? settings.exportFormat : 'xlsx',
  );
  // Grille incomplète : « toutes les lignes » par défaut (c'est souvent ce qu'on cherche).
  const canChoose = !!source.resultId && !!source.query && !!source.partial;
  const [all, setAll] = useState(!source.resultId || canChoose);
  const [header, setHeader] = useState(true);
  const [delimiter, setDelimiter] = useState(settings.csvDelimiter);
  const [nullText, setNullText] = useState(settings.exportNullText);
  const [table, setTable] = useState(() => source.table ?? defaultTable(source.query));
  // Export complet en cours : identifiant (annulation) et lignes écrites.
  const [running, setRunning] = useState<{ opId: string; rows: number } | null>(null);

  const start = async () => {
    const opId = newExportId();
    settings.set({ exportFormat: format, exportNullText: nullText, csvDelimiter: delimiter });
    setRunning({ opId, rows: 0 });
    try {
      const done = await runExport(
        source,
        all,
        {
          format,
          delimiter,
          header,
          sheetName: source.name.slice(0, 31),
          nullText: nullText || null,
          table: table.trim() || null,
          provider: provider ?? null,
        },
        opId,
        (rows) => setRunning((r) => (r && r.opId === opId ? { opId, rows } : r)),
      );
      if (!done) {
        setRunning(null);
        return;
      }
      const title = t('workspace.results.exported', { count: done.rows });
      if (done.truncated) notify.info(title, t('exports.truncated'));
      else notify.success(title, done.path);
      record('success', title, done.path);
      onClose();
    } catch (error) {
      setRunning(null);
      if ((error as { code?: string })?.code === 'cancelled') {
        notify.flash(t('exports.cancelled'));
        return;
      }
      notify.error(t('errors.export'), errorText(error));
    }
  };

  const cancel = () => {
    if (running) void backend.exportCancel(running.opId);
    else onClose();
  };

  return (
    <Modal
      open
      onClose={cancel}
      title={t('exports.title')}
      icon={<Download size={18} />}
      width={480}
      className="export-dialog"
      footer={
        running ? (
          <>
            <span className="export-progress">
              <Spinner size={13} />
              {t('exports.progress', { count: running.rows })}
            </span>
            <button type="button" className="btn" onClick={cancel}>
              <Square size={13} /> {t('exports.stop')}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="button" className="btn primary" onClick={() => void start()}>
              {t('exports.save', { extension: EXPORT_EXTENSIONS[format] })}
            </button>
          </>
        )
      }
    >
      <fieldset className="export-form" disabled={!!running}>
        <Field label={t('exports.format')}>
          <Select<ExportFormat>
            value={format}
            aria-label={t('exports.format')}
            options={FORMATS.map((value) => ({
              value,
              label: t(`exports.formats.${value}`),
            }))}
            onChange={setFormat}
          />
        </Field>
        {canChoose ? (
          <Field
            label={t('exports.rows')}
            help={all ? t('exports.allHelp') : t('exports.readHelp')}
          >
            <Segmented<'read' | 'all'>
              value={all ? 'all' : 'read'}
              options={[
                { value: 'read', label: t('exports.read', { count: source.rowCount ?? 0 }) },
                { value: 'all', label: t('exports.all') },
              ]}
              onChange={(value) => setAll(value === 'all')}
            />
          </Field>
        ) : (
          <p className="field-help">
            {source.resultId ? t('exports.readOnlyHelp') : t('exports.allHelp')}
          </p>
        )}
        {(format === 'csv' || format === 'xlsx') && (
          <label className="check">
            <input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} />
            {t('exports.header')}
          </label>
        )}
        {format === 'csv' && (
          <Field label={t('exports.delimiter')}>
            <Select<';' | ',' | '\t'>
              value={delimiter}
              aria-label={t('exports.delimiter')}
              options={[
                { value: ';', label: t('exports.delimiters.semicolon') },
                { value: ',', label: t('exports.delimiters.comma') },
                { value: '\t', label: t('exports.delimiters.tab') },
              ]}
              onChange={setDelimiter}
            />
          </Field>
        )}
        {(format === 'csv' || format === 'markdown') && (
          <Field label={t('exports.null')}>
            <Select<'' | 'NULL'>
              value={nullText}
              aria-label={t('exports.null')}
              options={[
                { value: '', label: t('exports.nullEmpty') },
                { value: 'NULL', label: 'NULL' },
              ]}
              onChange={setNullText}
            />
          </Field>
        )}
        {format === 'sql' && (
          <Field label={t('exports.table')} help={t('exports.tableHelp')}>
            <input
              className="input mono"
              value={table}
              spellCheck={false}
              onChange={(e) => setTable(e.target.value)}
            />
          </Field>
        )}
      </fieldset>
    </Modal>
  );
}
