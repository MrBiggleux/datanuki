import { describe, expect, it } from 'vitest';
import { translate, type Translate } from '../../i18n';
import type { SchemaSnapshot } from '../types';
import { diffSchemas } from './diff';
import { compareReport } from './report';

const fr: Translate = (key, params) => translate('fr', key, params);
const en: Translate = (key, params) => translate('en', key, params);

const base = (): SchemaSnapshot => ({
  provider: 'postgres',
  schema: 'app',
  elapsed: 0,
  tables: [
    {
      name: 'orders',
      kind: 'table',
      columns: [
        { name: 'id', dataType: 'integer', nullable: false, primaryKey: true },
        { name: 'note', dataType: 'text', nullable: true, primaryKey: false },
      ],
      design: {
        indexes: [{ name: 'ix_note', columns: ['note'], unique: false, constraint: false }],
        foreignKeys: [],
        checks: [],
      },
    },
  ],
  objects: [{ name: 'f', kind: 'function', source: 'CREATE FUNCTION f() …' }],
});

describe('rapport des différences', () => {
  it('résumé, objets d’un seul côté, colonnes et contraintes modifiées, données', () => {
    const a = base();
    a.tables[0].columns[1] = {
      ...a.tables[0].columns[1],
      dataType: 'varchar(200)',
      nullable: false,
    };
    a.tables[0].columns.push({
      name: 'total',
      dataType: 'numeric',
      nullable: true,
      primaryKey: false,
    });
    a.tables[0].design!.indexes[0].unique = true;
    a.objects.push({ name: 'g|x', kind: 'procedure', source: 'CREATE PROCEDURE …' });
    const b = base();
    b.objects[0].source = 'CREATE FUNCTION f() -- autre';
    b.tables.push({ name: 'legacy', kind: 'table', columns: [] });
    const diff = diffSchemas(a, b);
    const text = compareReport(diff, { a: 'Dév · app', b: 'v1.2 · app' }, fr, {
      date: '21/12/2026',
      data: {
        'table|orders': {
          status: 'done',
          diff: {
            rowsA: 10,
            rowsB: 9,
            same: 8,
            changed: 1,
            onlyA: 1,
            onlyB: 0,
            duplicates: 0,
            differences: [],
            truncated: false,
            elapsed: 1,
          },
        },
      },
    });
    expect(text).toContain('# Différences de schémas');
    expect(text).toContain('- **A** (Référence) — Dév · app');
    expect(text).toContain('Comparés le 21/12/2026');
    expect(text).toContain('| Seulement dans A | 1 |');
    expect(text).toContain('### Procédures\n\n- `g|x`');
    expect(text).toContain('## Seulement dans B\n\n### Tables\n\n- `legacy`');
    expect(text).toContain(
      '| `note` | type, NULL / NOT NULL | `varchar(200) NOT NULL` | `text NULL` |',
    );
    expect(text).toContain('| `total` | Seulement dans A | `numeric NULL` |  |');
    expect(text).toContain('- Index `ix_note` — unicité');
    expect(text).toContain('#### `f`\n\n- Définition différente');
    expect(text).toContain('| `orders` | 8 | 1 | 1 | 0 |');
    expect(text.endsWith('\n')).toBe(true);
  });

  it('schémas identiques, en anglais, sans date', () => {
    const text = compareReport(diffSchemas(base(), base()), { a: 'A', b: 'B' }, en);
    expect(text).toContain('# Schema differences');
    expect(text).toContain('Both schemas are identical.');
    expect(text).not.toContain('Compared on');
  });

  it('barres verticales des tableaux neutralisées', () => {
    const a = base();
    a.tables[0].columns[1].dataType = 'enum(a|b)';
    const text = compareReport(diffSchemas(a, base()), { a: 'A', b: 'B' }, fr);
    expect(text).toContain('`enum(a\\|b) NULL`');
  });

  it('barre oblique inverse avant une barre verticale : la cellule reste entière', () => {
    const a = base();
    a.tables[0].columns[1].dataType = 'domain(a\\|b)';
    const text = compareReport(diffSchemas(a, base()), { a: 'A', b: 'B' }, fr);
    const row = text.split('\n').find((line) => line.startsWith('| `note`'))!;
    expect(row).toContain('`domain(a\\\\\\|b) NULL`');
  });
});
