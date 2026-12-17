import { describe, expect, it } from 'vitest';
import {
  clampInterval,
  conditionMet,
  conditionText,
  dueAt,
  dueWatches,
  isReadQuery,
  numberOf,
  resultDigest,
  checkupAlert,
  checkupWatchOf,
  everyText,
  intervalText,
  shouldNotify,
  type Watch,
} from './watches';
import type { Translate } from '../i18n';
import type { CheckupDiff } from './checkup/history';
import type { Finding } from './checkup/model';

const watch = (patch: Partial<Watch>): Watch => ({
  id: 'w',
  name: 'w',
  connectionId: 'c',
  sql: 'SELECT 1',
  interval: 5,
  condition: { kind: 'rows', op: '>', value: 0 },
  timeout: 30,
  enabled: true,
  createdAt: 0,
  ...patch,
});

describe('requêtes surveillées', () => {
  it('évalue les conditions', () => {
    const result = { rows: 3, first: '12,5', digest: 'a' };
    expect(conditionMet({ kind: 'rows', op: '>', value: 0 }, result)).toBe(true);
    expect(conditionMet({ kind: 'rows', op: '=', value: 0 }, result)).toBe(false);
    expect(conditionMet({ kind: 'value', op: '>=', value: 12.5 }, result)).toBe(true);
    expect(conditionMet({ kind: 'value', op: '<', value: 10 }, { ...result, first: 'abc' })).toBe(
      false,
    );
    // Changement : jamais à la première exécution, qui sert de référence.
    expect(conditionMet({ kind: 'change' }, result)).toBe(false);
    expect(conditionMet({ kind: 'change' }, result, 'a')).toBe(false);
    expect(conditionMet({ kind: 'change' }, result, 'b')).toBe(true);
  });

  it('notifie un seuil quand il vient d’être franchi, un changement à chaque fois', () => {
    const rows = { kind: 'rows', op: '>', value: 0 } as const;
    expect(shouldNotify(rows, true, false)).toBe(true);
    expect(shouldNotify(rows, true, true)).toBe(false);
    expect(shouldNotify(rows, false, true)).toBe(false);
    expect(shouldNotify({ kind: 'change' }, true, true)).toBe(true);
  });

  it('calcule une empreinte stable du résultat', () => {
    const a = resultDigest(
      ['id', 'name'],
      [
        [1, 'x'],
        [2, null],
      ],
    );
    expect(
      resultDigest(
        ['id', 'name'],
        [
          [1, 'x'],
          [2, null],
        ],
      ),
    ).toBe(a);
    expect(
      resultDigest(
        ['id', 'name'],
        [
          [1, 'x'],
          [2, ''],
        ],
      ),
    ).not.toBe(a);
    expect(a.startsWith('2:')).toBe(true);
  });

  it('planifie les exécutions', () => {
    expect(dueAt(watch({}))).toBe(0);
    const last = { at: 1_000_000, ok: true, ms: 5, alert: false };
    expect(dueAt(watch({ last }))).toBe(1_000_000 + 5 * 60_000);
    const list = [
      watch({ id: 'a' }),
      watch({ id: 'b', last }),
      watch({ id: 'c', enabled: false }),
      watch({ id: 'd' }),
    ];
    expect(dueWatches(list, 1_000_000 + 60_000, new Set(['d'])).map((w) => w.id)).toEqual(['a']);
    expect(clampInterval(0)).toBe(1);
    expect(clampInterval(99_999)).toBe(7 * 1440);
  });

  it('n’accepte que des requêtes de lecture', () => {
    expect(isReadQuery("SELECT COUNT(*) FROM orders WHERE status = 'late';")).toBe(true);
    expect(isReadQuery('with x as (select 1) select * from x')).toBe(true);
    expect(isReadQuery("SELECT 'delete' FROM dual")).toBe(true);
    expect(isReadQuery('DELETE FROM orders')).toBe(false);
    expect(isReadQuery('SELECT 1; DELETE FROM orders')).toBe(false);
    expect(isReadQuery('WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d')).toBe(false);
  });

  it('lit les nombres et décrit les conditions', () => {
    expect(numberOf(' 1 234,5 ')).toBe(1234.5);
    expect(numberOf('')).toBeNull();
    expect(numberOf(null)).toBeNull();
    const labels = {
      rows: 'Lignes',
      value: 'Valeur',
      change: 'Résultat changé',
      checkup: 'Bilan de dbo',
    };
    expect(conditionText({ kind: 'rows', op: '>', value: 0 }, labels)).toBe('Lignes > 0');
    expect(conditionText({ kind: 'change' }, labels)).toBe('Résultat changé');
    expect(conditionText({ kind: 'checkup', schema: 'dbo', severity: 'warning' }, labels)).toBe(
      'Bilan de dbo',
    );
  });

  it('bilan de santé surveillé : nouveaux ou aggravés à partir du seuil, notifiés à chaque fois', () => {
    const f = (table: string, severity: Finding['severity']): Finding => ({
      check: 'noPrimaryKey',
      variant: 'finding',
      severity,
      schema: 'dbo',
      table,
      params: { table },
    });
    const diff: CheckupDiff = {
      added: [f('a', 'info'), f('b', 'warning')],
      resolved: [],
      worse: [{ finding: f('c', 'critical'), before: f('c', 'warning') }],
      better: [{ finding: f('d', 'info'), before: f('d', 'critical') }],
      changed: [],
      compared: 1,
    };
    expect(checkupAlert(diff, 'warning').map((x) => x.table)).toEqual(['c', 'b']);
    expect(checkupAlert(diff, 'info').map((x) => x.table)).toEqual(['c', 'b', 'a']);
    expect(checkupAlert(diff, 'critical').map((x) => x.table)).toEqual(['c']);
    // Premier bilan : il sert de référence.
    expect(checkupAlert(null, 'info')).toEqual([]);
    const condition = { kind: 'checkup', schema: 'dbo', severity: 'warning' } as const;
    expect(shouldNotify(condition, true, true)).toBe(true);
    expect(shouldNotify(condition, false, true)).toBe(false);
    expect(
      checkupWatchOf([watch({ id: 'x', condition }), watch({ id: 'y' })], 'c', 'dbo')?.id,
    ).toBe('x');
  });

  it('intervalles en jours', () => {
    const t = ((key: string, p?: { count?: number }) => `${key}:${p?.count}`) as Translate;
    expect(intervalText(t, 10080)).toBe('watches.dialog.days:7');
    expect(intervalText(t, 120)).toBe('watches.dialog.hours:2');
    expect(intervalText(t, 90)).toBe('watches.dialog.minutes:90');
    expect(everyText(t, 1440)).toBe('watches.every.days:1');
    expect(everyText(t, 60)).toBe('watches.every.hours:1');
    expect(everyText(t, 5)).toBe('watches.every.minutes:5');
  });
});
