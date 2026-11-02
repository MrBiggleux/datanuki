import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { backend } from '../lib/backend';
import { isEngineError } from '../i18n/errors';
import { isTeamSnippet, TEAM_PREFIX } from '../lib/library';
import { inFolder, movedFolder, movedKeys, type SnippetSort } from '../lib/snippets';
import type { Snippet } from '../lib/types';
import { cleanFolder } from '../lib/worksheetGroups';
import { useSettings } from './settings';

interface SnippetsState {
  list: Snippet[];
  /** Bibliothèque d'équipe (dossier des réglages, `teamLibrary`) ; vide sans dossier. */
  team: Snippet[];
  /** Bibliothèque illisible (dossier introuvable, base injoignable…) ; `null` : lue. */
  teamError: unknown;
  /** Source « base » : la table n'existe pas encore (à créer, sur demande). */
  teamMissing: boolean;
  load: () => Promise<void>;
  /**
   * Relit la bibliothèque d'équipe (au démarrage, au retour sur la fenêtre, à la demande) ;
   * `quiet` : relecture de fond, espacée pour une base (une connexion ouverte à chaque fois).
   */
  loadTeam: (quiet?: boolean) => Promise<void>;
  /** Crée la table de la bibliothèque dans la base choisie, puis la relit. */
  createTeamTable: () => Promise<void>;
  /** Enregistre un snippet : personnel (moteur), ou d'équipe (fichier de la bibliothèque). */
  save: (snippet: Snippet) => Promise<Snippet>;
  remove: (id: string) => Promise<void>;
}

/** Source de la bibliothèque d'équipe d'après les réglages ; `null` : aucune. */
export type LibrarySource =
  { kind: 'folder'; dir: string } | { kind: 'database'; connectionId: string; table: string };

export function librarySource(): LibrarySource | null {
  const s = useSettings.getState();
  if (s.teamLibrarySource === 'database') {
    return s.teamLibraryConnection
      ? { kind: 'database', connectionId: s.teamLibraryConnection, table: s.teamLibraryTable }
      : null;
  }
  const dir = s.teamLibrary.trim();
  return dir ? { kind: 'folder', dir } : null;
}

/** Relecture de fond d'une base au plus toutes les 30 s (retour sur la fenêtre). */
const DB_REFRESH_MS = 30_000;
let lastDbRead = 0;

async function readTeam(source: LibrarySource) {
  if (source.kind === 'folder') {
    return { snippets: await backend.listLibrarySnippets(source.dir), exists: true };
  }
  lastDbRead = Date.now();
  return backend.dbLibrarySnippets(source.connectionId, source.table);
}

/**
 * Snippets (requêtes types) : personnels, gardés par le moteur (`snippets.json`), et ceux de
 * la bibliothèque d'équipe, un fichier `.sql` chacun dans le dossier choisi.
 */
export const useSnippets = create<SnippetsState>()((set) => ({
  list: [],
  team: [],
  teamError: null,
  teamMissing: false,
  async load() {
    set({ list: await backend.listSnippets() });
  },
  async loadTeam(quiet = false) {
    const source = librarySource();
    if (!source) {
      set({ team: [], teamError: null, teamMissing: false });
      return;
    }
    if (quiet && source.kind === 'database' && Date.now() - lastDbRead < DB_REFRESH_MS) return;
    try {
      const { snippets, exists } = await readTeam(source);
      set({ team: snippets, teamError: null, teamMissing: !exists });
    } catch (error) {
      set({ team: [], teamError: error, teamMissing: false });
    }
  },
  async createTeamTable() {
    const source = librarySource();
    if (source?.kind !== 'database') return;
    await backend.createDbLibrary(source.connectionId, source.table);
    await useSnippets.getState().loadTeam();
  },
  async save(snippet) {
    if (isTeamSnippet(snippet)) {
      const source = librarySource();
      if (!source) throw new Error('library');
      const { library: _, ...clean } = snippet;
      let saved: Snippet;
      try {
        saved =
          source.kind === 'folder'
            ? await backend.saveLibrarySnippet(source.dir, clean)
            : await backend.saveDbLibrarySnippet(source.connectionId, source.table, clean);
      } catch (error) {
        // Modifié entre-temps par un collègue : la bibliothèque est relue avant l'erreur.
        if (isEngineError(error) && error.code === 'conflict')
          await useSnippets.getState().loadTeam();
        throw error;
      }
      // Renommé ou déplacé : nouvel identifiant (chemin du fichier), l'ancien disparaît.
      set((s) => ({
        team: [...s.team.filter((x) => x.id !== saved.id && x.id !== snippet.id), saved],
      }));
      return saved;
    }
    const saved = await backend.saveSnippet(snippet);
    set((s) => ({ list: [...s.list.filter((x) => x.id !== saved.id), saved] }));
    return saved;
  },
  async remove(id) {
    if (id.startsWith(TEAM_PREFIX)) {
      const source = librarySource();
      if (!source) throw new Error('library');
      if (source.kind === 'folder') await backend.deleteLibrarySnippet(source.dir, id);
      else await backend.deleteDbLibrarySnippet(source.connectionId, source.table, id);
      set((s) => ({ team: s.team.filter((x) => x.id !== id) }));
      return;
    }
    await backend.deleteSnippet(id);
    set((s) => ({ list: s.list.filter((x) => x.id !== id) }));
  },
}));

interface SnippetFoldersState {
  /** Dossiers créés depuis le panneau, affichés même vides (un dossier rempli l'est déjà). */
  empty: string[];
  /** Couleur choisie pour un dossier (nom d'une couleur des connexions : `--tg-<nom>`). */
  colors: Record<string, string>;
  /** Ordre des snippets dans chaque dossier (les dossiers passent toujours avant). */
  sort: SnippetSort;
  setSort: (sort: SnippetSort) => void;
  add: (path: string) => void;
  /** Couleur d'un dossier (`null` : celle par défaut). */
  setColor: (path: string, color: string | null) => void;
  /** Renomme (ou retire, `to` nul) un dossier et ses sous-dossiers, couleurs comprises. */
  move: (from: string, to: string | null) => void;
}

/**
 * Dossiers des snippets côté interface : dossiers vides (le moteur ne garde que le dossier de
 * chaque snippet) et couleurs. Stockage local, emporté par le transfert de l'environnement.
 */
export const useSnippetFolders = create<SnippetFoldersState>()(
  persist(
    (set) => ({
      empty: [],
      colors: {},
      sort: 'name',
      setSort: (sort) => set({ sort }),
      setColor: (path, color) =>
        set((s) => {
          const { [path]: _, ...others } = s.colors;
          return { colors: color ? { ...others, [path]: color } : others };
        }),
      add: (path) =>
        set((s) => {
          const clean = cleanFolder(path);
          return clean && !s.empty.includes(clean) ? { empty: [...s.empty, clean] } : s;
        }),
      move: (from, to) =>
        set((s) => ({
          empty: [
            ...new Set(
              s.empty.flatMap((p) => {
                if (!inFolder(p, from)) return [p];
                const moved = to === null ? null : movedFolder(p, from, to);
                return moved ? [moved] : [];
              }),
            ),
          ],
          colors: movedKeys(s.colors, from, to),
        })),
    }),
    { name: 'datanuki.snippetFolders', version: 1 },
  ),
);
