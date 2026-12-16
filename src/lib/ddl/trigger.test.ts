import { describe, expect, it } from 'vitest';
import type { TriggerInfo } from '../types';
import {
  canDisableTrigger,
  changedTriggers,
  hasTriggers,
  triggerHeader,
  triggerStatements,
  triggerTemplate,
} from './trigger';

const trigger = (name: string, enabled = true): TriggerInfo => ({
  name,
  timing: 'before',
  events: ['insert'],
  forEachRow: true,
  enabled,
  definition: null,
});

describe('déclencheurs du concepteur', () => {
  it('bases concernées', () => {
    expect(hasTriggers('oracle')).toBe(true);
    expect(hasTriggers('sqlite')).toBe(true);
    expect(hasTriggers('duckdb')).toBe(false);
    expect(hasTriggers('salesforce')).toBe(false);
    expect(canDisableTrigger('sql-server')).toBe(true);
    expect(canDisableTrigger('mysql')).toBe(false);
    expect(canDisableTrigger('sqlite')).toBe(false);
  });

  it('changements retenus : suppression, ou activation différente de l’état lu', () => {
    const triggers = [trigger('a'), trigger('b', false), trigger('c'), trigger('d')];
    const changes = new Map([
      ['a', { name: 'a', enabled: false }],
      ['b', { name: 'b', enabled: false }],
      ['c', { name: 'c', enabled: false, drop: true }],
      ['inconnu', { name: 'inconnu', drop: true }],
    ]);
    expect(changedTriggers(triggers, changes)).toEqual([
      { name: 'a', enabled: false },
      { name: 'c', drop: true },
    ]);
  });

  it('instructions par base', () => {
    const changes = [
      { name: 'trg_audit', enabled: false },
      { name: 'trg_old', drop: true },
    ];
    expect(triggerStatements('postgres', 'public', 'orders', changes)).toEqual([
      'ALTER TABLE public.orders DISABLE TRIGGER trg_audit',
      'DROP TRIGGER trg_old ON public.orders',
    ]);
    expect(triggerStatements('sql-server', 'dbo', 'Orders', changes)).toEqual([
      'DISABLE TRIGGER dbo.trg_audit ON dbo.Orders',
      'DROP TRIGGER dbo.trg_old',
    ]);
    expect(
      triggerStatements('oracle', 'HR', 'EMPLOYEES', [
        { name: 'TRG_AUDIT', enabled: true },
        { name: 'TRG_OLD', drop: true },
      ]),
    ).toEqual(['ALTER TRIGGER HR.TRG_AUDIT ENABLE', 'DROP TRIGGER TRG_OLD']);
    // MySQL : pas de désactivation, seulement la suppression.
    expect(triggerStatements('mysql', 'shop', 'orders', changes)).toEqual([
      'DROP TRIGGER shop.trg_old',
    ]);
  });

  it('modèle d’un nouveau déclencheur', () => {
    expect(triggerTemplate('oracle', 'HR', 'EMPLOYEES')).toBe(
      [
        'CREATE OR REPLACE TRIGGER HR.TRG_EMPLOYEES',
        'BEFORE INSERT OR UPDATE ON HR.EMPLOYEES',
        'FOR EACH ROW',
        'BEGIN',
        '  NULL;',
        'END;',
        '/',
        '',
      ].join('\n'),
    );
    const pg = triggerTemplate('postgres', 'public', 'orders');
    expect(pg).toContain('CREATE OR REPLACE FUNCTION public.trg_orders_fn() RETURNS trigger');
    expect(pg).toContain('FOR EACH ROW EXECUTE FUNCTION public.trg_orders_fn();');
    expect(triggerTemplate('sql-server', 'dbo', 'Orders')).toContain(
      'ON dbo.Orders\nAFTER INSERT, UPDATE',
    );
    expect(triggerTemplate('sqlite', 'main', 'orders')).toContain('AFTER INSERT ON orders');
  });

  it('en-tête SQLite (démonstration), comme `parse_trigger_header` du moteur', () => {
    expect(
      triggerHeader(`CREATE TRIGGER IF NOT EXISTS trg_orders_audit AFTER UPDATE OF status, total ON orders
        FOR EACH ROW WHEN NEW.status <> 'BEFORE' BEGIN INSERT INTO audit VALUES (1); END`),
    ).toEqual({ timing: 'after', events: ['update'] });
    expect(
      triggerHeader(
        'create temp trigger "after delete" -- AFTER\n insert on main.clients begin select 1; end',
      ),
    ).toEqual({ timing: null, events: ['insert'] });
    expect(
      triggerHeader('CREATE TRIGGER v_ins INSTEAD OF INSERT ON v BEGIN SELECT 1; END'),
    ).toEqual({
      timing: 'instead-of',
      events: ['insert'],
    });
  });
});
