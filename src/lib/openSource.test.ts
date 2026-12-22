import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompiledUnit, DbObject, SourcePart } from './types';

// Moteur simulé : code de chaque objet et état de compilation, modifiables par les tests.
const engine = vi.hoisted(() => ({
  sources: {} as Record<string, string>,
  units: [] as CompiledUnit[],
  /** Réponses retenues, pour simuler une lecture lente. */
  gate: null as Promise<void> | null,
}));
vi.mock('./backend', () => {
  const known = {
    objectSource: vi.fn(async (_session: string, object: DbObject, part?: SourcePart) => {
      const { gate } = engine;
      const text = engine.sources[`${object.name}${part ? `|${part}` : ''}`];
      if (gate) await gate;
      if (text === undefined) throw { code: 'unsupported', message: '' };
      return text;
    }),
    compileState: vi.fn(async () => engine.units),
  };
  // Le reste du moteur (espace de travail, connexions…) : sans effet.
  const backend = new Proxy(known, {
    get: (target, key) => target[key as keyof typeof known] ?? (async () => null),
  });
  return { realEngine: false, backend };
});

const { openSource } = await import('./actions');
const { afterCompile, loadCompileState } = await import('./compileActions');
const { compiledOf, useCompile } = await import('../store/compile');
const { useConnections } = await import('../store/connections');
const { useSessions } = await import('../store/sessions');
const { tabById, useTabs } = await import('../store/tabs');
type Connections = ReturnType<typeof useConnections.getState>['list'];

const pack: DbObject = { schema: 'HR', name: 'EMP_PKG', kind: 'package' };
const proc: DbObject = { schema: 'HR', name: 'ADD_JOB', kind: 'procedure' };
let tabId = '';
const tab = () => tabById(tabId)!;
const shown = () => tab().sheets.find((s) => s.id === tab().activeSheet)!;
const titles = () => tab().sheets.map((s) => s.title);

beforeEach(() => {
  engine.gate = null;
  engine.units = [];
  engine.sources = {
    'EMP_PKG|spec': 'CREATE PACKAGE emp_pkg AS\r\nEND;\r\n/\r\n',
    'EMP_PKG|body': 'CREATE PACKAGE BODY emp_pkg AS\n  x NUMBER := y;\nEND;\n/\n',
    ADD_JOB: 'CREATE PROCEDURE add_job IS BEGIN NULL; END;\n/\n',
  };
  useConnections.setState({
    list: [{ id: 'c', name: 'c', provider: 'oracle' }] as Connections,
  });
  tabId = useTabs.getState().open('c', true);
  useSessions.setState({
    byTab: {
      [tabId]: {
        status: 'connected',
        completion: {},
        info: { sessionId: 's', server: { defaultSchema: 'HR' } } as never,
      },
    },
  });
  useCompile.setState({ bySheet: {}, closed: {} });
});

describe('définition d’un objet dans une feuille', () => {
  it('une seule feuille d’aperçu, reprise par l’objet suivant', async () => {
    const before = tab().sheets.length;
    await openSource(tabId, pack, { part: 'spec', preview: true });
    expect(shown()).toMatchObject({ title: 'EMP_PKG (spec)', preview: true });
    // Fins de ligne ramenées à celles de l'éditeur.
    expect(shown().sql).toBe('CREATE PACKAGE emp_pkg AS\nEND;\n/\n');
    const { id } = shown();
    await openSource(tabId, proc, { preview: true });
    expect(shown()).toMatchObject({ id, title: 'ADD_JOB', preview: true });
    expect(tab().sheets).toHaveLength(before + 1);
  });

  it('double-clic : l’aperçu est gardé, le suivant s’ouvre à côté', async () => {
    await openSource(tabId, pack, { part: 'spec', preview: true });
    await openSource(tabId, pack, { part: 'spec', preview: 'keep' });
    expect(shown().preview).toBeFalsy();
    await openSource(tabId, proc, { preview: true });
    expect(titles()).toEqual(expect.arrayContaining(['EMP_PKG (spec)', 'ADD_JOB']));
  });

  it('un texte modifié n’est jamais remplacé', async () => {
    await openSource(tabId, pack, { part: 'spec', preview: true });
    const { id } = shown();
    useTabs.getState().updateSheet(tabId, id, { sql: 'mon code' });
    await openSource(tabId, proc, { preview: true });
    expect(tab().sheets.find((s) => s.id === id)!.sql).toBe('mon code');
    await openSource(tabId, pack, { part: 'spec', preview: true });
    expect(shown()).toMatchObject({ id, sql: 'mon code' });
    await openSource(tabId, pack, { part: 'body', into: id });
    expect(shown().id).not.toBe(id);
  });

  it('Spec puis Body dans la même feuille', async () => {
    await openSource(tabId, pack, { part: 'spec' });
    const { id } = shown();
    await openSource(tabId, pack, { part: 'body', into: id });
    expect(shown()).toMatchObject({ id, title: 'EMP_PKG (body)' });
  });

  it('un aperçu dépassé par un autre clic est ignoré', async () => {
    let release = () => {};
    engine.gate = new Promise((resolve) => (release = resolve));
    const slow = openSource(tabId, pack, { part: 'body', preview: true });
    await Promise.resolve();
    engine.gate = null;
    await openSource(tabId, proc, { preview: true });
    release();
    await slow;
    expect(shown().title).toBe('ADD_JOB');
    expect(titles()).not.toContain('EMP_PKG (body)');
  });
});

describe('erreurs de compilation des feuilles', () => {
  const broken: CompiledUnit[] = [
    { objectType: 'PACKAGE', valid: true, errors: [] },
    {
      objectType: 'PACKAGE BODY',
      valid: false,
      errors: [{ line: 2, position: 15, text: "PLS-00201: identifier 'Y' must be declared" }],
    },
  ];
  const errors = (sheetId: string) =>
    compiledOf(useCompile.getState(), sheetId).flatMap((s) => s.units.flatMap((u) => u.errors));

  it('situées dans le code lu, pas dans un code modifié', async () => {
    engine.units = broken;
    await openSource(tabId, pack, { part: 'body' });
    const { id, source, sql } = shown();
    await loadCompileState(tabId, id, source!);
    const [error] = errors(id);
    expect(sql.slice(error.from, error.to)).toBe('y');
    useCompile.getState().forget(id);
    useTabs.getState().updateSheet(tabId, id, { sql: `-- note\n${sql}` });
    await loadCompileState(tabId, id, source!);
    expect(errors(id)).toEqual([]);
  });

  it('après un CREATE : dans la feuille exécutée et celles qui montrent l’objet', async () => {
    await openSource(tabId, pack, { part: 'body' });
    const viewer = shown().id;
    const sql = 'CREATE PACKAGE BODY emp_pkg AS\n  x NUMBER := z;\nEND;';
    const author = useTabs.getState().addSheet(tabId, { sql });
    engine.sources['EMP_PKG|body'] = `${sql}\n/\n`;
    engine.units = broken;
    await afterCompile(tabId, author, [sql]);
    expect(errors(author)[0]).toMatchObject({ line: 2 });
    expect(tab().sheets.find((s) => s.id === viewer)!.sql).toBe(`${sql}\n/\n`);
    expect(errors(viewer)).toHaveLength(1);
    engine.units = broken.map((u) => ({ ...u, valid: true, errors: [] }));
    await afterCompile(tabId, author, [sql]);
    expect(errors(author)).toEqual([]);
    expect(errors(viewer)).toEqual([]);
  });
});
