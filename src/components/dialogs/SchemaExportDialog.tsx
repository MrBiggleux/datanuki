import { FolderGit2, FolderOpen } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { MAX_REFERENCE_ROWS } from '../../lib/referenceData';
import { exportSchemaFiles, lastExportFolder } from '../../lib/schemaFileActions';
import { manifestDataTables } from '../../lib/schemaFiles';
import type { DbObject } from '../../lib/types';
import { sessionOf } from '../../store/sessions';
import { notify } from '../../store/toasts';
import { ObjectIcon } from '../objectIcons';
import { Modal, Spinner } from '../ui';

/**
 * « Exporter en fichiers… » d'un schéma : dossier (le dernier utilisé est proposé), et tables
 * dont les données sont exportées avec lui (tables de paramètres, de nomenclature). Un dossier
 * déjà exporté recoche les tables qu'il contient.
 */
export function SchemaExportDialog({
  tabId,
  schema,
  onClose,
}: {
  tabId: string;
  schema: string;
  onClose: () => void;
}) {
  const t = useT();
  const [folder, setFolder] = useState<string | null>(() => lastExportFolder(tabId, schema));
  // Sans session (onglet déconnecté) : aucune table à proposer.
  const [tables, setTables] = useState<DbObject[] | null>(() =>
    sessionOf(tabId)?.info ? null : [],
  );
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');
  const [running, setRunning] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const sessionId = sessionOf(tabId)?.info?.sessionId;
    if (!sessionId) return;
    backend
      .objects(sessionId, schema, 'table')
      .then((list) => {
        if (!cancelled) setTables([...list].sort((a, b) => a.name.localeCompare(b.name)));
      })
      .catch((error) => {
        if (cancelled) return;
        setTables([]);
        notify.error(t('compare.export.title', { schema }), error);
      });
    return () => {
      cancelled = true;
    };
  }, [tabId, schema, t]);

  // Dossier déjà exporté : ses tables de données sont recochées (astuce React : l'effet
  // dépend du dossier, il se relance à chaque nouveau choix).
  useEffect(() => {
    if (!folder) return;
    let cancelled = false;
    backend
      .readSchemaFolder(folder)
      .then((content) => {
        if (!cancelled) setSelected(new Set(manifestDataTables(content.manifest)));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [folder]);

  const shown = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return (tables ?? []).filter((o) => !needle || o.name.toLowerCase().includes(needle));
  }, [tables, filter]);

  const choose = async () => {
    const path = await backend.pickDirectory(t('compare.export.pick'));
    if (path) setFolder(path);
  };

  const run = async () => {
    if (!folder || running) return;
    setRunning(true);
    const done = await exportSchemaFiles(tabId, schema, folder, [...selected]);
    setRunning(false);
    if (done) onClose();
  };

  const toggle = (name: string) =>
    setSelected((set) => {
      const next = new Set(set);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  return (
    <Modal
      open
      onClose={onClose}
      title={t('compare.export.title', { schema })}
      icon={<FolderGit2 size={18} />}
      width={720}
      className="schema-export-dialog"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!folder || running}
            onClick={() => void run()}
          >
            {running ? <Spinner size={13} /> : <FolderGit2 size={14} />} {t('compare.export.run')}
          </button>
        </>
      }
    >
      <div className="import-file">
        <code className="ellipsis" title={folder ?? undefined}>
          {folder ?? t('compare.export.noFolder')}
        </code>
        <button
          type="button"
          className="btn small"
          disabled={running}
          onClick={() => void choose()}
        >
          <FolderOpen size={14} /> {t('compare.export.choose')}
        </button>
      </div>
      <div className="edmx-sections">
        <strong>
          {t('compare.export.data', { selected: selected.size, total: tables?.length ?? 0 })}
        </strong>
        <span className="grow" />
        <input
          className="input small schema-export-filter"
          value={filter}
          placeholder={t('compare.export.filter')}
          aria-label={t('compare.export.filter')}
          onChange={(e) => setFilter(e.target.value)}
        />
        <button
          type="button"
          className="btn small ghost"
          disabled={running}
          onClick={() => setSelected(new Set([...selected, ...shown.map((o) => o.name)]))}
        >
          {t('edmx.all')}
        </button>
        <button
          type="button"
          className="btn small ghost"
          disabled={running}
          onClick={() => setSelected(new Set())}
        >
          {t('edmx.none')}
        </button>
      </div>
      <span className="faint">{t('compare.export.dataHint', { max: MAX_REFERENCE_ROWS })}</span>
      <div className="edmx-tables modal-grow">
        {tables === null ? (
          <Spinner size={14} />
        ) : (
          shown.map((o) => (
            <label key={o.name} className="add-tables-item" title={o.name}>
              <input
                type="checkbox"
                checked={selected.has(o.name)}
                disabled={running}
                onChange={() => toggle(o.name)}
              />
              <ObjectIcon kind="table" size={14} />
              <span className="ellipsis">{o.name}</span>
            </label>
          ))
        )}
      </div>
    </Modal>
  );
}
