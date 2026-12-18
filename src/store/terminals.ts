import { create } from 'zustand';
import type { TerminalInfo } from '../lib/types';

/** Terminal du panneau, rattaché à un onglet (fermé avec lui). */
export interface TerminalItem {
  /** Clé locale (l'émulateur xterm.js est gardé sous cette clé, `lib/terminalActions.ts`). */
  key: string;
  tabId: string;
  /** Profil demandé au moteur (`shell:pwsh`, `sqlplus`). */
  profile: string;
  shell: string;
  /** SQL*Plus connecté : connexion enregistrée (le moteur lit adresse et mot de passe). */
  connection: string | null;
  connectionName: string | null;
  /** « Exécuter dans SQL*Plus » : nom du script lancé à l'ouverture (et aux relances). */
  scriptName: string | null;
  /** Base de production : connexion confirmée par l'utilisateur (relances comprises). */
  confirmed: boolean;
  /** Identifiant du moteur, une fois le programme lancé. */
  id: number | null;
  status: 'starting' | 'running' | 'exited' | 'failed';
  exitCode: number | null;
  /** Titre demandé par le programme (séquence OSC), sinon le nom de l'interpréteur. */
  title: string | null;
}

interface TerminalsState {
  /** Profils et règle du poste, lus à la première ouverture du panneau. */
  info: TerminalInfo | null;
  items: TerminalItem[];
  /** Terminal affiché, par onglet. */
  active: Record<string, string>;
  /** Téléchargement de SQL*Plus en cours (octets reçus, total). */
  installing: { received: number; total: number } | null;
  setInfo: (info: TerminalInfo | null) => void;
  add: (item: TerminalItem) => void;
  patch: (key: string, patch: Partial<TerminalItem>) => void;
  remove: (key: string) => void;
  activate: (tabId: string, key: string) => void;
}

/** Terminaux ouverts (en mémoire : un programme ne survit pas à l'application). */
export const useTerminals = create<TerminalsState>()((set) => ({
  info: null,
  items: [],
  active: {},
  installing: null,
  setInfo: (info) => set({ info }),
  add: (item) =>
    set((s) => ({ items: [...s.items, item], active: { ...s.active, [item.tabId]: item.key } })),
  patch: (key, patch) =>
    set((s) => ({ items: s.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) })),
  remove: (key) =>
    set((s) => {
      const gone = s.items.find((i) => i.key === key);
      const items = s.items.filter((i) => i.key !== key);
      if (!gone || s.active[gone.tabId] !== key) return { items };
      // Le voisin prend la place de celui qu'on ferme.
      const siblings = s.items.filter((i) => i.tabId === gone.tabId);
      const index = siblings.findIndex((i) => i.key === key);
      const next = siblings[index + 1] ?? siblings[index - 1];
      const active = { ...s.active };
      if (next && next.key !== key) active[gone.tabId] = next.key;
      else delete active[gone.tabId];
      return { items, active };
    }),
  activate: (tabId, key) => set((s) => ({ active: { ...s.active, [tabId]: key } })),
}));
