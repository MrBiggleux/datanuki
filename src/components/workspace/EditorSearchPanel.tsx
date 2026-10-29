import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  SearchQuery,
  setSearchQuery,
} from '@codemirror/search';
import { EditorView } from '@codemirror/view';
import { CaseSensitive, ChevronRight, Regex, Replace, ReplaceAll, WholeWord } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { notify } from '../../store/toasts';
import { SearchBar } from '../SearchBar';

/** Au-delà, le compteur affiche « 9999+ » plutôt que de tout parcourir. */
const MAX_COUNT = 9999;

/** Nombre de correspondances et rang de celle qui est sélectionnée (0 si aucune). */
function countMatches(view: EditorView, query: SearchQuery) {
  if (!query.search || !query.valid) return { total: 0, current: 0 };
  const { main } = view.state.selection;
  const cursor = query.getCursor(view.state);
  let total = 0;
  let current = 0;
  for (let r = cursor.next(); !r.done; r = cursor.next()) {
    total++;
    if (r.value.from === main.from && r.value.to === main.to) current = total;
    if (total > MAX_COUNT) break;
  }
  return { total, current };
}

/** Sélectionne la première correspondance à partir de `from` (en bouclant) : recherche à la frappe. */
function selectFrom(view: EditorView, query: SearchQuery, from: number) {
  if (!query.search || !query.valid) return;
  const first = (start: number) => {
    const r = query.getCursor(view.state, start).next();
    return r.done ? null : r.value;
  };
  const match = first(from) ?? first(0);
  if (match)
    view.dispatch({
      selection: { anchor: match.from, head: match.to },
      effects: EditorView.scrollIntoView(match.from, { y: 'center' }),
    });
}

/** Panneau de recherche (et de remplacement) d'un éditeur, dessiné par React. */
export function EditorSearch({
  view,
  readOnly,
  replaceRequest,
}: {
  view: EditorView;
  readOnly: boolean;
  /** Augmente à chaque demande du remplacement (raccourci) : la ligne s'affiche. */
  replaceRequest: number;
}) {
  const t = useT();
  const query = getSearchQuery(view.state);
  const [replacing, setReplacing] = useState(replaceRequest > 0);
  // Astuce React : un nouvel état dérivé d'une prop se règle pendant le rendu (pas d'effet).
  const [lastRequest, setLastRequest] = useState(replaceRequest);
  if (replaceRequest !== lastRequest) {
    setLastRequest(replaceRequest);
    setReplacing(true);
  }
  const { total, current } = countMatches(view, query);

  const update = (patch: Partial<ConstructorParameters<typeof SearchQuery>[0]>, jump = true) => {
    const next = new SearchQuery({
      search: query.search,
      caseSensitive: query.caseSensitive,
      regexp: query.regexp,
      wholeWord: query.wholeWord,
      replace: query.replace,
      ...patch,
    });
    view.dispatch({ effects: setSearchQuery.of(next) });
    if (jump) selectFrom(view, next, view.state.selection.main.from);
  };
  const close = () => {
    closeSearchPanel(view);
    view.focus();
  };

  return (
    <SearchBar
      query={query.search}
      onQuery={(search) => update({ search })}
      current={current}
      total={total}
      invalid={query.search && !query.valid ? t('search.invalidRegexp') : undefined}
      focusKey={replaceRequest}
      // CodeMirror redonne le focus à ce champ quand on rouvre le panneau.
      inputProps={{ 'main-field': 'true' }}
      onNext={() => findNext(view)}
      onPrevious={() => findPrevious(view)}
      onClose={close}
      // mod+H (⌘⌥F sur macOS) depuis la barre : la ligne de remplacement s'affiche.
      onKey={(e) => {
        const key = e.key.toLowerCase();
        if (!readOnly && hasModifier(e) && (key === 'h' || (e.altKey && key === 'f'))) {
          e.preventDefault();
          setReplacing(true);
        }
      }}
      toggles={[
        {
          id: 'case',
          label: <CaseSensitive size={15} />,
          title: t('search.caseSensitive'),
          on: query.caseSensitive,
          onToggle: () => update({ caseSensitive: !query.caseSensitive }),
        },
        {
          id: 'word',
          label: <WholeWord size={15} />,
          title: t('search.wholeWord'),
          on: query.wholeWord,
          onToggle: () => update({ wholeWord: !query.wholeWord }),
        },
        {
          id: 'regexp',
          label: <Regex size={15} />,
          title: t('search.regexp'),
          on: query.regexp,
          onToggle: () => update({ regexp: !query.regexp }),
        },
        ...(readOnly
          ? []
          : [
              {
                id: 'replace',
                label: (
                  <ChevronRight
                    size={15}
                    className={`search-bar-expand${replacing ? ' open' : ''}`}
                  />
                ),
                title: t('search.showReplace'),
                on: replacing,
                onToggle: () => setReplacing((r) => !r),
              },
            ]),
      ]}
    >
      {replacing && !readOnly && (
        <div className="search-bar-row">
          <label className="search-bar-field">
            <Replace size={13} />
            <input
              value={query.replace}
              placeholder={t('search.replacePlaceholder')}
              aria-label={t('search.replacePlaceholder')}
              spellCheck={false}
              onChange={(e) => update({ replace: e.target.value }, false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (hasModifier(e)) replaceAllWithNotice(view, t);
                  else replaceNext(view);
                }
              }}
            />
          </label>
          <button
            type="button"
            className="btn small ghost"
            disabled={!total}
            onClick={() => replaceNext(view)}
          >
            <Replace size={14} /> {t('search.replace')}
          </button>
          <button
            type="button"
            className="btn small ghost"
            disabled={!total}
            onClick={() => replaceAllWithNotice(view, t)}
          >
            <ReplaceAll size={14} /> {t('search.replaceAll')}
          </button>
        </div>
      )}
    </SearchBar>
  );
}

const hasModifier = (e: React.KeyboardEvent) => e.ctrlKey || e.metaKey;

/** Remplace tout et dit combien de remplacements ont été faits. */
function replaceAllWithNotice(view: EditorView, t: ReturnType<typeof useT>) {
  const { total } = countMatches(view, getSearchQuery(view.state));
  if (replaceAll(view) && total) notify.flash(t('search.replaced', { count: total }));
}
