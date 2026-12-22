// Erreurs de compilation (Oracle) montrées dans le code : état des unités relu à l'ouverture
// d'un objet, après un CREATE exécuté dans une feuille et après une recompilation, puis situé
// dans le texte (`sql/compileMarks.ts`) et gardé par feuille (`store/compile.ts`).

import { connectionById } from '../store/connections';
import { compiledOf, sameObject, useCompile } from '../store/compile';
import { sessionOf } from '../store/sessions';
import { tabById, useTabs, type Sheet, type SheetSource } from '../store/tabs';
import { treeOf, objectsKey, useTree } from '../store/tree';
import { backend } from './backend';
import { digest } from './gridLayout';
import { normalizeLineEndings } from './lineEndings';
import { createdUnit, kindOfType, locateErrors } from './sql/compileMarks';
import type { CompiledUnit, DbObject, ObjectKind } from './types';

/** Sortes d'objets qu'Oracle compile. */
const COMPILED: ObjectKind[] = [
  'package',
  'type',
  'procedure',
  'function',
  'trigger',
  'view',
  'materialized-view',
];

/** Objets relus au plus après un script (une installation peut en créer des centaines). */
const MAX_OBJECTS = 20;

type Compiled = Pick<DbObject, 'schema' | 'name' | 'kind'>;

/** La base de l'onglet garde des objets invalides (Oracle), et celui-ci se compile. */
export function isCompiledKind(tabId: string, kind: string) {
  const connectionId = tabById(tabId)?.connectionId;
  return (
    !!connectionId &&
    connectionById(connectionId)?.provider === 'oracle' &&
    COMPILED.includes(kind as ObjectKind)
  );
}

const objectOf = (source: SheetSource): Compiled => ({
  schema: source.schema,
  name: source.name,
  kind: source.kind as ObjectKind,
});

/** État lu dans la base ; `null` s'il ne peut pas l'être (droits, session fermée). */
async function readState(tabId: string, object: Compiled): Promise<CompiledUnit[] | null> {
  const sessionId = sessionOf(tabId)?.info?.sessionId;
  if (!sessionId) return null;
  return backend.compileState(sessionId, object).catch(() => null);
}

/** Erreurs situées dans le texte de la feuille au moment de l'appel. */
function show(
  tabId: string,
  sheetId: string,
  object: Compiled,
  units: CompiledUnit[],
  only = false,
) {
  const sheet = tabById(tabId)?.sheets.find((s) => s.id === sheetId);
  if (!sheet) return;
  useCompile
    .getState()
    .put(
      sheetId,
      { object, units: locateErrors(normalizeLineEndings(sheet.sql), object, units) },
      only,
    );
}

const isOriginal = (sheet: Sheet) => sheet.source?.digest === digest(sheet.sql);

/** Feuille qui montre le code d'un objet : son état, relu à chaque lecture de ce code. */
export async function loadCompileState(tabId: string, sheetId: string, source: SheetSource) {
  const object = objectOf(source);
  const units = await readState(tabId, object);
  const sheet = tabById(tabId)?.sheets.find((s) => s.id === sheetId);
  // Feuille fermée, ou passée à un autre objet entre-temps.
  if (!units || !sheet?.source || !sameObject(objectOf(sheet.source), object)) return;
  // Texte modifié sans être compilé : les lignes de la base ne sont plus les siennes.
  const known = isOriginal(sheet);
  // …sauf s'il l'a été depuis cette feuille : ses erreurs sont déjà montrées.
  if (!known && compiledOf(useCompile.getState(), sheetId).length) return;
  show(tabId, sheetId, object, known ? units : units.map((u) => ({ ...u, errors: [] })), true);
}

/**
 * Après l'exécution de CREATE dans une feuille, réussis ou non : erreurs de chaque objet, dans
 * cette feuille et dans les autres qui montrent son code (relu s'il n'y a pas été modifié),
 * et indicateurs de l'arborescence.
 */
export async function afterCompile(tabId: string, sheetId: string, statements: string[]) {
  const current = sessionOf(tabId)?.info?.server.defaultSchema ?? '';
  const objects: Compiled[] = [];
  for (const sql of statements) {
    const unit = createdUnit(sql);
    if (!unit) continue;
    const object = {
      schema: unit.owner ?? current,
      name: unit.name,
      kind: kindOfType(unit.type),
    };
    if (!objects.some((o) => sameObject(o, object))) objects.push(object);
  }
  refreshInvalid(tabId, objects);
  // Les derniers créés : ceux dont on attend les erreurs.
  for (const object of objects.slice(-MAX_OBJECTS)) {
    const units = await readState(tabId, object);
    if (!units) continue;
    show(tabId, sheetId, object, units);
    await refreshOthers(tabId, object, units, sheetId);
  }
}

/** Objet recompilé hors d'une feuille (menu de l'arborescence) : feuilles ouvertes à jour. */
export async function afterRecompile(tabId: string, object: Compiled, units: CompiledUnit[]) {
  await refreshOthers(tabId, object, units);
}

/** Autres feuilles de l'onglet qui montrent le code d'un objet. */
async function refreshOthers(
  tabId: string,
  object: Compiled,
  units: CompiledUnit[],
  except?: string,
) {
  const sessionId = sessionOf(tabId)?.info?.sessionId;
  for (const sheet of tabById(tabId)?.sheets ?? []) {
    const { source } = sheet;
    if (sheet.id === except || !source || !sameObject(objectOf(source), object)) continue;
    // Modifiée et pas encore compilée : laissée telle quelle.
    if (!isOriginal(sheet) || !sessionId) continue;
    const text = await backend
      .objectSource(sessionId, object, source.part)
      .then(normalizeLineEndings, () => null);
    const now = tabById(tabId)?.sheets.find((s) => s.id === sheet.id);
    if (text === null || !now || !isOriginal(now)) continue;
    if (text !== now.sql)
      useTabs.getState().updateSheet(tabId, sheet.id, {
        sql: text,
        source: { ...source, digest: digest(text) },
      });
    show(tabId, sheet.id, object, units, true);
  }
}

/** Catégories de ces objets relues dans l'arborescence, si elles y sont chargées. */
function refreshInvalid(tabId: string, objects: Compiled[]) {
  const tree = treeOf(tabId);
  const keys = new Set<string>();
  for (const { schema, kind } of objects) {
    const key = objectsKey(schema, kind);
    if (keys.has(key) || tree.objects[key]?.status !== 'done') continue;
    keys.add(key);
    void useTree.getState().loadObjects(tabId, schema, kind, true);
  }
}
