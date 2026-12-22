import { create } from 'zustand';
import type { LocatedUnit } from '../lib/sql/compileMarks';
import type { DbObject } from '../lib/types';

/** Objet dont une feuille contient le code, et l'état de ses unités dans la base (Oracle). */
export interface CompiledObjectState {
  object: Pick<DbObject, 'schema' | 'name' | 'kind'>;
  units: LocatedUnit[];
}

const NONE: CompiledObjectState[] = [];

interface CompileState {
  /** Objets compilés de chaque feuille ; jamais gardés d'une session à l'autre. */
  bySheet: Record<string, CompiledObjectState[]>;
  /** Feuilles dont la barre d'erreurs a été fermée (jusqu'à la compilation suivante). */
  closed: Record<string, true>;
  /** État d'un objet de la feuille ; `only` : les autres objets de la feuille sont oubliés. */
  put: (sheetId: string, state: CompiledObjectState, only?: boolean) => void;
  forget: (sheetId: string) => void;
  close: (sheetId: string) => void;
}

/** Même objet (schéma, nom, sorte). */
export const sameObject = (
  a: Pick<DbObject, 'schema' | 'name' | 'kind'>,
  b: Pick<DbObject, 'schema' | 'name' | 'kind'>,
) => a.schema === b.schema && a.name === b.name && a.kind === b.kind;

const without = <T>(map: Record<string, T>, key: string) => {
  const { [key]: _removed, ...rest } = map;
  return rest;
};

/**
 * Erreurs de compilation montrées dans les feuilles (soulignées dans l'éditeur et listées sous
 * lui), remplies par `lib/compileActions.ts`.
 */
export const useCompile = create<CompileState>()((set) => ({
  bySheet: {},
  closed: {},
  put: (sheetId, state, only = false) =>
    set((s) => ({
      bySheet: {
        ...s.bySheet,
        [sheetId]: [
          ...(only
            ? []
            : (s.bySheet[sheetId] ?? []).filter((x) => !sameObject(x.object, state.object))),
          state,
        ],
      },
      closed: without(s.closed, sheetId),
    })),
  forget: (sheetId) =>
    set((s) =>
      s.bySheet[sheetId]
        ? { bySheet: without(s.bySheet, sheetId), closed: without(s.closed, sheetId) }
        : s,
    ),
  close: (sheetId) => set((s) => ({ closed: { ...s.closed, [sheetId]: true } })),
}));

/**
 * États d'une feuille. Astuce React (zustand) : la même liste vide à chaque fois, un `[]` neuf
 * redessinerait le composant sans fin.
 */
export const compiledOf = (s: CompileState, sheetId: string) => s.bySheet[sheetId] ?? NONE;
