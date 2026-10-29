import {
  ArrowLeft,
  ArrowRight,
  LayoutPanelLeft,
  PartyPopper,
  PenLine,
  Plug,
  Sparkles,
  Table2,
  Wand2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { fill, helpContent, type TourAction, type TourStep } from '../../help';
import { useHelp } from '../../store/help';
import { useOnboarding } from '../../store/onboarding';
import { useSettings } from '../../store/settings';
import { useUi } from '../../store/ui';
import { Inline } from './Inline';
import { useShortcutNames } from './helpText';

const ICONS: Record<TourStep['icon'], LucideIcon> = {
  welcome: Sparkles,
  connection: Plug,
  editor: PenLine,
  results: Table2,
  panels: LayoutPanelLeft,
  ai: Wand2,
  done: PartyPopper,
};

/**
 * Prise en main rapide : les fonctions principales en quelques étapes, avec des actions
 * directes (nouvelle connexion, import, aide…). Affichée après l'installation, et depuis l'aide
 * (sujet « Prise en main »). ← → pour naviguer, Échap pour fermer.
 */
export function TourDialog() {
  const language = useSettings((s) => s.language);
  const { tour } = helpContent(language);
  const shortcut = useShortcutNames();
  const close = useOnboarding((s) => s.closeTour);
  const [index, setIndex] = useState(0);
  // Sens de la dernière navigation : l'étape glisse depuis la droite ou la gauche.
  const [direction, setDirection] = useState<'forward' | 'back'>('forward');
  const next = useRef<HTMLButtonElement>(null);
  const step = tour.steps[index];
  const last = index === tour.steps.length - 1;
  const Icon = ICONS[step.icon];

  const go = (target: number) => {
    if (target < 0 || target >= tour.steps.length || target === index) return;
    setDirection(target > index ? 'forward' : 'back');
    setIndex(target);
  };

  // Astuce React : sans tableau de dépendances, l'effet est refait à chaque rendu ; l'écouteur
  // voit ainsi toujours l'étape courante.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest('input, textarea, select')) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') go(index + 1);
      else if (e.key === 'ArrowLeft') go(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => {
    next.current?.focus();
  }, [index]);

  const text = (value: string) => (
    <Inline
      text={fill(value, shortcut)}
      onLink={(topic) => {
        close();
        useHelp.getState().show(topic);
      }}
    />
  );

  return (
    <>
      <div className="tour-backdrop" onClick={close} />
      <div className="tour" role="dialog" aria-modal aria-label={tour.title}>
        <header className="tour-head">
          <span className="tour-title">
            <Sparkles size={13} /> {tour.title}
          </span>
          <span className="tour-count">
            {tour.step
              .replace('{current}', String(index + 1))
              .replace('{total}', String(tour.steps.length))}
          </span>
          <button type="button" className="icon-btn" onClick={close} aria-label={tour.skip}>
            <X size={15} />
          </button>
        </header>
        <div className="tour-progress" aria-hidden>
          <span style={{ width: `${((index + 1) / tour.steps.length) * 100}%` }} />
        </div>
        {/* Clé = étape : l'animation d'entrée rejoue à chaque changement. */}
        <div className={`tour-step ${direction}`} key={index}>
          <div className={`tour-art art-${step.icon}`}>
            <Icon size={34} strokeWidth={1.6} />
          </div>
          <h2>{step.title}</h2>
          <p>{text(step.text)}</p>
          {step.points && (
            <ul>
              {step.points.map((point, i) => (
                <li key={i} style={{ animationDelay: `${120 + i * 70}ms` }}>
                  {text(point)}
                </li>
              ))}
            </ul>
          )}
          {step.actions && (
            <div className="tour-actions">
              {step.actions.map((a) => (
                <button
                  key={a.action}
                  type="button"
                  className="btn"
                  onClick={() => runAction(a.action, close)}
                >
                  {a.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <footer className="tour-foot">
          <nav className="tour-dots">
            {tour.steps.map((s, i) => (
              <button
                key={i}
                type="button"
                className={`tour-dot${i === index ? ' active' : ''}${i < index ? ' done' : ''}`}
                aria-label={s.title}
                aria-current={i === index ? 'step' : undefined}
                onClick={() => go(i)}
              />
            ))}
          </nav>
          <div className="spacer" />
          {!last && (
            <button type="button" className="btn ghost" onClick={close}>
              {tour.skip}
            </button>
          )}
          {index > 0 && (
            <button type="button" className="btn" onClick={() => go(index - 1)}>
              <ArrowLeft size={14} /> {tour.previous}
            </button>
          )}
          <button
            ref={next}
            type="button"
            className="btn primary"
            onClick={() => (last ? close() : go(index + 1))}
          >
            {last ? tour.finish : tour.next}
            {!last && <ArrowRight size={14} />}
          </button>
        </footer>
      </div>
    </>
  );
}

/** Action d'une étape : la prise en main se ferme pour laisser la place au résultat. */
function runAction(action: TourAction, close: () => void) {
  close();
  switch (action) {
    case 'newConnection':
      return useUi.getState().open({ kind: 'connection', open: true });
    case 'importConnections':
      return useUi.getState().open({ kind: 'import-connections' });
    case 'help':
      return useHelp.getState().show('start');
    case 'releases':
      return useHelp.getState().show('releases');
  }
}
