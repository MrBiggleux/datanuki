import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDown,
  ArrowUp,
  CaseSensitive,
  ClipboardCopy,
  Code,
  Columns3,
  Copy,
  History,
  EyeOff,
  ListFilter,
  Filter,
  ArrowLeftToLine,
  ArrowRightToLine,
  RotateCcw,
  RectangleEllipsis,
  Pencil,
  Plus,
  Rows3,
  Trash2,
  Undo2,
  CopyPlus,
  CircleSlash,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Group,
  ListX,
  Rows2,
  Sigma,
  ChartColumnBig,
  X,
  Check,
  Paintbrush,
  ArrowUpRight,
  Binary,
  FileText,
  Link2,
  Download,
  Table2,
  BoxSelect,
  Waypoints,
} from 'lucide-react';
import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { currentLocale, useT } from '../../i18n';
import {
  findRanges,
  fold,
  gridMatches,
  matchingRows,
  nearestMatch,
  needleOf,
  type GridMatch,
} from '../../lib/gridSearch';
import { hasMod, shortcutText } from '../../lib/shortcuts';
import { isIdColumn } from '../../lib/chart';
import { compileFormats, rulesFor, type CellFormat, type Tone } from '../../lib/gridFormat';
import { useGridFormats } from '../../store/gridFormats';
import { useUi } from '../../store/ui';
import { cellText, columnList, sqlLiteral, toTsv } from '../../lib/format';
import type { CellValue, ColumnMeta, Row } from '../../lib/types';
import {
  editorFor,
  fromInput,
  toggled,
  toInput,
  validInput,
  type CellEditor,
} from '../../lib/cellEditors';
import { groupRows, itemIndexOf, type GridGroup } from '../../lib/gridGroups';
import { horizontalScrollFor } from '../../lib/gridScroll';
import { applyPaste, parseClipboard } from '../../lib/gridPaste';
import {
  distinctValues,
  filterRows,
  isComplete,
  withFilter,
  withValue,
  type GridFilters,
} from '../../lib/gridFilters';
import {
  columnKeys,
  displayOrder,
  isEmptyLayout,
  moveTo,
  withOrder,
  withWidth,
} from '../../lib/gridLayout';
import {
  boundsOf,
  cellCount,
  inBounds,
  rangeColumns,
  rangeValues,
  selectAll,
  selectCell,
  selectColumns,
  selectRows,
  single,
  summarize,
  type Bounds,
  type GridCell,
  type GridRange,
} from '../../lib/gridSelection';
import type { ColumnProfile } from '../../lib/columnProfile';
import { useGridLayouts } from '../../store/gridLayouts';
import {
  gridState,
  saveGridScroll,
  saveGridState,
  type GridEditing,
  type GridSort,
} from '../../store/gridStates';
import { GridHandles } from './GridHandles';
import { ColumnFilterCard, FilterBar } from './ColumnFilter';
import { ColumnProfileCard } from './ColumnProfile';
import { RecordBar } from './RecordBar';
import { enumLabel, enumSummary, type EnumLabels } from '../../lib/enumLabels';
import {
  aggregate,
  aggregatesFor,
  type Aggregate,
  type AggregateValue,
} from '../../lib/gridAggregates';
import {
  literal,
  withDeleted,
  withEdit,
  withInserted,
  type EditTarget,
  type GridChanges,
} from '../../lib/gridEdit';
import { quoteIdent } from '../../lib/sql/ident';
import { useRowHeight, useTouch } from '../../hooks/useTouch';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { useGridSearch } from '../../store/gridSearch';
import { linkValues, type ResultLink } from '../../lib/foreignKeys';
import { viewableText } from '../../lib/longText';
import { blobFamily, byteSize, previewInfo } from '../../lib/blob';
import { bareHexFor, shortBinaryText } from '../../lib/binaryText';
import { BlobIcon } from '../blobIcons';
import { inTimeZone, isZonedType, localTimeZone } from '../../lib/timeZones';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import { connectionById } from '../../store/connections';
import { openMenu } from '../Menu';
import { SearchBar } from '../SearchBar';
import { Keys } from '../ui';
import { Select } from '../Select';

/** Modification des données (résultat d'une table avec sa clé primaire : `lib/gridEdit.ts`). */
// Astuce React : `lazy` charge la visionneuse (CodeMirror, langages JSON et XML) à sa
// première ouverture seulement ; `Suspense` attend ce morceau sans rien afficher.
const TextViewer = lazy(() => import('./TextViewer'));

export interface GridEditProps {
  target: EditTarget;
  /** Colonnes du résultat modifiables (pas calculées, pas binaires). */
  editable: boolean[];
  changes: GridChanges;
  onChange: (changes: GridChanges) => void;
}

const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;

/** Texte saisi converti selon la colonne : nombre, booléen, sinon texte. */
/** Champ du navigateur de chaque éditeur (la case à cocher n'en a pas). */
const INPUT_TYPES: Record<CellEditor, string | undefined> = {
  checkbox: undefined,
  date: 'date',
  datetime: 'datetime-local',
  time: 'time',
  number: undefined,
  text: undefined,
};

function parseInput(text: string, kind: ColumnMeta['kind']): CellValue {
  const trimmed = text.trim();
  if (kind === 'number' && NUMBER.test(trimmed)) {
    const n = Number(trimmed);
    // Décimaux exacts gardés en texte (au-delà de la précision d'un nombre JavaScript).
    return String(n) === trimmed ? n : trimmed;
  }
  if (kind === 'bool' && /^(true|false)$/i.test(trimmed)) return trimmed.toLowerCase() === 'true';
  return text;
}

const NUMBER_WIDTH = 52;
const MIN_WIDTH = 64;
const MAX_WIDTH = 440;

/** Largeur de départ d'une colonne : en-tête et premières valeurs. */
function initialWidths(columns: ColumnMeta[], rows: Row[], charWidth: number) {
  return columns.map((column, i) => {
    // En-tête : nom (police de l'interface, un peu plus large) et type en petit.
    let longest = Math.ceil(column.name.length * 1.1 + column.typeName.length * 0.85) + 3;
    for (const row of rows.slice(0, 120)) {
      const value = row[i];
      const length = value === null ? 4 : String(value).length;
      if (length > longest) longest = length;
    }
    return Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, longest * charWidth + 22)));
  });
}

/** Au-delà, une colonne ajustée à son contenu (double-clic sur son bord) n'est plus lisible. */
const MAX_FIT = 900;
/** Lignes choisies qu'une condition peut encore désigner (extraction de lignes liées). */
const MAX_EXTRACTED = 500;

/** Largeur qui montre la valeur la plus longue des lignes lues. */
function fitWidth(column: ColumnMeta, rows: Row[], col: number, charWidth: number) {
  let longest = Math.ceil(column.name.length * 1.1 + column.typeName.length * 0.85) + 3;
  for (const row of rows) longest = Math.max(longest, String(row[col] ?? 'NULL').length);
  return Math.round(Math.min(MAX_FIT, Math.max(MIN_WIDTH, longest * charWidth + 22)));
}

function compare(a: CellValue, b: CellValue): number {
  if (a === b) return 0;
  // NULL toujours à la fin.
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const na = Number(a);
  const nb = Number(b);
  if (
    typeof a === 'string' &&
    typeof b === 'string' &&
    a.trim() !== '' &&
    !Number.isNaN(na) &&
    !Number.isNaN(nb)
  )
    return na - nb;
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

/**
 * Grille de résultats : lignes virtualisées (seules les lignes visibles sont dessinées),
 * colonnes redimensionnables, tri, sélection d'une cellule au clavier, copie et recherche
 * (mod+F : cellules surlignées, parcourues une à une, lignes trouvées seules si demandé).
 */
export const ResultGrid = memo(function ResultGrid({
  columns,
  rows,
  tableName,
  stateKey,
  edit,
  connectionId = null,
  links,
  enums,
  onOpenLink,
  onViewBytes,
  onDownloadBytes,
  onRowHistory,
  onExtractRows,
  serverSort,
  onServerSort,
  onFilterValue,
  truncated = false,
  onProfileAll,
  layoutKey,
  record = false,
  onRecord,
}: {
  columns: ColumnMeta[];
  rows: Row[];
  /** Nom de table pour « Copier en INSERT ». */
  tableName: string;
  /**
   * Clé du résultat (`feuille:exécution`) : demandes d'ouverture de la recherche
   * (`requestGridSearch`) et état repris au retour (`store/gridStates.ts`). La grille porte la
   * même clé React : un autre résultat est une autre grille.
   */
  stateKey?: string;
  /** Résultat modifiable : changements en attente et de quoi les changer. */
  edit?: GridEditProps;
  /** Connexion du résultat : ses règles de mise en forme conditionnelle. */
  connectionId?: string | null;
  /** Colonnes clés étrangères (`lib/foreignKeys.ts`) : enregistrement lié à la demande. */
  links?: Record<number, ResultLink>;
  /** Libellés des codes de colonnes (`lib/enumLabels.ts`), montrés à côté de la valeur. */
  enums?: Record<number, EnumLabels>;
  /** Ouvre l'enregistrement lié d'une ligne, près de la cellule `anchor`. */
  onOpenLink?: (link: ResultLink, row: Row, anchor: HTMLElement) => void;
  /** Visionneuse d'une valeur binaire (indice de la ligne dans `rows`, colonne). */
  onViewBytes?: (row: number, col: number) => void;
  /** Enregistre directement le contenu d'une valeur binaire (bouton de la cellule). */
  onDownloadBytes?: (row: number, col: number) => void;
  /** Versions successives d'une ligne (indice dans `rows`) : voyage dans le temps. */
  onRowHistory?: (row: number) => void;
  /** Extraction de ces lignes du résultat et de celles qui leur sont liées. */
  onExtractRows?: (rows: number[]) => void;
  /**
   * Tri fait par la base (feuille « Données ») : l'en-tête et son menu le demandent au lieu de
   * trier les lignes déjà lues ; `serverSort` : tri en cours.
   */
  serverSort?: { column: string; dir: 'asc' | 'desc' } | null;
  onServerSort?: (column: string, dir?: 'asc' | 'desc' | null) => void;
  /** « Filtrer sur cette valeur » / « Exclure cette valeur » (feuille « Données »). */
  onFilterValue?: (column: string, value: CellValue, exclude: boolean) => void;
  /** Lignes lues limitées (profil d'une colonne : aperçu). */
  truncated?: boolean;
  /** Profil d'une colonne sur tout le résultat, calculé par la base (`lib/columnProfileActions.ts`). */
  onProfileAll?: (column: ColumnMeta) => Promise<ColumnProfile>;
  /** Requête ou table dont la disposition est retenue (`lib/gridLayout.ts`). */
  layoutKey?: string;
  /** Mode fiche : une seule ligne, ses colonnes les unes sous les autres. */
  record?: boolean;
  onRecord?: (on: boolean) => void;
}) {
  const t = useT();
  const codeSize = useSettings((s) => s.codeSize);
  const localTimes = useSettings((s) => s.localTimes);
  // Colonnes datées avec fuseau, montrées dans celui du poste (`lib/timeZones.ts`).
  const zoned = useMemo(
    () => columns.map((c) => localTimes && isZonedType(c.typeName)),
    [columns, localTimes],
  );
  const rowHeight = useRowHeight();
  const touch = useTouch();
  const scrollRef = useRef<HTMLDivElement>(null);
  // Tri, filtres, sélection… laissés à la dernière visite de ce résultat. Astuce React : l'état
  // d'un composant disparaît avec lui ; ce qui doit lui survivre est gardé dehors, et relu par
  // les valeurs initiales des `useState` (une seule fois, au montage).
  const signature = `${layoutKey ?? ''}\u0002${columns.map((c) => c.name).join('\u0001')}`;
  const [saved] = useState(() => gridState(stateKey, signature));
  const [sort, setSort] = useState<GridSort>(saved?.sort ?? null);
  // Sélection façon tableur (`lib/gridSelection.ts`) : plage entre l'ancrage et la cellule
  // active (`selected`, celle que les flèches déplacent et que la saisie modifie).
  const [selection, setSelection] = useState<GridRange | null>(saved?.selection ?? null);
  const selected = selection?.focus ?? null;
  /** Une cellule seule (ou rien) : la plage se réduit. */
  const setSelected = (cell: GridCell | null) => setSelection(cell ? single(cell) : null);
  // Glisser en cours depuis une cellule ou un numéro de ligne (plage étendue au survol).
  const dragging = useRef<'cells' | 'rows' | null>(null);
  useEffect(() => {
    const stop = () => (dragging.current = null);
    window.addEventListener('mouseup', stop);
    return () => window.removeEventListener('mouseup', stop);
  }, []);
  // Disposition retenue pour cette requête : largeurs et ordre des colonnes. Partout, `col` est
  // l'indice de la colonne dans le résultat ; la sélection et les correspondances comptent en
  // positions affichées (`cols[position]` ↔ `positions[col]`).
  const keys = useMemo(() => columnKeys(columns), [columns]);
  const layout = useGridLayouts((s) => (layoutKey ? s.byKey[layoutKey] : undefined));
  const cols = useMemo(() => displayOrder(keys, layout?.order), [keys, layout?.order]);
  const positions = useMemo(() => {
    const out = new Array<number>(cols.length);
    cols.forEach((col, position) => (out[col] = position));
    return out;
  }, [cols]);
  const startWidths = () =>
    initialWidths(columns, rows, codeSize * 0.62).map((w, i) => layout?.widths?.[keys[i]] ?? w);
  const [widths, setWidths] = useState(startWidths);
  /** Colonne glissée par son en-tête : d'où, et devant quelle position elle ira. */
  const [moving, setMoving] = useState<{ from: number; before: number } | null>(null);
  const moved = useRef(false);
  // Filtres par colonne, sur les lignes lues. Astuce React : `useDeferredValue` laisse la frappe
  // fluide ; la grille se filtre juste après, dans un rendu que React peut interrompre.
  const [columnFilters, setColumnFilters] = useState<GridFilters>(saved?.columnFilters ?? {});
  const appliedFilters = useDeferredValue(columnFilters);
  const [filtering, setFiltering] = useState<{ col: number; anchor: DOMRect } | null>(null);
  const closeFilter = useCallback(() => setFiltering(null), []);
  // Mode fiche : champs dont le nom contient ce texte, champs vides masqués.
  const [fieldQuery, setFieldQuery] = useState(saved?.fieldQuery ?? '');
  const [hideEmpty, setHideEmpty] = useState(saved?.hideEmpty ?? false);
  // Recherche : texte, casse et accents respectés, colonne, lignes trouvées seules.
  const [searching, setSearching] = useState(saved?.searching ?? false);
  const [query, setQuery] = useState(saved?.query ?? '');
  const [exact, setExact] = useState(saved?.exact ?? false);
  const [column, setColumn] = useState<number | null>(saved?.column ?? null);
  const [filter, setFilter] = useState(saved?.filter ?? false);
  // Sections sur une ou plusieurs colonnes (menu de l'en-tête), dans l'ordre des niveaux, et
  // groupes repliés.
  const [groupBy, setGroupBy] = useState<number[]>(saved?.groupBy ?? []);
  // Formules du pied de la grille, par colonne (somme, nombre, min, max…).
  const [formulas, setFormulas] = useState<Record<number, Aggregate>>(saved?.formulas ?? {});
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(
    () => saved?.collapsedGroups ?? new Set(),
  );
  const [focusNonce, setFocusNonce] = useState(0);
  // Profil d'une colonne (menu de l'en-tête), ouvert sous l'en-tête.
  const [profiled, setProfiled] = useState<{ col: number; anchor: DOMRect } | null>(null);
  const closeProfile = useCallback(() => setProfiled(null), []);
  // Texte long ouvert dans la visionneuse (ligne de `viewRows`, colonne).
  const [textView, setTextView] = useState<{ row: number; col: number } | null>(null);
  const request = useGridSearch((s) => (stateKey ? (s.requests[stateKey] ?? 0) : 0));
  const [lastRequest, setLastRequest] = useState(request);
  if (request !== lastRequest) {
    // Bouton « Rechercher » de l'en-tête des résultats : la barre s'ouvre (ou reprend le focus).
    setLastRequest(request);
    setSearching(true);
    setFocusNonce((n) => n + 1);
  }

  // Lignes affichées : valeurs modifiées, puis lignes ajoutées (valeur par défaut : NULL ici).
  const changes = edit?.changes;
  const viewRows = useMemo(() => {
    if (!changes) return rows;
    const edited = rows.map((row, i) => {
      const cells = changes.edits[i];
      return cells ? row.map((v, c) => (c in cells ? cells[c] : v)) : row;
    });
    return [...edited, ...changes.inserted.map((row) => row.map((v) => v ?? null))];
  }, [rows, changes]);
  const deleted = useMemo(() => new Set(changes?.deleted ?? []), [changes]);
  // Mise en forme conditionnelle : règles de la connexion (et de toutes), par nom de colonne.
  const formatRules = useGridFormats((s) => s.rules);
  const formats = useMemo(
    () => compileFormats(rulesFor(formatRules, connectionId), columns, viewRows),
    [formatRules, connectionId, columns, viewRows],
  );
  const [editing, setEditing] = useState<GridEditing | null>(saved?.editing ?? null);
  useEffect(() => {
    if (!stateKey) return;
    saveGridState(stateKey, {
      signature,
      sort,
      selection,
      columnFilters,
      fieldQuery,
      hideEmpty,
      searching,
      query,
      exact,
      column,
      filter,
      groupBy,
      formulas,
      collapsedGroups,
      editing,
    });
  }, [
    stateKey,
    signature,
    sort,
    selection,
    columnFilters,
    fieldQuery,
    hideEmpty,
    searching,
    query,
    exact,
    column,
    filter,
    groupBy,
    formulas,
    collapsedGroups,
    editing,
  ]);
  // Défilement : la position verticale est rendue au virtualiseur (`initialOffset`), celle des
  // colonnes ici. Notée au fil du défilement : au démontage, l'élément a déjà quitté la page et
  // sa position se lit 0.
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!stateKey || !scroller) return;
    if (saved?.scroll) scroller.scrollLeft = saved.scroll.left;
    const note = () =>
      saveGridScroll(stateKey, { top: scroller.scrollTop, left: scroller.scrollLeft });
    scroller.addEventListener('scroll', note, { passive: true });
    return () => scroller.removeEventListener('scroll', note);
  }, [stateKey, saved]);

  // Nouveau résultat (autres colonnes) : largeurs recalculées, tri et sélection remis à zéro.
  const [lastSignature, setLastSignature] = useState(signature);
  if (signature !== lastSignature) {
    // Astuce React : mettre l'état à jour pendant le rendu évite un rendu de plus qu'avec un effet.
    setLastSignature(signature);
    setWidths(startWidths());
    setColumnFilters({});
    setFiltering(null);
    setFieldQuery('');
    setSort(null);
    setSelected(null);
    setColumn(null);
    setGroupBy([]);
    setFormulas({});
    setCollapsedGroups(new Set());
  }

  const sorted = useMemo(() => {
    const indexes = rows.map((_, i) => i);
    // Lignes ajoutées toujours à la fin, dans l'ordre de leur ajout.
    const added = viewRows.slice(rows.length).map((_, i) => rows.length + i);
    if (sort) {
      const sign = sort.dir === 'asc' ? 1 : -1;
      indexes.sort((a, b) => sign * compare(viewRows[a][sort.column], viewRows[b][sort.column]));
    }
    // Filtres sur les valeurs lues, pas sur celles en cours de modification : la ligne qu'on
    // modifie ne disparaît pas. Une ligne ajoutée reste toujours visible.
    return [...filterRows(rows, indexes, columns, appliedFilters), ...added];
  }, [rows, viewRows, sort, columns, appliedFilters]);
  const active = searching ? query : '';
  const options = useMemo(() => ({ exact, column }), [exact, column]);
  // Lignes trouvées seules : l'ordre affiché ne garde que les lignes qui correspondent.
  const filtered = useMemo(
    () => (filter && active ? matchingRows(viewRows, sorted, active, options) : sorted),
    [filter, active, viewRows, sorted, options],
  );
  // Groupé : lignes de chaque groupe rassemblées (groupes repliés retirés) et en-têtes de
  // groupe intercalés dans la liste affichée ; le reste (sélection, recherche, saisie) suit
  // l'ordre des lignes visibles, comme sans groupement.
  const grouped = useMemo(() => {
    const levels = groupBy.filter((c) => c < columns.length);
    return levels.length ? groupRows(viewRows, filtered, levels, collapsedGroups) : null;
  }, [groupBy, viewRows, filtered, columns.length, collapsedGroups]);
  // Formules du pied : sur les lignes affichées (filtre compris, groupes repliés aussi),
  // sans les lignes supprimées en attente.
  const footer = useMemo(() => {
    const counted = filtered.filter((i) => !deleted.has(i));
    const values: Record<number, AggregateValue> = {};
    for (const [col, kind] of Object.entries(formulas))
      values[Number(col)] = aggregate(kind, viewRows, counted, Number(col));
    return values;
  }, [formulas, filtered, deleted, viewRows]);
  const group = (cols: number[]) => {
    setGroupBy(cols);
    setCollapsedGroups(new Set());
    setSelected(null);
  };
  const order = grouped?.order ?? filtered;
  const items = grouped?.items;
  const matches = useMemo(
    () => (active ? placed(gridMatches(viewRows, order, active, options), positions) : []),
    [active, viewRows, order, options, positions],
  );
  const needle = needleOf(active, exact);
  // Plage sélectionnée, bornée à la grille affichée ; plusieurs cellules : surlignées, copiées
  // ensemble, résumées sous la grille.
  const bounds = selection
    ? boundsOf(record ? single(selection.focus) : selection, order.length, columns.length)
    : null;
  const multi = cellCount(bounds) > 1;
  const currentMatch = selected
    ? matches.findIndex((m) => m.visual === selected.row && m.col === selected.col) + 1
    : 0;

  // En-tête et pied (formules) collés en haut et en bas de la zone qui défile : la liste
  // commence sous l'en-tête (`scrollMargin`), et une ligne n'est visible qu'entre les deux
  // (`scrollPadding*`). Sans cela, la ligne choisie au clavier finissait cachée sous le pied.
  const headerHeight = rowHeight + 4;
  const footerHeight = rows.length > 0 ? rowHeight + 2 : 0;
  const virtualizer = useVirtualizer({
    count: items?.length ?? order.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    initialOffset: saved?.scroll?.top ?? 0,
    overscan: 20,
    scrollMargin: headerHeight,
    scrollPaddingStart: headerHeight,
    scrollPaddingEnd: footerHeight,
  });
  useEffect(() => {
    virtualizer.measure();
  }, [rowHeight, virtualizer]);

  const totalWidth = NUMBER_WIDTH + widths.reduce((a, b) => a + b, 0);
  /** Fait voir la ligne `visual` (sa place dans la liste, en-têtes de groupe compris). */
  const scrollToRow = (visual: number, align: 'auto' | 'center') => {
    if (record) return;
    virtualizer.scrollToIndex(items ? Math.max(0, itemIndexOf(items, visual)) : visual, {
      align,
    });
  };
  const toggleGroup = (key: string) =>
    setCollapsedGroups((set) => {
      const next = new Set(set);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const rowAt = (visual: number) => viewRows[order[visual]];

  /* Mode fiche : la ligne sélectionnée (la première sinon) et ses champs affichés. */
  const recordRow = Math.min(selected?.row ?? 0, order.length - 1);
  const recordValues = record && recordRow >= 0 ? rowAt(recordRow) : undefined;
  const wantedField = fold(fieldQuery.trim());
  const fields = recordValues
    ? cols.filter(
        (col) =>
          (!wantedField || fold(columns[col].name).includes(wantedField)) &&
          (!hideEmpty || (recordValues[col] !== null && recordValues[col] !== '')),
      )
    : [];
  // Retour à la grille : la ligne de la fiche est montrée. L'effet lit la sélection du moment.
  const wasRecord = useRef(record);
  useEffect(() => {
    if (wasRecord.current === record) return;
    wasRecord.current = record;
    scrollRef.current?.scrollTo({ top: 0, left: 0 });
    if (!record && selected) {
      scrollToRow(selected.row, 'center');
      scrollToColumn(selected.col);
    }
    scrollRef.current?.focus({ preventScroll: true });
  });

  /* Modification des données */
  const editable = (row: number, col: number) => !!edit && edit.editable[col] && !deleted.has(row);
  const startEdit = (visual: number, col: number, text?: string) => {
    const row = order[visual];
    if (row === undefined || !editable(row, col)) return false;
    const value = viewRows[row][col];
    const editor = editorFor(columns[col], value);
    // Booléen : la case est cochée ou décochée tout de suite, sans champ de saisie.
    if (editor === 'checkbox') {
      setValue(row, col, toggled(value));
      return true;
    }
    const current = value === null ? '' : cellText(value);
    // Date, heure : le calendrier du champ ; une touche tapée ne remplace pas la valeur.
    const typed = editor === 'text' || editor === 'number' ? text : undefined;
    setEditing({ row, col, editor, text: typed ?? toInput(editor, current) });
    return true;
  };
  const setValue = (row: number, col: number, value: CellValue) =>
    edit?.onChange(withEdit(edit.changes, rows, row, col, value));
  /** `leaving` : le champ perd le focus ; une saisie invalide est alors abandonnée. */
  const commitEdit = (leaving = false) => {
    if (!editing) return;
    if (!validInput(editing.editor, editing.text)) {
      if (leaving) cancelEdit();
      return;
    }
    setValue(
      editing.row,
      editing.col,
      editing.editor === 'text'
        ? parseInput(editing.text, columns[editing.col].kind)
        : fromInput(editing.editor, editing.text),
    );
    setEditing(null);
    scrollRef.current?.focus();
  };
  const cancelEdit = () => {
    setEditing(null);
    scrollRef.current?.focus();
  };
  /** Ligne vide ajoutée, ou copies de lignes. */
  const addRows = (copies?: readonly Row[]) => {
    if (!edit) return;
    edit.onChange(withInserted(edit.changes, edit.target, copies));
    // Première nouvelle ligne montrée et sélectionnée (à la fin de l'ordre affiché).
    const visual = order.length;
    setSelected({
      row: visual,
      col: Math.max(
        0,
        cols.findIndex((c) => edit.editable[c]),
      ),
    });
    requestAnimationFrame(() => scrollToRow(visual, 'auto'));
  };

  /**
   * Fait voir la colonne en position `position` entière, à droite des numéros de ligne figés
   * (navigation au clavier, recherche) : le pendant horizontal de `scrollToRow`.
   */
  const scrollToColumn = (position: number) => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    if (record) {
      // Le champ peut n'apparaître qu'au rendu suivant (autre ligne, champs vides masqués).
      requestAnimationFrame(() =>
        scroller.querySelector(`[data-field="${position}"]`)?.scrollIntoView({ block: 'nearest' }),
      );
      return;
    }
    const shown = cols.map((c) => widths[c]);
    const next = horizontalScrollFor(shown, position, scroller, NUMBER_WIDTH);
    if (next !== null) scroller.scrollLeft = next;
  };

  /** Sélectionne une correspondance et la fait voir (ligne et colonne). */
  const reveal = (match: GridMatch | undefined) => {
    if (!match) return;
    setSelected({ row: match.visual, col: match.col });
    scrollToRow(match.visual, 'center');
    scrollToColumn(match.col);
  };
  const step = (direction: 1 | -1) => {
    const from = selected ? { visual: selected.row, col: selected.col } : null;
    reveal(matches[nearestMatch(matches, from, direction)]);
  };
  /** Nouvelle recherche : première correspondance (calculée tout de suite, sans attendre le rendu). */
  const search = (next: {
    query?: string;
    exact?: boolean;
    column?: number | null;
    filter?: boolean;
  }) => {
    const q = next.query ?? query;
    const o = {
      exact: next.exact ?? exact,
      column: next.column === undefined ? column : next.column,
    };
    const f = next.filter ?? filter;
    if (next.query !== undefined) setQuery(q);
    if (next.exact !== undefined) setExact(o.exact);
    if (next.column !== undefined) setColumn(o.column);
    if (next.filter !== undefined) setFilter(f);
    const visible = f && q ? matchingRows(rows, sorted, q, o) : sorted;
    reveal(placed(gridMatches(rows, visible, q, o), positions)[0]);
    if (!q || (f && visible.length === 0)) setSelected(null);
  };
  const openSearch = () => {
    setSearching(true);
    setFocusNonce((n) => n + 1);
  };
  const closeSearch = () => {
    setSearching(false);
    setFilter(false);
    scrollRef.current?.focus();
  };

  const copy = (text: string, what: string) => {
    void navigator.clipboard.writeText(text);
    notify.flash(t('common.copied', { what }));
  };
  /** Cellules copiées (message accordé au nombre). */
  const copyCells = (text: string, count: number) => {
    void navigator.clipboard.writeText(text);
    notify.flash(t('workspace.results.cellsCopied', { count }));
  };
  // Base du résultat : littéraux et noms écrits pour elle (barres obliques de MySQL…).
  const provider = connectionId ? connectionById(connectionId)?.provider : undefined;
  // Texte copié d'une cellule : celui qu'elle affiche. Valeur binaire courte : son hexadécimal
  // tel qu'à l'écran (sans `0x` sous Oracle) ; plus longue, son aperçu (le contenu entier se
  // copie depuis la visionneuse).
  const copyValue = (value: CellValue, col: number) =>
    columns[col]?.kind === 'binary' && typeof value === 'string'
      ? (shortBinaryText(value, bareHexFor(provider)) ?? cellText(value))
      : cellText(value);
  const copyRows = (rows: readonly Row[]) =>
    rows.map((row) => cols.map((c) => copyValue(row[c], c)));
  const copyColumn = (col: number) =>
    copy(order.map((i) => copyValue(viewRows[i][col], col)).join('\n'), columns[col].name);
  /** Colonne sur une ligne, séparée par des virgules, textes entre `quote`. */
  const copyColumnList = (col: number, quote: "'" | '"') =>
    copy(
      columnList(
        order.map((i) => viewRows[i][col]),
        columns[col].kind,
        quote,
        provider,
      ),
      columns[col].name,
    );
  /**
   * Copie de la sélection : la valeur d'une cellule seule telle quelle, sinon un tableau tabulé
   * (collé dans Excel, cellule par cellule), avec ou sans la ligne des noms de colonnes.
   */
  const copySelection = (headers = false) => {
    if (!bounds) return;
    if (!headers && !multi)
      return copy(
        copyValue(rowAt(bounds.top)[cols[bounds.left]], cols[bounds.left]),
        t('workspace.results.value'),
      );
    copyCells(
      toTsv(
        headers ? rangeColumns(bounds).map((c) => columns[cols[c]].name) : null,
        rangeValues(bounds, (r, c) => copyValue(rowAt(r)[cols[c]], cols[c])),
      ),
      cellCount(bounds),
    );
  };
  /** Sélection sur une ligne, séparée par des virgules (une liste IN (…)), ligne par ligne. */
  const copySelectionList = (quote: "'" | '"') => {
    if (!bounds) return;
    const items = rangeValues(bounds, (r, c) =>
      columnList([rowAt(r)[cols[c]]], columns[cols[c]].kind, quote, provider),
    );
    copyCells(items.flat().join(', '), cellCount(bounds));
  };
  /** Cellules modifiables de la sélection mises à NULL, en une seule modification. */
  const clearSelection = () => {
    if (!edit || !bounds) return;
    let changes = edit.changes;
    for (let r = bounds.top; r <= bounds.bottom; r++)
      for (let c = bounds.left; c <= bounds.right; c++) {
        const row = order[r];
        if (row !== undefined && editable(row, cols[c]))
          changes = withEdit(changes, rows, row, cols[c], null);
      }
    if (changes !== edit.changes) edit.onChange(changes);
  };
  const copyAll = () =>
    copy(
      toTsv(
        cols.map((c) => columns[c].name),
        copyRows(order.map((i) => viewRows[i])),
      ),
      t('common.rows', { count: viewRows.length }),
    );
  const insertOf = (visual: number) => {
    // Noms délimités au besoin, valeurs échappées pour la base : une valeur ou un nom de
    // colonne venus de la base ne peuvent pas fermer la chaîne et ajouter une instruction.
    const names = columns.map((c) => (provider ? quoteIdent(provider, c.name) : c.name)).join(', ');
    const values = rowAt(visual)
      .map((v, col) => (provider ? literal(provider, v, columns[col]) : sqlLiteral(v)))
      .join(', ');
    return `INSERT INTO ${tableName} (${names}) VALUES (${values});`;
  };

  // Actions sur des lignes entières : celle du menu, ou toutes celles de la sélection.
  /** Lignes concernées par un clic droit : la sélection si elle contient la ligne, sinon elle. */
  const rowsUnder = (visual: number) =>
    multi && bounds && visual >= bounds.top && visual <= bounds.bottom
      ? Array.from({ length: bounds.bottom - bounds.top + 1 }, (_, i) => bounds.top + i)
      : [visual];
  /** Supprimer (ou rétablir si toutes le sont déjà) et dupliquer. */
  const rowEditItems = (visuals: readonly number[]) => {
    if (!edit) return [];
    const targets = visuals.map((v) => order[v]).filter((r) => r !== undefined);
    const remove = targets.some((r) => !deleted.has(r));
    const count = targets.length;
    const many = count > 1;
    return [
      {
        label: remove
          ? t(many ? 'workspace.edit.deleteRows' : 'workspace.edit.deleteRow', { count })
          : t(many ? 'workspace.edit.restoreRows' : 'workspace.edit.restoreRow', { count }),
        icon: remove ? <Trash2 size={15} /> : <Undo2 size={15} />,
        onClick: () => edit.onChange(withDeleted(edit.changes, rows, targets, remove)),
      },
      {
        label: t(many ? 'workspace.edit.duplicateRows' : 'workspace.edit.duplicateRow', { count }),
        icon: <CopyPlus size={15} />,
        onClick: () => addRows(targets.map((r) => viewRows[r])),
      },
    ];
  };
  const copyRowsItem = (visuals: readonly number[]) => {
    const count = visuals.length;
    const label = t(count > 1 ? 'workspace.results.copyRows' : 'workspace.results.copyRow', {
      count,
    });
    return {
      label,
      icon: <Rows3 size={15} />,
      onClick: () => copy(toTsv(null, copyRows(visuals.map(rowAt))), t('common.rows', { count })),
    };
  };
  const copyInsertItem = (visuals: readonly number[]) => ({
    label: t(
      visuals.length > 1 ? 'workspace.results.copyInserts' : 'workspace.results.copyInsert',
      { count: visuals.length },
    ),
    icon: <Code size={15} />,
    onClick: () => copy(visuals.map(insertOf).join('\n'), 'INSERT'),
  });
  /** Extraire des lignes lues de la base (pas celles ajoutées dans la grille) et leurs liens. */
  const extractItems = (visuals: readonly number[]) => {
    const targets = visuals.map((v) => order[v]).filter((r) => r !== undefined && r < rows.length);
    if (!onExtractRows || !targets.length || targets.length > MAX_EXTRACTED) return [];
    return [
      {
        label: t(targets.length > 1 ? 'subset.menuRows' : 'subset.menuRow', {
          count: targets.length,
        }),
        title: t('subset.menuHint'),
        icon: <Waypoints size={15} />,
        onClick: () => onExtractRows(targets),
      },
    ];
  };
  /** Clic droit sur un numéro de ligne : la ligne, ou les lignes sélectionnées. */
  const rowMenu = (e: React.MouseEvent, visual: number) => {
    const visuals = rowsUnder(visual);
    if (visuals.length === 1) setSelection((s) => selectRows(s, visual, columns.length, false));
    const editItems = rowEditItems(visuals);
    openMenu(e, [
      ...editItems,
      editItems.length > 0 && ('-' as const),
      copyRowsItem(visuals),
      copyInsertItem(visuals),
      ...extractItems(visuals),
    ]);
  };

  /** Enregistrement lié de la cellule, s'il y en a un (valeurs de la clé non nulles). */
  const linkAt = (visual: number, col: number) => {
    const link = links?.[col];
    return link && onOpenLink && linkValues(link, rowAt(visual)) ? link : null;
  };
  /** Valeur binaire non nulle d'une ligne du résultat (pas d'une ligne ajoutée) : visible. */
  const viewable = (row: number | undefined, col: number) =>
    !!onViewBytes &&
    row !== undefined &&
    row < rows.length &&
    columns[col]?.kind === 'binary' &&
    rows[row][col] !== null;
  /** Texte long (CLOB, TEXT, XML…) ou sur plusieurs lignes : visionneuse de texte. */
  const textAt = (row: number | undefined, col: number) =>
    row !== undefined && viewableText(viewRows[row]?.[col] ?? null, columns[col]);
  // Gestionnaires des cellules : un objet stable (astuce React : `memo` sur `Cell` ne sert à
  // rien si chaque rendu lui passe de nouvelles fonctions), relié après chaque rendu aux
  // fonctions du rendu courant. Une flèche ou un défilement ne redessine que les cellules dont
  // la valeur ou l'état change.
  const cellHandlers = useRef<CellHandlers>(null);
  useLayoutEffect(() => {
    cellHandlers.current = {
      press: (e, visual, col) => {
        const cell = { row: visual, col: positions[col] };
        // Clic droit dans la plage : elle reste (son menu copie la sélection).
        if (e.button !== 0) {
          if (!inBounds(bounds, visual, cell.col)) setSelected(cell);
          return;
        }
        // Pas de sélection du texte au glisser : c'est la plage de cellules qui s'étend. Le
        // focus, que l'appel empêche, est donné à la grille (flèches, copie).
        e.preventDefault();
        scrollRef.current?.focus({ preventScroll: true });
        // Fiche : un champ à la fois.
        if (record) return setSelected(cell);
        setSelection((s) => selectCell(s, cell, e.shiftKey));
        dragging.current = 'cells';
      },
      hover: (visual, col) => {
        if (dragging.current === 'cells')
          setSelection((s) =>
            s ? { anchor: s.anchor, focus: { row: visual, col: positions[col] } } : s,
          );
        else if (dragging.current === 'rows')
          setSelection((s) => (s ? selectRows(s, visual, columns.length, true) : s));
      },
      // Texte long : modifié dans la visionneuse ; valeur binaire (jamais modifiable) : le
      // double-clic l'ouvre.
      edit: (visual, real, col) => {
        if (textAt(real, col)) setTextView({ row: real, col });
        else if (!startEdit(visual, col) && viewable(real, col)) onViewBytes?.(real, col);
      },
      menu: (e, visual, col) => cellMenu(e, visual, col),
      link: (visual, col, anchor) => onOpenLink?.(links![col], rowAt(visual), anchor),
      view: (real, col) => {
        if (viewable(real, col)) onViewBytes?.(real, col);
        else if (textAt(real, col)) setTextView({ row: real, col });
      },
      download: (real, col) => onDownloadBytes?.(real, col),
      toggle: (real, col) => setValue(real, col, toggled(viewRows[real][col])),
    };
  });
  /** Numéro de ligne pressé : la ligne entière (Maj : les lignes depuis l'ancrage), glisser. */
  const pressRow = (e: React.MouseEvent, visual: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    scrollRef.current?.focus({ preventScroll: true });
    setSelection((s) => selectRows(s, visual, columns.length, e.shiftKey));
    dragging.current = 'rows';
  };
  const cellMenu = (e: React.MouseEvent, visual: number, col: number) => {
    // Clic droit dans une plage de plusieurs cellules : le menu porte sur elle.
    const onRange = multi && inBounds(bounds, visual, positions[col]);
    if (!onRange) setSelected({ row: visual, col: positions[col] });
    const visuals = onRange ? rowsUnder(visual) : [visual];
    const row = order[visual];
    const viewItems = viewable(row, col)
      ? [
          {
            label: t('workspace.blob.open'),
            icon: <Binary size={15} />,
            onClick: () => onViewBytes?.(row, col),
          },
          '-' as const,
        ]
      : textAt(row, col)
        ? [
            {
              label: t(editable(row, col) ? 'workspace.text.edit' : 'workspace.text.open'),
              icon: <FileText size={15} />,
              onClick: () => setTextView({ row, col }),
            },
            '-' as const,
          ]
        : [];
    const anchor = e.currentTarget as HTMLElement;
    const link = linkAt(visual, col);
    const linkItems = link
      ? [
          {
            label: t('workspace.results.linked', { table: link.relation.refTable }),
            icon: <ArrowUpRight size={15} />,
            onClick: () => onOpenLink?.(link, rowAt(visual), anchor),
          },
          '-' as const,
        ]
      : [];
    const editItems = edit
      ? [
          editable(row, col) && {
            label: t('workspace.edit.value'),
            icon: <Pencil size={15} />,
            onClick: () => startEdit(visual, col),
          },
          (onRange || editable(row, col)) && {
            label: t('workspace.edit.setNull'),
            icon: <CircleSlash size={15} />,
            onClick: () => (onRange ? clearSelection() : setValue(row, col, null)),
          },
          ...rowEditItems(visuals),
          {
            label: t('workspace.edit.addRow'),
            icon: <Plus size={15} />,
            onClick: () => addRows(),
          },
          '-' as const,
        ]
      : [];
    // Ligne lue de la base (pas ajoutée dans la grille) : son historique, si la base le garde.
    const historyItems =
      onRowHistory && row !== undefined && row < rows.length
        ? [
            {
              label: t('timeTravel.rowHistory'),
              icon: <History size={15} />,
              onClick: () => onRowHistory(row),
            },
            '-' as const,
          ]
        : [];
    const extractItem = extractItems(visuals);
    const value = rowAt(visual)[col];
    // Feuille « Données » : filtre de la requête ; ailleurs, filtre des lignes lues.
    const filterValue = (exclude: boolean) =>
      onFilterValue
        ? onFilterValue(columns[col].name, value, exclude)
        : applyFilters((f) => withValue(f, col, value, exclude));
    const filterItems =
      onFilterValue || columns[col].kind !== 'binary'
        ? [
            {
              label: t('dataView.filterValue'),
              icon: <ListFilter size={15} />,
              onClick: () => filterValue(false),
            },
            {
              label: t('dataView.excludeValue'),
              icon: <ListX size={15} />,
              onClick: () => filterValue(true),
            },
            '-' as const,
          ]
        : [];
    openMenu(e, [
      onRecord &&
        !record && {
          label: t('workspace.results.showRecord'),
          icon: <RectangleEllipsis size={15} />,
          onClick: () => onRecord(true),
        },
      ...filterItems,
      ...viewItems,
      ...linkItems,
      ...historyItems,
      ...extractItem,
      extractItem.length > 0 && ('-' as const),
      ...editItems,
      ...(onRange
        ? [
            {
              label: t('workspace.results.copySelection', { count: cellCount(bounds) }),
              icon: <Copy size={15} />,
              shortcut: shortcutText('copy', t),
              onClick: () => copySelection(),
            },
            {
              label: t('workspace.results.copySelectionHeaders'),
              icon: <Table2 size={15} />,
              onClick: () => copySelection(true),
            },
            {
              label: t('workspace.results.copySelectionList', { quote: "'" }),
              icon: <Rows2 size={15} />,
              onClick: () => copySelectionList("'"),
            },
            {
              label: t('workspace.results.copySelectionList', { quote: '"' }),
              icon: <Rows2 size={15} />,
              onClick: () => copySelectionList('"'),
            },
            '-' as const,
          ]
        : [
            {
              label: t('workspace.results.copyCell'),
              icon: <Copy size={15} />,
              shortcut: shortcutText('copy', t),
              onClick: () => copy(copyValue(rowAt(visual)[col], col), t('workspace.results.value')),
            },
          ]),
      copyRowsItem(visuals),
      {
        label: t('workspace.results.copyColumn'),
        icon: <Columns3 size={15} />,
        onClick: () => copyColumn(col),
      },
      {
        label: t('workspace.results.copyColumnList', { quote: "'" }),
        icon: <Rows2 size={15} />,
        onClick: () => copyColumnList(col, "'"),
      },
      {
        label: t('workspace.results.copyColumnList', { quote: '"' }),
        icon: <Rows2 size={15} />,
        onClick: () => copyColumnList(col, '"'),
      },
      copyInsertItem(visuals),
      '-',
      {
        label: t('workspace.results.copyAll'),
        icon: <ClipboardCopy size={15} />,
        onClick: copyAll,
      },
    ]);
  };

  /** Formule du pied d'une colonne : la choisir, ou la retirer. */
  const formulaMenu = (e: React.MouseEvent, col: number) => {
    const c = columns[col];
    const kind = formulas[col];
    openMenu(e, [
      `#${c.name}`,
      ...aggregatesFor(c.kind).map((a) => ({
        label: t(`workspace.results.formulas.${a}`),
        icon: a === kind ? <Check size={15} /> : <Sigma size={15} />,
        onClick: () => setFormulas((f) => ({ ...f, [col]: a })),
      })),
      '-',
      {
        label: t('workspace.results.formulaNone'),
        icon: <X size={15} />,
        disabled: !kind,
        onClick: () => setFormulas(({ [col]: _gone, ...rest }) => rest),
      },
    ]);
  };

  const toggleSort = (col: number) =>
    onServerSort
      ? onServerSort(columns[col].name)
      : setSort((s) =>
          s?.column !== col
            ? { column: col, dir: 'asc' }
            : s.dir === 'asc'
              ? { column: col, dir: 'desc' }
              : null,
        );

  /** Collage de lignes venues d'un tableur (grille modifiable) : modifiées puis ajoutées. */
  const pasted = useRef(false);
  const paste = (text: string) => {
    if (!edit || !text) return;
    const cells = parseClipboard(text);
    if (!cells.length) return;
    // Collage à partir du coin supérieur gauche de la sélection, comme dans un tableur.
    const start = bounds ? { row: bounds.top, col: bounds.left } : null;
    const result = applyPaste(edit.target, columns, rows, edit.changes, cells, start, {
      rows: order,
      cols,
    });
    edit.onChange(result.changes);
    notify.flash(t('workspace.edit.pasted', { updated: result.updated, added: result.added }));
  };
  const onPaste = (e: React.ClipboardEvent) => {
    if (!edit || (e.target as HTMLElement).closest('input, textarea')) return;
    pasted.current = true;
    e.preventDefault();
    paste(e.clipboardData.getData('text/plain'));
  };

  /** Fiche : montre la ligne `row` (bornée), le champ choisi gardé. */
  const showRecord = (row: number, position = selected?.col ?? 0) => {
    if (!order.length) return;
    setSelected({ row: Math.max(0, Math.min(order.length - 1, row)), col: position });
    scrollToColumn(position);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Coller : l'évènement `paste` suit d'ordinaire ; sinon (WebView qui ne l'envoie pas à une
    // zone non modifiable), le presse-papiers est lu directement.
    if (
      edit &&
      hasMod(e) &&
      e.key.toLowerCase() === 'v' &&
      !(e.target as HTMLElement).closest('input, textarea')
    ) {
      pasted.current = false;
      setTimeout(() => {
        if (!pasted.current) void navigator.clipboard?.readText().then(paste, () => undefined);
      }, 80);
    }
    if (hasMod(e) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      return openSearch();
    }
    if (searching && (e.key === 'F3' || (hasMod(e) && e.key.toLowerCase() === 'g'))) {
      e.preventDefault();
      return step(e.shiftKey ? -1 : 1);
    }
    if (searching && e.key === 'Escape') {
      e.preventDefault();
      return closeSearch();
    }
    // Tout sélectionner (puis copier, coller par-dessus, mettre à NULL…), comme un tableur.
    if (hasMod(e) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      if (!record && order.length && columns.length)
        setSelection(selectAll(order.length, columns.length));
      return;
    }
    // Fiche : ↑ ↓ d'un champ à l'autre, ← → d'une ligne à l'autre.
    if (record) {
      const at = Math.max(0, fields.indexOf(cols[selected?.col ?? 0]));
      const go = (row: number, field: number) => {
        e.preventDefault();
        const col = fields[Math.max(0, Math.min(fields.length - 1, field))];
        showRecord(row, col === undefined ? undefined : positions[col]);
      };
      switch (e.key) {
        case 'ArrowDown':
          return go(recordRow, at + 1);
        case 'ArrowUp':
          return go(recordRow, at - 1);
        case 'Tab':
          return go(recordRow, at + (e.shiftKey ? -1 : 1));
        case 'ArrowRight':
        case 'PageDown':
          return go(recordRow + 1, at);
        case 'ArrowLeft':
        case 'PageUp':
          return go(recordRow - 1, at);
        case 'Home':
          return hasMod(e) ? go(0, at) : go(recordRow, 0);
        case 'End':
          return hasMod(e) ? go(order.length - 1, at) : go(recordRow, fields.length - 1);
      }
    }
    if (!selected) return;
    // Maj + flèches (Page, Début, Fin) : la plage s'étend depuis l'ancrage.
    const move = (row: number, col: number, extend = e.shiftKey) => {
      const next = {
        row: Math.max(0, Math.min(order.length - 1, row)),
        col: Math.max(0, Math.min(columns.length - 1, col)),
      };
      setSelection(selectCell(selection, next, extend));
      scrollToRow(next.row, 'auto');
      scrollToColumn(next.col);
      e.preventDefault();
    };
    if (e.key === 'Escape' && multi) {
      e.preventDefault();
      return setSelected(selected);
    }
    const page = Math.max(1, Math.floor((scrollRef.current?.clientHeight ?? 300) / rowHeight) - 1);
    switch (e.key) {
      case 'ArrowDown':
        return move(selected.row + 1, selected.col);
      case 'ArrowUp':
        return move(selected.row - 1, selected.col);
      case 'Tab':
        return move(selected.row, selected.col + (e.shiftKey ? -1 : 1), false);
      case 'ArrowRight':
        return move(selected.row, selected.col + 1);
      case 'ArrowLeft':
        return move(selected.row, selected.col - 1);
      case 'PageDown':
        return move(selected.row + page, selected.col);
      case 'PageUp':
        return move(selected.row - page, selected.col);
      case 'Home':
        return move(hasMod(e) ? 0 : selected.row, 0);
      case 'End':
        return move(hasMod(e) ? order.length - 1 : selected.row, columns.length - 1);
    }
    if (edit && !hasMod(e) && !e.altKey) {
      const row = order[selected.row];
      if (e.key === 'F2' || e.key === 'Enter') {
        if (startEdit(selected.row, cols[selected.col])) e.preventDefault();
        return;
      }
      if (e.key === 'Delete' && multi) {
        e.preventDefault();
        return clearSelection();
      }
      if (e.key === 'Delete' && editable(row, cols[selected.col])) {
        e.preventDefault();
        return setValue(row, cols[selected.col], null);
      }
      // Frappe directe : la saisie commence par ce caractère, comme dans un tableur.
      if (e.key.length === 1 && startEdit(selected.row, cols[selected.col], e.key)) {
        e.preventDefault();
        return;
      }
    }
    // Copie de la sélection, en lecture comme en modification (aucune saisie à ouvrir). Pas de
    // variante avec Maj : ⌘⇧C valide la transaction sur macOS.
    if (hasMod(e) && !e.shiftKey && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      copySelection();
    }
  };

  const resize = (col: number, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const start = e.clientX;
    const initial = widths[col];
    let width = initial;
    const onMove = (m: PointerEvent) => {
      width = Math.max(40, initial + m.clientX - start);
      setWidths((w) => w.map((x, i) => (i === col ? width : x)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.classList.remove('resizing-x');
      if (width !== initial) saveWidth(col, width);
    };
    document.body.classList.add('resizing-x');
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  /** Largeur retenue pour la prochaine exécution de la même requête. */
  const saveWidth = (col: number, width: number) => {
    if (layoutKey)
      useGridLayouts.getState().put(layoutKey, withWidth(layout ?? {}, keys[col], width));
  };
  /** Double-clic sur le bord d'un en-tête : la colonne prend la largeur de son contenu. */
  const fit = (col: number) => {
    const width = fitWidth(columns[col], viewRows, col, codeSize * 0.62);
    setWidths((w) => w.map((x, i) => (i === col ? width : x)));
    saveWidth(col, width);
  };

  /** Filtres changés : la sélection, comptée en lignes affichées, ne vaut plus. */
  const applyFilters = (change: (filters: GridFilters) => GridFilters) => {
    setSelected(null);
    setColumnFilters(change);
  };

  /** Ordre des colonnes changé et retenu ; la sélection, comptée en positions, est vidée. */
  const reorder = (next: number[]) => {
    if (!layoutKey) return;
    useGridLayouts.getState().put(layoutKey, withOrder(layout ?? {}, keys, next));
    if (!record) setSelected(null);
  };
  const resetLayout = () => {
    if (!layoutKey) return;
    useGridLayouts.getState().put(layoutKey, {});
    setWidths(initialWidths(columns, rows, codeSize * 0.62));
    setSelected(null);
  };

  /** En-tête glissé : la colonne se place là où le trait apparaît. */
  const dragColumn = (from: number, e: React.PointerEvent) => {
    // Le trait entre deux en-têtes échappe à la poignée : il redimensionne aussi.
    if (e.button === 0 && e.clientX > e.currentTarget.getBoundingClientRect().right - 3) {
      moved.current = true;
      return resize(cols[from], e);
    }
    if (!layoutKey || e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    moved.current = false;
    const start = e.clientX;
    const header = e.currentTarget.parentElement!;
    let before = from;
    const onMove = (m: PointerEvent) => {
      if (!moved.current && Math.abs(m.clientX - start) < 6) return;
      moved.current = true;
      document.body.classList.add('moving-column');
      // Près d'un bord : la grille défile, pour atteindre une colonne hors de vue.
      const scroller = scrollRef.current;
      if (scroller) {
        const box = scroller.getBoundingClientRect();
        if (m.clientX > box.right - 40) scroller.scrollLeft += 24;
        else if (m.clientX < box.left + NUMBER_WIDTH + 40) scroller.scrollLeft -= 24;
      }
      const heads = [...header.querySelectorAll('.grid-head')];
      const found = heads.findIndex((h) => {
        const box = h.getBoundingClientRect();
        return m.clientX < box.left + box.width / 2;
      });
      before = found < 0 ? heads.length : found;
      setMoving({ from, before });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.classList.remove('moving-column');
      setMoving(null);
      if (moved.current && before !== from && before !== from + 1)
        reorder(moveTo(cols, from, before));
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  /** Menu d'une colonne : en-tête de la grille, ou nom du champ dans la fiche. */
  const headMenu = (e: React.MouseEvent, col: number) => {
    const column = columns[col];
    const position = positions[col];
    const head = e.currentTarget as HTMLElement;
    openMenu(e, [
      {
        label: t('workspace.results.sortAsc'),
        icon: <ArrowUp size={15} />,
        onClick: () =>
          onServerSort ? onServerSort(column.name, 'asc') : setSort({ column: col, dir: 'asc' }),
      },
      {
        label: t('workspace.results.sortDesc'),
        icon: <ArrowDown size={15} />,
        onClick: () =>
          onServerSort ? onServerSort(column.name, 'desc') : setSort({ column: col, dir: 'desc' }),
      },
      (onServerSort ? !!serverSort : !!sort) && {
        label: t('workspace.results.sortNone'),
        onClick: () => (onServerSort ? onServerSort(column.name, null) : setSort(null)),
      },
      '-',
      !onFilterValue && {
        label: t('gridFilter.menu'),
        icon: <Filter size={15} />,
        onClick: () => setFiltering({ col, anchor: head.getBoundingClientRect() }),
      },
      !onFilterValue &&
        !!columnFilters[col] && {
          label: t('gridFilter.remove'),
          icon: <ListX size={15} />,
          onClick: () => applyFilters((f) => withFilter(f, col, null)),
        },
      !!layoutKey && {
        label: t('gridLayout.moveLeft'),
        icon: <ArrowLeftToLine size={15} />,
        disabled: position === 0,
        onClick: () => reorder(moveTo(cols, position, position - 1)),
      },
      !!layoutKey && {
        label: t('gridLayout.moveRight'),
        icon: <ArrowRightToLine size={15} />,
        disabled: position === cols.length - 1,
        onClick: () => reorder(moveTo(cols, position, position + 2)),
      },
      !!layoutKey &&
        !isEmptyLayout(layout) && {
          label: t('gridLayout.reset'),
          icon: <RotateCcw size={15} />,
          onClick: resetLayout,
        },
      '-',
      groupBy.includes(col)
        ? {
            label: t('workspace.results.ungroupColumn', { column: column.name }),
            icon: <ListX size={15} />,
            onClick: () => group(groupBy.filter((c) => c !== col)),
          }
        : {
            label: t(groupBy.length ? 'workspace.results.groupAlso' : 'workspace.results.groupBy', {
              column: column.name,
            }),
            icon: <Group size={15} />,
            onClick: () => group([...groupBy, col]),
          },
      groupBy.length > 0 && {
        label: t('workspace.results.ungroup'),
        icon: <ListX size={15} />,
        onClick: () => group([]),
      },
      {
        label: t('gridFormat.menu'),
        icon: <Paintbrush size={15} />,
        onClick: () =>
          useUi.getState().open({
            kind: 'grid-format',
            column: column.name,
            columnKind: column.kind,
            connectionId,
          }),
      },
      {
        label: t('profile.menu'),
        icon: <ChartColumnBig size={15} />,
        onClick: () => setProfiled({ col, anchor: head.getBoundingClientRect() }),
      },
      {
        label: t('workspace.results.formula'),
        icon: <Sigma size={15} />,
        onClick: () => setFormulas((f) => ({ ...f, [col]: f[col] ?? defaultFormula(column) })),
      },
      '-',
      {
        label: t('workspace.results.selectColumn'),
        icon: <BoxSelect size={15} />,
        disabled: order.length === 0 || record,
        onClick: () => {
          setSelection((s) => selectColumns(s, position, order.length, false));
          scrollRef.current?.focus({ preventScroll: true });
        },
      },
      {
        label: t('workspace.results.copyColumn'),
        icon: <Columns3 size={15} />,
        onClick: () => copyColumn(col),
      },
      {
        label: t('workspace.results.copyColumnList', { quote: "'" }),
        icon: <Rows2 size={15} />,
        onClick: () => copyColumnList(col, "'"),
      },
      {
        label: t('workspace.results.copyColumnList', { quote: '"' }),
        icon: <Rows2 size={15} />,
        onClick: () => copyColumnList(col, '"'),
      },
    ]);
  };
  /** Trait où tombera la colonne glissée (rien si elle resterait à sa place). */
  const dropAt =
    moving && moving.before !== moving.from && moving.before !== moving.from + 1
      ? moving.before
      : null;
  const activeFilters = Object.keys(columnFilters).length;

  /** Cellule de la grille ou de la fiche : la valeur, ou son champ de saisie. */
  const cellOf = (row: Row, visual: number, col: number) => {
    const value = row[col];
    const real = order[visual];
    const added = real >= rows.length;
    const cells = changes && !added ? changes.edits[real] : undefined;
    return editing?.row === real && editing.col === col ? (
      <input
        key={col}
        className={`grid-cell grid-input editor-${editing.editor}${validInput(editing.editor, editing.text) ? '' : ' invalid'}`}
        style={{ width: widths[col] }}
        type={INPUT_TYPES[editing.editor]}
        step={editing.editor === 'datetime' || editing.editor === 'time' ? 1 : undefined}
        inputMode={editing.editor === 'number' ? 'decimal' : undefined}
        value={editing.text}
        autoFocus
        onChange={(e) => setEditing({ ...editing, text: e.target.value })}
        onBlur={() => commitEdit(true)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault();
            commitEdit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            cancelEdit();
          }
        }}
      />
    ) : (
      <Cell
        key={col}
        value={value}
        kind={columns[col]?.kind ?? 'other'}
        masked={columns[col]?.masked}
        zoned={zoned[col]}
        width={record ? RECORD_WIDTH : widths[col]}
        selected={selected?.row === visual && selected.col === positions[col]}
        inRange={multi && inBounds(bounds, visual, positions[col])}
        needle={column === null || column === col ? needle : null}
        exact={exact}
        edited={!!cells && col in cells}
        format={formats.cell(real, col)}
        fallback={added && changes?.inserted[real - rows.length]?.[col] === undefined}
        visual={visual}
        real={real}
        col={col}
        handlers={cellHandlers}
        link={!added && !!linkAt(visual, col)}
        view={viewable(real, col) || !!textAt(real, col)}
        toggle={typeof value === 'boolean' && editable(real, col)}
        viewKind={columns[col]?.kind === 'binary' ? 'binary' : 'text'}
        download={!!onDownloadBytes && viewable(real, col)}
        bareHex={bareHexFor(provider)}
        enumLabel={added ? undefined : enumLabel(enums?.[col], value)}
      />
    );
  };

  return (
    <div className="result-grid-frame">
      {searching && (
        <SearchBar
          query={query}
          onQuery={(q) => search({ query: q })}
          current={currentMatch}
          total={matches.length}
          focusKey={focusNonce}
          onNext={() => step(1)}
          onPrevious={() => step(-1)}
          onClose={closeSearch}
          toggles={[
            {
              id: 'case',
              label: <CaseSensitive size={15} />,
              title: t('search.caseSensitive'),
              on: exact,
              onToggle: () => search({ exact: !exact }),
            },
            {
              id: 'filter',
              label: <ListFilter size={15} />,
              title: t('search.filterRows'),
              on: filter,
              onToggle: () => search({ filter: !filter }),
            },
          ]}
          extra={
            <Select
              className="search-bar-column"
              value={column === null ? '' : String(column)}
              aria-label={t('search.allColumns')}
              options={[
                { value: '', label: t('search.allColumns') },
                ...columns.map((c, i) => ({
                  value: String(i),
                  label: c.name,
                  hint: c.typeName.toLowerCase(),
                })),
              ]}
              onChange={(value) => search({ column: value === '' ? null : Number(value) })}
            />
          }
        />
      )}
      {groupBy.length > 0 && (
        // Colonnes groupées, niveau par niveau : retirer l'une, tout replier ou déplier.
        <div className="grid-group-bar">
          <Group size={13} />
          <span className="faint">{t('workspace.results.groupedBy')}</span>
          {groupBy.map((col, i) => (
            <span key={col} className="grid-group-chip">
              {i > 0 && <ChevronRight size={12} className="faint" />}
              <span className="badge">
                {columns[col]?.name}
                <button
                  type="button"
                  className="grid-group-remove"
                  title={t('workspace.results.ungroupColumn', { column: columns[col]?.name })}
                  aria-label={t('workspace.results.ungroupColumn', {
                    column: columns[col]?.name,
                  })}
                  onClick={() => group(groupBy.filter((c) => c !== col))}
                >
                  <X size={11} />
                </button>
              </span>
            </span>
          ))}
          <span className="grow" />
          <button
            type="button"
            className="icon-btn small"
            title={t('workspace.results.collapseGroups')}
            aria-label={t('workspace.results.collapseGroups')}
            onClick={() => setCollapsedGroups(new Set(grouped?.groups.map((g) => g.key)))}
          >
            <ChevronsDownUp size={13} />
          </button>
          <button
            type="button"
            className="icon-btn small"
            title={t('workspace.results.expandGroups')}
            aria-label={t('workspace.results.expandGroups')}
            onClick={() => setCollapsedGroups(new Set())}
          >
            <ChevronsUpDown size={13} />
          </button>
          <button
            type="button"
            className="icon-btn small"
            title={t('workspace.results.ungroup')}
            aria-label={t('workspace.results.ungroup')}
            onClick={() => group([])}
          >
            <ListX size={13} />
          </button>
        </div>
      )}
      {activeFilters > 0 && (
        <FilterBar
          filters={columnFilters}
          columns={columns}
          cols={cols}
          enums={enums}
          shown={sorted.length}
          total={viewRows.length}
          truncated={truncated}
          onOpen={(col, anchor) => setFiltering({ col, anchor })}
          onRemove={(col) => applyFilters((f) => withFilter(f, col, null))}
          onClear={() => applyFilters(() => ({}))}
        />
      )}
      {record && (
        <RecordBar
          row={recordRow}
          total={order.length}
          query={fieldQuery}
          hideEmpty={hideEmpty}
          fields={fields.length}
          columns={columns.length}
          onRow={showRecord}
          onQuery={setFieldQuery}
          onHideEmpty={setHideEmpty}
          onClose={onRecord && (() => onRecord(false))}
        />
      )}
      <div
        className={`result-grid${record ? ' record' : ''}`}
        ref={scrollRef}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
      >
        {record ? (
          <div className="record-fields" role="list">
            {recordValues &&
              fields.map((col) => (
                <div key={col} role="listitem" className="record-field" data-field={positions[col]}>
                  <div
                    className="record-name"
                    title={`${columns[col].name} · ${columns[col].typeName}`}
                    onContextMenu={(e) => headMenu(e, col)}
                  >
                    <span className="ellipsis">{columns[col].name}</span>
                    {links?.[col] && <Link2 size={11} className="faint" />}
                    <span className="grid-type">{columns[col].typeName.toLowerCase()}</span>
                  </div>
                  {cellOf(recordValues, recordRow, col)}
                </div>
              ))}
          </div>
        ) : (
          <>
            <div className="grid-header" style={{ width: totalWidth, height: headerHeight }}>
              <div className="grid-cell grid-number" style={{ width: NUMBER_WIDTH }}>
                {t('workspace.results.rowNumber')}
              </div>
              {cols.map((col, position) => {
                const column = columns[col];
                return (
                  <div
                    key={col}
                    className={`grid-cell grid-head kind-${column.kind}${multi && bounds && position >= bounds.left && position <= bounds.right ? ' in-range' : ''}${moving?.from === position ? ' moving' : ''}${dropAt === position ? ' drop-before' : dropAt === cols.length && position === cols.length - 1 ? ' drop-after' : ''}`}
                    style={{ width: widths[col] }}
                    onPointerDown={(e) => dragColumn(position, e)}
                    title={`${column.name} · ${column.typeName}${column.masked ? `\n${t('masking.column_masked')}` : ''}${enums?.[col] ? `\n${enumSummary(enums[col])}` : ''}`}
                    // Fin d'un glisser : le clic qui suit ne trie pas.
                    onClick={() => {
                      if (!moved.current) toggleSort(col);
                      moved.current = false;
                    }}
                    onContextMenu={(e) => headMenu(e, col)}
                  >
                    {groupBy.includes(col) && (
                      <span className="grid-group-level" title={t('workspace.results.groupedBy')}>
                        <Group size={12} />
                        {groupBy.length > 1 && groupBy.indexOf(col) + 1}
                      </span>
                    )}
                    <span className="ellipsis">{column.name}</span>
                    {links?.[col] && (
                      <span
                        className="grid-link-mark"
                        title={t('workspace.results.linkedMark', {
                          table: links[col].relation.refTable,
                        })}
                      >
                        <Link2 size={11} />
                      </span>
                    )}
                    {formats.columns.has(col) && (
                      <Paintbrush
                        size={11}
                        className="grid-format-mark"
                        aria-label={t('gridFormat.marked')}
                      />
                    )}
                    {column.masked && (
                      <EyeOff
                        size={11}
                        className="grid-masked-mark"
                        aria-label={t('masking.column_masked')}
                      />
                    )}
                    <span className="grid-type">{column.typeName.toLowerCase()}</span>
                    {!onFilterValue && rows.length > 0 && (
                      <button
                        type="button"
                        className={`grid-filter-button${columnFilters[col] ? ' on' : ''}`}
                        title={t('gridFilter.menu')}
                        aria-label={t('gridFilter.menuOf', { column: column.name })}
                        onClick={(e) => {
                          e.stopPropagation();
                          const head = e.currentTarget.closest('.grid-head');
                          if (head) setFiltering({ col, anchor: head.getBoundingClientRect() });
                        }}
                      >
                        <Filter size={12} />
                      </button>
                    )}
                    {(onServerSort
                      ? serverSort?.column === column.name && serverSort
                      : sort?.column === col && sort) &&
                      ((onServerSort ? serverSort?.dir : sort?.dir) === 'asc' ? (
                        <ArrowUp size={12} className="grid-sort" />
                      ) : (
                        <ArrowDown size={12} className="grid-sort" />
                      ))}
                    <span
                      className="grid-resizer"
                      title={t('gridLayout.fit')}
                      onPointerDown={(e) => resize(col, e)}
                      onClick={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        fit(col);
                      }}
                    />
                  </div>
                );
              })}
            </div>
            <div
              style={{
                height: virtualizer.getTotalSize(),
                width: totalWidth,
                position: 'relative',
              }}
            >
              {virtualizer.getVirtualItems().map((item) => {
                const entry = items?.[item.index];
                if (entry?.kind === 'group')
                  return (
                    <GroupRow
                      key={item.key}
                      group={entry.group}
                      rows={viewRows}
                      formulas={formulas}
                      columns={columns}
                      cols={cols}
                      widths={widths}
                      style={{
                        transform: `translateY(${item.start - headerHeight}px)`,
                        height: rowHeight,
                        width: totalWidth,
                      }}
                      onToggle={() => toggleGroup(entry.group.key)}
                      onMenu={(e) =>
                        openMenu(e, [
                          {
                            label: t('workspace.results.collapseGroups'),
                            icon: <ChevronsDownUp size={15} />,
                            onClick: () =>
                              setCollapsedGroups(new Set(grouped?.groups.map((g) => g.key))),
                          },
                          {
                            label: t('workspace.results.expandGroups'),
                            icon: <ChevronsUpDown size={15} />,
                            onClick: () => setCollapsedGroups(new Set()),
                          },
                          '-',
                          {
                            label: t('workspace.results.ungroup'),
                            icon: <ListX size={15} />,
                            onClick: () => group([]),
                          },
                        ])
                      }
                    />
                  );
                const visual = entry?.kind === 'row' ? entry.visual : item.index;
                const row = rowAt(visual);
                const real = order[visual];
                const added = real >= rows.length;
                const rowFormat = formats.row(real);
                return (
                  <div
                    key={item.key}
                    className={`grid-row${item.index % 2 ? ' odd' : ''}${deleted.has(real) ? ' deleted' : ''}${added ? ' inserted' : ''}${rowFormat ? ` fmt-row fmt-tone-${rowFormat.tone}${rowFormat.bold ? ' fmt-bold' : ''}` : ''}`}
                    style={{
                      transform: `translateY(${item.start - headerHeight}px)`,
                      height: rowHeight,
                      width: totalWidth,
                    }}
                  >
                    <div
                      className={`grid-cell grid-number${multi && bounds && visual >= bounds.top && visual <= bounds.bottom ? ' in-range' : ''}`}
                      style={{ width: NUMBER_WIDTH }}
                      title={t('workspace.results.selectRow')}
                      onMouseDown={(e) => pressRow(e, visual)}
                      onContextMenu={(e) => rowMenu(e, visual)}
                      onMouseEnter={() => cellHandlers.current?.hover(visual, cols[0])}
                      onDoubleClick={() => onRecord?.(true)}
                    >
                      {added ? '+' : real + 1}
                    </div>
                    {cols.map((col) => cellOf(row, visual, col))}
                  </div>
                );
              })}
              {touch && bounds && !editing && (
                <GridHandles
                  bounds={bounds}
                  grid={{
                    widths: cols.map((col) => widths[col]),
                    numberWidth: NUMBER_WIDTH,
                    rowHeight,
                    rows: order.length,
                    items,
                  }}
                  scroller={scrollRef}
                  header={headerHeight}
                  footer={footerHeight}
                  onSelect={setSelection}
                />
              )}
            </div>
            {rows.length > 0 && (
              <div className="grid-footer" style={{ width: totalWidth, height: footerHeight }}>
                <div
                  className="grid-cell grid-number"
                  style={{ width: NUMBER_WIDTH }}
                  title={t('workspace.results.formulaHint')}
                >
                  <Sigma size={13} />
                </div>
                {cols.map((col) => {
                  const c = columns[col];
                  const kind = formulas[col];
                  return (
                    <div
                      key={col}
                      className={`grid-cell grid-formula kind-${c.kind}${kind ? ' set' : ''}`}
                      style={{ width: widths[col] }}
                      title={t('workspace.results.formulaHint')}
                      onClick={(e) => formulaMenu(e, col)}
                      onContextMenu={(e) => formulaMenu(e, col)}
                    >
                      {kind && (
                        <>
                          <span className="grid-formula-name">
                            {t(`workspace.results.formulas.${kind}`)}
                          </span>
                          <span className="grid-formula-value">{formatAggregate(footer[col])}</span>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
        {order.length === 0 && (record || (activeFilters > 0 && sorted.length === 0)) && (
          <div className="grid-empty faint">
            {t(activeFilters > 0 && sorted.length === 0 ? 'gridFilter.noRows' : 'gridRecord.none')}
          </div>
        )}
      </div>
      {multi && bounds && (
        <SelectionBar
          bounds={bounds}
          rows={viewRows}
          order={order}
          columns={columns}
          cols={cols}
          onCopy={copySelection}
        />
      )}
      {textView && typeof viewRows[textView.row]?.[textView.col] === 'string' && (
        <Suspense fallback={null}>
          <TextViewer
            value={viewRows[textView.row][textView.col] as string}
            columnName={columns[textView.col].name}
            typeName={columns[textView.col].typeName}
            row={textView.row + 1}
            dialect={
              PROVIDER_DIALECTS[connectionById(connectionId ?? '')?.provider ?? 'sqlite'] ?? 'sql'
            }
            onApply={
              editable(textView.row, textView.col)
                ? (text) => setValue(textView.row, textView.col, text)
                : undefined
            }
            onClose={() => {
              setTextView(null);
              scrollRef.current?.focus();
            }}
          />
        </Suspense>
      )}
      {filtering && columns[filtering.col] && (
        <ColumnFilterCard
          key={filtering.col}
          column={columns[filtering.col]}
          filter={columnFilters[filtering.col]}
          values={() =>
            distinctValues(
              rows,
              filterRows(
                rows,
                rows.map((_, i) => i),
                columns,
                columnFilters,
                filtering.col,
              ),
              filtering.col,
            )
          }
          labels={enums?.[filtering.col]}
          anchor={filtering.anchor}
          onChange={(next) =>
            applyFilters((f) =>
              withFilter(f, filtering.col, next && isComplete(next) ? next : null),
            )
          }
          onClose={closeFilter}
        />
      )}
      {profiled && columns[profiled.col] && (
        <ColumnProfileCard
          // Astuce React : la clé repart d'un profil neuf pour une autre colonne.
          key={profiled.col}
          column={columns[profiled.col]}
          index={profiled.col}
          rows={rows}
          truncated={truncated}
          anchor={profiled.anchor}
          loadAll={onProfileAll}
          onFilter={
            onFilterValue
              ? (value) => onFilterValue(columns[profiled.col].name, value, false)
              : undefined
          }
          onClose={closeProfile}
        />
      )}
    </div>
  );
});

/** Largeur donnée aux cellules de la fiche (la feuille de style les étire). */
const RECORD_WIDTH = 600;

/** Correspondances en positions affichées, dans l'ordre où l'œil les parcourt. */
function placed(matches: GridMatch[], positions: readonly number[]): GridMatch[] {
  if (positions.every((p, i) => p === i)) return matches;
  return matches
    .map((m) => ({ visual: m.visual, col: positions[m.col] }))
    .sort((a, b) => a.visual - b.visual || a.col - b.col);
}

/** Formule proposée d'abord pour une colonne : somme des nombres (hors identifiants), nombre sinon. */
const defaultFormula = (column: ColumnMeta): Aggregate =>
  column.kind === 'number' && !isIdColumn(column.name) ? 'sum' : 'count';

/** Résultat d'une formule à l'écran : nombre selon la langue, sinon la valeur. */
function formatAggregate(value: AggregateValue | undefined): string {
  if (value === undefined || value === null) return '—';
  if (typeof value === 'number')
    return value.toLocaleString(currentLocale(), { maximumFractionDigits: 4 });
  return cellText(value);
}

/**
 * Barre de la sélection (plusieurs cellules), comme la barre d'état d'Excel : nombre de
 * cellules, et somme, moyenne, minimum, maximum des nombres des colonnes numériques ; boutons
 * de copie, sans passer par la saisie.
 */
function SelectionBar({
  bounds,
  rows,
  order,
  columns,
  cols,
  onCopy,
}: {
  bounds: Bounds;
  /** Lignes du résultat (modifications comprises) et ordre affiché. */
  rows: Row[];
  order: readonly number[];
  columns: ColumnMeta[];
  /** Colonnes dans l'ordre affiché : les bornes comptent en positions. */
  cols: readonly number[];
  onCopy: (headers?: boolean) => void;
}) {
  const t = useT();
  // Astuce React : les bornes sont un objet recréé à chaque rendu de la grille ; `useMemo` en
  // dépend par leurs nombres, et le résumé (toute une grille sélectionnée : des millions de
  // cellules) n'est recalculé que si la sélection ou les données changent.
  const { top, bottom, left, right } = bounds;
  const summary = useMemo(
    () =>
      summarize(
        { top, bottom, left, right },
        (r, c) => rows[order[r]]?.[cols[c]],
        (c) => columns[cols[c]]?.kind === 'number',
      ),
    [top, bottom, left, right, rows, order, columns, cols],
  );
  const number = (n: number | null) =>
    n === null ? '—' : n.toLocaleString(currentLocale(), { maximumFractionDigits: 4 });
  return (
    <div className="grid-selection-bar" role="status">
      <span>{t('workspace.results.cells', { count: summary.cells })}</span>
      {summary.values !== summary.cells && (
        <span className="faint">
          {t('workspace.results.selectionValues', { count: summary.values })}
        </span>
      )}
      {summary.numbers > 0 && (
        <>
          <span>
            <span className="faint">{t('workspace.results.formulas.sum')}</span>{' '}
            {number(summary.sum)}
          </span>
          <span>
            <span className="faint">{t('workspace.results.formulas.avg')}</span>{' '}
            {number(summary.avg)}
          </span>
          <span>
            <span className="faint">{t('workspace.results.formulas.min')}</span>{' '}
            {number(summary.min)}
          </span>
          <span>
            <span className="faint">{t('workspace.results.formulas.max')}</span>{' '}
            {number(summary.max)}
          </span>
        </>
      )}
      <span className="grow" />
      <button
        type="button"
        className="btn small ghost"
        title={t('workspace.results.copySelection', { count: summary.cells })}
        onClick={() => onCopy()}
      >
        <Copy size={13} /> {t('workspace.results.copy')}
        <Keys name="copy" />
      </button>
      <button
        type="button"
        className="btn small ghost"
        title={t('workspace.results.copySelectionHeaders')}
        onClick={() => onCopy(true)}
      >
        <Table2 size={13} /> {t('workspace.results.copyHeaders')}
      </button>
    </div>
  );
}

/**
 * Bandeau d'un groupe (section dépliable) : colonne et valeur, nombre de lignes, en retrait
 * selon le niveau ; sous les colonnes qui ont une formule, son sous-total pour le groupe.
 */
function GroupRow({
  group,
  rows,
  formulas,
  columns,
  cols,
  widths,
  style,
  onToggle,
  onMenu,
}: {
  group: GridGroup;
  rows: Row[];
  formulas: Record<number, Aggregate>;
  columns: ColumnMeta[];
  /** Colonnes dans l'ordre affiché. */
  cols: readonly number[];
  widths: number[];
  style: React.CSSProperties;
  onToggle: () => void;
  onMenu: (e: React.MouseEvent) => void;
}) {
  const t = useT();
  const locale = currentLocale();
  return (
    <div
      className={`grid-row grid-group level-${Math.min(group.level, 3)}`}
      style={style}
      role="button"
      aria-expanded={!group.collapsed}
      onClick={onToggle}
      onContextMenu={onMenu}
    >
      {/* Libellé collé à gauche de la zone visible, quel que soit le défilement horizontal. */}
      <div className="grid-group-label">
        <div className="grid-group-label-inner" style={{ paddingLeft: 8 + group.level * 18 }}>
          <ChevronRight size={13} className={`tree-chevron${group.collapsed ? '' : ' open'}`} />
          <span className="grid-group-column">{columns[group.column]?.name}</span>
          <strong className={group.value === null ? 'null' : undefined}>
            {group.value === null ? 'NULL' : cellText(group.value)}
          </strong>
          <span
            className="badge grid-group-count"
            title={t('workspace.results.groupCount', { count: group.count })}
          >
            {group.count.toLocaleString(locale)}
          </span>
        </div>
      </div>
      <div className="grid-cell grid-number" style={{ width: NUMBER_WIDTH }} />
      {cols.map((i) => (
        <div key={i} className={`grid-cell kind-${columns[i].kind}`} style={{ width: widths[i] }}>
          {formulas[i] && (
            <span className="grid-group-sum" title={t(`workspace.results.formulas.${formulas[i]}`)}>
              {formatAggregate(aggregate(formulas[i], rows, group.rows, i))}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

/** Actions d'une cellule, lues au moment de l'événement (voir `cellHandlers`). */
interface CellHandlers {
  /** Bouton pressé sur la cellule : sélection (Maj : plage), début d'un glisser. */
  press: (e: React.MouseEvent, visual: number, col: number) => void;
  /** Survol pendant un glisser : la plage s'étend jusqu'à la cellule. */
  hover: (visual: number, col: number) => void;
  edit: (visual: number, real: number, col: number) => void;
  menu: (e: React.MouseEvent, visual: number, col: number) => void;
  link: (visual: number, col: number, anchor: HTMLElement) => void;
  view: (real: number, col: number) => void;
  download: (real: number, col: number) => void;
  /** Booléen modifiable : la case se coche ou se décoche d'un clic. */
  toggle: (real: number, col: number) => void;
}

interface CellProps {
  value: CellValue;
  kind: ColumnMeta['kind'];
  /** Date avec fuseau : montrée dans celui du poste, la valeur stockée en infobulle. */
  zoned?: boolean;
  width: number;
  /** Cellule active (contour). */
  selected: boolean;
  /** Dans la plage sélectionnée de plusieurs cellules (fond). */
  inRange?: boolean;
  /** Texte cherché (préparé), surligné dans la cellule. */
  needle: string | null;
  exact: boolean;
  /** Valeur modifiée, pas encore appliquée. */
  edited?: boolean;
  /** Ligne ajoutée, valeur non saisie : celle par défaut de la base. */
  fallback?: boolean;
  /** Mise en forme conditionnelle (`lib/gridFormat.ts`). */
  format?: CellFormat | null;
  /** Position : ligne affichée, ligne réelle, colonne (passées aux gestionnaires). */
  visual: number;
  real: number;
  col: number;
  handlers: RefObject<CellHandlers | null>;
  /** Clé étrangère : ouvre l'enregistrement lié (bouton à gauche de la valeur). */
  link?: boolean;
  /** Valeur binaire ou texte long : ouvre la visionneuse (bouton à gauche de l'aperçu). */
  view?: boolean;
  viewKind?: 'binary' | 'text';
  /** Valeur binaire : enregistre le contenu dans un fichier (second bouton). */
  download?: boolean;
  /** Valeur binaire courte en hexadécimal sans `0x` (Oracle, comme SQL Developer). */
  bareHex?: boolean;
  /** Booléen modifiable : la case se coche ou se décoche d'un clic. */
  toggle?: boolean;
  /** Libellé du code (énumération décrite par un commentaire ou un CHECK). */
  enumLabel?: string;
  /** Valeur masquée par le moteur (masquage des données). */
  masked?: boolean;
}

/** Même mise en forme (objets recréés à chaque calcul : comparés champ par champ). */
const sameFormat = (a: CellFormat | null | undefined, b: CellFormat | null | undefined) =>
  a === b ||
  (!!a &&
    !!b &&
    a.tone === b.tone &&
    a.bold === b.bold &&
    a.bar?.part === b.bar?.part &&
    a.bar?.tone === b.bar?.tone &&
    a.scale?.part === b.scale?.part &&
    a.scale?.tone === b.scale?.tone);

/** Cellule redessinée seulement si l'une de ses valeurs change. */
const Cell = memo(CellView, (a, b) => {
  for (const key of Object.keys(a) as (keyof CellProps)[]) {
    if (key === 'format' ? !sameFormat(a.format, b.format) : a[key] !== b[key]) return false;
  }
  return Object.keys(a).length === Object.keys(b).length;
});

function CellView({
  value,
  kind,
  width,
  selected,
  inRange,
  needle,
  exact,
  edited,
  fallback,
  format,
  visual,
  real,
  col,
  handlers,
  link,
  view,
  viewKind = 'binary',
  zoned,
  download,
  toggle,
  bareHex = false,
  enumLabel,
  masked,
}: CellProps) {
  const t = useT();
  const text = fallback
    ? t('workspace.edit.default')
    : value === null
      ? 'NULL'
      : typeof value === 'boolean'
        ? value
          ? 'true'
          : 'false'
        : zoned && typeof value === 'string'
          ? inTimeZone(value)
          : String(value);
  const long = text.length * 7 > width;
  // Valeur binaire : courte (64 octets au plus), son hexadécimal comme dans SQL Developer
  // (empreinte, GUID en RAW(16)…) ; plus longue, sa nature et sa taille (hexadécimal en
  // infobulle). La nature et la taille restent dans l'infobulle d'une valeur courte.
  const blob = kind === 'binary' && typeof value === 'string' ? previewInfo(value) : null;
  const family = blob ? blobFamily(blob.kind) : null;
  const blobSummary = blob
    ? `${t(`workspace.blob.kinds.${blob.kind}`)} · ${byteSize(blob.size, currentLocale(), [
        t('workspace.blob.units.b'),
        t('workspace.blob.units.kb'),
        t('workspace.blob.units.mb'),
        t('workspace.blob.units.gb'),
      ])}`
    : null;
  const shortHex = blob && typeof value === 'string' ? shortBinaryText(value, bareHex) : null;
  const blobLabel = shortHex ?? blobSummary;
  const zonedHint =
    zoned && typeof value === 'string' && text !== value
      ? t('workspace.results.zonedHint', { zone: localTimeZone(), value: String(value) })
      : undefined;
  const shown = blobLabel ?? (text.length > 500 ? `${text.slice(0, 500)}…` : text);
  const ranges = needle && value !== null ? findRanges(shown, needle, exact) : [];
  const content = ranges.length ? <Marked text={shown} ranges={ranges} /> : shown;
  return (
    <div
      className={`grid-cell kind-${kind}${value === null || fallback ? ' null' : ''}${selected ? ' selected' : ''}${inRange ? ' in-range' : ''}${ranges.length ? ' found' : ''}${typeof value === 'boolean' ? ` bool-${value}` : ''}${edited ? ' edited' : ''}${link || view ? ' has-link' : ''}${masked ? ' masked' : ''}${formatClass(format)}`}
      style={formatStyle(width, format)}
      title={
        (enumLabel ? `${text} = ${enumLabel}` : undefined) ??
        zonedHint ??
        (blob ? (shortHex !== null ? blobSummary! : text) : long ? text.slice(0, 2000) : undefined)
      }
      onMouseDown={(e) => handlers.current?.press(e, visual, col)}
      onMouseEnter={() => handlers.current?.hover(visual, col)}
      onDoubleClick={() => handlers.current?.edit(visual, real, col)}
      onContextMenu={(e) => handlers.current?.menu(e, visual, col)}
    >
      {link && (
        <button
          type="button"
          className="cell-link"
          title={t('workspace.results.linkedHint')}
          aria-label={t('workspace.results.linkedHint')}
          // Astuce React : sans `stopPropagation`, le clic sélectionnerait aussi la cellule
          // (et le double-clic ouvrirait la saisie).
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            handlers.current?.link(visual, col, e.currentTarget.parentElement ?? e.currentTarget);
          }}
        >
          <ArrowUpRight size={12} />
        </button>
      )}
      {!link && view && (
        <button
          type="button"
          className="cell-link"
          title={t(viewKind === 'text' ? 'workspace.text.open' : 'workspace.blob.open')}
          aria-label={t(viewKind === 'text' ? 'workspace.text.open' : 'workspace.blob.open')}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            handlers.current?.view(real, col);
          }}
        >
          {viewKind === 'text' ? (
            <FileText size={12} />
          ) : family ? (
            <BlobIcon family={family} />
          ) : (
            <Binary size={12} />
          )}
        </button>
      )}
      {download && (
        <button
          type="button"
          className="cell-link cell-download"
          title={t('workspace.blob.download')}
          aria-label={t('workspace.blob.download')}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            handlers.current?.download(real, col);
          }}
        >
          <Download size={12} />
        </button>
      )}
      {/* Avec un bouton, la valeur a son propre élément pour garder ses points de suspension. */}
      {typeof value === 'boolean' && !fallback ? (
        <span
          className={`cell-check${value ? ' on' : ''}${toggle ? ' editable' : ''}`}
          role="checkbox"
          aria-checked={value}
          aria-label={text}
          onMouseDown={(e) => {
            handlers.current?.press(e, visual, col);
            if (toggle) e.stopPropagation();
          }}
          onDoubleClick={(e) => toggle && e.stopPropagation()}
          onClick={(e) => {
            if (!toggle) return;
            e.stopPropagation();
            handlers.current?.toggle(real, col);
          }}
        >
          {value && <Check size={11} strokeWidth={3} />}
        </span>
      ) : link || view || enumLabel ? (
        <span className="cell-text">{content}</span>
      ) : (
        content
      )}
      {enumLabel && <span className="cell-enum">{enumLabel}</span>}
    </div>
  );
}

/** Variable du thème de chaque couleur de mise en forme (comme `.fmt-tone-*`). */
const TONE_VARS: Record<Tone, string> = {
  red: 'var(--error)',
  orange: 'var(--warn)',
  yellow: 'var(--chart-4)',
  green: 'var(--ok)',
  blue: 'var(--info)',
  purple: 'var(--chart-7)',
  gray: 'var(--text-faint)',
};

/** Classes de la mise en forme conditionnelle d'une cellule. */
function formatClass(format: CellFormat | null | undefined): string {
  if (!format) return '';
  let out = format.tone ? ` fmt fmt-tone-${format.tone}` : format.scale ? ' fmt-scale' : '';
  if (format.bar) out += ' fmt-bar';
  if (format.bold) out += ' fmt-bold';
  return out;
}

/** Largeur, et barre ou échelle (variables CSS lues par `.fmt-bar` et `.fmt-scale`). */
function formatStyle(width: number, format: CellFormat | null | undefined): React.CSSProperties {
  const style: Record<string, string | number> = { width };
  if (format?.bar) {
    style['--bar'] = `${Math.round(format.bar.part * 100)}%`;
    style['--bar-color'] = TONE_VARS[format.bar.tone];
  }
  if (format?.scale && !format.tone) {
    style['--scale'] = `${Math.round(8 + format.scale.part * 47)}%`;
    style['--scale-color'] = TONE_VARS[format.scale.tone];
  }
  return style as React.CSSProperties;
}

/** Texte avec ses correspondances surlignées. */
function Marked({ text, ranges }: { text: string; ranges: [number, number][] }) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  ranges.forEach(([from, to], i) => {
    if (from > at) parts.push(text.slice(at, from));
    parts.push(
      <mark key={i} className="grid-mark">
        {text.slice(from, to)}
      </mark>,
    );
    at = to;
  });
  if (at < text.length) parts.push(text.slice(at));
  return <>{parts}</>;
}
