import { describe, expect, it } from 'vitest';
import { t as translate } from '../i18n';
import {
  choiceLabel,
  choiceTitle,
  inTerminal,
  connectedRefusal,
  terminalAppKey,
  choiceGroups,
  terminalChoices,
  sqlplusRun,
  terminalLabels,
  terminalLetsThrough,
} from './terminal';
import type { Provider, TerminalProfile } from './types';

const key = (
  k: string,
  mods: Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey', boolean>> = {},
) => ({
  key: k,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...mods,
});

describe('terminalLabels', () => {
  it('numérote un interpréteur ouvert plusieurs fois, préfère le titre du programme', () => {
    const name = (shell: string) => (shell === 'pwsh' ? 'PowerShell 7' : shell);
    expect(
      terminalLabels(
        [
          { shell: 'pwsh', title: null },
          { shell: 'bash', title: null },
          { shell: 'pwsh', title: '' },
          { shell: 'bash', title: ' vim notes.md ' },
        ],
        name,
      ),
    ).toEqual(['PowerShell 7', 'bash', 'PowerShell 7 (2)', 'vim notes.md']);
  });

  it('SQL*Plus : nom de la connexion, numéroté par connexion', () => {
    const name = (shell: string) => (shell === 'sqlplus' ? 'SQL*Plus' : shell);
    expect(
      terminalLabels(
        [
          { shell: 'sqlplus', connectionName: 'RH', title: null },
          { shell: 'sqlplus', title: null },
          { shell: 'sqlplus', connectionName: 'RH', title: null },
          { shell: 'sqlplus', connectionName: 'Compta', title: null },
          { shell: 'sqlplus', connectionName: 'RH', scriptName: 'deploie.sql', title: null },
        ],
        name,
      ),
    ).toEqual([
      'SQL*Plus · RH',
      'SQL*Plus',
      'SQL*Plus · RH (2)',
      'SQL*Plus · Compta',
      'SQL*Plus · RH · deploie.sql',
    ]);
  });
});

const profile = (
  id: string,
  kind: TerminalProfile['kind'],
  isDefault = false,
): TerminalProfile => ({
  id,
  kind,
  shell: kind === 'sqlplus' ? 'sqlplus' : id.replace(/^(shell|tool):/, ''),
  program: `/bin/${id}`,
  default: isDefault,
});

const oracle = {
  id: 'c1',
  name: 'RH',
  provider: 'oracle' as const,
  readOnly: false,
  masking: null,
  environment: null,
};

describe('terminalChoices', () => {
  const shells = [profile('shell:bash', 'shell', true), profile('shell:zsh', 'shell')];
  const sqlplus = profile('sqlplus', 'sqlplus');

  it('interpréteurs, puis SQL*Plus connecté (Oracle) et sans connexion', () => {
    const info = { profiles: [...shells, sqlplus], maskForced: false };
    const choices = terminalChoices(info, oracle);
    expect(choices.map((c) => [c.profile.id, c.connection?.id ?? null, c.refusal])).toEqual([
      ['shell:bash', null, null],
      ['shell:zsh', null, null],
      ['sqlplus', 'c1', null],
      ['sqlplus', null, null],
    ]);
    // Base sans outil, ou sans connexion : SQL*Plus générique seulement.
    expect(terminalChoices(info, { ...oracle, provider: 'duckdb' }).length).toBe(3);
    expect(terminalChoices(info, null).length).toBe(3);
  });

  it('sans SQL*Plus installé : les interpréteurs seulement', () => {
    expect(terminalChoices({ profiles: shells, maskForced: false }, oracle).length).toBe(2);
  });

  it('listes du panneau : interpréteurs, puis outils des bases ; jamais de liste vide', () => {
    const choices = terminalChoices({ profiles: [...shells, sqlplus], maskForced: false }, oracle);
    expect(choiceGroups(choices, false).map((g) => [g.kind, g.choices.length])).toEqual([
      ['shells', 2],
      ['databases', 2],
    ]);
    const only = terminalChoices({ profiles: shells, maskForced: false }, oracle);
    expect(choiceGroups(only, false).map((g) => g.kind)).toEqual(['shells']);
    // SQL*Plus à télécharger : une ligne à lui dans la liste des bases.
    expect(choiceGroups(only, true).map((g) => [g.kind, g.choices.length])).toEqual([
      ['shells', 2],
      ['databases', 0],
    ]);
  });

  it('refus : lecture seule, masquage de la connexion ou du poste', () => {
    expect(connectedRefusal(oracle, false)).toBeNull();
    expect(connectedRefusal({ ...oracle, readOnly: true }, false)).toBe('readOnly');
    expect(connectedRefusal({ ...oracle, masking: { enabled: true, auto: true } }, false)).toBe(
      'masked',
    );
    expect(
      connectedRefusal({ ...oracle, masking: { enabled: false, auto: true } }, false),
    ).toBeNull();
    expect(connectedRefusal(oracle, true)).toBe('masked');
    const info = { profiles: [sqlplus], maskForced: true };
    expect(terminalChoices(info, oracle)[0]!.refusal).toBe('masked');
  });
});

describe('outils des autres bases', () => {
  const shells = [profile('shell:bash', 'shell', true)];
  const tools = ['psql', 'sqlcmd', 'mysql', 'sqlite3'].map((id) => profile(`tool:${id}`, 'tool'));
  const info = {
    profiles: [...shells, ...tools, profile('sqlplus', 'sqlplus')],
    maskForced: false,
  };
  const of = (provider: Provider, extra = {}) => ({
    ...oracle,
    id: 'c2',
    name: 'Ventes',
    provider,
    ...extra,
  });

  it('l’outil de la base de l’onglet, connecté, avant SQL*Plus sans connexion', () => {
    const choices = terminalChoices(info, of('postgres'));
    expect(choices.map((c) => [c.profile.id, c.connection?.id ?? null, c.refusal])).toEqual([
      ['shell:bash', null, null],
      ['tool:psql', 'c2', null],
      ['sqlplus', null, null],
    ]);
    expect(choiceLabel(translate, choices[1]!)).toBe('psql · Ventes');
    expect(choiceTitle(translate, choices[1]!)).toBe('/bin/tool:psql');
    expect(terminalChoices(info, of('sql-server'))[1]!.profile.id).toBe('tool:sqlcmd');
    expect(terminalChoices(info, of('sqlite'))[1]!.profile.id).toBe('tool:sqlite3');
  });

  it('MariaDB : client mysql, nommé mariadb', () => {
    const choice = terminalChoices(info, of('mariadb'))[1]!;
    expect([choice.profile.id, choice.profile.shell]).toEqual(['tool:mysql', 'mariadb']);
    expect(terminalChoices(info, of('mysql'))[1]!.profile.shell).toBe('mysql');
  });

  it('DuckDB et Salesforce : aucun outil', () => {
    expect(terminalChoices(info, of('duckdb')).map((c) => c.profile.id)).toEqual([
      'shell:bash',
      'sqlplus',
    ]);
    expect(terminalChoices(info, of('salesforce')).length).toBe(2);
  });

  it('outil absent du poste : proposé grisé, avec la raison', () => {
    const choice = terminalChoices({ profiles: shells, maskForced: false }, of('postgres'))[1]!;
    expect([choice.profile.id, choice.refusal]).toEqual(['tool:psql', 'missing']);
    expect(choiceTitle(translate, choice)).toContain('psql');
  });

  it('mêmes refus que SQL*Plus', () => {
    expect(terminalChoices(info, of('mysql', { readOnly: true }))[1]!.refusal).toBe('readOnly');
    expect(terminalChoices({ ...info, maskForced: true }, of('sqlite'))[1]!.refusal).toBe('masked');
  });
});

describe('touches dans un terminal', () => {
  it('Ctrl seul appartient au programme (Windows, Linux)', () => {
    expect(terminalLetsThrough(key('w', { ctrlKey: true }), false)).toBe(false);
    expect(terminalLetsThrough(key('r', { ctrlKey: true }), false)).toBe(false);
    expect(terminalLetsThrough(key('P', { ctrlKey: true, shiftKey: true }), false)).toBe(true);
    expect(terminalLetsThrough(key('t', { ctrlKey: true, altKey: true }), false)).toBe(true);
    expect(terminalLetsThrough(key('Tab', { ctrlKey: true }), false)).toBe(true);
    expect(terminalLetsThrough(key('F1'), false)).toBe(true);
    expect(terminalLetsThrough(key('F5'), false)).toBe(false);
  });

  it('macOS : ⌘ à l’application, Contrôle au programme', () => {
    expect(terminalLetsThrough(key('w', { metaKey: true }), true)).toBe(true);
    expect(terminalLetsThrough(key('c', { ctrlKey: true }), true)).toBe(false);
  });

  it('seuls les raccourcis de l’application sont retenus', () => {
    // Palette (Ctrl+Maj+P) et terminal (Ctrl+Alt+T) : à l'application.
    expect(terminalAppKey(key('P', { ctrlKey: true, shiftKey: true }), false)).toBe(true);
    expect(terminalAppKey(key('t', { ctrlKey: true, altKey: true }), false)).toBe(true);
    // Ctrl+Maj+C (copier) n'est pas un raccourci global : au terminal.
    expect(terminalAppKey(key('C', { ctrlKey: true, shiftKey: true }), false)).toBe(false);
    expect(terminalAppKey(key('w', { ctrlKey: true }), false)).toBe(false);
    expect(terminalAppKey(key('w', { metaKey: true }), true)).toBe(true);
    expect(terminalAppKey(key('2', { metaKey: true }), true)).toBe(true);
    expect(terminalAppKey(key('t', { metaKey: true, ctrlKey: true }), true)).toBe(true);
  });

  it('élément dans un terminal', () => {
    expect(inTerminal(null)).toBe(false);
    const inside = { closest: (s: string) => (s === '.bl-terminal' ? {} : null) };
    expect(inTerminal(inside as unknown as EventTarget)).toBe(true);
    expect(inTerminal({ closest: () => null } as unknown as EventTarget)).toBe(false);
  });
});

describe('sqlplusRun', () => {
  const file = { path: '/srv/scripts/deploie.sql', name: 'deploie.sql' };
  const sql = 'prompt Début\n@@tables.sql\n';

  it('fichier enregistré tel quel : appelé par son chemin', () => {
    expect(sqlplusRun({ title: 'deploie.sql', sql, file, savedSql: sql }, null, true)).toEqual({
      script: { file: '/srv/scripts/deploie.sql' },
      name: 'deploie.sql',
      selection: false,
    });
  });

  it('fichier modifié, ou sélection : le texte, depuis le dossier du fichier', () => {
    expect(
      sqlplusRun({ title: 'deploie.sql', sql: `${sql}commit;`, file, savedSql: sql }, null, true),
    ).toEqual({
      script: { text: `${sql}commit;`, dir: '/srv/scripts' },
      name: 'deploie.sql',
      selection: false,
    });
    expect(
      sqlplusRun({ title: 'deploie.sql', sql, file, savedSql: sql }, 'prompt Début', true),
    ).toEqual({
      script: { text: 'prompt Début', dir: '/srv/scripts' },
      name: 'deploie.sql',
      selection: true,
    });
  });

  it('feuille sans fichier, démo, rien à exécuter', () => {
    expect(sqlplusRun({ title: 'Feuille 1', sql: 'select 1 from dual;' }, ' ', true)).toEqual({
      script: { text: 'select 1 from dual;', dir: null },
      name: 'Feuille 1',
      selection: false,
    });
    // Démo : pas de lecture par chemin, le texte part toujours.
    expect(sqlplusRun({ title: 'x', sql, file, savedSql: sql }, null, false)?.script).toEqual({
      text: sql,
      dir: null,
    });
    expect(sqlplusRun({ title: 'Feuille 1', sql: '  \n' }, null, true)).toBeNull();
  });
});
