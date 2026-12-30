import { AnimatePresence, motion } from 'motion/react';
import { localTimeZone } from '../../lib/timeZones';
import {
  Accessibility,
  ArrowLeftRight,
  Check,
  Code,
  Database,
  FolderOpen,
  Info,
  Keyboard,
  Monitor,
  Moon,
  Palette,
  Play,
  Plug,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  Sun,
  ListChecks,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useT, type MessageKey } from '../../i18n';
import { useRenderEnv, type LiteMode } from '../../lib/renderMode';
import { openLogsFolder } from '../../lib/appLog';
import { backend } from '../../lib/backend';
import { invalidPatterns } from '../../lib/constantPatterns';
import { shortcutText } from '../../lib/shortcuts';
import { themeName } from '../../lib/themeName';
import { seasonalPalette, THEMES, type ThemeInfo } from '../../lib/themes';
import { useOccasion } from '../../hooks/useSeason';
import { useHighContrast, useLiteMode, useThemeKind } from '../../hooks/useTheme';
import {
  CODE_FONTS,
  MAX_ROWS_CHOICES,
  useSettings,
  OBJECT_NAMES_MODES,
  type AutoSaveMode,
  type ObjectNamesMode,
  type CodeFont,
  type ContrastMode,
  type Density,
  type ThemeMode,
} from '../../store/settings';
import { Modal, Segmented, Setting, Switch } from '../ui';
import { ProviderBadge } from '../objectIcons';
import { PROVIDERS, type Provider } from '../../lib/types';
import { AiSettings } from './AiSettings';
import { KeyboardSettings } from './KeyboardSettings';
import { TransferSettings } from './TransferSettings';
import { UpdateSettings } from './UpdateSettings';
import { LanguageSelect } from './LanguageSelect';
import { SeasonsSettings } from './SeasonsSettings';
import { TOUCH_MODES, type TouchMode } from '../../lib/touch';
import { useUi, type SettingsSection } from '../../store/ui';
import { connectionItems } from '../connectionItems';
import { Select, type SelectItem } from '../Select';
import { useSnippets } from '../../store/snippets';
import { useConnections } from '../../store/connections';
import { notify } from '../../store/toasts';
import { useMobile } from '../../store/platform';
import { openReleasePage } from '../../lib/updateActions';
import { PRIVACY_URL } from '../../lib/updates';

type Section = SettingsSection;

const SECTIONS: { id: Section; icon: ReactNode }[] = [
  { id: 'appearance', icon: <Palette size={16} /> },
  { id: 'editor', icon: <Code size={16} /> },
  { id: 'results', icon: <Play size={16} /> },
  { id: 'connections', icon: <Plug size={16} /> },
  { id: 'oracle', icon: <Database size={16} /> },
  { id: 'keyboard', icon: <Keyboard size={16} /> },
  { id: 'ai', icon: <Sparkles size={16} /> },
  { id: 'transfer', icon: <ArrowLeftRight size={16} /> },
  { id: 'about', icon: <Info size={16} /> },
];

export function SettingsDialog({
  open,
  section: initial,
  onClose,
}: {
  open: boolean;
  /** Section ouverte d'abord (Réglages › IA depuis une aide IA non configurée). */
  section?: Section;
  onClose: () => void;
}) {
  const t = useT();
  const mobile = useMobile();
  const [section, setSection] = useState<Section>(initial ?? 'appearance');
  // Fenêtre rouverte vers une section donnée (« Ouvrir Réglages › IA »). Astuce React :
  // l'état suit la prop pendant le rendu, à l'ouverture, plutôt que dans un effet.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open && initial) setSection(initial);
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('dialogs.settings.title')}
      icon={<Settings size={18} />}
      width={860}
      className="settings-dialog"
    >
      <div className="settings-layout">
        <nav className="settings-nav">
          {/* Oracle : rien à régler sur une tablette, où il n'est pas accessible. */}
          {SECTIONS.filter((s) => !mobile || s.id !== 'oracle').map((s) => (
            <button
              key={s.id}
              type="button"
              className={`settings-nav-item${section === s.id ? ' active' : ''}`}
              onClick={() => setSection(s.id)}
            >
              {/* Astuce React : `layoutId` fait glisser le même élément d'un bouton à l'autre. */}
              {section === s.id && (
                <motion.span
                  layoutId="settings-nav-pill"
                  layoutDependency={section}
                  className="settings-nav-pill"
                />
              )}
              <span className="settings-nav-icon">{s.icon}</span>
              <span>{t(`dialogs.settings.sections.${s.id}`)}</span>
            </button>
          ))}
        </nav>
        <div className="settings-content">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={section}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14 }}
            >
              {section === 'appearance' && <Appearance />}
              {section === 'editor' && <EditorSettings />}
              {section === 'results' && <ResultsSettings />}
              {section === 'connections' && <ConnectionSettings />}
              {section === 'oracle' && <OracleSettings />}
              {section === 'keyboard' && <KeyboardSettings />}
              {section === 'ai' && <AiSettings />}
              {section === 'transfer' && <TransferSettings />}
              {section === 'about' && <About />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </Modal>
  );
}

/* ── Apparence ───────────────────────────────────────────────────────────── */

/** Accents proposés : couleurs des branches du graphe (variables du thème). */
const ACCENTS = [
  '--lane-1',
  '--lane-0',
  '--lane-3',
  '--lane-2',
  '--lane-6',
  '--lane-5',
  '--lane-4',
];

function Appearance() {
  const t = useT();
  const s = useSettings();
  const kind = useThemeKind();
  const highContrast = useHighContrast();
  const dark = THEMES.filter((theme) => theme.kind === 'dark');
  const light = THEMES.filter((theme) => theme.kind === 'light');

  return (
    <div className="settings-section">
      <Setting title={t('dialogs.settings.language')} desc={t('dialogs.settings.languageDesc')}>
        <LanguageSelect />
      </Setting>
      <h3>{t('dialogs.settings.theme')}</h3>
      <Setting title={t('dialogs.settings.mode')} desc={t('dialogs.settings.modeDesc')}>
        <Segmented<ThemeMode>
          value={s.theme}
          onChange={(theme) => s.set({ theme })}
          options={[
            {
              value: 'system',
              label: (
                <>
                  <Monitor size={13} /> {t('dialogs.settings.modeSystem')}
                </>
              ),
            },
            {
              value: 'dark',
              label: (
                <>
                  <Moon size={13} /> {t('dialogs.settings.modeDark')}
                </>
              ),
            },
            {
              value: 'light',
              label: (
                <>
                  <Sun size={13} /> {t('dialogs.settings.modeLight')}
                </>
              ),
            },
          ]}
        />
      </Setting>
      <div className="theme-family">
        <div className="theme-family-title">
          <Moon size={13} /> {t('dialogs.settings.darkThemes')}
          {kind === 'dark' && <span className="badge accent">{t('dialogs.settings.shown')}</span>}
        </div>
        <div className="theme-grid">
          {dark.map((theme) => (
            <ThemeCard
              key={theme.id}
              theme={theme}
              selected={s.darkTheme === theme.id}
              onSelect={() =>
                s.set({ darkTheme: theme.id, ...(s.theme === 'light' && { theme: 'dark' }) })
              }
            />
          ))}
        </div>
      </div>
      <div className="theme-family">
        <div className="theme-family-title">
          <Sun size={13} /> {t('dialogs.settings.lightThemes')}
          {kind === 'light' && <span className="badge accent">{t('dialogs.settings.shown')}</span>}
        </div>
        <div className="theme-grid">
          {light.map((theme) => (
            <ThemeCard
              key={theme.id}
              theme={theme}
              selected={s.lightTheme === theme.id}
              onSelect={() =>
                s.set({ lightTheme: theme.id, ...(s.theme === 'dark' && { theme: 'light' }) })
              }
            />
          ))}
        </div>
      </div>

      <Setting title={t('dialogs.settings.accent')} desc={t('dialogs.settings.accentDesc')}>
        <div className="accent-swatches">
          <button
            type="button"
            className={`swatch theme-accent${!s.accent ? ' selected' : ''}`}
            title={t('dialogs.settings.accentTheme')}
            onClick={() => s.set({ accent: '' })}
          >
            {!s.accent && <Check size={12} />}
          </button>
          {ACCENTS.map((v) => {
            const value = readVar(v);
            return (
              <button
                key={v}
                type="button"
                className={`swatch${s.accent && s.accent === value ? ' selected' : ''}`}
                style={{ background: `var(${v})` }}
                title={value}
                onClick={() => s.set({ accent: value })}
              >
                {s.accent && s.accent === value && <Check size={12} />}
              </button>
            );
          })}
          <label className="swatch custom" title={t('dialogs.settings.accentCustom')}>
            <input
              type="color"
              value={s.accent || readVar('--accent') || '#888888'}
              onChange={(e) => s.set({ accent: e.target.value })}
            />
            <Plus size={12} />
          </label>
          {s.accent && (
            <button
              type="button"
              className="icon-btn small"
              title={t('dialogs.settings.reset')}
              onClick={() => s.set({ accent: '' })}
            >
              <RotateCcw size={13} />
            </button>
          )}
        </div>
      </Setting>

      <SeasonsSettings />

      <h3>{t('dialogs.settings.display')}</h3>
      <Setting title={t('dialogs.settings.density')} desc={t('dialogs.settings.densityDesc')}>
        <Segmented<Density>
          value={s.density}
          onChange={(density) => s.set({ density })}
          options={[
            { value: 'compact', label: t('dialogs.settings.densityCompact') },
            { value: 'normal', label: t('dialogs.settings.densityNormal') },
            { value: 'comfortable', label: t('dialogs.settings.densityComfortable') },
          ]}
        />
      </Setting>
      <Setting title={t('dialogs.settings.touch')} desc={t('dialogs.settings.touchDesc')}>
        <Segmented<TouchMode>
          value={s.touchMode}
          onChange={(touchMode) => s.set({ touchMode })}
          options={TOUCH_MODES.map((value) => ({
            value,
            label: t(`dialogs.settings.touchModes.${value}`),
          }))}
        />
      </Setting>
      <Setting title={t('dialogs.settings.codeFont')} desc={t('dialogs.settings.codeFontDesc')}>
        <Select<CodeFont>
          className="settings-select"
          value={s.codeFont}
          aria-label={t('dialogs.settings.codeFont')}
          onChange={(codeFont) => s.set({ codeFont })}
          options={[
            { value: 'system', label: t('dialogs.settings.codeFontSystem') },
            { value: 'jetbrains', label: 'JetBrains Mono' },
            { value: 'fira', label: 'Fira Code' },
          ]}
        />
      </Setting>
      <Setting
        title={t('dialogs.settings.codeSize')}
        desc={t('dialogs.settings.codeSizeValue', { size: s.codeSize })}
      >
        <input
          className="range"
          type="range"
          min={10}
          max={16}
          step={0.5}
          value={s.codeSize}
          onChange={(e) => s.set({ codeSize: Number(e.target.value) })}
          style={{ fontFamily: CODE_FONTS[s.codeFont] }}
        />
      </Setting>

      <h3>
        <Accessibility size={14} /> {t('dialogs.settings.accessibility')}
      </h3>
      <Setting
        title={t('dialogs.settings.contrast')}
        desc={t(highContrast ? 'dialogs.settings.contrastOn' : 'dialogs.settings.contrastDesc')}
      >
        <Segmented<ContrastMode>
          value={s.contrast}
          onChange={(contrast) => s.set({ contrast })}
          options={[
            { value: 'system', label: t('dialogs.settings.contrastSystem') },
            { value: 'more', label: t('dialogs.settings.contrastMore') },
            { value: 'normal', label: t('dialogs.settings.contrastNormal') },
          ]}
        />
      </Setting>
      <Setting
        title={t('dialogs.settings.strongFocus')}
        desc={t('dialogs.settings.strongFocusDesc')}
      >
        <Switch
          on={s.strongFocus || highContrast}
          onChange={(strongFocus) => s.set({ strongFocus })}
        />
      </Setting>
      <Setting title={t('dialogs.settings.animations')} desc={t('dialogs.settings.animationsDesc')}>
        <Switch on={s.animations} onChange={(animations) => s.set({ animations })} />
      </Setting>
      <LiteModeSetting />
    </div>
  );
}

/**
 * Affichage allégé (sans flou, grandes ombres ni animations) : automatique, activé ou
 * désactivé ; la description dit ce qui a été détecté (rendu logiciel, session à
 * distance, ou carte graphique) et si l'affichage est allégé en ce moment.
 */
function LiteModeSetting() {
  const t = useT();
  const mode = useSettings((s) => s.liteMode);
  const set = useSettings((s) => s.set);
  const software = useRenderEnv((s) => s.software);
  const remote = useRenderEnv((s) => s.remote);
  const active = useLiteMode();
  const detected: MessageKey = remote
    ? 'dialogs.settings.liteRemote'
    : software
      ? 'dialogs.settings.liteSoftware'
      : 'dialogs.settings.liteGpu';
  const state: MessageKey = active
    ? 'dialogs.settings.liteActive'
    : 'dialogs.settings.liteInactive';
  return (
    <Setting
      title={t('dialogs.settings.liteMode')}
      desc={`${t('dialogs.settings.liteModeDesc')} ${t(detected)} ${t(state)}`}
    >
      <Segmented<LiteMode>
        value={mode}
        onChange={(liteMode) => set({ liteMode })}
        options={[
          { value: 'auto', label: t('dialogs.settings.liteAuto') },
          { value: 'on', label: t('dialogs.settings.liteOn') },
          { value: 'off', label: t('dialogs.settings.liteOff') },
        ]}
      />
    </Setting>
  );
}

/** Valeur calculée d'une variable CSS du thème courant. */
const readVar = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/**
 * Carte de thème avec un aperçu réel : la miniature porte `data-palette`/`data-kind`, donc
 * les variables du thème s'y appliquent comme sur l'application.
 */
function ThemeCard({
  theme,
  selected,
  onSelect,
}: {
  theme: ThemeInfo;
  selected: boolean;
  onSelect: () => void;
}) {
  const occasion = useOccasion();
  return (
    <button
      type="button"
      className={`theme-card${selected ? ' selected' : ''}`}
      onClick={onSelect}
      aria-pressed={selected}
    >
      {/* Un thème « Saisons » montre la variante de l'occasion du jour. */}
      <div
        className="theme-preview"
        data-palette={seasonalPalette(theme.id, occasion)}
        data-kind={theme.kind}
      >
        <div className="tp-tabs">
          <span className="tp-tab active" />
          <span className="tp-tab" />
          <span className="tp-accent" />
        </div>
        <div className="tp-body">
          <div className="tp-side">
            <span />
            <span />
            <span />
          </div>
          <div className="tp-editor">
            <span style={{ width: '58%', background: 'var(--syn-keyword)' }} />
            <span style={{ width: '76%', background: 'var(--syn-string)' }} />
            <span style={{ width: '44%', background: 'var(--syn-number)' }} />
          </div>
          <div className="tp-rows">
            <span style={{ width: '82%' }} />
            <span style={{ width: '64%' }} />
            <span className="tp-sel" style={{ width: '74%' }} />
            <span style={{ width: '56%' }} />
          </div>
        </div>
      </div>
      <div className="theme-card-name">
        {themeName(theme)}
        {selected && (
          <motion.span
            className="theme-check"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 500, damping: 25 }}
          >
            <Check size={11} />
          </motion.span>
        )}
      </div>
    </button>
  );
}

/* ── Éditeur ──────────────────────────────────────────────────────────────── */

function EditorSettings() {
  const t = useT();
  const s = useSettings();
  return (
    <div className="settings-section">
      <h3>{t('dialogs.settings.groups.typing')}</h3>
      <Setting title={t('dialogs.settings.uppercase')} desc={t('dialogs.settings.uppercaseDesc')}>
        <Switch
          on={s.uppercaseKeywords}
          onChange={(uppercaseKeywords) => s.set({ uppercaseKeywords })}
        />
      </Setting>
      <Setting
        title={t('dialogs.settings.valueCompletion')}
        desc={t('dialogs.settings.valueCompletionDesc')}
      >
        <Switch on={s.valueCompletion} onChange={(valueCompletion) => s.set({ valueCompletion })} />
      </Setting>
      <Setting
        title={t('dialogs.settings.lineNumbers')}
        desc={t('dialogs.settings.lineNumbersDesc')}
      >
        <Switch on={s.lineNumbers} onChange={(lineNumbers) => s.set({ lineNumbers })} />
      </Setting>
      <Setting
        title={t('dialogs.settings.objectNames')}
        desc={t('dialogs.settings.objectNamesDesc')}
      >
        <Select<ObjectNamesMode>
          className="settings-select"
          value={s.objectNames}
          aria-label={t('dialogs.settings.objectNames')}
          onChange={(objectNames) => s.set({ objectNames })}
          options={OBJECT_NAMES_MODES.map((value) => ({
            value,
            label: t(`dialogs.settings.objectNamesModes.${value}`),
          }))}
        />
      </Setting>
      <h3>{t('dialogs.settings.groups.statements')}</h3>
      <Setting
        title={t('dialogs.settings.blankLineSplit')}
        desc={t('dialogs.settings.blankLineSplitDesc')}
      >
        <Switch on={s.blankLineSplit} onChange={(blankLineSplit) => s.set({ blankLineSplit })} />
      </Setting>
      <Setting
        title={t('dialogs.settings.highlightStatement')}
        desc={t('dialogs.settings.highlightStatementDesc', { keys: shortcutText('run', t) })}
      >
        <Switch
          on={s.highlightStatement}
          onChange={(highlightStatement) => s.set({ highlightStatement })}
        />
      </Setting>
      {s.highlightStatement && (
        <Setting
          title={t('dialogs.settings.statementGuides')}
          desc={t('dialogs.settings.statementGuidesDesc')}
        >
          <Switch
            on={s.statementGuides}
            onChange={(statementGuides) => s.set({ statementGuides })}
          />
        </Setting>
      )}
      <h3>{t('dialogs.settings.groups.worksheets')}</h3>
      <Setting title={t('dialogs.settings.autoSave')} desc={t('dialogs.settings.autoSaveDesc')}>
        <Select<AutoSaveMode>
          className="settings-select"
          value={s.autoSave}
          aria-label={t('dialogs.settings.autoSave')}
          onChange={(autoSave) => s.set({ autoSave })}
          options={(['off', 'worksheets', 'all'] as const).map((value) => ({
            value,
            label: t(`dialogs.settings.autoSaveModes.${value}`),
          }))}
        />
      </Setting>
      <TeamLibrarySetting />
    </div>
  );
}

/* ── Exécution et résultats ──────────────────────────────────────────────── */

function ResultsSettings() {
  const t = useT();
  const s = useSettings();
  return (
    <div className="settings-section">
      <h3>{t('dialogs.settings.groups.execution')}</h3>
      <Setting
        title={t('dialogs.settings.stopOnError')}
        desc={t('dialogs.settings.stopOnErrorDesc')}
      >
        <Switch on={s.stopOnError} onChange={(stopOnError) => s.set({ stopOnError })} />
      </Setting>
      <Setting
        title={t('safeguards.confirmEverywhere')}
        desc={t('safeguards.confirmEverywhereDesc')}
      >
        <Switch
          on={s.confirmRiskyEverywhere}
          onChange={(confirmRiskyEverywhere) => s.set({ confirmRiskyEverywhere })}
        />
      </Setting>
      <h3>{t('dialogs.settings.groups.results')}</h3>
      <Setting title={t('dialogs.settings.maxRows')} desc={t('dialogs.settings.maxRowsDesc')}>
        <Select
          className="settings-select"
          value={String(s.maxRows)}
          aria-label={t('dialogs.settings.maxRows')}
          onChange={(value) => s.set({ maxRows: Number(value) })}
          options={MAX_ROWS_CHOICES.map((n) => ({ value: String(n), label: n.toLocaleString() }))}
        />
      </Setting>
      <Setting
        title={t('dialogs.settings.localTimes')}
        desc={t('dialogs.settings.localTimesDesc', { zone: localTimeZone() })}
      >
        <Switch on={s.localTimes} onChange={(localTimes) => s.set({ localTimes })} />
      </Setting>
      <Setting title={t('dialogs.settings.mapTiles')} desc={t('dialogs.settings.mapTilesDesc')}>
        <Switch on={s.mapTiles} onChange={(mapTiles) => s.set({ mapTiles })} />
      </Setting>
      <h3>{t('dialogs.settings.groups.export')}</h3>
      <Setting
        title={t('dialogs.settings.csvDelimiter')}
        desc={t('dialogs.settings.csvDelimiterDesc')}
      >
        <Segmented<';' | ',' | '\t'>
          value={s.csvDelimiter}
          onChange={(csvDelimiter) => s.set({ csvDelimiter })}
          options={[
            { value: ';', label: ';' },
            { value: ',', label: ',' },
            { value: '\t', label: 'Tab' },
          ]}
        />
      </Setting>
    </div>
  );
}

/* ── Connexions ──────────────────────────────────────────────────────────── */

function ConnectionSettings() {
  const t = useT();
  const mobile = useMobile();
  const s = useSettings();
  return (
    <div className="settings-section">
      <h3>{t('dialogs.settings.groups.startup')}</h3>
      <Setting title={t('dialogs.settings.startPage')} desc={t('dialogs.settings.startPageDesc')}>
        <Segmented<'home' | 'last'>
          value={s.startPage}
          onChange={(startPage) => s.set({ startPage })}
          options={(['home', 'last'] as const).map((value) => ({
            value,
            label: t(`dialogs.settings.startPages.${value}`),
          }))}
        />
      </Setting>
      <Setting
        title={t('dialogs.settings.reconnectOnStart')}
        desc={t('dialogs.settings.reconnectOnStartDesc')}
      >
        <Switch
          on={s.reconnectOnStart}
          onChange={(reconnectOnStart) => s.set({ reconnectOnStart })}
        />
      </Setting>
      {!mobile && (
        <Setting title={t('collection.title')} desc={s.teamConnections || t('collection.menuHint')}>
          <button
            type="button"
            className="btn small"
            onClick={() => useUi.getState().open({ kind: 'collection' })}
          >
            {t('collection.menu')}
          </button>
        </Setting>
      )}
      <h3>{t('dialogs.settings.groups.transactions')}</h3>
      <Setting title={t('dialogs.settings.autoCommit')} desc={t('dialogs.settings.autoCommitDesc')}>
        <Switch on={s.autoCommit} onChange={(autoCommit) => s.set({ autoCommit })} />
      </Setting>
      <AutoCommitByProvider />
    </div>
  );
}

/* ── Oracle ──────────────────────────────────────────────────────────────── */

function OracleSettings() {
  const t = useT();
  return (
    <div className="settings-section">
      <Setting title={t('prerequisites.title')} desc={t('prerequisites.oracle.folderHelp')}>
        <button
          type="button"
          className="btn"
          onClick={() => useUi.getState().open({ kind: 'prerequisites' })}
        >
          <ListChecks size={14} /> {t('prerequisites.menu')}
        </button>
      </Setting>
      <TnsDirectorySetting />
      <ConstantPatternsSetting />
    </div>
  );
}

/**
 * Motifs des packages de constantes, un par ligne : gardés à la sortie du champ (les lignes
 * vides retirées), les invalides signalés sous le champ.
 */
function ConstantPatternsSetting() {
  const t = useT();
  const patterns = useSettings((s) => s.constantPatterns);
  // Astuce React : un brouillon local pendant la frappe (initialisé une fois depuis les
  // réglages), écrit dans le store à la sortie du champ : les motifs à moitié tapés ne sont
  // pas appliqués à chaque touche.
  const [draft, setDraft] = useState(() => patterns.join('\n'));
  const lines = draft.split('\n').map((l) => l.trim());
  const invalid = invalidPatterns(lines);
  const save = () => useSettings.getState().set({ constantPatterns: lines.filter(Boolean) });
  return (
    <div className="setting setting-block">
      <div>
        <div>{t('dialogs.settings.constantPatterns')}</div>
        <div className="desc">{t('dialogs.settings.constantPatternsDesc')}</div>
      </div>
      <textarea
        className={`input mono constant-patterns${invalid.length ? ' invalid' : ''}`}
        value={draft}
        rows={3}
        spellCheck={false}
        placeholder="*CONSTANTS"
        aria-label={t('dialogs.settings.constantPatterns')}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
      />
      {invalid.map((pattern) => (
        <div key={pattern} className="field-help error">
          {t('dialogs.settings.constantPatternsInvalid', { pattern })}
        </div>
      ))}
    </div>
  );
}

/**
 * Bibliothèque d'équipe : un dossier de snippets partagés (clone d'un dépôt Git), ou une table
 * d'une base commune (connexion enregistrée), au choix.
 */
function TeamLibrarySetting() {
  const t = useT();
  // iPad : pas de dossier à choisir, une table d'une base commune seulement.
  const mobile = useMobile();
  const chosen = useSettings((s) => s.teamLibrarySource);
  const source = mobile ? 'database' : chosen;
  const dir = useSettings((s) => s.teamLibrary);
  const connectionId = useSettings((s) => s.teamLibraryConnection);
  const table = useSettings((s) => s.teamLibraryTable);
  const connections = useConnections((s) => s.list);
  const count = useSnippets((s) => s.team.length);
  const error = useSnippets((s) => s.teamError);
  const missing = useSnippets((s) => s.teamMissing);
  const set = useSettings.getState().set;
  const configured = source === 'database' ? !!connectionId : !!dir.trim();
  // Connexions dans l'ordre et l'arborescence de l'accueil (Salesforce, en lecture seule, exclu).
  const options = useMemo(
    (): SelectItem<string>[] => [
      { value: '', label: t('dialogs.settings.teamLibraryNone') },
      '-',
      ...connectionItems(connections, t, (c) => c.provider !== 'salesforce'),
    ],
    [connections, t],
  );
  const pick = async () => {
    const chosen = await backend.pickDirectory(t('dialogs.settings.teamLibrary'));
    if (chosen) set({ teamLibrary: chosen });
  };
  return (
    <div className="setting setting-block">
      <div>
        <div>{t('dialogs.settings.teamLibrary')}</div>
        <div className="desc">
          {!configured
            ? t(
                source === 'database'
                  ? 'dialogs.settings.teamLibraryDbDesc'
                  : 'dialogs.settings.teamLibraryDesc',
              )
            : error
              ? t('dialogs.settings.teamLibraryError')
              : missing
                ? t('dialogs.settings.teamLibraryMissing')
                : t('dialogs.settings.teamLibraryCount', { count })}
        </div>
      </div>
      {!mobile && (
        <Segmented<'folder' | 'database'>
          value={source}
          options={[
            { value: 'folder', label: t('dialogs.settings.teamLibraryFolder') },
            { value: 'database', label: t('dialogs.settings.teamLibraryDatabase') },
          ]}
          onChange={(value) => set({ teamLibrarySource: value })}
        />
      )}
      {source === 'folder' ? (
        <div className="setting-path">
          <input
            className="input mono"
            value={dir}
            spellCheck={false}
            placeholder={t('dialogs.settings.teamLibraryNone')}
            aria-label={t('dialogs.settings.teamLibrary')}
            onChange={(e) => set({ teamLibrary: e.target.value })}
          />
          <button
            type="button"
            className="icon-btn"
            title={t('dialogs.settings.tnsPick')}
            aria-label={t('dialogs.settings.tnsPick')}
            onClick={() => void pick()}
          >
            <FolderOpen size={14} />
          </button>
        </div>
      ) : (
        <div className="team-library-db">
          <Select<string>
            value={connectionId}
            aria-label={t('dialogs.settings.teamLibraryConnection')}
            options={options}
            onChange={(value) =>
              set({ teamLibraryConnection: value, teamLibrarySource: 'database' })
            }
          />
          <input
            className="input mono"
            value={table}
            spellCheck={false}
            placeholder="DATANUKI_SNIPPETS"
            aria-label={t('dialogs.settings.teamLibraryTable')}
            title={t('dialogs.settings.teamLibraryTable')}
            onChange={(e) => set({ teamLibraryTable: e.target.value })}
          />
          {missing && (
            <button
              type="button"
              className="btn small"
              onClick={() =>
                void useSnippets
                  .getState()
                  .createTeamTable()
                  .catch((e: unknown) => notify.error(t('snippets.team.createTable'), e))
              }
            >
              {t('snippets.team.createTable')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Dossier du tnsnames.ora (Oracle) : choisi, ou emplacements habituels si vide. */
function TnsDirectorySetting() {
  const t = useT();
  const dir = useSettings((s) => s.tnsDirectory);
  const [found, setFound] = useState<string | null | undefined>(undefined);
  // Fichier réellement lu (dossier choisi ou emplacement habituel), relu à chaque changement.
  useEffect(() => {
    let cancelled = false;
    void backend
      .setTnsDirectory(dir.trim() || null)
      .then(() => backend.tnsFile())
      .then((file) => !cancelled && setFound(file ? file.path : null))
      .catch(() => !cancelled && setFound(null));
    return () => {
      cancelled = true;
    };
  }, [dir]);
  const pick = async () => {
    const chosen = await backend.pickDirectory(t('dialogs.settings.tnsDirectory'));
    if (chosen) useSettings.getState().set({ tnsDirectory: chosen });
  };
  return (
    <Setting
      title={t('dialogs.settings.tnsDirectory')}
      desc={
        found
          ? t('dialogs.settings.tnsFound', { path: found })
          : found === null
            ? t('dialogs.settings.tnsNone')
            : t('dialogs.settings.tnsDirectoryDesc')
      }
    >
      <div className="setting-path">
        <input
          className="input mono"
          value={dir}
          spellCheck={false}
          placeholder={t('dialogs.settings.tnsAuto')}
          aria-label={t('dialogs.settings.tnsDirectory')}
          onChange={(e) => useSettings.getState().set({ tnsDirectory: e.target.value })}
        />
        <button
          type="button"
          className="icon-btn"
          title={t('dialogs.settings.tnsPick')}
          aria-label={t('dialogs.settings.tnsPick')}
          onClick={() => void pick()}
        >
          <FolderOpen size={14} />
        </button>
      </div>
    </Setting>
  );
}

/* ── À propos ────────────────────────────────────────────────────────────── */

function About() {
  const t = useT();
  const mobile = useMobile();
  return (
    <div className="settings-section about">
      <img src="/datanuki.svg" alt="" className="about-logo" draggable={false} />
      <h3>Datanuki</h3>
      <p className="muted">{t('dialogs.settings.about')}</p>
      <p className="faint">{t('dialogs.settings.version', { version: __APP_VERSION__ })}</p>
      <p className="faint">
        {t('dialogs.settings.engine', {
          engine:
            backend.kind === 'tauri'
              ? t('dialogs.settings.engineTauri')
              : t('dialogs.settings.engineDemo'),
        })}
      </p>
      <UpdateSettings />
      <button type="button" className="link-btn" onClick={() => openReleasePage(PRIVACY_URL)}>
        {t('dialogs.settings.privacy')}
      </button>
      <button
        type="button"
        className="link-btn"
        onClick={() => useUi.getState().open({ kind: 'licenses' })}
      >
        {t('licenses.title')}
      </button>
      {/* Dossier propre à l'application sur une tablette : aucune autre ne l'ouvre. */}
      {!mobile && (
        <Setting title={t('notifications.logsTitle')} desc={t('notifications.logsDesc')}>
          <button
            type="button"
            className="btn"
            disabled={backend.kind === 'demo'}
            title={backend.kind === 'demo' ? t('notifications.logsDemo') : undefined}
            onClick={() => void openLogsFolder()}
          >
            <FolderOpen size={14} /> {t('notifications.openLogs')}
          </button>
        </Setting>
      )}
    </div>
  );
}

type CommitChoice = 'default' | 'auto' | 'manual';

/**
 * Validation par type de base : comme le réglage général, automatique ou manuelle (par
 * exemple automatique pour SQLite, manuelle pour Oracle). Salesforce, en lecture seule, n'en a
 * pas.
 */
function AutoCommitByProvider() {
  const t = useT();
  const general = useSettings((s) => s.autoCommit);
  const byProvider = useSettings((s) => s.autoCommitByProvider);
  const choose = (provider: Provider, choice: CommitChoice) => {
    const next = { ...useSettings.getState().autoCommitByProvider };
    if (choice === 'default') delete next[provider];
    else next[provider] = choice === 'auto';
    useSettings.getState().set({ autoCommitByProvider: next });
  };
  const options = (['default', 'auto', 'manual'] as const).map((value) => ({
    value,
    label:
      value === 'default'
        ? t('dialogs.settings.commitDefault', {
            mode: general ? t('dialogs.settings.commitAuto') : t('dialogs.settings.commitManual'),
          })
        : t(value === 'auto' ? 'dialogs.settings.commitAuto' : 'dialogs.settings.commitManual'),
  }));
  return (
    <div className="setting setting-block">
      <div>
        <div>{t('dialogs.settings.commitByProvider')}</div>
        <div className="desc">{t('dialogs.settings.commitByProviderDesc')}</div>
      </div>
      <div className="commit-providers">
        {PROVIDERS.filter((p) => p !== 'salesforce').map((provider) => {
          const value = byProvider[provider];
          return (
            <div key={provider} className="commit-provider">
              <ProviderBadge provider={provider} size={18} />
              <span className="grow ellipsis">{t(`common.providers.${provider}`)}</span>
              <Select<CommitChoice>
                className="settings-select"
                value={value === undefined ? 'default' : value ? 'auto' : 'manual'}
                aria-label={`${t('dialogs.settings.commitByProvider')} · ${t(`common.providers.${provider}`)}`}
                onChange={(choice) => choose(provider, choice)}
                options={options}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
