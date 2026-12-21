import { describe, expect, it } from 'vitest';
import { translate, type Translate } from '../../i18n';
import type { DataDiff, RowDiff, SchemaSnapshot } from '../types';
import type { DataPlan } from './data';
import { diffSchemas } from './diff';
import { compareReport, compareReportHtml, REPORT_ROWS } from './report';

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

const plan: DataPlan = {
  sqlA: '',
  sqlB: '',
  columns: ['id', 'note'],
  columnsB: ['id', 'note'],
  keyColumns: 1,
  keyKind: 'primary',
};

const dataDiff: DataDiff = {
  rowsA: 3,
  rowsB: 3,
  same: 0,
  changed: 0,
  onlyA: 0,
  onlyB: 0,
  duplicates: 0,
  differences: [],
  truncated: false,
  elapsed: 1,
};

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

  it('lignes de données différentes : clé, valeurs de A et de B, lignes d’un seul côté', () => {
    const diff = diffSchemas(base(), base());
    const differences: RowDiff[] = [
      { kind: 'changed', a: [1, 'Brouillon'], b: [1, 'Draft'], changed: [1] },
      { kind: 'only-a', a: [2, null] },
      { kind: 'only-b', b: [3, 'x'.repeat(120)] },
    ];
    const text = compareReport(diff, { a: 'A', b: 'B' }, fr, {
      data: {
        'table|orders': {
          status: 'done',
          plan: { ...plan, keyColumns: 1 },
          diff: { ...dataDiff, changed: 1, onlyA: 1, onlyB: 1, differences },
        },
      },
    });
    expect(text).toContain('### `orders`\n\n| État | Clé | Valeurs (A → B) |');
    expect(text).toContain('| Modifiées | id = `1` | note : `Brouillon` → `Draft` |');
    expect(text).toContain('| Seulement dans A | id = `2` | note = `NULL` |');
    expect(text).toContain(`| Seulement dans B | id = \`3\` | note = \`${'x'.repeat(79)}…\` |`);
  });

  it('au plus REPORT_ROWS lignes détaillées par table, les autres comptées', () => {
    const differences: RowDiff[] = Array.from({ length: REPORT_ROWS + 5 }, (_, i) => ({
      kind: 'only-a',
      a: [i, 'n'],
    }));
    const text = compareReport(diffSchemas(base(), base()), { a: 'A', b: 'B' }, en, {
      data: {
        'table|orders': {
          status: 'done',
          plan,
          diff: { ...dataDiff, onlyA: REPORT_ROWS + 12, differences, truncated: true },
        },
      },
    });
    expect(text.match(/^\| Only in A \| id/gm)).toHaveLength(REPORT_ROWS);
    expect(text).toContain('… and 12 more differing rows (see the comparison).');
  });

  it('HTML : document autonome, textes échappés, même contenu', () => {
    const a = base();
    a.tables[0].columns[1].dataType = 'varchar(<script>alert("x")</script>)';
    const html = compareReportHtml(diffSchemas(a, base()), { a: 'Dév & co', b: 'B' }, fr, {
      lang: 'fr-FR',
      date: '21/12/2026',
    });
    expect(html.startsWith('<!DOCTYPE html>\n<html lang="fr-FR">')).toBe(true);
    expect(html).toContain('<title>Différences de schémas</title>');
    expect(html).toContain('<h1>Différences de schémas</h1>');
    expect(html).toContain('<li><strong>A</strong> (Référence) — Dév &amp; co</li>');
    expect(html).toContain(
      '<code>varchar(&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;) NULL</code>',
    );
    expect(html).not.toContain('<script');
    expect(html).toContain('<th class="num">Objets</th>');
    // Aucune ressource externe : ni lien, ni image, ni adresse.
    expect(html).not.toMatch(/<link|<img|https?:/);
    expect(html.endsWith('</html>\n')).toBe(true);
  });
});
