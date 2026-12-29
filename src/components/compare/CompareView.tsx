import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  Check,
  CircleStop,
  Database,
  FolderGit2,
  FolderOpen,
  GitCompareArrows,
  SlidersHorizontal,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import {
  cancelCompare,
  changeSettings,
  chooseFolder,
  chooseSide,
  closeCompare,
  connectSide,
  runCompare,
  sideChosen,
  swapSides,
} from '../../lib/compareActions';
import { folderName } from '../../lib/schemaFiles';
import { connectionFilter, shownSchemas } from '../../lib/schemaFilter';
import type { SnapshotStep } from '../../lib/types';
import { useAnimations } from '../../hooks/useTheme';
import { EMPTY_COMPARE, useCompare, type SideState } from '../../store/compare';
import { useConnections } from '../../store/connections';
import type { CompareSettings, CompareSide, TabShape } from '../../store/tabs';
import { connectionItems } from '../connectionItems';
import { Select, type SelectItem } from '../Select';
import { Spinner, Switch } from '../ui';
import { CompareResults } from './CompareResults';
import { useMobile } from '../../store/platform';

const STEPS: SnapshotStep[] = ['tables', 'columns', 'design', 'objects', 'sources'];

/** Valeurs de la liste des connexions : le dossier choisi, en choisir un. */
const FOLDER = '@folder';
const PICK_FOLDER = '@pick-folder';

/**
 * Onglet de comparaison de deux schémas : A (la référence) et B (la base comparée), chacun
 * avec sa connexion et son schéma ; différences de structure, de définitions et, sur
 * demande, de données, puis script qui met B à l'image de A.
 *
 * Astuce React : les onglets restent montés (cachés) ; l'effet de nettoyage, appelé quand
 * l'onglet est fermé, ferme les deux sessions de la comparaison.
 */
export function CompareView({ tab, active }: { tab: TabShape; active: boolean }) {
  const t = useT();
  const setup = tab.compare!;
  const state = useCompare((s) => s.byTab[tab.id]) ?? EMPTY_COMPARE;
  const running = state.phase === 'reading' || state.phase === 'data';

  // Connexions choisies : sessions ouvertes à l'affichage de l'onglet (liste des schémas).
  const [connectionA, connectionB] = [setup.a.connectionId, setup.b.connectionId];
  useEffect(() => {
    if (!active) return;
    if (connectionA) void connectSide(tab.id, 'a');
    if (connectionB) void connectSide(tab.id, 'b');
  }, [active, tab.id, connectionA, connectionB]);
  useEffect(() => {
    return () => void closeCompare(tab.id);
  }, [tab.id]);

  const ready = sideChosen(setup.a) && sideChosen(setup.b);
  return (
    <div className="compare">
      <div className="compare-head">
        <SidePicker tabId={tab.id} side="a" value={setup.a} state={state.a} disabled={running} />
        <motion.button
          type="button"
          className="icon-btn compare-swap"
          title={t('compare.swap')}
          aria-label={t('compare.swap')}
          disabled={running}
          whileTap={{ rotate: 180 }}
          onClick={() => swapSides(tab.id)}
        >
          <ArrowLeftRight size={16} />
        </motion.button>
        <SidePicker tabId={tab.id} side="b" value={setup.b} state={state.b} disabled={running} />
        <div className="compare-actions">
          <SettingsButton tabId={tab.id} settings={setup.settings} disabled={running} />
          {running ? (
            <button type="button" className="btn" onClick={() => void cancelCompare(tab.id)}>
              <CircleStop size={15} /> {t('compare.stop')}
            </button>
          ) : (
            <button
              type="button"
              className="btn primary"
              disabled={!ready}
              title={ready ? undefined : t('compare.chooseBoth')}
              onClick={() => void runCompare(tab.id)}
            >
              <GitCompareArrows size={15} /> {state.diff ? t('compare.rerun') : t('compare.run')}
            </button>
          )}
        </div>
      </div>
      <AnimatePresence initial={false}>
        {state.phase === 'reading' && (
          <motion.div
            className="compare-progress"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
          >
            <SideProgress label="A" side="a" state={state.a} settings={setup.settings} />
            <SideProgress label="B" side="b" state={state.b} settings={setup.settings} />
          </motion.div>
        )}
      </AnimatePresence>
      {state.diff ? <CompareResults tab={tab} state={state} /> : <Intro reading={running} />}
    </div>
  );
}

/** Connexion et schéma d'un côté. */
function SidePicker({
  tabId,
  side,
  value,
  state,
  disabled,
}: {
  tabId: string;
  side: 'a' | 'b';
  value: CompareSide;
  state: SideState;
  disabled: boolean;
}) {
  const t = useT();
  const mobile = useMobile();
  const connections = useConnections((s) => s.list);
  const connection = connections.find((c) => c.id === value.connectionId);
  const snapshot = state.snapshot;
  // Connexions rangées par dossier (titres de groupe), comme sur l'accueil ; en tête, un
  // dossier de schéma exporté en fichiers (`lib/schemaFiles.ts`).
  const connectionOptions = useMemo(
    (): SelectItem<string>[] => [
      ...(value.folder
        ? [
            {
              value: FOLDER,
              label: folderName(value.folder),
              icon: <FolderGit2 size={15} />,
              hint: t('compare.folder.hint'),
            },
          ]
        : []),
      ...(mobile
        ? []
        : [
            {
              value: PICK_FOLDER,
              label: t(value.folder ? 'compare.folder.other' : 'compare.folder.choose'),
              icon: <FolderOpen size={15} />,
            },
          ]),
      '-',
      ...connectionItems(connections, t),
    ],
    [mobile, connections, t, value.folder],
  );
  const schemaOptions = useMemo((): SelectItem<string>[] => {
    if (state.connecting || !state.schemas)
      return value.schema
        ? [
            {
              value: value.schema,
              label: value.schema,
              icon: state.connecting ? <Spinner size={12} /> : <Database size={13} />,
            },
          ]
        : [];
    return shownSchemas(state.schemas, connection && connectionFilter(connection), value.schema)
      .filter((s) => !s.isSystem || s.name === value.schema)
      .map((s) => ({
        value: s.name,
        label: s.name,
        icon: <Database size={13} />,
        hint: s.isDefault ? t('schemaFilter.account') : undefined,
      }));
  }, [state.connecting, state.schemas, connection, value.schema, t]);
  return (
    <div className={`compare-side side-${side}`}>
      <div className="compare-side-label">
        <span className="compare-side-letter">{side.toUpperCase()}</span>
        <span>{t(side === 'a' ? 'compare.sideA' : 'compare.sideB')}</span>
        {snapshot && (
          <span className="faint compare-side-meta">
            {t('compare.objects', { count: snapshot.tables.length + snapshot.objects.length })}
          </span>
        )}
      </div>
      <div className="compare-side-fields">
        <Select
          className="compare-select connection"
          value={value.folder ? FOLDER : (value.connectionId ?? '')}
          options={connectionOptions}
          disabled={disabled}
          placeholder={t('compare.chooseConnection')}
          aria-label={t('compare.connection')}
          onChange={(id) => {
            if (id === PICK_FOLDER) void chooseFolder(tabId, side);
            else if (id !== FOLDER) chooseSide(tabId, side, id || null);
          }}
        />
        {value.folder ? (
          <span className="compare-folder-path faint" title={value.folder}>
            {snapshot ? `${snapshot.schema} · ` : ''}
            {value.folder}
          </span>
        ) : (
          <Select
            className="compare-select schema"
            value={value.schema ?? ''}
            options={schemaOptions}
            disabled={disabled || !state.schemas}
            placeholder="…"
            aria-label={t('compare.schema')}
            onChange={(schema) => chooseSide(tabId, side, value.connectionId, schema)}
          />
        )}
      </div>
      {state.error !== undefined && !state.connecting && (
        <button
          type="button"
          className="compare-side-error"
          onClick={() => void connectSide(tabId, side)}
        >
          {t('compare.connectFailed')}
        </button>
      )}
    </div>
  );
}

/** Réglages : ce qui est lu, comment c'est comparé, données. */
function SettingsButton({
  tabId,
  settings,
  disabled,
}: {
  tabId: string;
  settings: CompareSettings;
  disabled: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const animations = useAnimations();
  // Clic en dehors ou Échap : le panneau se ferme.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const row = (key: keyof CompareSettings) => (
    <label key={key} className="compare-setting">
      <span>
        <span>{t(`compare.settings.${key}`)}</span>
        <span className="faint">{t(`compare.settings.${key}Hint`)}</span>
      </span>
      <Switch
        on={settings[key]}
        label={t(`compare.settings.${key}`)}
        onChange={(on) => changeSettings(tabId, { [key]: on })}
      />
    </label>
  );
  return (
    <div className="compare-settings-anchor" ref={ref}>
      <button
        type="button"
        className={`icon-btn${open ? ' active' : ''}`}
        title={t('compare.settings.title')}
        aria-label={t('compare.settings.title')}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
      >
        <SlidersHorizontal size={16} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            className="compare-settings"
            initial={animations ? { opacity: 0, y: -6, scale: 0.98 } : false}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={animations ? { opacity: 0, y: -6, scale: 0.98 } : undefined}
            transition={{ duration: 0.14 }}
          >
            <div className="compare-settings-title">{t('compare.settings.read')}</div>
            {row('design')}
            {row('programmable')}
            {row('data')}
            <div className="compare-settings-title">{t('compare.settings.compare')}</div>
            {row('comments')}
            {row('ignoreWhitespace')}
            {row('ignoreCase')}
            {row('columnOrder')}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Étapes de la lecture d'un côté, cochées au fur et à mesure. */
function SideProgress({
  label,
  side,
  state,
  settings,
}: {
  label: string;
  side: 'a' | 'b';
  state: SideState;
  settings: CompareSettings;
}) {
  const t = useT();
  const steps = STEPS.filter((s) =>
    s === 'design'
      ? settings.design
      : s === 'objects' || s === 'sources'
        ? settings.programmable
        : true,
  );
  const current = state.step ? steps.indexOf(state.step) : state.snapshot ? steps.length : -1;
  return (
    <div className={`compare-steps side-${side}`}>
      <span className="compare-side-letter">{label}</span>
      {state.connecting && <span className="faint">{t('compare.connecting')}</span>}
      {steps.map((step, i) => (
        <span
          key={step}
          className={`compare-step${i < current ? ' done' : i === current ? ' current' : ''}`}
        >
          {i < current ? <Check size={12} /> : i === current ? <Spinner size={10} /> : <i />}
          {t(`compare.steps.${step}`)}
        </span>
      ))}
    </div>
  );
}

/** Avant la première comparaison : à quoi sert l'onglet. */
function Intro({ reading }: { reading: boolean }) {
  const t = useT();
  return (
    <div className="compare-intro">
      <motion.div
        className="compare-intro-art"
        animate={reading ? { rotate: [0, 180, 360] } : { rotate: 0 }}
        transition={reading ? { repeat: Infinity, duration: 2.4, ease: 'easeInOut' } : {}}
      >
        <GitCompareArrows size={34} />
      </motion.div>
      <div className="compare-intro-title">
        {reading ? t('compare.reading') : t('compare.introTitle')}
      </div>
      {!reading && (
        <ul className="compare-intro-list">
          <li>{t('compare.intro.structure')}</li>
          <li>{t('compare.intro.code')}</li>
          <li>{t('compare.intro.data')}</li>
          <li>{t('compare.intro.files')}</li>
          <li>{t('compare.intro.script')}</li>
        </ul>
      )}
    </div>
  );
}
