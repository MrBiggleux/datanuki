import { describe, expect, it, vi } from 'vitest';

vi.mock('../lib/backend', () => ({
  // Règle du poste lue dès le chargement de `store/assist.ts`.
  backend: {
    aiPolicy: () => Promise.resolve({ disabled: false, localOnly: false, noData: false }),
  },
}));
const { chatThread, chatThreads, currentThread } = await import('./aiAnswers');
type Answer = Parameters<typeof chatThread>[0][number];

const chat = (
  id: string,
  at: number,
  sheetId: string,
  thread?: string,
  opId: string | null = null,
) =>
  ({
    id,
    connectionId: 'c',
    sheetId,
    sheetTitle: `Feuille ${sheetId}`,
    kind: 'chat',
    sql: '',
    task: { kind: 'chat', question: `Question ${id}`, history: [], sql: '', thread },
    text: 'réponse',
    opId,
    at,
  }) as Answer;

const answers: Answer[] = [
  chat('a1', 1, 's1', 'A'),
  chat('b1', 2, 's2', 'B'),
  chat('a2', 3, 's2', 'A'),
  // Échange d'avant les discussions nommées : une discussion par feuille.
  chat('old', 0, 's1'),
  {
    ...chat('x', 5, 's1', 'A'),
    kind: 'explain-query',
    task: { kind: 'explain-query', sql: 'SELECT 1' },
  },
];

describe('discussions de l’assistant', () => {
  it('regroupées, titrées par leur première question, la plus récente en premier', () => {
    expect(chatThreads(answers)).toEqual([
      expect.objectContaining({
        id: 'A',
        title: 'Question a1',
        count: 2,
        started: 1,
        last: 3,
        sheetTitle: 'Feuille s2',
      }),
      expect.objectContaining({ id: 'B', title: 'Question b1', count: 1 }),
      expect.objectContaining({ id: 'sheet:s1', title: 'Question old', count: 1 }),
    ]);
    expect(chatThreads([...answers, chat('b2', 9, 's2', 'B', 'op')])[0]).toMatchObject({
      id: 'B',
      running: true,
    });
  });

  it('échanges d’une discussion dans l’ordre, toutes feuilles confondues', () => {
    expect(chatThread(answers, 'A').map((a) => a.id)).toEqual(['a1', 'a2']);
  });

  it('discussion d’une feuille : la choisie, sinon sa plus récente, sinon aucune', () => {
    expect(currentThread(answers, 's1', 'B')).toBe('B');
    expect(currentThread(answers, 's1', undefined)).toBe('A');
    expect(currentThread(answers, 's2', undefined)).toBe('A');
    expect(currentThread(answers, 's3', undefined)).toBeNull();
  });
});
