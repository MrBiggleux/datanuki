import {
  Activity,
  BellRing,
  BookOpenCheck,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  BookOpen,
  Braces,
  Check,
  Cloud,
  Copy,
  CopyPlus,
  Gauge,
  HeartPulse,
  Stethoscope,
  Terminal,
  GitCompareArrows,
  Keyboard,
  Layers,
  LayoutPanelLeft,
  Lightbulb,
  Network,
  PenLine,
  Pi,
  Plug,
  FlaskConical,
  Radio,
  Rocket,
  ScrollText,
  Server,
  Search,
  Sparkles,
  SquareTerminal,
  Table2,
  Undo2,
  ShieldAlert,
  Variable,
  X,
  type LucideIcon,
  FileSpreadsheet,
  Waypoints,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useT } from '../../i18n';
import {
  fill,
  helpContent,
  HELP_TOPICS,
  searchTopics,
  TOPIC_GROUP,
  type HelpBlock,
  type HelpTopicId,
} from '../../help';
import { comboKeys, comboOf, SHORTCUTS, type ShortcutName } from '../../lib/shortcuts';
import { useHelp } from '../../store/help';
import { useOnboarding } from '../../store/onboarding';
import { useSettings } from '../../store/settings';
import { useShortcutNames } from './helpText';
import { Inline } from './Inline';
import { ReleaseNotes } from './ReleaseNotes';

const ICONS: Record<HelpTopicId, LucideIcon> = {
  start: Rocket,
  connections: Plug,
  editor: PenLine,
  results: Table2,
  dataFiles: FileSpreadsheet,
  copy: CopyPlus,
  subset: Waypoints,
  params: Variable,
  snippets: Braces,
  panels: LayoutPanelLeft,
  transactions: Undo2,
  safeguards: ShieldAlert,
  multiRun: Layers,
  watches: BellRing,
  runbooks: BookOpenCheck,
  shortcuts: Keyboard,
  releases: ScrollText,
  constants: Pi,
  oracle: SquareTerminal,
  plans: Gauge,
  design: Network,
  compare: GitCompareArrows,
  tools: Activity,
  checkup: HeartPulse,
  diagnosis: Stethoscope,
  terminal: Terminal,
  admin: Server,
  notifications: Radio,
  unitTests: FlaskConical,
  salesforce: Cloud,
  ai: Sparkles,
  transfer: ArrowRightLeft,
};

/**
 * Aide (F1) : sommaire avec recherche, une page par sujet (liens entre sujets, extraits à
 * copier, raccourcis du système), notes de version. Reprise de Makeneko.
 */
export function HelpDialog() {
  const { topic, setTopic, close } = useHelp();
  const language = useSettings((s) => s.language);
  const content = helpContent(language);
  const shortcut = useShortcutNames();
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchTopics(content, query), [content, query]);
  const body = useRef<HTMLDivElement>(null);
  const page = content.topics[topic];
  const index = HELP_TOPICS.indexOf(topic);
  const t = useT();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);
  // Nouveau sujet : retour en haut de la page. Astuce React : accolades obligatoires, un
  // effet ne doit renvoyer qu'une fonction de nettoyage (`scrollTo` peut renvoyer une
  // promesse dans les Chromium récents).
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [topic]);

  const go = (id: HelpTopicId) => setTopic(id);
  const text = (value: string) => <Inline text={fill(value, shortcut)} onLink={go} />;

  return (
    <>
      <div className="help-backdrop" onClick={close} />
      <div className="help-dialog" role="dialog" aria-modal aria-label={content.title}>
        <nav className="help-nav">
          <div className="help-search">
            <Search size={14} />
            <input
              autoFocus
              value={query}
              placeholder={content.search}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && results[0] && go(results[0])}
            />
          </div>
          {results.length === 0 && <p className="help-empty">{content.noResults}</p>}
          {(['use', 'advanced'] as const).map((group) => {
            const ids = results.filter((id) => TOPIC_GROUP[id] === group);
            if (!ids.length) return null;
            return (
              <section key={group}>
                <h3>{content.groups[group]}</h3>
                {ids.map((id) => {
                  const Icon = ICONS[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`help-topic${id === topic ? ' active' : ''}`}
                      onClick={() => go(id)}
                      title={content.topics[id].summary}
                    >
                      <Icon size={14} />
                      <span>{content.topics[id].title}</span>
                    </button>
                  );
                })}
              </section>
            );
          })}
        </nav>

        <article className="help-body" ref={body}>
          <header className="help-head">
            <BookOpen size={15} />
            <span>{content.groups[TOPIC_GROUP[topic]]}</span>
            <div className="spacer" />
            <button
              type="button"
              className="icon-btn"
              onClick={close}
              title={t('common.close')}
              aria-label={t('common.close')}
            >
              <X size={16} />
            </button>
          </header>
          {/* Astuce React : clé = sujet, la page est recréée (et son fondu rejoué) à chaque
              changement. */}
          <div className="help-page" key={topic}>
            <h2>{page.title}</h2>
            <p className="lead">{text(page.summary)}</p>
            {page.blocks.map((block, i) => (
              <Block key={i} block={block} text={text} />
            ))}
            <footer className="help-pager">
              {index > 0 && (
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => go(HELP_TOPICS[index - 1])}
                >
                  <ArrowLeft size={14} />
                  {content.topics[HELP_TOPICS[index - 1]].title}
                </button>
              )}
              <div className="spacer" />
              {index < HELP_TOPICS.length - 1 && (
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => go(HELP_TOPICS[index + 1])}
                >
                  {content.topics[HELP_TOPICS[index + 1]].title}
                  <ArrowRight size={14} />
                </button>
              )}
            </footer>
          </div>
        </article>
      </div>
    </>
  );
}

function Block({ block, text }: { block: HelpBlock; text: (value: string) => JSX.Element }) {
  switch (block.type) {
    case 'p':
      return <p>{text(block.text)}</p>;
    case 'h':
      return <h3>{text(block.text)}</h3>;
    case 'list':
      return (
        <ul>
          {block.items.map((item, i) => (
            <li key={i}>{text(item)}</li>
          ))}
        </ul>
      );
    case 'steps':
      return (
        <ol className="help-steps">
          {block.items.map((item, i) => (
            <li key={i}>{text(item)}</li>
          ))}
        </ol>
      );
    case 'tip':
      return (
        <aside className="help-tip">
          <Lightbulb size={15} />
          <div>{text(block.text)}</div>
        </aside>
      );
    case 'code':
      return <CodeBlock code={block.code} title={block.title} />;
    case 'table':
      return (
        <table className="help-table">
          <thead>
            <tr>
              {block.head.map((h) => (
                <th key={h}>{text(h)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j}>{text(cell)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case 'shortcuts':
      return <ShortcutTable text={text} />;
    case 'tour':
      return (
        <p className="help-action">
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              useHelp.getState().close();
              useOnboarding.getState().startTour();
            }}
          >
            <Sparkles size={14} />
            {block.label}
          </button>
        </p>
      );
    case 'releases':
      return <ReleaseNotes />;
  }
}

/** Extrait à copier, avec retour visuel « Copié ». */
function CodeBlock({ code, title }: { code: string; title?: string }) {
  const language = useSettings((s) => s.language);
  const content = helpContent(language);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <figure className="help-code">
      <figcaption>
        <span>{title}</span>
        <button
          type="button"
          className={`help-copy${copied ? ' done' : ''}`}
          onClick={() => void navigator.clipboard?.writeText(code).then(() => setCopied(true))}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? content.copied : content.copy}
        </button>
      </figcaption>
      <pre>
        <code>{code}</code>
      </pre>
    </figure>
  );
}

/** Raccourcis de `lib/shortcuts.ts` (touches du système), puis les gestes de l'aide. */
function ShortcutTable({ text }: { text: (value: string) => JSX.Element }) {
  const language = useSettings((s) => s.language);
  const { shortcuts, shortcutNames } = helpContent(language);
  const t = useT();
  return (
    <table className="help-table">
      <thead>
        <tr>
          <th>{shortcuts.head[0]}</th>
          <th>{shortcuts.head[1]}</th>
        </tr>
      </thead>
      <tbody>
        {(Object.keys(SHORTCUTS) as ShortcutName[]).map((name) => (
          <tr key={name}>
            <td>{shortcutNames[name]}</td>
            <td>
              <span className="keys">
                {comboKeys(comboOf(name), t).map((key, i) => (
                  <kbd key={i} className="kbd">
                    {key}
                  </kbd>
                ))}
              </span>
            </td>
          </tr>
        ))}
        {shortcuts.extra.map(([action, combo]) => (
          <tr key={action}>
            <td>{action}</td>
            <td>{text(combo)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
