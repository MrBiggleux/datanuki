import { ArrowLeftRight, Keyboard, RotateCcw, Search, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { helpContent } from '../../help';
import { useT } from '../../i18n';
import {
  comboFromEvent,
  comboKeys,
  conflicts,
  isMac,
  KEYMAP_PROFILES,
  REBINDABLE,
  resolveCombo,
  setCapturing,
  type Combo,
  type KeymapProfile,
  type ShortcutName,
} from '../../lib/shortcuts';
import { useSettings } from '../../store/settings';
import { useAnimations } from '../../hooks/useTheme';
import { Select } from '../Select';
import { Kbd, Setting } from '../ui';

/** Touches d'une combinaison, séparées comme ailleurs (« Ctrl+Maj+S », « ⇧⌘S »). */
function ComboKeys({ combo }: { combo: Combo }) {
  const t = useT();
  return (
    <span className="keys">
      {comboKeys(combo, t).map((key, i) => (
        <span key={i}>
          {i > 0 && !isMac && '+'}
          <Kbd>{key}</Kbd>
        </span>
      ))}
    </span>
  );
}

/** Capture en cours : commande, touches pressées et commandes qui les ont déjà. */
interface Capture {
  name: ShortcutName;
  combo?: Combo;
  taken?: ShortcutName[];
}

/**
 * Section « Clavier » des réglages : profil de touches (Datanuki, SQL Developer, Toad, SSMS,
 * DBeaver), puis chaque commande avec ses touches, à changer en les pressant. Une touche déjà
 * prise est signalée : échanger les deux commandes, ou renoncer.
 */
export function KeyboardSettings() {
  const t = useT();
  const animations = useAnimations();
  const keymap = useSettings((s) => s.keymap);
  const language = useSettings((s) => s.language);
  const names = helpContent(language).shortcutNames;
  const [filter, setFilter] = useState('');
  const [capture, setCapture] = useState<Capture | null>(null);

  const set = (next: typeof keymap) => useSettings.getState().set({ keymap: next });
  const assign = (name: ShortcutName, combo: Combo, swap: ShortcutName[] = []) => {
    const custom = { ...keymap.custom, [name]: combo };
    // Échange : l'autre commande prend les touches que celle-ci avait.
    const previous = resolveCombo(name, isMac, keymap);
    for (const other of swap) custom[other] = previous;
    set({ ...keymap, custom });
    setCapture(null);
  };
  const reset = (name: ShortcutName) => {
    const custom = { ...keymap.custom };
    delete custom[name];
    set({ ...keymap, custom });
  };

  // Touches pressées pendant la capture : prises ici, jamais par l'application ni la fenêtre.
  const capturing = capture?.name;
  const waiting = !!capture && !capture.combo;
  useEffect(() => {
    if (!capturing || !waiting) return;
    setCapturing(true);
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        setCapture(null);
        return;
      }
      const combo = comboFromEvent(e);
      if (!combo) return;
      const keymapNow = useSettings.getState().keymap;
      const taken = conflicts(combo, keymapNow, isMac, capturing);
      if (taken.length) setCapture({ name: capturing, combo, taken });
      else {
        useSettings.getState().set({
          keymap: { ...keymapNow, custom: { ...keymapNow.custom, [capturing]: combo } },
        });
        setCapture(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      setCapturing(false);
    };
  }, [capturing, waiting]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return REBINDABLE.filter((name) => !q || names[name].toLowerCase().includes(q));
  }, [filter, names]);
  const customized = Object.keys(keymap.custom).length;

  return (
    <div className="keyboard-settings">
      <Setting
        title={t('dialogs.settings.keyboard.profile')}
        desc={t('dialogs.settings.keyboard.profileDesc')}
      >
        <Select<KeymapProfile>
          className="settings-select"
          value={keymap.profile}
          aria-label={t('dialogs.settings.keyboard.profile')}
          onChange={(profile) => set({ ...keymap, profile })}
          options={KEYMAP_PROFILES.map((value) => ({
            value,
            label: t(`dialogs.settings.keyboard.profiles.${value}`),
          }))}
        />
      </Setting>
      <div className="keyboard-toolbar">
        <label className="tree-filter grow">
          <Search size={13} />
          <input
            value={filter}
            placeholder={t('dialogs.settings.keyboard.filter')}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="btn small"
          disabled={!customized}
          onClick={() => set({ ...keymap, custom: {} })}
        >
          <RotateCcw size={13} /> {t('dialogs.settings.keyboard.resetAll')}
        </button>
      </div>
      <ul className="keyboard-list" aria-label={t('dialogs.settings.keyboard.commands')}>
        {shown.map((name) => {
          const combo = resolveCombo(name, isMac, keymap);
          const own = !!keymap.custom[name];
          const active = capture?.name === name;
          return (
            <li key={name} className={`keyboard-row${active ? ' capturing' : ''}`}>
              <span className="keyboard-name ellipsis" title={names[name]}>
                {names[name]}
              </span>
              {own && (
                <span className="keyboard-custom faint">
                  {t('dialogs.settings.keyboard.custom')}
                </span>
              )}
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={active ? 'capture' : 'keys'}
                  className="keyboard-keys"
                  initial={animations ? { opacity: 0, y: 3 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  exit={animations ? { opacity: 0, y: -3 } : undefined}
                  transition={{ duration: 0.12 }}
                >
                  {active && !capture.combo ? (
                    <span className="keyboard-press">
                      <Keyboard size={13} /> {t('dialogs.settings.keyboard.press')}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="keyboard-combo"
                      title={t('dialogs.settings.keyboard.change')}
                      onClick={() => setCapture({ name })}
                    >
                      <ComboKeys combo={active && capture.combo ? capture.combo : combo} />
                    </button>
                  )}
                </motion.span>
              </AnimatePresence>
              {own && !active ? (
                <button
                  type="button"
                  className="icon-btn small"
                  title={t('dialogs.settings.keyboard.reset')}
                  aria-label={t('dialogs.settings.keyboard.reset')}
                  onClick={() => reset(name)}
                >
                  <RotateCcw size={13} />
                </button>
              ) : active ? (
                <button
                  type="button"
                  className="icon-btn small"
                  title={t('common.cancel')}
                  aria-label={t('common.cancel')}
                  onClick={() => setCapture(null)}
                >
                  <X size={13} />
                </button>
              ) : (
                <span className="keyboard-spacer" />
              )}
              {active && capture.combo && capture.taken && (
                <div className="keyboard-conflict">
                  <span>
                    {t('dialogs.settings.keyboard.conflict', {
                      names: capture.taken.map((n) => `« ${names[n]} »`).join(', '),
                    })}
                  </span>
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => assign(name, capture.combo!, capture.taken)}
                  >
                    <ArrowLeftRight size={13} /> {t('dialogs.settings.keyboard.swap')}
                  </button>
                  <button
                    type="button"
                    className="btn small ghost"
                    onClick={() => setCapture(null)}
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
