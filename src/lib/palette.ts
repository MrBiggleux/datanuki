// Palette de commandes et « Aller à… » (issue #12) : logique pure, sans React ni stores
// (testée dans palette.test.ts). Les entrées sont fabriquées par `paletteItems.ts`, la fenêtre
// est `components/CommandPalette.tsx`.

import { fold } from './listbox';
import type { ShortcutName } from './shortcuts';

/** Sorte d'entrée : action, connexion, feuille ouverte, feuille enregistrée, objet d'une base. */
export type PaletteKind = 'command' | 'connection' | 'sheet' | 'worksheet' | 'object';

/** Mode d'ouverture : toutes les entrées (commandes d'abord), ou « Aller à… » sans commandes. */
export type PaletteMode = 'commands' | 'goto';

export interface PaletteItem {
  /** Identifiant stable (entrées récentes) : `cmd:…`, `cn:…`, `sh:…`, `ws:…`, `ob:…`. */
  id: string;
  kind: PaletteKind;
  label: string;
  /** Texte secondaire (connexion d'un objet, onglet d'une feuille…), cherché aussi. */
  detail?: string;
  /** Mots cherchés en plus, jamais affichés (synonymes, anglais…). */
  keywords?: string;
  /** Raccourci de l'action, affiché à droite. */
  shortcut?: ShortcutName;
  /** Icône : sorte d'objet (`table`, `view`…), base (`postgres`…) ou nom d'icône d'action. */
  icon?: string;
  run: () => void | Promise<void>;
  /** Action secondaire (Maj+Entrée) : lire les données d'une table ou d'une vue. */
  alt?: () => void | Promise<void>;
}

/** Correspondance d'un texte : score (plus grand = meilleur) et caractères trouvés. */
export interface Match {
  score: number;
  positions: number[];
}

/** Début de mot : début du texte, après un séparateur, ou majuscule après une minuscule. */
function wordStart(text: string, i: number) {
  if (i === 0) return true;
  const before = text[i - 1];
  if (/[\s_.\-/\\:()[\]|›»]/.test(before)) return true;
  return /[a-z0-9]/.test(before) && /[A-Z]/.test(text[i]);
}

/** Un mot de la recherche dans le texte (replié) : sous-chaîne d'abord, sinon lettres dans l'ordre. */
function matchToken(token: string, raw: string, folded: string, from: number): Match | null {
  const at = folded.indexOf(token, from);
  if (at >= 0) {
    // Sous-chaîne : préférée, d'autant plus au début du texte ou d'un mot.
    const bonus = at === 0 ? 60 : wordStart(raw, at) ? 35 : 0;
    return {
      score: 100 + bonus + token.length * 4,
      positions: Array.from({ length: token.length }, (_, k) => at + k),
    };
  }
  // Lettres dans l'ordre, au plus tôt ; débuts de mots et suites de lettres favorisés.
  const positions: number[] = [];
  let score = 40;
  let index = from;
  for (const char of token) {
    const found = folded.indexOf(char, index);
    if (found < 0) return null;
    const previous = positions[positions.length - 1];
    if (previous !== undefined && found === previous + 1) score += 6;
    else if (previous !== undefined) score -= Math.min(found - previous, 10);
    if (wordStart(raw, found)) score += 9;
    positions.push(found);
    index = found + 1;
  }
  // Acronyme (« ns » pour newSheet, « oi » pour order_items) : comme une sous-chaîne.
  if (positions.length > 1 && positions.every((p) => wordStart(raw, p))) score += 70;
  return { score, positions };
}

/**
 * Le texte correspond-il à la recherche ? Chaque mot de la recherche (séparés par des espaces)
 * doit s'y trouver, sans tenir compte de la casse ni des accents ; `null` sinon.
 */
export function fuzzyMatch(query: string, text: string): Match | null {
  const tokens = fold(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { score: 0, positions: [] };
  const folded = fold(text);
  let score = 0;
  const positions = new Set<number>();
  for (const token of tokens) {
    const match = matchToken(token, text, folded, 0);
    if (!match) return null;
    score += match.score;
    for (const p of match.positions) positions.add(p);
  }
  // Textes courts devant à score égal (« orders » avant « orders_archive_2019 »).
  score -= text.length * 0.2;
  return { score, positions: [...positions].sort((a, b) => a - b) };
}

/** Recherche saisie : sortes d'entrées visées, et texte cherché. `>` en tête : commandes. */
export function parseQuery(
  text: string,
  mode: PaletteMode,
): { kinds: PaletteKind[] | null; query: string } {
  const trimmed = text.trimStart();
  if (trimmed.startsWith('>')) return { kinds: ['command'], query: trimmed.slice(1).trim() };
  if (mode === 'goto')
    return { kinds: ['object', 'sheet', 'worksheet', 'connection'], query: trimmed.trim() };
  return { kinds: null, query: trimmed.trim() };
}

/** Entrée retenue, avec les caractères trouvés dans son libellé (mis en évidence). */
export interface Ranked {
  item: PaletteItem;
  positions: number[];
}

/** Ordre des sortes quand rien n'est saisi (et à score égal). */
const KIND_ORDER: Record<PaletteMode, PaletteKind[]> = {
  commands: ['command', 'sheet', 'connection', 'object', 'worksheet'],
  goto: ['object', 'sheet', 'worksheet', 'connection', 'command'],
};

/**
 * Entrées à montrer : sans recherche, les récentes d'abord puis par sorte ; sinon par score
 * (libellé surtout, puis détail et mots-clés), au plus `limit`.
 */
export function rankItems(
  items: readonly PaletteItem[],
  text: string,
  mode: PaletteMode,
  recent: readonly string[] = [],
  limit = 60,
): Ranked[] {
  const { kinds, query } = parseQuery(text, mode);
  const order = KIND_ORDER[kind(kinds, mode)];
  const pool = kinds ? items.filter((i) => kinds.includes(i.kind)) : items;
  const recentRank = (item: PaletteItem) => {
    const at = recent.indexOf(item.id);
    return at < 0 ? recent.length : at;
  };
  if (!query) {
    return [...pool]
      .sort(
        (a, b) => recentRank(a) - recentRank(b) || order.indexOf(a.kind) - order.indexOf(b.kind),
      )
      .slice(0, limit)
      .map((item) => ({ item, positions: [] }));
  }
  const tokens = fold(query).split(/\s+/).filter(Boolean);
  const ranked: (Ranked & { score: number })[] = [];
  for (const item of pool) {
    const extra = fold([item.detail, item.keywords].filter(Boolean).join(' '));
    // Chaque mot : dans le libellé (approché), sinon tel quel dans le détail ou les mots-clés
    // (jamais des lettres piochées dans les deux à la fois).
    let total = 0;
    let fromLabel = true;
    const positions = new Set<number>();
    for (const token of tokens) {
      const onLabel = fuzzyMatch(token, item.label);
      if (onLabel) {
        total += onLabel.score;
        for (const p of onLabel.positions) positions.add(p);
      } else if (extra.includes(token)) {
        total += 40;
        fromLabel = false;
      } else {
        total = Number.NaN;
        break;
      }
    }
    if (Number.isNaN(total)) continue;
    // Libellé trouvé seul : devant ; récentes légèrement favorisées.
    const score =
      (fromLabel ? total : total * 0.8) +
      (recent.includes(item.id) ? 15 : 0) -
      order.indexOf(item.kind);
    ranked.push({ item, positions: [...positions].sort((x, y) => x - y), score });
  }
  return ranked
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ item, positions }) => ({ item, positions }));
}

/** Mode d'ordre : commandes seules (`>`) comme la palette des commandes. */
const kind = (kinds: PaletteKind[] | null, mode: PaletteMode): PaletteMode =>
  kinds?.length === 1 && kinds[0] === 'command' ? 'commands' : mode;

/** Libellé découpé en morceaux, trouvés (`hit`) ou non, pour la mise en évidence. */
export function highlight(label: string, positions: readonly number[]) {
  const hits = new Set(positions);
  const parts: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < label.length; i++) {
    const hit = hits.has(i);
    const last = parts[parts.length - 1];
    if (last && last.hit === hit) last.text += label[i];
    else parts.push({ text: label[i], hit });
  }
  return parts;
}

/** Entrées récentes : la dernière choisie en tête, sans doublon, au plus `max`. */
export const pushRecent = (recent: readonly string[], id: string, max = 12) =>
  [id, ...recent.filter((r) => r !== id)].slice(0, max);
