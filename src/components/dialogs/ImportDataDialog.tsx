import { FileUp, FolderOpen, KeyRound, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { allowStatements } from '../../lib/safeguards';
import { backend } from '../../lib/backend';
import { autoMapping, importKind } from '../../lib/dataImport';
import { qualifiedName, quoteIdent } from '../../lib/sql/ident';
import type { ColumnInfo, DataPreview, Provider, ReadOptions } from '../../lib/types';
import { useSessions } from '../../store/sessions';
import { useSettings } from '../../store/settings';
import { errorText, notify } from '../../store/toasts';
import { useTree } from '../../store/tree';
import { Select } from '../Select';
import { Field, Modal, Spinner } from '../ui';

const DELIMITERS = ['', ';', ',', '\\t', '|'];
const ENCODINGS = ['', 'utf-8', 'windows-1252'];

/**
 * Import d'un fichier CSV ou d'un classeur dans une table : aperçu, colonnes du fichier
 * rapprochées de celles de la table (à corriger au besoin), puis insertion par le moteur,
 * par lots, tout ou rien (en validation automatique).
 */
export function ImportDataDialog({
  tabId,
  provider,
  schema,
  table,
  path,
  onClose,
}: {
  tabId: string;
  provider: Provider;
  schema: string;
  table: string;
  /** Fichier choisi depuis le menu de la table (`pickDataFile`). */
  path: string;
  onClose: () => void;
}) {
  const t = useT();
  const language = useSettings((s) => s.language);
  const [read, setRead] = useState<ReadOptions | null>({ path, header: true });
  const [preview, setPreview] = useState<DataPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [columns, setColumns] = useState<ColumnInfo[]>([]);
  const [mapping, setMapping] = useState<number[]>([]);
  const [emptyAsNull, setEmptyAsNull] = useState(true);
  // Dates à la française (et en serbe) : jour d'abord.
  const [dayFirst, setDayFirst] = useState(language !== 'en');
  const [truncate, setTruncate] = useState(false);
  const [progress, setProgress] = useState<{ opId: string; rows: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Colonnes de la table (catalogue lu en arrière-plan par le moteur).
  useEffect(() => {
    const sessionId = useSessions.getState().byTab[tabId]?.info?.sessionId;
    if (!sessionId) return;
    void backend
      .columns(sessionId, schema, table)
      .then(setColumns)
      .catch((e: unknown) => setError(errorText(e)));
  }, [tabId, schema, table]);

  /** Lit l'aperçu avec ces options ; colonnes rapprochées à nouveau si le fichier change. */
  const load = async (options: ReadOptions) => {
    setRead(options);
    setPreviewError(null);
    setError(null);
    try {
      const next = await backend.previewDataFile(options);
      setPreview(next);
      setRead({
        ...options,
        sheet: next.sheet,
        delimiter: options.delimiter ?? null,
      });
    } catch (e) {
      setPreview(null);
      setPreviewError(errorText(e));
    }
  };

  const choose = async () => {
    const path = await backend.pickDataFile(t('dataImport.choose'));
    if (path) void load({ path, header: true });
  };
  // Fichier choisi avant l'ouverture (menu de la table) : son aperçu, une fois. Astuce
  // React : l'état n'est mis à jour qu'à l'arrivée de la réponse, hors du corps de l'effet.
  useEffect(() => {
    let live = true;
    backend
      .previewDataFile({ path, header: true })
      .then((next) => {
        if (!live) return;
        setPreview(next);
        setRead({ path, header: true, sheet: next.sheet, delimiter: null });
      })
      .catch((e: unknown) => live && setPreviewError(errorText(e)));
    return () => {
      live = false;
    };
  }, [path]);

  // Rapprochement automatique : à chaque aperçu (autre fichier, autre feuille, en-têtes).
  const signature = preview ? `${preview.columns.join('\u0001')}|${read?.header}` : '';
  const [mapped, setMapped] = useState('');
  if (preview && columns.length && signature !== mapped) {
    setMapped(signature);
    setMapping(autoMapping(columns, preview.columns, read?.header ?? true));
  }

  const chosen = useMemo(
    () =>
      columns.map((c, i) => ({ column: c, source: mapping[i] ?? -1 })).filter((m) => m.source >= 0),
    [columns, mapping],
  );

  const run = async () => {
    if (!read || !preview || chosen.length === 0) return;
    // Connexion en lecture seule : modifications autorisées d'abord.
    const target = qualifiedName(provider, { schema, name: table });
    if (!(await allowStatements(tabId, [`INSERT INTO ${target}`], { confirmRisky: false }))) return;
    const info = useSessions.getState().byTab[tabId]?.info;
    if (!info) return;
    const opId = crypto.randomUUID();
    setProgress({ opId, rows: 0 });
    setError(null);
    try {
      const result = await backend.importData(
        {
          sessionId: info.sessionId,
          table: qualifiedName(provider, { schema, name: table }),
          columns: chosen.map(({ column, source }) => ({
            name: quoteIdent(provider, column.name),
            kind: importKind(column.dataType),
            source,
          })),
          read,
          emptyAsNull,
          dayFirst,
          truncate,
        },
        opId,
        (rows) => setProgress({ opId, rows }),
      );
      notify.success(
        t('dataImport.done', { count: result.rows }),
        qualifiedName(provider, { schema, name: table }),
      );
      // Arborescence : commentaire et colonnes inchangés, mais le nombre de lignes, si.
      useTree.getState().refreshObject(tabId, { schema, name: table, kind: 'table' });
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setProgress(null);
    }
  };

  const running = !!progress;
  const total = preview?.total ?? 0;
  return (
    <Modal
      open
      onClose={() => {
        if (progress) void backend.importCancel(progress.opId);
        else onClose();
      }}
      title={t('dataImport.title', { table })}
      icon={<FileUp size={18} />}
      width={760}
      className="import-data-dialog"
      footer={
        <>
          {running && (
            <div className="import-progress">
              <progress max={total} value={progress.rows} />
              <span className="mono faint">
                {progress.rows} / {total}
              </span>
            </div>
          )}
          <button
            type="button"
            className="btn"
            onClick={() => (progress ? void backend.importCancel(progress.opId) : onClose())}
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={running || !preview || chosen.length === 0}
            onClick={() => void run()}
          >
            {running ? <Spinner size={12} /> : <FileUp size={14} />}{' '}
            {t('dataImport.run', { count: total })}
          </button>
        </>
      }
    >
      <div className="import-file">
        <code className="ellipsis" title={read?.path}>
          {read?.path.replace(/^demo:/, '') ?? t('dataImport.none')}
        </code>
        <button
          type="button"
          className="btn small"
          disabled={running}
          onClick={() => void choose()}
        >
          <FolderOpen size={14} /> {t('dataImport.choose')}
        </button>
      </div>

      {read && (
        <div className="form-grid import-options">
          {preview && preview.sheets.length > 0 && (
            <Field label={t('dataImport.sheet')}>
              <Select
                value={read.sheet ?? ''}
                options={preview.sheets.map((s) => ({ value: s, label: s }))}
                aria-label={t('dataImport.sheet')}
                onChange={(sheet) => void load({ ...read, sheet })}
              />
            </Field>
          )}
          {preview && preview.sheets.length === 0 && (
            <>
              <Field
                label={t('dataImport.delimiter')}
                help={
                  preview.delimiter
                    ? t('dataImport.detected', { value: delimiterLabel(t, preview.delimiter) })
                    : undefined
                }
              >
                <Select
                  value={read.delimiter ?? ''}
                  options={DELIMITERS.map((d) => ({
                    value: d,
                    label: d ? delimiterLabel(t, d) : t('dataImport.auto'),
                  }))}
                  aria-label={t('dataImport.delimiter')}
                  onChange={(delimiter) => void load({ ...read, delimiter: delimiter || null })}
                />
              </Field>
              <Field
                label={t('dataImport.encoding')}
                help={
                  preview.encoding
                    ? t('dataImport.detected', { value: preview.encoding.toUpperCase() })
                    : undefined
                }
              >
                <Select
                  value={read.encoding ?? ''}
                  options={ENCODINGS.map((e) => ({
                    value: e,
                    label: e ? e.toUpperCase() : t('dataImport.auto'),
                  }))}
                  aria-label={t('dataImport.encoding')}
                  onChange={(encoding) => void load({ ...read, encoding: encoding || null })}
                />
              </Field>
            </>
          )}
          <div className="import-checks">
            <label className="check">
              <input
                type="checkbox"
                checked={read.header}
                onChange={(e) => void load({ ...read, header: e.target.checked })}
              />
              {t('dataImport.header')}
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={emptyAsNull}
                onChange={(e) => setEmptyAsNull(e.target.checked)}
              />
              {t('dataImport.emptyAsNull')}
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={dayFirst}
                onChange={(e) => setDayFirst(e.target.checked)}
              />
              {t('dataImport.dayFirst')}
            </label>
            <label className="check danger-text">
              <input
                type="checkbox"
                checked={truncate}
                onChange={(e) => setTruncate(e.target.checked)}
              />
              {t('dataImport.truncate')}
            </label>
          </div>
        </div>
      )}

      {previewError && (
        <div className="designer-warning">
          <TriangleAlert size={14} /> {previewError}
        </div>
      )}

      {preview && columns.length > 0 && (
        <>
          <div className="designer-section-title">
            {t('dataImport.mapping', { mapped: chosen.length, total: columns.length })}
          </div>
          <div className="import-mapping">
            {columns.map((column, i) => (
              <div key={column.name} className="import-map-row">
                <span className="mono ellipsis" title={column.dataType}>
                  {column.name}
                  {column.primaryKey && <KeyRound size={11} className="import-key" />}
                </span>
                <span className="faint mono ellipsis">{column.dataType.toLowerCase()}</span>
                <Select
                  value={String(mapping[i] ?? -1)}
                  aria-label={column.name}
                  options={[
                    { value: '-1', label: t('dataImport.skip') },
                    ...preview.columns.map((name, j) => ({
                      value: String(j),
                      label: name,
                      hint: preview.rows[0]?.[j] ?? undefined,
                    })),
                  ]}
                  onChange={(value) =>
                    setMapping((m) =>
                      columns.map((_, k) => (k === i ? Number(value) : (m[k] ?? -1))),
                    )
                  }
                />
              </div>
            ))}
          </div>
          <div className="designer-section-title">
            {t('dataImport.preview', { count: Math.min(total, preview.rows.length), total })}
          </div>
          <div className="import-preview modal-grow">
            <table>
              <thead>
                <tr>
                  {preview.columns.map((name, j) => (
                    <th key={j}>{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.slice(0, 8).map((row, r) => (
                  <tr key={r}>
                    {preview.columns.map((_, j) => (
                      <td key={j} className={row[j] === null ? 'null' : undefined}>
                        {row[j] ?? 'NULL'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {error && (
        <div className="designer-warning">
          <TriangleAlert size={14} /> {error}
        </div>
      )}
    </Modal>
  );
}

function delimiterLabel(t: ReturnType<typeof useT>, delimiter: string) {
  if (delimiter === '\\t') return t('dataImport.tab');
  return delimiter === ';' ? `; ${t('dataImport.semicolon')}` : delimiter;
}
