import { describe, expect, it } from 'vitest';
import { newSubstitutions, references, substitute } from './substitution';

/** Réponses successives aux demandes de valeur ; noms demandés gardés dans `asked`. */
function answers(...values: (string | null)[]) {
  const asked: string[] = [];
  return {
    asked,
    ask: async (name: string) => {
      asked.push(name);
      return values.shift() ?? null;
    },
  };
}

describe('references', () => {
  it('noms, &&, point de concaténation, & seul', () => {
    expect(references("SELECT * FROM &schema..emp WHERE x = '&&val' AND a & b", '&')).toEqual([
      { from: 14, to: 22, name: 'schema', keep: false },
      { from: 38, to: 43, name: 'val', keep: true },
    ]);
  });

  it('ignore les commentaires, pas les chaînes', () => {
    const sql = "-- &a\nSELECT '&b', '--' || &c /* &d */ FROM dual";
    expect(references(sql, '&').map((r) => r.name)).toEqual(['b', 'c']);
  });

  it('autre caractère de substitution', () => {
    expect(references('SELECT ^x, &y FROM dual', '^').map((r) => r.name)).toEqual(['x']);
  });
});

describe('substitute', () => {
  it('valeurs définies (noms sans casse), arguments &1', async () => {
    const state = newSubstitutions();
    state.values.set('SCHEMA', 'HR');
    state.values.set('1', '42');
    const { ask, asked } = answers();
    expect(await substitute('SELECT * FROM &Schema..emp WHERE id = &1', state, ask)).toBe(
      'SELECT * FROM HR.emp WHERE id = 42',
    );
    expect(asked).toEqual([]);
  });

  it('demande une fois par instruction ; && garde la valeur', async () => {
    const state = newSubstitutions();
    const first = answers('10', 'HR');
    expect(await substitute('SELECT &n, &n, &&owner FROM dual', state, first.ask)).toBe(
      'SELECT 10, 10, HR FROM dual',
    );
    expect(first.asked).toEqual(['n', 'owner']);
    const second = answers('20');
    expect(await substitute('SELECT &n, &owner FROM dual', state, second.ask)).toBe(
      'SELECT 20, HR FROM dual',
    );
    expect(second.asked).toEqual(['n']);
  });

  it('SET DEFINE OFF et renoncement', async () => {
    const state = newSubstitutions();
    expect(await substitute('SELECT &x FROM dual', state, answers().ask)).toBeNull();
    state.prefix = null;
    expect(await substitute("SELECT 'A&B' FROM dual", state, answers().ask)).toBe(
      "SELECT 'A&B' FROM dual",
    );
  });
});
