import { expect, it } from 'vitest';
import { demoStateChange, withDemoState } from './demoStates';
import type { DbObject } from '../types';

const key: DbObject = { schema: 'HR', name: 'FK_JOB_HISTORY_EMPLOYEES', kind: 'foreign-key' };

it('suit les commandes de l’arborescence', () => {
  expect(withDemoState('demo-oracle', key).states).toEqual(['disabled']);
  demoStateChange(
    'demo-oracle',
    'ALTER TABLE hr.job_history ENABLE CONSTRAINT fk_job_history_employees',
  );
  expect(withDemoState('demo-oracle', key)).toBe(key);
  demoStateChange(
    'demo-oracle',
    'ALTER TABLE hr.job_history DISABLE CONSTRAINT fk_job_history_employees;',
  );
  expect(withDemoState('demo-oracle', key).states).toEqual(['disabled']);

  const index: DbObject = { schema: 'HR', name: 'EMP_NAME_IX', kind: 'index' };
  expect(withDemoState('demo-oracle', index).states).toEqual(['unusable']);
  demoStateChange('demo-oracle', 'ALTER INDEX hr.emp_name_ix REBUILD');
  expect(withDemoState('demo-oracle', index).states).toBeUndefined();
});

it('comprend SQL Server, chaque connexion à part', () => {
  const fk: DbObject = { schema: 'dbo', name: 'fk_orders_customers', kind: 'foreign-key' };
  demoStateChange('a', 'ALTER TABLE [dbo].[orders] NOCHECK CONSTRAINT [fk_orders_customers]');
  expect(withDemoState('a', fk).states).toEqual(['disabled']);
  expect(withDemoState('b', fk).states).toBeUndefined();
  demoStateChange(
    'a',
    'ALTER TABLE [dbo].[orders] WITH CHECK CHECK CONSTRAINT [fk_orders_customers]',
  );
  expect(withDemoState('a', fk).states).toBeUndefined();
});
