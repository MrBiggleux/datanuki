import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  CircleAlert,
  Clipboard,
  FileCode2,
  History,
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
import { COMMENTS } from '../../lib/ddl/comment';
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
  onUpdateFor,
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
import type { DesignPart, Provider, TableDesign, TriggerInfo } from '../../lib/types';
import {
  changedTriggers,
  hasTriggers,
  triggerStatements,
  type TriggerChange,
} from '../../lib/ddl/trigger';
import { openSource } from '../../lib/actions';
import { sessionOf } from '../../store/sessions';
import { TableStatsBar } from './TableStatsBar';
import type { NewForeignKey, TableDesignerTab } from '../../store/ui';
import { errorText, notify } from '../../store/toasts';
import { Segmented, Spinner } from '../ui';
import { SqlPreview } from './SqlPreview';
import { CheckList, ForeignKeyList, IndexList, type RefTable } from './TableConstraints';
import { TriggerList } from './TableTriggers';
import { Combobox } from '../Select';

type Tab = TableDesignerTab;
type Part = 'indexes' | 'foreignKeys' | 'checks';

/** Parties du brouillon (les déclencheurs sont lus à part, hors du brouillon). */
type DraftPart = Exclude<DesignPart, 'triggers'>;
const DESIGN_PARTS: DraftPart[] = ['indexes', 'foreign-keys', 'checks'];
/** Champ du brouillon de chaque partie lue à part. */
const PART_FIELDS: Record<DraftPart, Part> = {
  indexes: 'indexes',
  'foreign-keys': 'foreignKeys',
  checks: 'checks',
};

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
  onSaved,
  onClose,
}: {
  tabId: string;
  provider: Provider;
  schema: string;
  table?: string;
  /** Clé étrangère tracée sur un diagramme : ajoutée au brouillon, onglet des clés ouvert. */
  foreignKey?: NewForeignKey;
  initialTab?: Tab;
  /** Modifications exécutées (nom de la table, renommée ou créée). */
  onSaved: (name: string) => void;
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
  // Index, clés étrangères et CHECK : lus chacun à part, affichés dès qu'ils arrivent.
  const withTriggers = !!table && hasTriggers(provider);
  const [partsLoading, setPartsLoading] = useState<ReadonlySet<DesignPart>>(
    () =>
      new Set<DesignPart>(
        table ? [...DESIGN_PARTS, ...(withTriggers ? ['triggers' as const] : [])] : [],
      ),
  );
  // Déclencheurs de la table et changements demandés (activer, désactiver, supprimer).
  const [triggers, setTriggers] = useState<TriggerInfo[]>([]);
  const [triggerChanges, setTriggerChanges] = useState<ReadonlyMap<string, TriggerChange>>(
    () => new Map(),
  );
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState<ScriptFailure | null>(null);

  // Table existante : colonnes et commentaire d'abord (la fenêtre s'affiche), puis index, clés
  // étrangères et CHECK, chacun sur sa connexion de lecture et ajouté dès qu'il arrive : une
  // lecture lente du dictionnaire (Oracle) ne fait plus attendre tout le reste.
  useEffect(() => {
    if (!table) return;
    const sessionId = sessionOf(tabId)?.info?.sessionId;
    if (!sessionId) return;
    let cancelled = false;
    Promise.all([
      backend.columns(sessionId, schema, table),
      backend.objectComment(sessionId, { schema, name: table, kind: 'table' }).catch(() => null),
    ])
      .then(([columns, comment]) => {
        if (cancelled) return;
        const loaded: TableDraft = {
          schema,
          name: table,
          comment: comment ?? '',
          columns: draftColumns(columns),
          indexes: [],
          foreignKeys: [],
          checks: [],
        };
        setBefore(loaded);
        setDraft(
          foreignKey
            ? withAutoNames({
                ...loaded,
                foreignKeys: [{ ...blankForeignKey(schema), ...foreignKey }],
              })
            : loaded,
        );
        if (foreignKey) setTab('foreign-keys');
        setLoading(false);
        const partLoaded = (part: DesignPart) =>
          setPartsLoading((set) => {
            const next = new Set(set);
            next.delete(part);
            return next;
          });
        if (hasTriggers(provider))
          backend
            .tableDesignPart(sessionId, schema, table, 'triggers')
            .then((design) => !cancelled && setTriggers(design.triggers ?? []))
            .catch((error) => !cancelled && notify.error(t('designer.trigger.readFailed'), error))
            .finally(() => !cancelled && partLoaded('triggers'));
        for (const part of DESIGN_PARTS)
          backend
            .tableDesignPart(sessionId, schema, table, part)
            // Une base qui ne sait pas lire une partie n'empêche pas l'édition du reste.
            .catch((): TableDesign => ({ indexes: [], foreignKeys: [], checks: [] }))
            .then((design) => {
              if (cancelled) return;
              const parts = draftDesign(design);
              const field = PART_FIELDS[part];
              // Ajoutés devant ce qui a déjà été saisi, dans l'état d'origine comme dans le
              // brouillon : le script ALTER ne voit aucune différence.
              setBefore((b) => b && { ...b, [field]: parts[field] });
              setDraft((d) =>
                withAutoNames({ ...d, [field]: [...(parts[field] ?? []), ...(d[field] ?? [])] }),
              );
              partLoaded(part);
            });
      })
      .catch((error) => {
        notify.error(t('designer.table.edit', { name: table }), error);
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tabId, provider, schema, table, foreignKey, t]);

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
    // Déclencheurs d'abord : désactivés ou supprimés avant que la table change (et de nom).
    const onTriggers = table
      ? triggerStatements(provider, schema, table, changedTriggers(triggers, triggerChanges))
      : [];
    if (!draft.name.trim() || invalid.size || invalidParts.size)
      return { statements: onTriggers, warnings: [] };
    const result = before
      ? alterTable(provider, before, draft)
      : { statements: createStatements(provider, draft), warnings: [] };
    return { ...result, statements: [...onTriggers, ...result.statements] };
  }, [provider, schema, table, before, draft, invalid, invalidParts, triggers, triggerChanges]);
  const changeTrigger = (name: string, change: TriggerChange | null) =>
    setTriggerChanges((map) => {
      const next = new Map(map);
      if (change) next.set(name, change);
      else next.delete(name);
      return next;
    });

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
    // La feuille reste ouverte, relue sur la table telle qu'elle est maintenant.
    onSaved(draft.name.trim());
  };
  const pending = partsLoading.size > 0;
  const partSpinner = (part: DesignPart) => (partsLoading.has(part) ? <Spinner size={10} /> : null);

  // Commentaires : de la table et des colonnes, selon la base (pas sous SQLite).
  const comments = COMMENTS[provider];
  const footer = (
    <>
      {table && (
        <button
          type="button"
          className="btn ghost"
          title={t('designer.table.ddlHint')}
          onClick={() => void openSource(tabId, { schema, name: table, kind: 'table' })}
        >
          <FileCode2 size={14} /> {t('designer.table.ddl')}
        </button>
      )}
      <button
        type="button"
        className="btn ghost footer-start"
        disabled={!statements.length}
        onClick={() => {
          insertIntoSheet(tabId, `${joinStatements(statements, PROVIDER_DIALECTS[provider])}\n`);
          onClose();
        }}
      >
        <Clipboard size={14} /> {t('designer.toSheet')}
      </button>
      <button type="button" className="btn" onClick={onClose}>
        {t('common.close')}
      </button>
      <button
        type="button"
        className="btn primary"
        disabled={!statements.length || running || pending}
        title={pending ? t('designer.table.partsLoading') : undefined}
        onClick={() => void execute()}
      >
        {running ? <Spinner size={13} /> : <Play size={14} />}
        {running ? t('designer.running') : t('designer.execute')}
      </button>
    </>
  );
  const body = loading ? (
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
      {table && <TableStatsBar tabId={tabId} provider={provider} schema={schema} table={table} />}
      {comments.table && (
        <label className="field designer-comment">
          <span className="field-label">{t('designer.comment')}</span>
          <input
            className="input"
            value={draft.comment ?? ''}
            placeholder={t('designer.table.commentPlaceholder')}
            onChange={(e) => {
              const comment = e.target.value;
              change((d) => ({ ...d, comment }));
            }}
          />
        </label>
      )}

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
                {partSpinner('indexes')}
              </>
            ),
          },
          {
            value: 'foreign-keys',
            label: (
              <>
                {t('designer.table.tabs.foreignKeys')} {count(draft.foreignKeys?.length ?? 0)}
                {partSpinner('foreign-keys')}
              </>
            ),
          },
          {
            value: 'checks',
            label: (
              <>
                {t('designer.table.tabs.checks')} {count(draft.checks?.length ?? 0)}
                {partSpinner('checks')}
              </>
            ),
          },
          ...(withTriggers
            ? [
                {
                  value: 'triggers' as const,
                  label: (
                    <>
                      {t('designer.table.tabs.triggers')} {count(triggers.length)}
                      {partSpinner('triggers')}
                    </>
                  ),
                },
              ]
            : []),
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
        {tab === 'triggers' && table && (
          <TriggerList
            tabId={tabId}
            provider={provider}
            schema={schema}
            table={table}
            triggers={triggers}
            changes={triggerChanges}
            onChange={changeTrigger}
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
            <div
              className={`designer-columns${comments.column ? ' with-comments' : ''}`}
              role="table"
            >
              <div className="designer-row designer-row-head" role="row">
                <span>{t('designer.table.column')}</span>
                <span>{t('designer.table.type')}</span>
                <span className="center">{t('designer.table.nullable')}</span>
                <span className="center">{t('designer.table.key')}</span>
                <span className="center" title={t('designer.table.autoIncrementHint')}>
                  {t('designer.table.auto')}
                </span>
                <span>{t('designer.table.default')}</span>
                {comments.column && <span>{t('designer.comment')}</span>}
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
                    <Combobox
                      className="mono"
                      value={c.type}
                      suggestions={TYPE_SUGGESTIONS[provider]}
                      aria-label={t('designer.table.type')}
                      onChange={(type) => update(c.key, { type })}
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
                    <div className="designer-default">
                      <input
                        className="input mono"
                        value={c.defaultValue}
                        onChange={(e) => update(c.key, { defaultValue: e.target.value })}
                      />
                      {/* MySQL / MariaDB : ON UPDATE CURRENT_TIMESTAMP d'une colonne date. */}
                      {(c.onUpdate || onUpdateFor(provider, c.type)) && (
                        <button
                          type="button"
                          className={`icon-btn small key-toggle auto-toggle${c.onUpdate ? ' on' : ''}`}
                          aria-pressed={!!c.onUpdate}
                          title={
                            c.onUpdate
                              ? t('designer.table.onUpdateSet', { value: c.onUpdate })
                              : t('designer.table.onUpdate', {
                                  value: onUpdateFor(provider, c.type),
                                })
                          }
                          onClick={() =>
                            update(c.key, {
                              onUpdate: c.onUpdate ? '' : onUpdateFor(provider, c.type),
                            })
                          }
                        >
                          <History size={14} />
                        </button>
                      )}
                    </div>
                    {comments.column && (
                      <input
                        className="input"
                        value={c.comment ?? ''}
                        title={c.comment || undefined}
                        aria-label={t('designer.table.columnComment', {
                          name: c.name || '…',
                        })}
                        onChange={(e) => update(c.key, { comment: e.target.value })}
                      />
                    )}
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
          {invalid.size > 0 ? t('designer.table.invalid') : t('designer.table.invalidConstraints')}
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
  );
  const title = table ? t('designer.table.edit', { name: table }) : t('designer.table.new');
  // Toujours dans une feuille de l'onglet, comme une feuille de calcul : plus de fenêtre
  // modale qui bloque le reste de l'application.
  return (
    <div className={`designer designer-sheet${comments.column ? ' wide' : ''}`}>
      <div className="designer-sheet-title">
        <Table2 size={16} /> {title}
      </div>
      <div className="designer-sheet-body">{body}</div>
      <div className="designer-sheet-footer">{footer}</div>
    </div>
  );
}
