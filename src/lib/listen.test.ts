import { describe, expect, it } from 'vitest';
import {
  listenKinds,
  notificationLine,
  parseSources,
  prettyPayload,
  queryTable,
  sendable,
  sendScript,
  singleSource,
} from './listen';

describe('mécanismes par moteur', () => {
  it('miroir du moteur', () => {
    expect(listenKinds('postgres')).toEqual(['pg-notify']);
    expect(listenKinds('oracle')).toHaveLength(4);
    expect(listenKinds('sql-server')).toEqual(['sql-server-queue']);
    expect(listenKinds('mysql')).toEqual([]);
    expect(singleSource('oracle-queue')).toBe(true);
    expect(sendable('sql-server-queue')).toBe(false);
    expect(sendable('oracle-alert')).toBe(true);
  });
});

describe('sources saisies', () => {
  it('noms par ligne ou par virgule, doublons retirés', () => {
    expect(parseSources('pg-notify', 'commandes, stocks\n\ncommandes')).toEqual([
      'commandes',
      'stocks',
    ]);
    expect(parseSources('sql-server-queue', 'dbo.A\ndbo.B')).toEqual(['dbo.A']);
  });

  it('requêtes CQN séparées par une ligne vide ou un point-virgule', () => {
    expect(
      parseSources(
        'oracle-change',
        'SELECT id\nFROM commandes\n\nSELECT * FROM stocks;\nSELECT 1 FROM dual;',
      ),
    ).toEqual(['SELECT id\nFROM commandes', 'SELECT * FROM stocks', 'SELECT 1 FROM dual']);
  });
});

describe('scripts d’envoi', () => {
  it('par mécanisme, littéraux protégés', () => {
    expect(sendScript('pg-notify', 'c', "l'essai")).toBe("SELECT pg_notify('c', 'l''essai');");
    expect(sendScript('oracle-alert', 'ALERTE', 'x')).toContain(
      "DBMS_ALERT.SIGNAL('ALERTE', 'x');",
    );
    expect(sendScript('oracle-pipe', 'TUBE', 'x')).toContain("SEND_MESSAGE('TUBE')");
    expect(sendScript('oracle-queue', 'HR.Q', 'x')).toContain("UTL_RAW.CAST_TO_RAW('x')");
    expect(sendScript('sql-server-queue', 'dbo.Commandes', 'x')).toContain(
      "FROM SERVICE [Commandes_Service] TO SERVICE N'Commandes_Service'",
    );
    expect(sendScript('oracle-change', 'SELECT id FROM hr.employees WHERE 1=1', '')).toContain(
      'UPDATE hr.employees SET',
    );
    expect(sendScript('pg-notify', '  ', 'x')).toBeNull();
  });

  it('table d’une requête', () => {
    expect(queryTable('select * from "HR"."EMP" e')).toBe('"HR"."EMP"');
    expect(queryTable('SELECT 1')).toBeNull();
  });
});

describe('affichage', () => {
  it('JSON indenté, texte tel quel', () => {
    expect(prettyPayload('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(prettyPayload('{pas du json')).toBe('{pas du json');
    expect(prettyPayload('bonjour')).toBe('bonjour');
  });

  it('ligne de texte', () => {
    const line = notificationLine(
      {
        kind: 'pg-notify',
        source: 'c',
        payload: 'p',
        details: [{ name: 'sender', value: '42' }],
      },
      Date.UTC(2026, 0, 2, 3, 4, 5),
    );
    expect(line).toBe('2026-01-02T03:04:05.000Z\tpg-notify\tc\tp\tsender=42');
  });
});
