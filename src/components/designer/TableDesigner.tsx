import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  CircleAlert,
  Clipboard,
  KeyRound,
  ListOrdered,
  Play,
  Plus,
  Table2,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  alterTable,
  blankCheck,
  blankForeignKey,
  blankIndex,
  createStatements,
  draftColumns,
  draftDesign,
  dropReferences,
  invalidColumns,
  invalidConstraints,
  newKey,
  renameReferences,
  TYPE_SUGGESTIONS,
  withAutoNames,
  type CheckDraft,
  type ColumnDraft,
  type ForeignKeyDraft,
  type IndexDraft,
  type TableDraft,
} from '../../lib/ddl/table';
import { refreshSchema, runScript, type ScriptFailure } from '../../lib/ddlActions';
import { insertIntoSheet } from '../../lib/editors';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import { joinStatements } from '../../lib/sql/split';
import type { Provider } from '../../lib/types';
import { sessionOf } from '../../store/sessions';
import type { NewForeignKey, TableDesignerTab } from '../../store/ui';
import { errorText, notify } from '../../store/toasts';
import { Modal, Segmented, Spinner } from '../ui';
import { SqlPreview } from './SqlPreview';
import { CheckList, ForeignKeyList, IndexList, type RefTable } from './TableConstraints';

type Tab = TableDesignerTab;
type Part = 'indexes' | 'foreignKeys' | 'checks';

const blankColumn = (provider: Provider, first: boolean): ColumnDraft => ({
  key: newKey(),
  name: first ? 'id' : '',
  type: first ? TYPE_SUGGESTIONS[provider][0] : '',
  nullable: !first,
  defaultValue: '',
  primaryKey: first,
});

/**
 * Case « Auto » : valeur attribuée par la base à l'insertion. Une telle colonne n'est jamais
 * NULL ; sous SQLite, c'est l'alias du rowid, une clé primaire INTEGER.
 */
function autoIncrementPatch(provider: Provider, c: ColumnDraft): Partial<ColumnDraft> {
  if (c.autoIncrement) return { autoIncrement: false };
  if (provider === 'sqlite')
    return { autoIncrement: true, nullable: false, primaryKey: true, type: 'INTEGER' };
  return { autoIncrement: true, nullable: false };
}

/**
 * Concepteur de table : colonnes (nom, type, NULL, clé primaire, valeur par défaut), index,
 * clés étrangères et contraintes CHECK ; script CREATE ou ALTER TABLE généré au fil de la
 * saisie, exécuté sur la session.
 */
export function TableDesigner({
  tabId,
  provider,
  schema,
  table,
  foreignKey,
  initialTab = 'columns',
  onClose,
}: {
  tabId: string;
  provider: Provider;
  schema: string;
  table?: string;
  /** Clé étrangère tracée sur un diagramme : ajoutée au brouillon, onglet des clés ouvert. */
  foreignKey?: NewForeignKey;
  initialTab?: Tab;
  onClose: () => void;
}) {
  const t = useT();
  const [before, setBefore] = useState<TableDraft | null>(null);
  const [draft, setDraft] = useState<TableDraft>(() => ({
    schema,
    name: '',
    columns: [blankColumn(provider, true)],
    indexes: [],
    foreignKeys: [],
    checks: [],
  }));
  const [tab, setTab] = useState<Tab>(initialTab);
  const [tables, setTables] = useState<RefTable[]>([]);
  const [loading, setLoading] = useState(!!table);
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState<ScriptFailure | null>(null);

  // Table existante : ses colonnes, chargées une fois.
  useEffect(() => {
    if (!table) return;
    const sessionId = sessionOf(tabId)?.info?.sessionId;
    if (!sessionId) return;
    let cancelled = false;
    // Index, clés et contraintes : une base qui ne sait pas les lire n'empêche pas l'édition.
    const empty = { indexes: [], foreignKeys: [], checks: [] };
    Promise.all([
      backend.columns(sessionId, schema, table),
      backend.tableDesign(sessionId, schema, table).catch(() => empty),
    ])
      .then(([columns, design]) => {
        if (cancelled) return;
        const loaded = {
          schema,
          name: table,
          columns: draftColumns(columns),
          ...draftDesign(design),
        };
        setBefore(loaded);
        if (!foreignKey) return setDraft(loaded);
        setDraft(
          withAutoNames({
            ...loaded,
            foreignKeys: [...loaded.foreignKeys, { ...blankForeignKey(schema), ...foreignKey }],
          }),
        );
        setTab('foreign-keys');
      })
      .catch((error) => notify.error(t('designer.table.edit', { name: table }), error))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [tabId, schema, table, foreignKey, t]);

  // Tables du schéma (avec leurs colonnes), proposées comme références des clés étrangères.
  useEffect(() => {
    const sessionId = sessionOf(tabId)?.info?.sessionId;
    if (!sessionId) return;
    let cancelled = false;
    backend
      .completion(sessionId, schema)
      .then((list) => {
        if (cancelled) return;
        setTables(
          list
            .filter((x) => x.kind === 'table')
            .map((x) => ({ schema, name: x.table, columns: x.columns })),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [tabId, schema]);

  const invalid = useMemo(() => invalidColumns(draft), [draft]);
  const invalidParts = useMemo(() => invalidConstraints(draft), [draft]);
  const { statements, warnings } = useMemo(() => {
    if (!draft.name.trim() || invalid.size || invalidParts.size)
      return { statements: [], warnings: [] };
    return before
      ? alterTable(provider, before, draft)
      : { statements: createStatements(provider, draft), warnings: [] };
  }, [provider, before, draft, invalid, invalidParts]);

  // Toute modification passe par ici : les noms proposés suivent la table et les colonnes.
  const change = (fn: (d: TableDraft) => TableDraft) => setDraft((d) => withAutoNames(fn(d)));

  const update = (key: string, patch: Partial<ColumnDraft>) =>
    change((d) => {
      const old = d.columns.find((c) => c.key === key);
      const next = {
        ...d,
        columns: d.columns.map((c) => (c.key === key ? { ...c, ...patch } : c)),
      };
      // Colonne renommée : les index et les clés étrangères qui l'utilisent suivent.
      return old && patch.name !== undefined
        ? renameReferences(next, old.name.trim(), patch.name.trim())
        : next;
    });
  const removeColumn = (key: string) =>
    change((d) => {
      const old = d.columns.find((c) => c.key === key);
      const next = { ...d, columns: d.columns.filter((c) => c.key !== key) };
      return old ? dropReferences(next, old.name.trim()) : next;
    });

  // Index, clés étrangères, contraintes : modifier, ajouter, retirer un élément d'une liste.
  const patchPart =
    <T extends { key: string }>(part: Part) =>
    (key: string, patch: Partial<T>) =>
      change((d) => ({
        ...d,
        [part]: (d[part] as unknown as T[] | undefined)?.map((x) =>
          x.key === key ? { ...x, ...patch } : x,
        ),
      }));
  const addPart = (part: Part, item: IndexDraft | ForeignKeyDraft | CheckDraft) =>
    change((d) => ({ ...d, [part]: [...(d[part] ?? []), item] }));
  const removePart = (part: Part) => (key: string) =>
    change((d) => ({
      ...d,
      [part]: (d[part] as { key: string }[] | undefined)?.filter((x) => x.key !== key),
    }));

  // Table référencée choisie : sa clé primaire est proposée comme colonnes référencées.
  const reference = async (key: string, ref: RefTable) => {
    const patch = patchPart<ForeignKeyDraft>('foreignKeys');
    patch(key, { refSchema: ref.schema, refTable: ref.name, refColumns: [] });
    const sessionId = sessionOf(tabId)?.info?.sessionId;
    const isSelf = ref.schema === draft.schema && ref.name === draft.name.trim();
    const primary = isSelf
      ? draft.columns.filter((c) => c.primaryKey).map((c) => c.name.trim())
      : sessionId
        ? await backend
            .columns(sessionId, ref.schema, ref.name)
            .then((cols) => cols.filter((c) => c.primaryKey).map((c) => c.name))
            .catch(() => [])
        : [];
    if (primary.length) patch(key, { refColumns: primary });
  };
  const count = (n: number) => (n ? <span className="tab-count">{n}</span> : null);
  const move = (index: number, step: -1 | 1) =>
    setDraft((d) => {
      const columns = d.columns.slice();
      const [column] = columns.splice(index, 1);
      columns.splice(index + step, 0, column);
      return { ...d, columns };
    });

  const execute = async () => {
    setRunning(true);
    setFailure(null);
    const failed = await runScript(tabId, statements);
    setRunning(false);
    if (failed) {
      setFailure(failed);
      return;
    }
    refreshSchema(tabId, schema, ['table'], draft.name.trim());
    notify.success(
      before ? t('designer.table.updated') : t('designer.table.created'),
      draft.name.trim(),
    );
    onClose();
  };

  const datalist = `types-${provider}`;
  return (
    <Modal
      open
      onClose={onClose}
      title={table ? t('designer.table.edit', { name: table }) : t('designer.table.new')}
      icon={<Table2 size={18} />}
      width={920}
      className="designer"
      footer={
        <>
          <button
            type="button"
            className="btn ghost footer-start"
            disabled={!statements.length}
            onClick={() => {
              insertIntoSheet(
                tabId,
                `${joinStatements(statements, PROVIDER_DIALECTS[provider])}\n`,
              );
              onClose();
            }}
          >
            <Clipboard size={14} /> {t('designer.toSheet')}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!statements.length || running}
            onClick={() => void execute()}
          >
            {running ? <Spinner size={13} /> : <Play size={14} />}
            {running ? t('designer.running') : t('designer.execute')}
          </button>
        </>
      }
    >
      {loading ? (
        <div className="designer-loading">
          <Spinner size={16} /> {t('designer.loading')}
        </div>
      ) : (
        <>
          <div className="designer-head">
            <label className="field">
              <span className="field-label">{t('designer.schema')}</span>
              <input className="input mono" value={schema} disabled />
            </label>
            <label className="field grow">
              <span className="field-label">{t('designer.table.name')}</span>
              <input
                className="input mono"
                autoFocus={!table}
                value={draft.name}
                onChange={(e) => {
                  const name = e.target.value;
                  change((d) => ({
                    ...d,
                    name,
                    // Clé étrangère vers la table elle-même : elle suit le renommage.
                    foreignKeys: d.foreignKeys?.map((k) =>
                      k.refSchema === d.schema && k.refTable === d.name.trim()
                        ? { ...k, refTable: name.trim() }
                        : k,
                    ),
                  }));
                }}
              />
            </label>
          </div>

          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              {
                value: 'columns',
                label: (
                  <>
                    {t('designer.table.tabs.columns')} {count(draft.columns.length)}
                  </>
                ),
              },
              {
                value: 'indexes',
                label: (
                  <>
                    {t('designer.table.tabs.indexes')} {count(draft.indexes?.length ?? 0)}
                  </>
                ),
              },
              {
                value: 'foreign-keys',
                label: (
                  <>
                    {t('designer.table.tabs.foreignKeys')} {count(draft.foreignKeys?.length ?? 0)}
                  </>
                ),
              },
              {
                value: 'checks',
                label: (
                  <>
                    {t('designer.table.tabs.checks')} {count(draft.checks?.length ?? 0)}
                  </>
                ),
              },
            ]}
          />

          <div className="designer-tab">
            {tab === 'indexes' && (
              <IndexList
                draft={draft}
                invalid={invalidParts}
                onPatch={patchPart<IndexDraft>('indexes')}
                onAdd={() => addPart('indexes', blankIndex())}
                onRemove={removePart('indexes')}
              />
            )}
            {tab === 'foreign-keys' && (
              <ForeignKeyList
                provider={provider}
                draft={draft}
                tables={tables}
                invalid={invalidParts}
                onPatch={patchPart<ForeignKeyDraft>('foreignKeys')}
                onReference={(key, ref) => void reference(key, ref)}
                onAdd={() => addPart('foreignKeys', blankForeignKey(schema))}
                onRemove={removePart('foreignKeys')}
              />
            )}
            {tab === 'checks' && (
              <CheckList
                draft={draft}
                invalid={invalidParts}
                onPatch={patchPart<CheckDraft>('checks')}
                onAdd={() => addPart('checks', blankCheck())}
                onRemove={removePart('checks')}
              />
            )}

            {tab === 'columns' && (
              <>
                <div className="designer-columns" role="table">
                  <div className="designer-row designer-row-head" role="row">
                    <span>{t('designer.table.column')}</span>
                    <span>{t('designer.table.type')}</span>
                    <span className="center">{t('designer.table.nullable')}</span>
                    <span className="center">{t('designer.table.key')}</span>
                    <span className="center" title={t('designer.table.autoIncrementHint')}>
                      {t('designer.table.auto')}
                    </span>
                    <span>{t('designer.table.default')}</span>
                    <span />
                  </div>
                  <AnimatePresence initial={false}>
                    {draft.columns.map((c, i) => (
                      <motion.div
                        key={c.key}
                        layout="position"
                        className={`designer-row${invalid.has(c.key) ? ' invalid' : ''}`}
                        role="row"
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.14 }}
                      >
                        <input
                          className="input mono"
                          value={c.name}
                          autoFocus={!c.name && i > 0}
                          onChange={(e) => update(c.key, { name: e.target.value })}
                        />
                        <input
                          className="input mono"
                          list={datalist}
                          value={c.type}
                          onChange={(e) => update(c.key, { type: e.target.value })}
                        />
                        <input
                          type="checkbox"
                          className="center"
                          checked={c.nullable}
                          onChange={(e) => update(c.key, { nullable: e.target.checked })}
                        />
                        <button
                          type="button"
                          className={`icon-btn small key-toggle${c.primaryKey ? ' on' : ''}`}
                          aria-pressed={c.primaryKey}
                          title={t('designer.table.key')}
                          onClick={() =>
                            update(c.key, {
                              primaryKey: !c.primaryKey,
                              nullable: c.primaryKey ? c.nullable : false,
                            })
                          }
                        >
                          <KeyRound size={14} />
                        </button>
                        <button
                          type="button"
                          className={`icon-btn small key-toggle auto-toggle${c.autoIncrement ? ' on' : ''}`}
                          aria-pressed={!!c.autoIncrement}
                          disabled={provider === 'duckdb' && !c.autoIncrement}
                          title={
                            provider === 'duckdb'
                              ? t('designer.table.autoIncrementDuckdb')
                              : t('designer.table.autoIncrement')
                          }
                          onClick={() => update(c.key, autoIncrementPatch(provider, c))}
                        >
                          <ListOrdered size={14} />
                        </button>
                        <input
                          className="input mono"
                          value={c.defaultValue}
                          onChange={(e) => update(c.key, { defaultValue: e.target.value })}
                        />
                        <span className="designer-row-actions">
                          {!before && (
                            <>
                              <button
                                type="button"
                                className="icon-btn small"
                                disabled={i === 0}
                                title={t('designer.table.up')}
                                onClick={() => move(i, -1)}
                              >
                                <ArrowUp size={13} />
                              </button>
                              <button
                                type="button"
                                className="icon-btn small"
                                disabled={i === draft.columns.length - 1}
                                title={t('designer.table.down')}
                                onClick={() => move(i, 1)}
                              >
                                <ArrowDown size={13} />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            className="icon-btn small danger"
                            title={t('designer.table.remove')}
                            disabled={draft.columns.length === 1}
                            onClick={() => removeColumn(c.key)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </span>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                  <datalist id={datalist}>
                    {TYPE_SUGGESTIONS[provider].map((type) => (
                      <option key={type} value={type} />
                    ))}
                  </datalist>
                </div>
                <div className="designer-under">
                  <button
                    type="button"
                    className="btn small"
                    onClick={() =>
                      change((d) => ({
                        ...d,
                        columns: [...d.columns, blankColumn(provider, false)],
                      }))
                    }
                  >
                    <Plus size={14} /> {t('designer.table.add')}
                  </button>
                </div>
              </>
            )}
          </div>
          {(invalid.size > 0 || invalidParts.size > 0) && (
            <span className="field-error">
              <CircleAlert size={13} />{' '}
              {invalid.size > 0
                ? t('designer.table.invalid')
                : t('designer.table.invalidConstraints')}
            </span>
          )}

          <SqlPreview
            id={`designer-table-${tabId}`}
            dialect={PROVIDER_DIALECTS[provider]}
            statements={statements}
            warnings={warnings.map((w) => t(`designer.warnings.${w}`))}
          />
          {failure && (
            <div className="designer-error">
              <strong>{t('designer.failed', { n: failure.index })}</strong>
              <pre>{errorText(failure.error)}</pre>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
