import { describe, expect, it } from 'vitest';
import { translate, type Translate } from '../../i18n';
import { diagnosisMarkdown, toolLabel } from './report';

const fr: Translate = (key, params) => translate('fr', key, params);
const en: Translate = (key, params) => translate('en', key, params);

describe('rapport du diagnostic guidé', () => {
  it('libellés : lecture, ou titre du contrôle du bilan', () => {
    expect(toolLabel(en, 'sessions')).toBe('Current sessions');
    expect(toolLabel(en, 'pgTopSql')).toBe('Most expensive queries');
  });

  it('symptôme, lectures par étape (refusées, inconnues, déjà lues) et diagnostic', () => {
    const text = diagnosisMarkdown(
      fr,
      {
        symptom: 'La base est lente depuis 10 h',
        startedAt: 0,
        answer: '**Cause probable** : verrous.\n',
        steps: [
          {
            id: 'a',
            reason: 'Voir les sessions',
            state: 'done',
            unknown: ['DROP TABLE x'],
            tools: [
              {
                tool: 'sessions',
                state: 'done',
                summary: '12 sessions, 3 active(s), 2 bloquée(s)',
              },
              { tool: 'mssqlTopWaits', state: 'done', summary: '1 constat' },
            ],
          },
          {
            id: 'b',
            reason: 'Revoir',
            state: 'declined',
            unknown: [],
            tools: [{ tool: 'storage', state: 'pending' }],
          },
          {
            id: 'c',
            reason: '',
            state: 'done',
            unknown: [],
            tools: [{ tool: 'mssqlTopWaits', state: 'skipped', already: 1 }],
          },
        ],
      },
      'Ventes — production',
      '17/12/2026 10:42',
    );
    expect(text).toBe(
      [
        '# Diagnostic guidé — Ventes — production',
        '',
        'Le 17/12/2026 10:42',
        '',
        '## Symptôme',
        '',
        'La base est lente depuis 10 h',
        '',
        '## Lectures',
        '',
        '### Étape 1 — Voir les sessions',
        '',
        '- Sessions en cours : 12 sessions, 3 active(s), 2 bloquée(s)',
        `- ${fr('checkup.checks.mssqlTopWaits.title')} : 1 constat`,
        '- Non exécuté, hors du catalogue : DROP TABLE x',
        '',
        '### Étape 2 — Revoir',
        '',
        'Lectures refusées : diagnostic à partir de ce qui a déjà été lu.',
        '',
        '### Étape 3',
        '',
        `- ${fr('checkup.checks.mssqlTopWaits.title')} : déjà lu à l'étape 1`,
        '',
        '## Diagnostic',
        '',
        '**Cause probable** : verrous.',
        '',
      ].join('\n'),
    );
  });

  it('sans lecture', () => {
    expect(
      diagnosisMarkdown(en, { symptom: 's', startedAt: 0, steps: [] }, 'Shop', 'now'),
    ).toContain('## Reads\n\nNo read.\n');
  });
});
