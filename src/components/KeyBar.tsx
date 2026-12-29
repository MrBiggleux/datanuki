import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowRightToLine,
  KeyboardOff,
  Lightbulb,
  Play,
  Redo2,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { useTouch } from '../hooks/useTouch';
import { useT } from '../i18n';
import { editorOf, runSheet } from '../lib/editors';
import { KEY_COMMANDS, SQL_KEYS, typeKey, type KeyCommand } from '../lib/keyBar';
import { useSoftKeyboard } from '../store/softKeyboard';

const COMMAND_ICONS: Record<KeyCommand, LucideIcon> = {
  tab: ArrowRightToLine,
  complete: Lightbulb,
  undo: Undo2,
  redo: Redo2,
  left: ArrowLeft,
  right: ArrowRight,
};
const COMMANDS = Object.keys(COMMAND_ICONS) as KeyCommand[];

/**
 * Touches du SQL au-dessus du clavier à l'écran, tant qu'un éditeur a la saisie.
 * Astuce React : `preventDefault` sur `mousedown` (et non sur `click`) garde la saisie dans
 * l'éditeur ; sans lui, le bouton la prendrait et le clavier se refermerait à chaque touche.
 */
export function KeyBar() {
  const t = useT();
  const touch = useTouch();
  const sheet = useSoftKeyboard((s) => s.sheet);
  const withEditor = (action: (view: NonNullable<ReturnType<typeof editorOf>>) => void) => {
    const view = sheet && editorOf(sheet);
    if (view) action(view);
  };
  return (
    <AnimatePresence>
      {touch && sheet && (
        <motion.div
          className="key-bar"
          role="toolbar"
          aria-label={t('app.keyBar.title')}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0 } }}
          transition={{ duration: 0.12 }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="key-bar-keys">
            {COMMANDS.map((command) => {
              const Icon = COMMAND_ICONS[command];
              const label = t(`app.keyBar.${command}`);
              return (
                <button
                  key={command}
                  type="button"
                  tabIndex={-1}
                  className="key"
                  title={label}
                  aria-label={label}
                  onClick={() => withEditor((view) => KEY_COMMANDS[command](view))}
                >
                  <Icon size={17} />
                </button>
              );
            })}
            {SQL_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                tabIndex={-1}
                className="key mono"
                onClick={() => withEditor((view) => typeKey(view, key))}
              >
                {key}
              </button>
            ))}
          </div>
          <button
            type="button"
            tabIndex={-1}
            className="key"
            title={t('app.keyBar.hide')}
            aria-label={t('app.keyBar.hide')}
            onClick={() => withEditor((view) => view.contentDOM.blur())}
          >
            <KeyboardOff size={17} />
          </button>
          <button
            type="button"
            tabIndex={-1}
            className="key run"
            title={t('workspace.toolbar.run')}
            aria-label={t('workspace.toolbar.run')}
            // Le clavier se referme : les résultats, cachés pendant la frappe, prennent sa place.
            onClick={() =>
              withEditor((view) => {
                view.contentDOM.blur();
                runSheet(sheet!);
              })
            }
          >
            <Play size={17} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
