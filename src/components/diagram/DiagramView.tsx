import { AnimatePresence, motion } from 'motion/react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  Boxes,
  CircleCheck,
  Download,
  FileCode2,
  FileImage,
  LayoutGrid,
  Maximize,
  Minus,
  Plus,
  RefreshCw,
  Pencil,
  Redo2,
  Table2,
  Trash2,
  Undo2,
  TriangleAlert,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { openSource, showData } from '../../lib/actions';
import { backend } from '../../lib/backend';
import {
  dropRelation,
  dropTablesFromDiagram,
  exportCreationScript,
  sessionIdOf,
} from '../../lib/diagramActions';
import { hasMod, matchesShortcut, shortcutText, withShortcut } from '../../lib/shortcuts';
import { onSchemaChanged } from '../../lib/schemaEvents';
import { align, ALIGNMENTS, canAlign, type Alignment } from '../../lib/diagram/align';
import { diagramSvg, type ExportNode } from '../../lib/diagram/svg';
import { centeredView, validationIssues } from '../../lib/diagram/validation';
import {
  autoLayout,
  bounds,
  HEADER_HEIGHT,
  MAX_ROWS,
  NODE_WIDTH,
  relationPath,
  rowCenter,
  shownHeight,
} from '../../lib/diagram/layout';
import { useDiagramPreview } from '../../lib/diagramPreview';
import type { ColumnInfo, DiagramNode, Provider, Relation } from '../../lib/types';
import { useDiagramHistory } from '../../store/diagramHistory';
import { useDiagrams } from '../../store/diagrams';
import { useSessions } from '../../store/sessions';
import type { SessionTab } from '../../store/tabs';
import { registerDropTarget, useObjectDrag } from '../../store/objectDrag';
import { notify } from '../../store/toasts';
import { useUi } from '../../store/ui';
import { openMenu } from '../Menu';
import { Empty, Spinner } from '../ui';
import { AddTablesPanel } from './AddTablesPanel';
import { DiagramNodeView, EdgeView, type NodeEvents } from './DiagramNodeView';
import { ValidationPanel } from './ValidationPanel';
import type { DiagramRow } from './NodeBody';
import { canvasMeasure, iconMarkup, svgToPng, themePalette } from './exportImage';

/** Tables d'un schéma à lire au-delà desquelles tout le schéma est lu en une requête. */
const BULK_THRESHOLD = 10;
const NO_NODES: DiagramNode[] = [];
const NO_ROWS: DiagramRow[] = [];
const keyOf = (n: { schema: string; name: string }) => `${n.schema}.${n.name}`;
const ALIGN_ICONS: Record<Alignment, typeof AlignStartVertical> = {
  left: AlignStartVertical,
  center: AlignCenterVertical,
  right: AlignEndVertical,
  top: AlignStartHorizontal,
  middle: AlignCenterHorizontal,
  bottom: AlignEndHorizontal,
  'distribute-x': AlignHorizontalDistributeCenter,
  'distribute-y': AlignVerticalDistributeCenter,
};
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

interface View {
  x: number;
  y: number;
  zoom: number;
}

/**
 * Diagramme d'une feuille : tables et vues (colonnes, clés), relations tracées d'une clé
 * étrangère à la colonne référencée. Les tables se déplacent à la souris (position
 * enregistrée), le fond se fait glisser, Ctrl (⌘) + molette zoome.
 *
 * Astuce React : le plan est un seul `transform` (translation + échelle) sur un conteneur ;
 * les tables y sont placées en coordonnées du plan, sans recalcul au zoom.
 */
export function DiagramView({
  tab,
  diagramId,
  provider,
  visible,
}: {
  tab: SessionTab;
  diagramId: string;
  provider: Provider;
  visible: boolean;
}) {
  const t = useT();
  const diagram = useDiagrams((s) => s.list.find((d) => d.id === diagramId));
  const connected = useSessions((s) => s.byTab[tab.id]?.status === 'connected');
  // Colonnes lues dans la base, par table ; `missing` : table absente de la base.
  const [columns, setColumns] = useState<Record<string, ColumnInfo[] | 'error' | 'missing'>>({});
  // Diagramme créé depuis un EDMX : ses colonnes et relations, affichées en attendant la base
  // puis comparées à elle.
  const preview = useDiagramPreview(diagramId);
  const [relations, setRelations] = useState<Record<string, Relation[]>>({});
  const [view, setView] = useState<View>({ x: 40, y: 40, zoom: 1 });
  // Tables sélectionnées (clés « schéma.nom ») : clic, Ctrl (⌘) ou Maj + clic, cadre.
  const [selected, setSelected] = useState<string[]>([]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  /** Cadre de sélection en cours (Maj + glisser le fond), en coordonnées du plan. */
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(
    null,
  );
  // Relation sélectionnée (clic sur sa liaison) : une table ou une relation à la fois.
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // Panneau des écarts avec la base (diagramme d'un EDMX) et écart affiché.
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [issueIndex, setIssueIndex] = useState(-1);
  // Vue qui glisse jusqu'à une table (transition CSS le temps du déplacement).
  const [gliding, setGliding] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);
  const loading = useRef(new Set<string>());
  const fitted = useRef(false);
  const nodes = diagram?.nodes ?? NO_NODES;

  // Structure des tables et relations des schémas : chargées une fois chacune. Beaucoup de
  // tables d'un même schéma (diagramme d'un EDMX…) : tout le schéma en une requête et un seul
  // rendu, plutôt qu'une requête (et un rendu) par table.
  useEffect(() => {
    const sessionId = sessionIdOf(tab.id);
    if (!sessionId) return;
    const toLoad = new Map<string, DiagramNode[]>();
    for (const node of nodes) {
      const key = keyOf(node);
      if (columns[key] || loading.current.has(key)) continue;
      loading.current.add(key);
      toLoad.set(node.schema, [...(toLoad.get(node.schema) ?? []), node]);
    }
    const store = (entries: [string, ColumnInfo[] | 'error' | 'missing'][]) =>
      setColumns((m) => ({ ...m, ...Object.fromEntries(entries) }));
    for (const [schema, list] of toLoad) {
      if (list.length >= BULK_THRESHOLD) {
        backend
          .schemaColumns(sessionId, schema)
          .then((tables) => {
            const found = new Map(tables.map((x) => [x.table, x.columns]));
            store(list.map((n) => [keyOf(n), found.get(n.name) ?? 'missing']));
          })
          .catch(() => store(list.map((n) => [keyOf(n), 'error'])))
          .finally(() => list.forEach((n) => loading.current.delete(keyOf(n))));
        continue;
      }
      for (const node of list)
        backend
          .columns(sessionId, node.schema, node.name)
          .then((cols) => store([[keyOf(node), cols.length ? cols : 'missing']]))
          .catch(() => store([[keyOf(node), 'error']]))
          .finally(() => loading.current.delete(keyOf(node)));
    }
    for (const schema of new Set(nodes.map((n) => n.schema))) {
      const key = `relations|${schema}`;
      if (relations[schema] || loading.current.has(key)) continue;
      loading.current.add(key);
      backend
        .relations(sessionId, schema)
        .catch(() => [])
        .then((list) => setRelations((m) => ({ ...m, [schema]: list })))
        .finally(() => loading.current.delete(key));
    }
  }, [tab.id, nodes, connected, columns, relations]);

  /**
   * Colonnes affichées par table : celles de la base, sinon de l'EDMX en attendant ; une fois
   * la base lue, comparées à l'EDMX. Calculées à partir des noms des tables seulement (pas de
   * leurs positions) : les tableaux restent les mêmes pendant un déplacement (`NodeBody`).
   */
  const nodeKeys = nodes.map(keyOf).join('\n');
  const shown = useMemo(() => {
    const out = new Map<
      string,
      { rows: DiagramRow[]; status: 'pending' | 'ok' | 'missing' | 'error' }
    >();
    for (const key of nodeKeys ? nodeKeys.split('\n') : []) {
      const db = columns[key];
      const expected = preview?.columns[key];
      if (!Array.isArray(db)) {
        out.set(key, { rows: expected ?? [], status: db ?? 'pending' });
        continue;
      }
      if (!expected) {
        out.set(key, { rows: db, status: 'ok' });
        continue;
      }
      const inModel = new Set(expected.map((c) => c.name));
      const inDb = new Set(db.map((c) => c.name));
      out.set(key, {
        status: 'ok',
        rows: [
          ...db.map((c): DiagramRow => (inModel.has(c.name) ? c : { ...c, state: 'added' })),
          ...expected
            .filter((c) => !inDb.has(c.name))
            .map((c): DiagramRow => ({ ...c, state: 'missing' })),
        ],
      });
    }
    return out;
  }, [nodeKeys, columns, preview]);

  /** Résultat de la comparaison avec l'EDMX (diagramme créé depuis un EDMX). */
  const validation = useMemo(() => {
    if (!preview) return null;
    let pending = 0;
    let columnsMissing = 0;
    let columnsAdded = 0;
    const tablesMissing: string[] = [];
    const concerned: string[] = [];
    for (const [key, s] of shown) {
      if (!preview.columns[key]) continue;
      if (s.status === 'pending') pending++;
      else if (s.status === 'missing') {
        tablesMissing.push(key);
        concerned.push(key);
      } else if (s.status === 'ok') {
        const missing = s.rows.filter((r) => r.state === 'missing').length;
        columnsMissing += missing;
        columnsAdded += s.rows.filter((r) => r.state === 'added').length;
        if (missing) concerned.push(key);
      }
    }
    return { pending, tablesMissing, columnsMissing, columnsAdded, concerned };
  }, [shown, preview]);

  /** Écarts listés par le panneau, dans l'ordre de lecture du diagramme. */
  const issues = useMemo(
    () =>
      preview
        ? validationIssues(
            shown,
            (key) => !!preview.columns[key],
            new Map(nodes.map((n) => [keyOf(n), n])),
          )
        : [],
    [shown, preview, nodes],
  );

  // Relations : celles de la base, sinon (en attendant) celles de l'EDMX ; une relation de
  // l'EDMX vers ou depuis une table absente de la base reste affichée.
  const shownRelations = useMemo(() => {
    const out: Record<string, Relation[]> = {};
    for (const r of preview?.relations ?? []) (out[r.schema] ??= []).push(r);
    const absent = (schema: string, name: string) => columns[keyOf({ schema, name })] === 'missing';
    for (const [schema, list] of Object.entries(relations))
      out[schema] = [
        ...list,
        ...(out[schema] ?? []).filter(
          (r) => absent(r.schema, r.table) || absent(r.refSchema, r.refTable),
        ),
      ];
    return out;
  }, [preview, relations, columns]);

  const columnsOf = useCallback((node: DiagramNode) => shown.get(keyOf(node))?.rows ?? [], [shown]);
  const heightOf = useCallback(
    (node: DiagramNode) => shownHeight(columnsOf(node).length),
    [columnsOf],
  );

  // Relations dont les deux tables sont sur le diagramme.
  const edges = useMemo(() => {
    const byKey = new Map(nodes.map((n) => [keyOf(n), n]));
    const rowOf = (node: DiagramNode, column: string) =>
      Math.min(
        MAX_ROWS,
        Math.max(
          -1,
          columnsOf(node).findIndex((c) => c.name === column),
        ),
      );
    return Object.values(shownRelations)
      .flat()
      .flatMap((r) => {
        const from = byKey.get(keyOf({ schema: r.schema, name: r.table }));
        const to = byKey.get(keyOf({ schema: r.refSchema, name: r.refTable }));
        if (!from || !to) return [];
        return [
          {
            id: `${r.schema}.${r.table}.${r.name}`,
            from: keyOf(from),
            to: keyOf(to),
            relation: r,
            title: `${r.name} : ${r.table} (${r.columns.join(', ')}) → ${r.refTable} (${r.refColumns.join(', ')})`,
            path: relationPath(from, rowOf(from, r.columns[0]), to, rowOf(to, r.refColumns[0])),
          },
        ];
      });
  }, [nodes, shownRelations, columnsOf]);

  const foreignKeys = useMemo(() => {
    const set = new Set<string>();
    for (const r of Object.values(shownRelations).flat())
      for (const c of r.columns) set.add(`${r.schema}.${r.table}.${c}`);
    return set;
  }, [shownRelations]);

  const fit = useCallback(() => {
    const el = canvasRef.current;
    if (!el || !nodes.length) return;
    const { width, height } = el.getBoundingClientRect();
    if (!width || !height) return;
    const box = bounds(nodes.map((n) => ({ x: n.x, y: n.y, height: heightOf(n) })));
    const zoom = clamp(Math.min((width - 80) / box.width, (height - 80) / box.height), 0.2, 1.2);
    setView({
      zoom,
      x: (width - box.width * zoom) / 2 - box.x * zoom,
      y: (height - box.height * zoom) / 2 - box.y * zoom,
    });
  }, [nodes, heightOf]);

  // Première ouverture : ajusté quand la structure de toutes les tables est connue.
  // (Colonnes de l'EDMX comprises : un diagramme d'EDMX s'ajuste sans attendre la base.)
  const allLoaded =
    nodes.length > 0 &&
    nodes.every((n) => {
      const s = shown.get(keyOf(n));
      return !!s && (s.status !== 'pending' || s.rows.length > 0);
    });
  useLayoutEffect(() => {
    if (visible && allLoaded && !fitted.current) {
      fitted.current = true;
      fit();
    }
  }, [visible, allLoaded, fit]);

  // Molette : déplacement, ou zoom autour du pointeur avec Ctrl (⌘). Écouteur non passif
  // pour empêcher le défilement de la page.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      // Panneau ouvert sur le plan (« Tables et vues ») : la molette fait défiler sa liste.
      if ((e.target as Element | null)?.closest('.diagram-panel')) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const rect = el.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        setView((v) => {
          const zoom = clamp(v.zoom * Math.exp(-e.deltaY * 0.0015), 0.15, 2.5);
          return {
            zoom,
            x: px - ((px - v.x) * zoom) / v.zoom,
            y: py - ((py - v.y) * zoom) / v.zoom,
          };
        });
      } else {
        setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  /** Écart du panneau : sa table sélectionnée, la vue glisse pour la centrer. */
  const goToIssue = (index: number) => {
    const issue = issues[index];
    const node = issue && nodes.find((n) => keyOf(n) === issue.key);
    const el = canvasRef.current;
    if (!node || !el) return;
    // Centrée dans la partie du canevas que le panneau (à droite) ne couvre pas.
    const { width: full, height } = el.getBoundingClientRect();
    const panel = el.querySelector('.diagram-panel.right')?.getBoundingClientRect().width ?? 0;
    const width = Math.max(full / 2, full - panel - 20);
    setIssueIndex(index);
    select([issue.key]);
    setGliding(true);
    setView((v) =>
      centeredView(v, { x: node.x, y: node.y, height: heightOf(node) }, { width, height }),
    );
    window.setTimeout(() => setGliding(false), 320);
  };

  const zoomBy = (factor: number) => {
    const el = canvasRef.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setView((v) => {
      const zoom = clamp(v.zoom * factor, 0.15, 2.5);
      return {
        zoom,
        x: width / 2 - ((width / 2 - v.x) * zoom) / v.zoom,
        y: height / 2 - ((height / 2 - v.y) * zoom) / v.zoom,
      };
    });
  };

  // Modification annulable : l'état précédent part dans l'historique du diagramme.
  const history = useDiagramHistory;
  const canUndo = history((s) => !!s.byId[diagramId]?.past.length);
  const canRedo = history((s) => !!s.byId[diagramId]?.future.length);
  const currentNodes = () => useDiagrams.getState().list.find((x) => x.id === diagramId)?.nodes;
  const setNodes = (next: DiagramNode[]) => {
    history.getState().record(diagramId, currentNodes() ?? []);
    useDiagrams.getState().update(diagramId, { nodes: next });
  };
  const undo = () => history.getState().undo(diagramId);
  const redo = () => history.getState().redo(diagramId);

  // Table ou vue glissée depuis l'arborescence de la même connexion : ajoutée là où elle est
  // déposée (sélectionnée si elle est déjà sur le diagramme). Les valeurs courantes sont lues
  // par une référence, sans redéclarer la cible à chaque rendu.
  const dropTarget = `diagram:${diagramId}`;
  const dropOver = useObjectDrag((s) => s.over === dropTarget);
  const current = useRef({ view, visible, connected });
  useLayoutEffect(() => {
    current.current = { view, visible, connected };
  });
  useEffect(() => {
    return registerDropTarget(
      dropTarget,
      (d) =>
        d.tabId === tab.id &&
        current.current.visible &&
        current.current.connected &&
        (d.object.kind === 'table' || d.object.kind === 'view'),
      (d, clientX, clientY) => {
        const rect = canvasRef.current?.getBoundingClientRect();
        if (!rect) return false;
        const { view: v } = current.current;
        const key = keyOf(d.object);
        const list = useDiagrams.getState().list.find((x) => x.id === diagramId)?.nodes ?? [];
        if (!list.some((n) => keyOf(n) === key)) {
          const node: DiagramNode = {
            schema: d.object.schema,
            name: d.object.name,
            kind: d.object.kind === 'view' ? 'view' : 'table',
            x: Math.round((clientX - rect.left - v.x) / v.zoom - NODE_WIDTH / 2),
            y: Math.round((clientY - rect.top - v.y) / v.zoom - HEADER_HEIGHT / 2),
          };
          useDiagramHistory.getState().record(diagramId, list);
          useDiagrams.getState().update(diagramId, { nodes: [...list, node] });
        }
        setSelected([key]);
        setSelectedEdge(null);
        return true;
      },
    );
  }, [dropTarget, diagramId, tab.id]);

  const layout = () => {
    const positions = autoLayout(
      nodes.map((n) => ({ id: keyOf(n), height: heightOf(n) })),
      edges.map((e) => [e.from, e.to] as [string, string]),
    );
    setNodes(nodes.map((n) => ({ ...n, ...positions[keyOf(n)] })));
    requestAnimationFrame(() => fitted.current && fit());
  };

  const refresh = () => {
    loading.current.clear();
    setColumns({});
    setRelations({});
  };

  // Structure changée par une fenêtre de conception (clé étrangère ajoutée…) : relations du
  // schéma et colonnes de la table relues.
  useEffect(() => {
    return onSchemaChanged(({ tabId, schema, table }) => {
      if (tabId !== tab.id) return;
      const without = <T,>(m: Record<string, T>, key: string) => {
        if (!(key in m)) return m;
        const next = { ...m };
        delete next[key];
        return next;
      };
      setRelations((m) => without(m, schema));
      if (table) setColumns((m) => without(m, keyOf({ schema, name: table })));
    });
  }, [tab.id]);

  /**
   * Nouvelle relation : glisser le rond d'une colonne (la future clé étrangère) jusqu'à une
   * colonne d'une autre table, ou son en-tête (sa clé primaire). Le concepteur de la table
   * s'ouvre alors sur la clé à créer (actions, script SQL).
   */
  const [linking, setLinking] = useState<{
    from: { key: string; column: string; x: number; y: number };
    x: number;
    y: number;
    target: { key: string; column: string | null } | null;
  } | null>(null);
  const startLink = (e: React.PointerEvent, nodeKey: string, column: string, row: number) => {
    const node = nodes.find((n) => keyOf(n) === nodeKey);
    if (e.button !== 0 || !node) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const v = view;
    const world = (ev: PointerEvent) => ({
      x: (ev.clientX - rect.left - v.x) / v.zoom,
      y: (ev.clientY - rect.top - v.y) / v.zoom,
    });
    const from = {
      key: keyOf(node),
      column,
      x: node.x + NODE_WIDTH,
      y: rowCenter(node.y, row),
    };
    const targetAt = (ev: PointerEvent) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const rowEl = el?.closest<HTMLElement>('[data-link-column]');
      const nodeEl = rowEl ?? el?.closest<HTMLElement>('[data-link-node]');
      const key = nodeEl?.dataset.linkNode;
      const target = nodes.find((n) => keyOf(n) === key);
      // Une vue ne peut pas être référencée ; une colonne ne se référence pas elle-même.
      if (!target || target.kind !== 'table') return null;
      const targetColumn = rowEl?.dataset.linkColumn ?? null;
      if (key === from.key && (targetColumn === column || targetColumn === null)) return null;
      return { key: key!, column: targetColumn };
    };
    const move = (ev: PointerEvent) => setLinking({ from, ...world(ev), target: targetAt(ev) });
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setLinking(null);
      const target = targetAt(ev);
      if (!target) return;
      const dest = nodes.find((n) => keyOf(n) === target.key)!;
      const refColumns = target.column
        ? [target.column]
        : columnsOf(dest)
            .filter((c) => c.primaryKey)
            .map((c) => c.name);
      useUi.getState().open({
        kind: 'table',
        tabId: tab.id,
        schema: node.schema,
        table: node.name,
        foreignKey: { columns: [column], refSchema: dest.schema, refTable: dest.name, refColumns },
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    setLinking({ from, x: from.x, y: from.y, target: null });
  };

  const select = (keys: string[], edge: string | null = null) => {
    setSelected(keys);
    setSelectedEdge(edge);
  };
  /** Tables retirées du diagramme (une seule étape d'historique). */
  /** Tables sélectionnées alignées (une seule étape d'historique). */
  const alignSelection = (alignment: Alignment) => {
    const positions = align(
      nodes
        .filter((n) => selectedSet.has(keyOf(n)))
        .map((n) => ({ id: keyOf(n), x: n.x, y: n.y, width: NODE_WIDTH, height: heightOf(n) })),
      alignment,
    );
    setNodes(nodes.map((n) => ({ ...n, ...positions[keyOf(n)] })));
  };
  /** Entrées de menu des alignements, selon le nombre de tables sélectionnées. */
  const alignItems = () =>
    ALIGNMENTS.map((alignment, i) => {
      const Icon = ALIGN_ICONS[alignment];
      return [
        // Séparateurs : horizontal, vertical, répartition.
        i === 3 || i === 6 ? '-' : null,
        {
          label: t(`diagram.align.${alignment}`),
          icon: <Icon size={15} />,
          disabled: !canAlign(alignment, selected.length),
          onClick: () => alignSelection(alignment),
        },
      ] as const;
    }).flat();
  const removeNodes = (keys: string[]) => {
    setNodes(nodes.filter((n) => !keys.includes(keyOf(n))));
    setSelected([]);
  };
  /** Tables (pas les vues) supprimées de la base, après confirmation. */
  const dropNodes = (list: DiagramNode[]) =>
    void dropTablesFromDiagram(
      tab.id,
      provider,
      list.filter((n) => n.kind === 'table').map((n) => ({ schema: n.schema, name: n.name })),
    );

  /**
   * mod+Z / mod+Y (⌘⇧Z) : annuler / rétablir ; mod+A : tout sélectionner. Suppr (⌫ sur
   * macOS) : tables sélectionnées retirées du diagramme, ou relation sélectionnée supprimée
   * de la base ; Maj+Suppr (⌘⌫) : tables sélectionnées supprimées de la base. Les deux
   * suppressions en base demandent confirmation, script affiché.
   */
  const onKeyDown = (e: KeyboardEvent) => {
    const chosen = nodes.filter((n) => selectedSet.has(keyOf(n)));
    const edge = edges.find((x) => x.id === selectedEdge);
    if (matchesShortcut(e, 'undo')) undo();
    else if (matchesShortcut(e, 'redo')) redo();
    else if (matchesShortcut(e, 'selectAll') && nodes.length) select(nodes.map(keyOf));
    else if (matchesShortcut(e, 'removeSelection')) {
      if (chosen.length) removeNodes(chosen.map(keyOf));
      else if (edge && connected) dropRelation(tab.id, provider, edge.relation);
      else return;
    } else if (
      matchesShortcut(e, 'dropTable') &&
      chosen.some((n) => n.kind === 'table') &&
      connected
    ) {
      dropNodes(chosen);
    } else if (e.key === 'Escape' && (selected.length || selectedEdge)) {
      select([]);
    } else return;
    e.preventDefault();
  };

  // Touches écoutées sur la fenêtre tant que le diagramme est affiché : un bouton désactivé
  // (Annuler, une fois l'historique vide) rend le focus au document, hors du diagramme.
  // Astuce React : l'écouteur est posé une fois et appelle la dernière version du gestionnaire,
  // gardée dans une référence, plutôt que d'être reposé à chaque rendu.
  const rootRef = useRef<HTMLDivElement>(null);
  const keyHandler = useRef(onKeyDown);
  useLayoutEffect(() => {
    keyHandler.current = onKeyDown;
  });
  useEffect(() => {
    if (!visible) return;
    const listener = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const ui = useUi.getState();
      if (ui.dialog || ui.confirmation) return;
      // Ailleurs (arborescence…) ou dans une saisie (panneau des tables) : pas pour nous.
      if (target !== document.body && !rootRef.current?.contains(target)) return;
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
      keyHandler.current(e);
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [visible]);

  const edgeMenu = (e: React.MouseEvent, edge: (typeof edges)[number]) => {
    e.preventDefault();
    select([], edge.id);
    const r = edge.relation;
    openMenu(e, [
      `#${r.name}`,
      {
        label: t('diagram.relation.edit'),
        icon: <Pencil size={15} />,
        disabled: !connected,
        onClick: () =>
          useUi.getState().open({
            kind: 'table',
            tabId: tab.id,
            schema: r.schema,
            table: r.table,
            tab: 'foreign-keys',
          }),
      },
      '-',
      {
        label: t('diagram.relation.drop'),
        icon: <Trash2 size={15} />,
        shortcut: shortcutText('removeSelection', t),
        danger: true,
        disabled: !connected,
        onClick: () => dropRelation(tab.id, provider, r),
      },
    ]);
  };

  /**
   * Glisser : les tables sélectionnées par l'en-tête de l'une d'elles, un cadre de sélection
   * avec Maj ou Ctrl (⌘) sur le fond, sinon le plan.
   */
  const drag = useRef<
    | { kind: 'pan'; px: number; py: number; x: number; y: number }
    | {
        kind: 'node';
        px: number;
        py: number;
        /** Tables avant le déplacement : une seule étape d'historique par geste. */
        before: DiagramNode[];
        /** Position de départ de chaque table déplacée. */
        starts: Map<string, { x: number; y: number }>;
        /** Simple clic sur une table d'une sélection multiple : elle seule, au lâcher. */
        only?: string;
      }
    | { kind: 'marquee'; px: number; py: number; x: number; y: number; base: string[] }
    | null
  >(null);
  const toWorld = (clientX: number, clientY: number) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return {
      x: (clientX - rect.left - view.x) / view.zoom,
      y: (clientY - rect.top - view.y) / view.zoom,
    };
  };
  const onPointerDown = (e: React.PointerEvent, node?: DiagramNode) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const toggle = e.shiftKey || hasMod(e);
    if (node) {
      const key = keyOf(node);
      const next = toggle
        ? selectedSet.has(key)
          ? selected.filter((k) => k !== key)
          : [...selected, key]
        : selectedSet.has(key)
          ? selected
          : [key];
      select(next);
      // Table retirée de la sélection : rien à déplacer.
      const moving = next.includes(key) ? new Set(next) : new Set<string>();
      drag.current = {
        kind: 'node',
        px: e.clientX,
        py: e.clientY,
        before: nodes,
        starts: new Map(
          nodes.filter((n) => moving.has(keyOf(n))).map((n) => [keyOf(n), { x: n.x, y: n.y }]),
        ),
        only: !toggle && next.length > 1 ? key : undefined,
      };
    } else if (toggle) {
      const start = toWorld(e.clientX, e.clientY);
      drag.current = {
        kind: 'marquee',
        px: e.clientX,
        py: e.clientY,
        ...start,
        base: hasMod(e) ? selected : [],
      };
      setMarquee({ ...start, w: 0, h: 0 });
    } else {
      drag.current = { kind: 'pan', px: e.clientX, py: e.clientY, x: view.x, y: view.y };
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.px;
    const dy = e.clientY - d.py;
    if (d.kind === 'pan') {
      setView((v) => ({ ...v, x: d.x + dx, y: d.y + dy }));
      return;
    }
    if (d.kind === 'marquee') {
      // Tables touchées par le cadre, ajoutées à la sélection de départ (avec Ctrl / ⌘).
      const end = toWorld(e.clientX, e.clientY);
      const box = {
        x: Math.min(d.x, end.x),
        y: Math.min(d.y, end.y),
        w: Math.abs(end.x - d.x),
        h: Math.abs(end.y - d.y),
      };
      setMarquee(box);
      const inside = nodes
        .filter(
          (n) =>
            n.x < box.x + box.w &&
            n.x + NODE_WIDTH > box.x &&
            n.y < box.y + box.h &&
            n.y + heightOf(n) > box.y,
        )
        .map(keyOf);
      select([...new Set([...d.base, ...inside])]);
      return;
    }
    if (!d.starts.size) return;
    // Pendant le geste : affichage seul, l'historique est complété au lâcher.
    useDiagrams.getState().update(diagramId, {
      nodes: (currentNodes() ?? []).map((n) => {
        const start = d.starts.get(keyOf(n));
        return start
          ? {
              ...n,
              x: Math.round(start.x + dx / view.zoom),
              y: Math.round(start.y + dy / view.zoom),
            }
          : n;
      }),
    });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const clicked = Math.abs(e.clientX - d.px) + Math.abs(e.clientY - d.py) < 3;
    if (d.kind === 'node') {
      if (currentNodes() !== d.before) history.getState().record(diagramId, d.before);
      else if (clicked && d.only) select([d.only]);
    } else if (d.kind === 'marquee') {
      setMarquee(null);
    } else if (clicked) {
      // Simple clic sur le fond : sélection effacée.
      select([]);
    }
  };

  const nodeMenu = (e: React.MouseEvent, node: DiagramNode) => {
    const key = keyOf(node);
    // Clic droit dans une sélection de plusieurs tables : actions sur toute la sélection.
    if (selectedSet.has(key) && selected.length > 1) {
      const chosen = nodes.filter((n) => selectedSet.has(keyOf(n)));
      const tables = chosen.filter((n) => n.kind === 'table').length;
      openMenu(e, [
        `#${t('diagram.node.selection', { count: chosen.length })}`,
        {
          label: t('diagram.node.removeMany', { count: chosen.length }),
          shortcut: shortcutText('removeSelection', t),
          onClick: () => removeNodes(chosen.map(keyOf)),
        },
        {
          label: t('diagram.node.dropMany', { count: tables }),
          icon: <Trash2 size={15} />,
          shortcut: shortcutText('dropTable', t),
          danger: true,
          disabled: !connected || !tables,
          onClick: () => dropNodes(chosen),
        },
        '-',
        `#${t('diagram.align.menu')}`,
        ...alignItems(),
      ]);
      return;
    }
    select([key]);
    const object = { schema: node.schema, name: node.name, kind: node.kind };
    openMenu(e, [
      {
        label: t('workspace.tree.menu.showData'),
        icon: <Table2 size={15} />,
        onClick: () => void showData(tab.id, object),
      },
      {
        label: t('workspace.tree.menu.ddl'),
        onClick: () => void openSource(tab.id, object),
      },
      {
        label: node.kind === 'view' ? t('designer.menu.editView') : t('designer.menu.editTable'),
        onClick: () =>
          useUi
            .getState()
            .open(
              node.kind === 'view'
                ? { kind: 'view', tabId: tab.id, schema: node.schema, view: node.name }
                : { kind: 'table', tabId: tab.id, schema: node.schema, table: node.name },
            ),
      },
      '-',
      {
        label: t('diagram.node.remove'),
        shortcut: shortcutText('removeSelection', t),
        onClick: () => removeNodes([key]),
      },
      node.kind === 'table' && {
        label: t('diagram.node.drop'),
        icon: <Trash2 size={15} />,
        shortcut: shortcutText('dropTable', t),
        danger: true,
        disabled: !connected,
        onClick: () => dropNodes([node]),
      },
    ]);
  };

  // Gestionnaires des tables (`DiagramNodeView`, mémorisées) : un objet créé une fois, qui
  // appelle la dernière version des fonctions ci-dessus (gardée dans une référence).
  const latest = useRef<Omit<NodeEvents, 'hover' | 'edgeDown'> | null>(null);
  useLayoutEffect(() => {
    latest.current = {
      pointerDown: onPointerDown,
      pointerMove: onPointerMove,
      pointerUp: onPointerUp,
      menu: nodeMenu,
      open: (node) => void showData(tab.id, { ...node }),
      startLink,
      edgeMenu: (e, id) => {
        const edge = edges.find((x) => x.id === id);
        if (edge) edgeMenu(e, edge);
      },
    };
  });
  const events = useMemo<NodeEvents>(
    () => ({
      pointerDown: (e, node) => latest.current?.pointerDown(e, node),
      pointerMove: (e) => latest.current?.pointerMove(e),
      pointerUp: (e) => latest.current?.pointerUp(e),
      menu: (e, node) => latest.current?.menu(e, node),
      // Fonction de mise à jour d'un état : stable, appelée directement.
      hover: (key) => setHovered(key),
      open: (node) => latest.current?.open(node),
      startLink: (e, key, column, row) => latest.current?.startLink(e, key, column, row),
      edgeDown: (e, id) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        setSelected([]);
        setSelectedEdge(id);
      },
      edgeMenu: (e, id) => latest.current?.edgeMenu(e, id),
    }),
    [],
  );

  /** Image du diagramme entier (pas seulement la partie visible), aux couleurs du thème. */
  const exportImage = async (format: 'png' | 'svg') => {
    if (!diagram) return;
    try {
      const multiSchema = nodes.some((n) => n.schema !== nodes[0]?.schema);
      const exported: ExportNode[] = nodes.map((node) => {
        const list = columnsOf(node);
        return {
          name: node.name,
          schema: multiSchema ? node.schema : undefined,
          kind: node.kind === 'view' ? 'view' : 'table',
          x: node.x,
          y: node.y,
          height: heightOf(node),
          rows: list.slice(0, MAX_ROWS).map((c) => ({
            name: c.name,
            type: c.dataType,
            primaryKey: c.primaryKey,
            foreignKey: foreignKeys.has(`${node.schema}.${node.name}.${c.name}`),
            notNull: !c.nullable,
          })),
          more:
            list.length > MAX_ROWS
              ? t('diagram.node.more', { count: list.length - MAX_ROWS })
              : undefined,
        };
      });
      const { svg, width, height } = diagramSvg(
        exported,
        edges.map((e) => e.path),
        themePalette(),
        iconMarkup(),
        canvasMeasure(),
      );
      const path = await backend.pickSavePath(
        t(format === 'png' ? 'diagram.toolbar.exportPng' : 'diagram.toolbar.exportSvg'),
        `${diagram.name}.${format}`,
        format,
      );
      if (!path) return;
      const target = path.toLowerCase().endsWith(`.${format}`) ? path : `${path}.${format}`;
      const info =
        format === 'svg'
          ? await backend.writeSqlFile(target, `${svg}\n`, 'utf-8')
          : await backend.writeBinaryFile(target, await svgToPng(svg, width, height));
      notify.success(t('diagram.exported'), info.name);
    } catch (error) {
      notify.error(t('diagram.exportFailed'), error);
    }
  };

  if (!diagram) return null;
  const multiSchema = nodes.some((n) => n.schema !== nodes[0].schema);
  // Liaisons soulignées : celles de la table survolée, sinon des tables sélectionnées.
  const highlighted = hovered ? new Set([hovered]) : selectedSet;
  return (
    <div className="diagram" ref={rootRef}>
      <div className="diagram-toolbar">
        <button
          type="button"
          className={`btn small${adding ? ' active' : ''}`}
          disabled={!connected}
          onClick={() => setAdding((a) => !a)}
        >
          <Plus size={14} /> {t('diagram.toolbar.add')}
        </button>
        <button
          type="button"
          className="icon-btn"
          title={withShortcut(t('diagram.toolbar.undo'), 'undo', t)}
          disabled={!canUndo}
          onClick={undo}
        >
          <Undo2 size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={withShortcut(t('diagram.toolbar.redo'), 'redo', t)}
          disabled={!canRedo}
          onClick={redo}
        >
          <Redo2 size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={selected.length > 1 ? t('diagram.align.menu') : t('diagram.align.hint')}
          disabled={selected.length < 2}
          onClick={(e) => openMenu(e, alignItems())}
        >
          <AlignStartVertical size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t('diagram.toolbar.layout')}
          disabled={!nodes.length}
          onClick={layout}
        >
          <LayoutGrid size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t('diagram.toolbar.refresh')}
          disabled={!connected}
          onClick={refresh}
        >
          <RefreshCw size={15} />
        </button>
        <button
          type="button"
          className="btn small ghost"
          disabled={!connected || !nodes.length}
          title={t('edmx.title')}
          onClick={() =>
            useUi.getState().open({
              kind: 'edmx',
              tabId: tab.id,
              schema: nodes[0]?.schema ?? tab.schema ?? '',
              diagramId,
            })
          }
        >
          <Boxes size={14} /> {t('diagram.toolbar.edmx')}
        </button>
        <button
          type="button"
          className="btn small ghost"
          disabled={!nodes.length || !allLoaded}
          onClick={(e) =>
            openMenu(e, [
              {
                label: t('diagram.toolbar.exportPng'),
                icon: <FileImage size={15} />,
                onClick: () => void exportImage('png'),
              },
              {
                label: t('diagram.toolbar.exportSvg'),
                icon: <FileImage size={15} />,
                onClick: () => void exportImage('svg'),
              },
              '-',
              {
                label: t('diagram.toolbar.exportSql'),
                icon: <FileCode2 size={15} />,
                disabled: !connected,
                onClick: () => void exportCreationScript(tab.id, provider, diagram!, 'sheet'),
              },
              {
                label: t('diagram.toolbar.exportSqlFile'),
                icon: <FileCode2 size={15} />,
                disabled: !connected,
                onClick: () => void exportCreationScript(tab.id, provider, diagram!, 'file'),
              },
            ])
          }
        >
          <Download size={14} /> {t('diagram.toolbar.export')}
        </button>
        {validation && (connected || !validation.pending) && (
          <ValidationChip
            validation={validation}
            open={issuesOpen}
            onToggle={() => setIssuesOpen((o) => !o)}
          />
        )}
        <span className="grow" />
        <span className="diagram-help faint ellipsis" title={t('diagram.toolbar.help')}>
          {t('diagram.toolbar.help')}
        </span>
        <button
          type="button"
          className="icon-btn"
          title={t('diagram.toolbar.zoomOut')}
          onClick={() => zoomBy(1 / 1.2)}
        >
          <Minus size={15} />
        </button>
        <span className="diagram-zoom mono">{Math.round(view.zoom * 100)} %</span>
        <button
          type="button"
          className="icon-btn"
          title={t('diagram.toolbar.zoomIn')}
          onClick={() => zoomBy(1.2)}
        >
          <Plus size={15} />
        </button>
        <button type="button" className="icon-btn" title={t('diagram.toolbar.fit')} onClick={fit}>
          <Maximize size={15} />
        </button>
      </div>

      <div
        ref={canvasRef}
        className={`diagram-canvas${dropOver ? ' drop-over' : ''}${linking ? ' linking' : ''}${gliding ? ' gliding' : ''}`}
        data-drop-target={dropTarget}
        tabIndex={0}
        onPointerDown={(e) => onPointerDown(e)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        style={{
          backgroundPosition: `${view.x}px ${view.y}px`,
          backgroundSize: `${24 * view.zoom}px ${24 * view.zoom}px`,
        }}
      >
        <div
          className={`diagram-world${gliding ? ' gliding' : ''}`}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
        >
          <svg className="diagram-edges" width="1" height="1" aria-hidden>
            <defs>
              {/* Pattes d'oie côté « plusieurs », double barre côté « un ». */}
              <marker
                id={`many-${diagramId}`}
                viewBox="-12 -7 13 14"
                refX="0"
                refY="0"
                markerWidth="13"
                markerHeight="14"
                markerUnits="userSpaceOnUse"
                orient="auto-start-reverse"
              >
                <path className="diagram-marker" d="M -11 0 L 0 -6 M -11 0 L 0 0 M -11 0 L 0 6" />
              </marker>
              <marker
                id={`one-${diagramId}`}
                viewBox="-12 -7 13 14"
                refX="0"
                refY="0"
                markerWidth="13"
                markerHeight="14"
                markerUnits="userSpaceOnUse"
                orient="auto"
              >
                <path className="diagram-marker" d="M -5 -6 L -5 6 M -9 -6 L -9 6" />
              </marker>
            </defs>
            {linking && (
              <path
                className="diagram-edge linking"
                d={`M ${linking.from.x} ${linking.from.y} C ${linking.from.x + 60} ${linking.from.y}, ${linking.x - 60} ${linking.y}, ${linking.x} ${linking.y}`}
              />
            )}
            {/* Liaison visible, puis tracé large et transparent qui reçoit le clic. */}
            {edges.map((edge) => (
              <EdgeView
                key={edge.id}
                id={edge.id}
                path={edge.path}
                title={edge.title}
                active={highlighted.has(edge.from) || highlighted.has(edge.to)}
                selected={selectedEdge === edge.id}
                markers={diagramId}
                events={events}
              />
            ))}
          </svg>
          {marquee && (
            <div
              className="diagram-marquee"
              style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }}
            />
          )}
          {nodes.map((node) => {
            const key = keyOf(node);
            const body = shown.get(key);
            const missing = body?.status === 'missing';
            return (
              <DiagramNodeView
                key={key}
                node={node}
                nodeKey={key}
                height={heightOf(node)}
                selected={selectedSet.has(key)}
                missing={missing}
                rows={body?.rows ?? NO_ROWS}
                pending={!body || (body.status === 'pending' && !body.rows.length)}
                linkable={node.kind === 'table' && connected && !missing}
                connected={connected}
                showSchema={multiSchema}
                foreignKeys={foreignKeys}
                headerTarget={linking?.target?.key === key && linking.target.column === null}
                linkTarget={linking?.target?.key === key ? linking.target.column : undefined}
                linkSource={linking?.from.key === key ? linking.from.column : undefined}
                events={events}
              />
            );
          })}
        </div>
        {!nodes.length && (
          <div className="diagram-empty">
            <Empty
              icon={<LayoutGrid size={26} />}
              title={connected ? t('diagram.emptyCanvas') : t('diagram.disconnected')}
            />
          </div>
        )}
        <AnimatePresence>
          {issuesOpen && validation && !validation.pending && (
            <motion.div
              className="diagram-panel right"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.14 }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <ValidationPanel
                issues={issues}
                current={Math.min(issueIndex, issues.length - 1)}
                onGo={goToIssue}
                onSelectAll={() => select(validation.concerned)}
                onClose={() => setIssuesOpen(false)}
              />
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {adding && connected && (
            <motion.div
              className="diagram-panel"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.14 }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <AddTablesPanel
                tabId={tab.id}
                provider={provider}
                nodes={nodes}
                defaultSchema={nodes[0]?.schema ?? tab.schema ?? ''}
                onApply={(next) => {
                  setNodes(next);
                  setAdding(false);
                  fitted.current = false;
                }}
                onClose={() => setAdding(false)}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

/**
 * Comparaison d'un diagramme créé depuis un EDMX avec la base : en cours, conforme, ou tables
 * et colonnes du modèle absentes de la base (un clic ouvre le panneau des écarts).
 */
function ValidationChip({
  validation,
  open,
  onToggle,
}: {
  validation: {
    pending: number;
    tablesMissing: string[];
    columnsMissing: number;
    columnsAdded: number;
    concerned: string[];
  };
  open: boolean;
  onToggle: () => void;
}) {
  const t = useT();
  const { pending, tablesMissing, columnsMissing, columnsAdded, concerned } = validation;
  const added = columnsAdded ? t('diagram.validation.added', { count: columnsAdded }) : '';
  if (pending)
    return (
      <span className="diagram-validation faint">
        <Spinner size={11} /> {t('diagram.validation.checking', { count: pending })}
      </span>
    );
  if (!concerned.length)
    return (
      <span className="diagram-validation ok" title={added || undefined}>
        <CircleCheck size={13} /> {t('diagram.validation.ok')}
      </span>
    );
  const parts = [
    tablesMissing.length && t('diagram.validation.tables', { count: tablesMissing.length }),
    columnsMissing && t('diagram.validation.columns', { count: columnsMissing }),
  ].filter(Boolean);
  return (
    <button
      type="button"
      className={`diagram-validation issues${open ? ' open' : ''}`}
      aria-pressed={open}
      title={[t('diagram.validation.select'), added].filter(Boolean).join('\n')}
      onClick={onToggle}
    >
      <TriangleAlert size={13} /> {parts.join(', ')}
    </button>
  );
}
