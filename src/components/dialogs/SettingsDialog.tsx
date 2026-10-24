import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Code,
  FolderOpen,
  Info,
  Monitor,
  Moon,
  Palette,
  Plus,
  RotateCcw,
  Settings,
  Sun,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { openLogsFolder } from '../../lib/appLog';
import { backend } from '../../lib/backend';
import { shortcutText } from '../../lib/shortcuts';
import { themeName } from '../../lib/themeName';
import { THEMES, type ThemeInfo } from '../../lib/themes';
import { useThemeKind } from '../../hooks/useTheme';
import {
  CODE_FONTS,
  MAX_ROWS_CHOICES,
  useSettings,
  type CodeFont,
  type Density,
  type ThemeMode,
} from '../../store/settings';
import { Modal, Segmented, Setting, Switch } from '../ui';
import { LanguageSelect } from './LanguageSelect';

type Section = 'appearance' | 'editor' | 'about';

const SECTIONS: { id: Section; icon: ReactNode }[] = [
  { id: 'appearance', icon: <Palette size={16} /> },
  { id: 'editor', icon: <Code size={16} /> },
  { id: 'about', icon: <Info size={16} /> },
];

export function SettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const [section, setSection] = useState<Section>('appearance');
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
          {SECTIONS.map((s) => (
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
      <Setting title={t('dialogs.settings.codeFont')} desc={t('dialogs.settings.codeFontDesc')}>
        <select
          className="select settings-select"
          value={s.codeFont}
          onChange={(e) => s.set({ codeFont: e.target.value as CodeFont })}
        >
          <option value="system">{t('dialogs.settings.codeFontSystem')}</option>
          <option value="jetbrains">JetBrains Mono</option>
          <option value="fira">Fira Code</option>
        </select>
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
      <Setting title={t('dialogs.settings.animations')} desc={t('dialogs.settings.animationsDesc')}>
        <Switch on={s.animations} onChange={(animations) => s.set({ animations })} />
      </Setting>
    </div>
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
  return (
    <button
      type="button"
      className={`theme-card${selected ? ' selected' : ''}`}
      onClick={onSelect}
      aria-pressed={selected}
    >
      <div className="theme-preview" data-palette={theme.id} data-kind={theme.kind}>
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

/* ── Éditeur et résultats ────────────────────────────────────────────────── */

function EditorSettings() {
  const t = useT();
  const s = useSettings();
  return (
    <div className="settings-section">
      <Setting title={t('dialogs.settings.maxRows')} desc={t('dialogs.settings.maxRowsDesc')}>
        <select
          className="select settings-select"
          value={s.maxRows}
          onChange={(e) => s.set({ maxRows: Number(e.target.value) })}
        >
          {MAX_ROWS_CHOICES.map((n) => (
            <option key={n} value={n}>
              {n.toLocaleString()}
            </option>
          ))}
        </select>
      </Setting>
      <Setting
        title={t('dialogs.settings.stopOnError')}
        desc={t('dialogs.settings.stopOnErrorDesc')}
      >
        <Switch on={s.stopOnError} onChange={(stopOnError) => s.set({ stopOnError })} />
      </Setting>
      <Setting title={t('dialogs.settings.autoCommit')} desc={t('dialogs.settings.autoCommitDesc')}>
        <Switch on={s.autoCommit} onChange={(autoCommit) => s.set({ autoCommit })} />
      </Setting>
      <Setting title={t('dialogs.settings.uppercase')} desc={t('dialogs.settings.uppercaseDesc')}>
        <Switch
          on={s.uppercaseKeywords}
          onChange={(uppercaseKeywords) => s.set({ uppercaseKeywords })}
        />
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
      <Setting
        title={t('dialogs.settings.lineNumbers')}
        desc={t('dialogs.settings.lineNumbersDesc')}
      >
        <Switch on={s.lineNumbers} onChange={(lineNumbers) => s.set({ lineNumbers })} />
      </Setting>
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

/* ── À propos ────────────────────────────────────────────────────────────── */

function About() {
  const t = useT();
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
    </div>
  );
}
