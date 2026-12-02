// Liste des connexions de l'accueil : dossiers imbriqués (« Clients/Acme »), étiquettes,
// filtre, tri et statistiques d'utilisation. Fonctions pures, testées.

import type { Provider, SavedConnection } from './types';

/* ── Dossiers ─────────────────────────────────────────────────────────────── */

/** Séparateur des sous-dossiers dans `ConnectionConfig.folder`. */
export const FOLDER_SEP = '/';

/** Chemin d'un dossier sans espaces superflus ni niveaux vides ; `''` : aucun dossier. */
export function normalizeFolder(path: string | null | undefined): string {
  return (path ?? '')
    .split(FOLDER_SEP)
    .map((part) => part.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .join(FOLDER_SEP);
}

/** Dernier niveau d'un chemin (« Acme » pour « Clients/Acme »). */
export const folderName = (path: string) => path.split(FOLDER_SEP).pop() ?? path;

/** Dossier parent (`''` à la racine). */
export const parentFolder = (path: string) => path.split(FOLDER_SEP).slice(0, -1).join(FOLDER_SEP);

/** `path` est-il `folder` ou l'un de ses sous-dossiers ? */
export const isInside = (path: string, folder: string) =>
  path === folder || path.startsWith(folder + FOLDER_SEP);

/** Le dossier et ses parents, du plus haut au plus bas (« a », « a/b »). */
export function withAncestors(path: string): string[] {
  const parts = normalizeFolder(path).split(FOLDER_SEP).filter(Boolean);
  return parts.map((_, i) => parts.slice(0, i + 1).join(FOLDER_SEP));
}

/** Chemin après le renommage (ou le déplacement) du dossier `from` en `to`. */
export function renamedFolder(path: string, from: string, to: string): string {
  if (!isInside(path, from)) return path;
  return normalizeFolder(to + path.slice(from.length));
}

/** Dossier de l'arborescence : sous-dossiers, connexions directes, total (sous-dossiers compris). */
export interface FolderNode {
  path: string;
  name: string;
  depth: number;
  folders: FolderNode[];
  connections: SavedConnection[];
  total: number;
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });
const connectionNames = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/**
 * Arborescence des dossiers : ceux des connexions et les dossiers créés vides (`folders`).
 * Racine : `path` vide, connexions sans dossier.
 */
export function folderTree(
  connections: SavedConnection[],
  folders: string[] = [],
  pinned: readonly string[] = [],
): FolderNode {
  const root: FolderNode = { path: '', name: '', depth: 0, folders: [], connections: [], total: 0 };
  const nodes = new Map<string, FolderNode>([['', root]]);
  const node = (path: string): FolderNode => {
    const existing = nodes.get(path);
    if (existing) return existing;
    const parent = node(parentFolder(path));
    const created: FolderNode = {
      path,
      name: folderName(path),
      depth: parent.depth + 1,
      folders: [],
      connections: [],
      total: 0,
    };
    parent.folders.push(created);
    nodes.set(path, created);
    return created;
  };
  for (const folder of folders) node(normalizeFolder(folder));
  for (const c of connections) node(normalizeFolder(c.folder)).connections.push(c);
  // Connexions par ordre alphabétique (« Base 2 » avant « Base 10 », accents et casse
  // ignorés), les épinglées en tête de leur dossier.
  const first = new Set(pinned);
  const finish = (n: FolderNode): number => {
    n.folders.sort((a, b) => byName(a.name, b.name));
    n.connections.sort(
      (a, b) =>
        Number(first.has(b.id)) - Number(first.has(a.id)) ||
        connectionNames.compare(a.name, b.name),
    );
    n.total = n.connections.length + n.folders.reduce((sum, f) => sum + finish(f), 0);
    return n.total;
  };
  finish(root);
  return root;
}

/**
 * Arborescence réduite aux connexions retenues ; les dossiers vides disparaissent, sauf
 * `keepEmpty` (pas de filtre : un dossier tout juste créé reste visible).
 */
export function filterTree(
  node: FolderNode,
  keep: (c: SavedConnection) => boolean,
  keepEmpty: boolean,
): FolderNode | null {
  const folders = node.folders
    .map((f) => filterTree(f, keep, keepEmpty))
    .filter((f): f is FolderNode => f !== null);
  const connections = node.connections.filter(keep);
  const total = connections.length + folders.reduce((sum, f) => sum + f.total, 0);
  if (node.path && total === 0 && !keepEmpty) return null;
  return { ...node, folders, connections, total };
}

/** Tous les dossiers (chemins), dans l'ordre de l'arborescence. */
export function allFolders(node: FolderNode): string[] {
  return node.folders.flatMap((f) => [f.path, ...allFolders(f)]);
}

/** Groupe de connexions d'un dossier, pour une liste de choix. */
export interface ConnectionGroup {
  /** Chemin du dossier (« a/b »), vide pour les connexions sans dossier. */
  folder: string;
  connections: SavedConnection[];
}

/**
 * Connexions rangées comme sur l'accueil : chaque dossier (ordre de l'arborescence) avec ses
 * connexions par ordre alphabétique, puis ses sous-dossiers ; les connexions sans dossier
 * à la fin. Les dossiers sans connexion retenue sont omis.
 */
export function connectionGroups(
  connections: SavedConnection[],
  keep: (c: SavedConnection) => boolean = () => true,
): ConnectionGroup[] {
  const out: ConnectionGroup[] = [];
  const walk = (node: FolderNode) => {
    for (const folder of node.folders) {
      const kept = folder.connections.filter(keep);
      if (kept.length) out.push({ folder: folder.path, connections: kept });
      walk(folder);
    }
  };
  const root = folderTree(connections);
  walk(root);
  const loose = root.connections.filter(keep);
  if (loose.length) out.push({ folder: '', connections: loose });
  return out;
}

/* ── Étiquettes ───────────────────────────────────────────────────────────── */

/** Étiquette sans espaces superflus ni « # » de tête ; vide si rien ne reste. */
export const normalizeTag = (tag: string) =>
  tag.trim().replace(/^#+/, '').replace(/\s+/g, ' ').slice(0, 40);

/** Étiquettes nettoyées, sans doublon (casse ignorée), dans l'ordre de saisie. */
export function normalizeTags(tags: readonly string[] | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of tags ?? []) {
    const clean = normalizeTag(tag);
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      out.push(clean);
    }
  }
  return out;
}

/** Étiquettes utilisées et leur nombre de connexions, les plus fréquentes d'abord. */
export function tagCounts(connections: SavedConnection[]): { tag: string; count: number }[] {
  const counts = new Map<string, { tag: string; count: number }>();
  for (const c of connections)
    for (const tag of normalizeTags(c.tags)) {
      const entry = counts.get(tag.toLowerCase()) ?? { tag, count: 0 };
      entry.count++;
      counts.set(tag.toLowerCase(), entry);
    }
  return [...counts.values()].sort((a, b) => b.count - a.count || byName(a.tag, b.tag));
}

/** Couleurs des étiquettes : celles des connexions (`--tg-*`), le rouge mis à part. */
export const TAG_COLORS = ['blue', 'green', 'purple', 'orange', 'cyan', 'pink', 'yellow'] as const;

/** Couleur stable d'une étiquette, d'après son nom. */
export function tagColor(tag: string): (typeof TAG_COLORS)[number] {
  let hash = 0;
  for (const ch of tag.toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return TAG_COLORS[hash % TAG_COLORS.length];
}

/* ── Filtre ───────────────────────────────────────────────────────────────── */

/**
 * La connexion correspond-elle à la recherche (nom, adresse, dossier, étiquettes) et porte-t-elle
 * toutes les étiquettes choisies ? `target` : adresse affichée (`connectionTarget`).
 */
export function matchesConnection(
  c: SavedConnection,
  target: string,
  query: string,
  tags: readonly string[],
): boolean {
  const own = normalizeTags(c.tags).map((t) => t.toLowerCase());
  if (!tags.every((t) => own.includes(t.toLowerCase()))) return false;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [c.name, target, c.folder ?? '', ...own].some((text) => text.toLowerCase().includes(q));
}

/* ── Statistiques ─────────────────────────────────────────────────────────── */

/** Utilisation d'une connexion, gardée sur ce poste. */
export interface ConnectionUsage {
  /** Ouvertures (onglet connecté, côté d'une comparaison). */
  opens: number;
  /** Instructions exécutées, dont celles en erreur. */
  queries: number;
  errors: number;
  /** Durée cumulée des instructions (ms). */
  totalMs: number;
  /** Dernière instruction exécutée (ms). */
  lastQuery?: number;
}

export const NO_USAGE: ConnectionUsage = { opens: 0, queries: 0, errors: 0, totalMs: 0 };

/** Durée moyenne d'une instruction (ms), `null` sans instruction. */
export const averageMs = (u: ConnectionUsage) => (u.queries ? u.totalMs / u.queries : null);

const DAY = 86_400_000;

/** Vue d'ensemble : nombre, bases, activité récente, requêtes, connexion la plus utilisée. */
export function usageSummary(
  connections: SavedConnection[],
  usage: Record<string, ConnectionUsage>,
  lastUsed: Record<string, number>,
  now = Date.now(),
) {
  const providers = new Map<Provider, number>();
  for (const c of connections) providers.set(c.provider, (providers.get(c.provider) ?? 0) + 1);
  const used = connections.map((c) => ({ c, u: usage[c.id] ?? NO_USAGE }));
  const queries = used.reduce((sum, { u }) => sum + u.queries, 0);
  const errors = used.reduce((sum, { u }) => sum + u.errors, 0);
  const totalMs = used.reduce((sum, { u }) => sum + u.totalMs, 0);
  const score = ({ u }: (typeof used)[number]) => u.queries + u.opens * 5;
  const top = used.filter((x) => score(x) > 0).sort((a, b) => score(b) - score(a))[0]?.c ?? null;
  return {
    total: connections.length,
    providers: [...providers.entries()]
      .map(([provider, count]) => ({ provider, count }))
      .sort((a, b) => b.count - a.count),
    /** Connexions ouvertes ces 7 derniers jours. */
    activeWeek: connections.filter((c) => (lastUsed[c.id] ?? 0) > now - 7 * DAY).length,
    /** Jamais ouvertes ou pas depuis 90 jours. */
    dormant: connections.filter((c) => (lastUsed[c.id] ?? 0) < now - 90 * DAY).length,
    queries,
    errors,
    averageMs: queries ? totalMs / queries : null,
    top,
  };
}

/* ── Tri de la vue liste ──────────────────────────────────────────────────── */

export type SortKey = 'name' | 'provider' | 'lastUsed' | 'opens' | 'queries' | 'average';

export interface Sort {
  key: SortKey;
  /** `true` : décroissant. */
  desc: boolean;
}

/** Comparaison de deux connexions selon la colonne choisie (nom en départage). */
export function compareConnections(
  sort: Sort,
  usage: Record<string, ConnectionUsage>,
  lastUsed: Record<string, number>,
) {
  const value = (c: SavedConnection): number | string => {
    const u = usage[c.id] ?? NO_USAGE;
    switch (sort.key) {
      case 'name':
        return c.name;
      case 'provider':
        return c.provider;
      case 'lastUsed':
        return lastUsed[c.id] ?? 0;
      case 'opens':
        return u.opens;
      case 'queries':
        return u.queries;
      case 'average':
        return averageMs(u) ?? -1;
    }
  };
  return (a: SavedConnection, b: SavedConnection) => {
    const [x, y] = [value(a), value(b)];
    const order =
      typeof x === 'number' && typeof y === 'number' ? x - y : byName(String(x), String(y));
    return (sort.desc ? -order : order) || byName(a.name, b.name);
  };
}
