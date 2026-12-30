import { ChevronDown, KeyRound, Link2, Search, TriangleAlert } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAnimations } from '../../hooks/useTheme';
import { useT } from '../../i18n';
import {
  CHOICES_LIMIT,
  loadChoices,
  tableColumns,
  type Choice,
} from '../../lib/paramChoiceActions';
import { keyType, labelColumn, textColumns, type ChoiceSource } from '../../lib/paramChoices';
import type { ParamType } from '../../lib/sql/params';
import type { ColumnInfo } from '../../lib/types';
import { chosenLabel, useParamLabels } from '../../store/paramLabels';
import { tabById } from '../../store/tabs';
import { errorText } from '../../store/toasts';
import { Select } from '../Select';
import { Spinner } from '../ui';
import { useSoftKeyboard, visibleBottom, visibleTop } from '../../store/softKeyboard';

/** Valeur « aucune colonne lisible » de la liste des colonnes. */
const NO_LABEL = '\u0000';
/** Attente après la frappe avant de chercher dans la base. */
const SEARCH_DELAY = 250;

type Loaded =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'done'; choices: Choice[]; more: boolean };

const LOADING: Loaded = { status: 'loading' };

/**
 * Bouton d'un champ de paramètre dont la colonne est une clé : ouvre la liste des valeurs
 * possibles (clé et colonne lisible), lue dans la base à l'ouverture. Choisir une ligne met
 * sa clé dans le paramètre, avec la nature de la clé (nombre ou texte).
 */
export function ParamChoiceButton({
  tabId,
  name,
  source,
  value,
  onPick,
}: {
  tabId: string;
  name: string;
  source: ChoiceSource;
  value: string;
  onPick: (choice: Choice, type: ParamType) => void;
}) {
  const t = useT();
  // Champ sous lequel la liste s'ouvre (`null` : fermée). Astuce React : un élément gardé
  // dans un état, pas lu dans une ref pendant le rendu (React ne le verrait pas changer).
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const open = anchor !== null;
  const title = t(
    source.via === 'fk' ? 'params.choices.fromForeign' : 'params.choices.fromPrimary',
    {
      table: source.table,
    },
  );
  return (
    <>
      <button
        type="button"
        className={`icon-btn small param-choices-btn${open ? ' active' : ''}`}
        title={title}
        aria-label={`${name} · ${title}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={(e) => {
          const box = e.currentTarget.parentElement ?? e.currentTarget;
          setAnchor((current) => (current ? null : box));
        }}
      >
        {source.via === 'fk' ? <Link2 size={13} /> : <KeyRound size={13} />}
        <ChevronDown size={12} />
      </button>
      {anchor && (
        <ChoiceList
          tabId={tabId}
          source={source}
          value={value}
          anchor={anchor}
          onPick={(choice, type) => {
            onPick(choice, type);
            setAnchor(null);
          }}
          onClose={() => setAnchor(null)}
        />
      )}
    </>
  );
}

function ChoiceList({
  tabId,
  source,
  value,
  anchor,
  onPick,
  onClose,
}: {
  tabId: string;
  source: ChoiceSource;
  value: string;
  anchor: HTMLElement;
  onPick: (choice: Choice, type: ParamType) => void;
  onClose: () => void;
}) {
  const t = useT();
  const animations = useAnimations();
  const connectionId = tabById(tabId)?.connectionId;
  const chosen = useParamLabels((s) => chosenLabel(s, connectionId, source.schema, source.table));
  const [columns, setColumns] = useState<ColumnInfo[] | null>(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  // Dernière lecture terminée et la demande qu'elle sert : une autre demande en cours
  // s'affiche « en cours » sans état à remettre à zéro.
  const [result, setResult] = useState<{ request: string; loaded: Loaded } | null>(null);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);

  // Colonnes de la table : colonne lisible devinée (ou choisie), nature de la clé.
  useEffect(() => {
    let alive = true;
    tableColumns(tabId, source.schema, source.table)
      .then((found) => alive && setColumns(found))
      .catch(() => alive && setColumns([]));
    return () => {
      alive = false;
    };
  }, [tabId, source.schema, source.table]);
  const label = useMemo(() => {
    if (!columns) return undefined;
    if (chosen === NO_LABEL) return null;
    if (chosen && columns.some((c) => c.name === chosen)) return chosen;
    return labelColumn(columns, source.key);
  }, [columns, chosen, source.key]);

  // Astuce React : la recherche part un instant après la dernière frappe (un minuteur annulé
  // à chaque touche par le nettoyage de l'effet), pas une requête par lettre.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search), SEARCH_DELAY);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    if (label === undefined) return;
    let alive = true;
    const request = `${label}\n${query}`;
    loadChoices(tabId, source, label, query)
      .then((found) => {
        if (!alive) return;
        setResult({ request, loaded: { status: 'done', ...found } });
        const current = found.choices.findIndex((c) => c.key === value);
        setActive(current >= 0 ? current : 0);
      })
      .catch(
        (error: unknown) => alive && setResult({ request, loaded: { status: 'error', error } }),
      );
    return () => {
      alive = false;
    };
    // `value` : seulement pour marquer la ligne choisie à l'ouverture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId, source, label, query]);

  const loaded: Loaded =
    result && label !== undefined && result.request === `${label}\n${query}`
      ? result.loaded
      : LOADING;

  // Position : sous le champ, gardée dans la fenêtre (au-dessus si la place manque).
  const [position, setPosition] = useState(() => {
    const box = anchor.getBoundingClientRect();
    return { left: box.left, top: box.bottom + 4, width: Math.max(box.width, 360) };
  });
  // Clavier à l'écran ouvert sous la carte : replacée au-dessus.
  const covered = useSoftKeyboard((x) => x.covered);
  useLayoutEffect(() => {
    const box = anchor.getBoundingClientRect();
    const own = ref.current?.getBoundingClientRect();
    const width = Math.min(Math.max(box.width, 360), window.innerWidth - 16);
    const left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8));
    const height = own?.height ?? 0;
    const below = box.bottom + 4;
    const top =
      below + height > visibleBottom() - 8
        ? Math.max(visibleTop() + 8, box.top - height - 4)
        : below;
    setPosition({ left, top, width });
  }, [anchor, loaded, covered]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      // La liste des colonnes s'ouvre hors de la fenêtre (portail) : pas un clic « ailleurs ».
      if (ref.current?.contains(target) || anchor.contains(target)) return;
      if ((target as Element).closest?.('.select-popover')) return;
      onClose();
    };
    window.addEventListener('mousedown', onDown, true);
    return () => window.removeEventListener('mousedown', onDown, true);
  }, [anchor, onClose]);

  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const choices = loaded.status === 'done' ? loaded.choices : [];
  const type = columns ? keyType(columns, source.key) : 'text';
  const pick = (choice: Choice | undefined) => choice && onPick(choice, type);
  const texts = columns ? textColumns(columns, source.key) : [];

  return createPortal(
    <motion.div
      ref={ref}
      className="param-choices"
      style={position}
      data-own-escape
      initial={animations ? { opacity: 0, y: -4 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.12 }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          setActive((i) => Math.min(i + 1, choices.length - 1));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setActive((i) => Math.max(i - 1, 0));
        } else if (e.key === 'Enter') {
          e.preventDefault();
          pick(choices[active]);
        }
      }}
    >
      <header className="param-choices-head">
        {source.via === 'fk' ? <Link2 size={13} /> : <KeyRound size={13} />}
        <strong className="ellipsis" title={`${source.schema}.${source.table}`}>
          {source.table}
        </strong>
        <span className="faint">
          {t(source.via === 'fk' ? 'params.choices.foreign' : 'params.choices.primary')}
        </span>
        <span className="grow" />
        {texts.length > 0 && (
          <Select<string>
            className="param-choices-label"
            value={label ?? NO_LABEL}
            aria-label={t('params.choices.labelColumn')}
            title={t('params.choices.labelColumn')}
            options={[
              { value: NO_LABEL, label: t('params.choices.noLabel') },
              ...texts.map((c) => ({ value: c.name, label: c.name })),
            ]}
            onChange={(next) =>
              connectionId &&
              useParamLabels.getState().setLabel(connectionId, source.schema, source.table, next)
            }
          />
        )}
      </header>
      <label className="param-choices-search">
        <Search size={13} />
        <input
          className="input"
          value={search}
          autoFocus
          placeholder={t('params.choices.search')}
          onChange={(e) => setSearch(e.target.value)}
        />
        {loaded.status === 'loading' && <Spinner size={12} />}
      </label>
      <div className="param-choices-list" role="listbox" ref={list}>
        <div className="param-choices-row param-choices-columns" aria-hidden>
          <span className="mono">{source.key}</span>
          {label && <span>{label}</span>}
        </div>
        {loaded.status === 'error' ? (
          <div className="param-choices-state error">
            <TriangleAlert size={13} /> {errorText(loaded.error)}
          </div>
        ) : loaded.status === 'done' && choices.length === 0 ? (
          <div className="param-choices-state faint">{t('params.choices.none')}</div>
        ) : (
          choices.map((choice, i) => (
            <div
              key={`${choice.key}\n${i}`}
              role="option"
              data-index={i}
              aria-selected={choice.key === value}
              className={`param-choices-row${i === active ? ' active' : ''}${choice.key === value ? ' current' : ''}`}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(choice)}
            >
              <span className="mono ellipsis">{choice.key}</span>
              {label && (
                <span className={`ellipsis${choice.label === null ? ' faint' : ''}`}>
                  {choice.label ?? 'NULL'}
                </span>
              )}
            </div>
          ))
        )}
      </div>
      {loaded.status === 'done' && loaded.more && (
        <footer className="param-choices-foot faint">
          {t('params.choices.more', { count: CHOICES_LIMIT })}
        </footer>
      )}
    </motion.div>,
    document.body,
  );
}
