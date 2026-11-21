import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CircleX,
  FileCode2,
  FlaskConical,
  Folder,
  ListTree,
  OctagonAlert,
  Package,
  FileDown,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Wand2,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef } from 'react';
import { currentLocale, useT } from '../../i18n';
import { useUi } from '../../store/ui';
import type { Provider } from '../../lib/types';
import {
  allTags,
  failedTests,
  itemLabel,
  withTag,
  type UtItem,
  type UtKind,
  type UtMissing,
  type UtResult,
  type UtStatus,
} from '../../lib/utplsql';
import {
  cancelTests,
  covers,
  exportJunit,
  loadTests,
  openTest,
  runFailed,
  runTests,
} from '../../lib/utplsqlActions';
import { useTabs } from '../../store/tabs';
import { errorText } from '../../store/toasts';
import { EMPTY_UNIT_TESTS, useUnitTests } from '../../store/unitTests';
import { openMenu } from '../Menu';
import { Select } from '../Select';
import { Empty, Spinner } from '../ui';

const STATUS_ICONS: Record<UtStatus, typeof CircleCheck> = {
  success: CircleCheck,
  failure: CircleX,
  error: OctagonAlert,
  disabled: CircleMinus,
};

const KIND_ICONS: Record<UtKind, typeof Folder | null> = {
  logical: Folder,
  suite: Package,
  context: ListTree,
  test: null,
};

const seconds = (value: number) =>
  value.toLocaleString(currentLocale(), { maximumFractionDigits: value < 1 ? 3 : 2 });

/**
 * Panneau « Tests » : suites utPLSQL du schéma courant (packages annotés `--%suite`),
 * exécutées en entier, par suite, par contexte ou une à une ; résultats dans l'arbre et
 * détail du test choisi (expectations en échec, pile d'erreur, sortie DBMS_OUTPUT).
 */
export function UnitTestsPanel({ tabId, provider }: { tabId: string; provider: Provider }) {
  const t = useT();
  const schema = useTabs((s) => s.tabs.find((tab) => tab.id === tabId)?.schema ?? '');
  const state = useUnitTests((s) => s.byTab[tabId]) ?? EMPTY_UNIT_TESTS;
  const loaded = useUnitTests((s) => !!s.byTab[tabId]);
  const oracle = provider === 'oracle';

  // Astuce React : l'effet relit les suites au premier affichage et quand le schéma de
  // l'onglet change (les dépendances listent ce qu'il lit) ; une référence (`useRef`) garde le
  // schéma déjà vu sans provoquer de rendu. Suites déjà lues (« Exécuter ses tests » d'un
  // package d'un autre schéma) : gardées telles quelles.
  const seenSchema = useRef<string | null>(null);
  useEffect(() => {
    if (!oracle) return;
    const changed = seenSchema.current !== null && seenSchema.current !== schema;
    seenSchema.current = schema;
    if (changed || !useUnitTests.getState().byTab[tabId]) void loadTests(tabId);
  }, [oracle, tabId, schema]);

  const tags = useMemo(() => allTags(state.tree), [state.tree]);
  const shown = useMemo(() => withTag(state.tree, state.tag), [state.tree, state.tag]);
  const rows = useMemo(() => visibleRows(shown, state.collapsed), [shown, state.collapsed]);
  const failed = useMemo(
    () => failedTests(state.tree, state.results).length,
    [state.tree, state.results],
  );
  const hasResults = useMemo(() => Object.keys(state.results).length > 0, [state.results]);
  const selected = useMemo(
    () => (state.selected ? findItem(state.tree, state.selected) : undefined),
    [state.tree, state.selected],
  );

  if (!oracle)
    return (
      <Empty icon={<FlaskConical size={26} />} title={t('unitTests.oracleOnly')}>
        <span className="faint">{t('unitTests.oracleOnlyHint')}</span>
      </Empty>
    );
  if (!loaded || (state.status === 'loading' && !state.tree.length))
    return <Empty icon={<Spinner size={20} />} title={t('unitTests.loading')} />;
  if (state.status === 'missing') return <MissingUtplsql tabId={tabId} missing={state.missing} />;

  const running = state.running.length > 0;
  const counter = state.last?.summary?.counter;
  return (
    <div className="tests-panel">
      <div className="tests-bar">
        <button
          type="button"
          className="btn small primary"
          disabled={running || !state.tree.length}
          onClick={() => void runTests(tabId, [])}
          title={t('unitTests.runAll')}
        >
          <Play size={13} /> {t('unitTests.run')}
        </button>
        <AnimatePresence>
          {running && (
            <motion.button
              type="button"
              className="icon-btn cancel-btn"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              onClick={() => void cancelTests(tabId)}
              title={t('unitTests.cancel')}
              aria-label={t('unitTests.cancel')}
            >
              <Square size={13} />
            </motion.button>
          )}
        </AnimatePresence>
        {failed > 0 && (
          <button
            type="button"
            className="btn small"
            disabled={running}
            onClick={() => runFailed(tabId)}
            title={t('unitTests.rerunFailed')}
          >
            <RotateCcw size={13} /> {t('unitTests.rerunFailed')}
          </button>
        )}
        <RefreshButton tabId={tabId} disabled={running} />
        <button
          type="button"
          className="icon-btn"
          disabled={running || !hasResults}
          onClick={() => void exportJunit(tabId)}
          title={t('unitTests.export')}
          aria-label={t('unitTests.export')}
        >
          <FileDown size={14} />
        </button>
        <SetupButton tabId={tabId} disabled={running} />
        {tags.length > 0 && (
          <Select<string>
            className="tests-tag"
            value={state.tag}
            title={t('unitTests.tagHint')}
            aria-label={t('unitTests.tag')}
            options={[
              { value: '', label: t('unitTests.tagAll') },
              '-',
              ...tags.map((tag) => ({ value: tag, label: tag })),
            ]}
            onChange={(tag) => useUnitTests.getState().patch(tabId, { tag })}
          />
        )}
        <div className="tests-summary">
          {running ? (
            <span className="faint">
              <Spinner size={12} /> {t('unitTests.running')}
            </span>
          ) : counter ? (
            <>
              {(['success', 'failure', 'error', 'disabled'] as const)
                .filter((key) => counter[key] > 0 || key === 'success')
                .map((key) => (
                  <span key={key} className={`tests-count ut-${key}`}>
                    {t(`unitTests.counts.${key}`, { count: counter[key] })}
                  </span>
                ))}
              <span className="faint">
                {t('unitTests.seconds', { value: seconds(state.last!.summary!.seconds) })}
              </span>
            </>
          ) : null}
        </div>
        <span className="faint tests-version" title={state.owner}>
          {state.version
            ? t('unitTests.version', { version: state.version, schema: state.owner })
            : state.owner}
        </span>
      </div>
      {state.status === 'error' ? (
        <Empty icon={<OctagonAlert size={24} />} title={t('unitTests.loadFailed')}>
          <span className="faint">{errorText(state.error)}</span>
        </Empty>
      ) : !state.tree.length ? (
        <Empty
          icon={<FlaskConical size={26} />}
          title={t('unitTests.empty', { schema: state.owner })}
        >
          <span className="faint">{t('unitTests.emptyHint')}</span>
          <SetupButton tabId={tabId} label />
        </Empty>
      ) : (
        <div className="tests-body">
          <div className="tests-tree" role="tree">
            {rows.map(({ item, depth }) => (
              <TestRow
                key={item.path}
                tabId={tabId}
                item={item}
                depth={depth}
                result={state.results[item.path]}
                running={state.running.some((p) => covers(p, item.path))}
                selected={state.selected === item.path}
                collapsed={!!state.collapsed[item.path]}
              />
            ))}
          </div>
          <TestDetails item={selected} result={selected && state.results[selected.path]} />
        </div>
      )}
    </div>
  );
}

function RefreshButton({ tabId, disabled }: { tabId: string; disabled?: boolean }) {
  const t = useT();
  return (
    <button
      type="button"
      className="icon-btn"
      disabled={disabled}
      onClick={() => void loadTests(tabId)}
      title={t('unitTests.refresh')}
      aria-label={t('unitTests.refresh')}
    >
      <RefreshCw size={14} />
    </button>
  );
}

/**
 * Assistant « Préparer les tests » : installe utPLSQL et prépare un schéma de tests dédié à
 * l'application (rouvert ensuite pour donner les droits sur ses nouveaux objets).
 */
function SetupButton({
  tabId,
  disabled,
  label,
  primary,
}: {
  tabId: string;
  disabled?: boolean;
  label?: boolean;
  primary?: boolean;
}) {
  const t = useT();
  const open = () => useUi.getState().open({ kind: 'utplsql-setup', tabId });
  return label ? (
    <button
      type="button"
      className={`btn small ${primary ? 'primary' : ''}`}
      disabled={disabled}
      onClick={open}
      title={t('utplsqlSetup.openHint')}
    >
      <Wand2 size={13} /> {t('utplsqlSetup.open')}
    </button>
  ) : (
    <button
      type="button"
      className="icon-btn"
      disabled={disabled}
      onClick={open}
      title={t('utplsqlSetup.openHint')}
      aria-label={t('utplsqlSetup.open')}
    >
      <Wand2 size={14} />
    </button>
  );
}

/** Lignes affichées : l'arbre aplati, sans les enfants des éléments repliés. */
function visibleRows(tree: UtItem[], collapsed: Record<string, true>) {
  const out: { item: UtItem; depth: number }[] = [];
  const walk = (items: UtItem[], depth: number) => {
    for (const item of items) {
      out.push({ item, depth });
      if (!collapsed[item.path]) walk(item.children, depth + 1);
    }
  };
  walk(tree, 0);
  return out;
}

function findItem(tree: UtItem[], path: string): UtItem | undefined {
  for (const item of tree) {
    if (item.path === path) return item;
    const found = findItem(item.children, path);
    if (found) return found;
  }
  return undefined;
}

// Astuce React : `memo` évite de redessiner les lignes dont les props n'ont pas changé (une
// exécution ne change que les résultats de quelques lignes).
const TestRow = memo(function TestRow({
  tabId,
  item,
  depth,
  result,
  running,
  selected,
  collapsed,
}: {
  tabId: string;
  item: UtItem;
  depth: number;
  result: UtResult | undefined;
  running: boolean;
  selected: boolean;
  collapsed: boolean;
}) {
  const t = useT();
  const status: UtStatus | null = result?.status ?? (item.disabled ? 'disabled' : null);
  const StatusIcon = status ? STATUS_ICONS[status] : CircleDashed;
  const KindIcon = KIND_ICONS[item.kind];
  const parent = item.children.length > 0;
  const select = () => useUnitTests.getState().patch(tabId, { selected: item.path });
  return (
    <div
      role="treeitem"
      aria-selected={selected}
      aria-expanded={parent ? !collapsed : undefined}
      className={`tests-row${selected ? ' selected' : ''}${item.disabled ? ' disabled' : ''}`}
      style={{ paddingLeft: 6 + depth * 14 }}
      onClick={select}
      onDoubleClick={() =>
        parent ? useUnitTests.getState().toggle(tabId, item.path) : openTest(tabId, item)
      }
      onContextMenu={(e) => {
        select();
        openMenu(e, [
          {
            label: t('unitTests.run'),
            icon: <Play size={15} />,
            onClick: () => void runTests(tabId, [item]),
          },
          {
            label: t('unitTests.open'),
            icon: <FileCode2 size={15} />,
            disabled: !item.object,
            onClick: () => openTest(tabId, item),
          },
        ]);
      }}
      title={item.path}
    >
      <span
        className="tests-chevron"
        onClick={(e) => {
          e.stopPropagation();
          if (parent) useUnitTests.getState().toggle(tabId, item.path);
        }}
      >
        {parent && (collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />)}
      </span>
      <span
        className={`tests-status ut-${status ?? 'none'}`}
        title={status ? t(`unitTests.statuses.${status}`) : t('unitTests.never')}
      >
        {running ? <Spinner size={13} /> : <StatusIcon size={14} />}
      </span>
      {KindIcon && <KindIcon size={13} className="tests-kind" />}
      <span className="tests-label">{itemLabel(item)}</span>
      {item.tags.map((tag) => (
        <span key={tag} className="tests-tag-chip">
          {tag}
        </span>
      ))}
      {result && !running && (
        <span className="tests-time faint">
          {t('unitTests.seconds', { value: seconds(result.seconds) })}
        </span>
      )}
      <button
        type="button"
        className="icon-btn tests-run"
        disabled={running}
        onClick={(e) => {
          e.stopPropagation();
          void runTests(tabId, [item]);
        }}
        title={t('unitTests.run')}
        aria-label={t('unitTests.run')}
      >
        <Play size={12} />
      </button>
    </div>
  );
});

/** Détail du test choisi : ce qui a échoué, où, et ce que le test a écrit. */
function TestDetails({ item, result }: { item?: UtItem; result?: UtResult }) {
  const t = useT();
  if (!item) return <div className="tests-details faint">{t('unitTests.details.choose')}</div>;
  const status = result?.status ?? (item.disabled ? 'disabled' : null);
  return (
    <div className="tests-details">
      <div className="tests-details-head">
        <span className={`tests-status ut-${status ?? 'none'}`}>
          {status ? (
            (() => {
              const Icon = STATUS_ICONS[status];
              return <Icon size={15} />;
            })()
          ) : (
            <CircleDashed size={15} />
          )}
        </span>
        <strong>{itemLabel(item)}</strong>
        <span className="faint">
          {status ? t(`unitTests.statuses.${status}`) : t('unitTests.never')}
        </span>
      </div>
      <code className="tests-path faint">{item.path}</code>
      {item.disabledReason && (
        <p className="faint">
          {t('unitTests.details.disabledReason', { reason: item.disabledReason })}
        </p>
      )}
      {result && item.kind === 'test' && result.status === 'success' && (
        <p className="ut-success">{t('unitTests.details.passed')}</p>
      )}
      {result?.expectations.length ? (
        <section>
          <h4>{t('unitTests.details.expectations')}</h4>
          {result.expectations.map((e, i) => (
            <div key={i} className="tests-expectation">
              {e.description && <div className="faint">{e.description}</div>}
              <pre className="ut-failure">{e.message}</pre>
              {e.caller && <pre className="faint">{e.caller}</pre>}
            </div>
          ))}
        </section>
      ) : null}
      {result?.errorStack && (
        <section>
          <h4>{t('unitTests.details.errorStack')}</h4>
          <pre className="ut-error">{result.errorStack}</pre>
        </section>
      )}
      {result?.serverOutput && (
        <section>
          <h4>{t('unitTests.details.serverOutput')}</h4>
          <pre>{result.serverOutput}</pre>
        </section>
      )}
      {result?.warnings && (
        <section>
          <h4>{t('unitTests.details.warnings')}</h4>
          <pre className="ut-warning">{result.warnings}</pre>
        </section>
      )}
    </div>
  );
}

/**
 * utPLSQL introuvable : pourquoi, avec le compte et le conteneur vérifiés (pas installé dans
 * cette base, ou installé sans droit pour ce compte) ; le référentiel de tests de SQL
 * Developer, souvent pris pour utPLSQL (tables UT_…), est signalé comme un autre outil.
 */
function MissingUtplsql({ tabId, missing }: { tabId: string; missing?: UtMissing }) {
  const t = useT();
  const noAccess = missing?.reason === 'no-access';
  const values = {
    account: missing?.account ?? '?',
    where: missing?.container ? t('unitTests.inContainer', { container: missing.container }) : '',
  };
  return (
    <Empty
      icon={<FlaskConical size={26} />}
      title={t(noAccess ? 'unitTests.noAccess' : 'unitTests.notInstalled')}
    >
      <p className="faint tests-missing">
        {t(noAccess ? 'unitTests.noAccessHint' : 'unitTests.notInstalledHint', values)}
      </p>
      {missing?.sqlDeveloper && (
        <p className="faint tests-missing">
          {t('unitTests.sqlDeveloper', { schema: missing.sqlDeveloper })}
        </p>
      )}
      <div className="tests-missing-actions">
        <SetupButton tabId={tabId} label primary />
        <RefreshButton tabId={tabId} />
      </div>
    </Empty>
  );
}
