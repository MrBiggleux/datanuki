import { beforeEach, describe, expect, it, vi } from 'vitest';

import { backend } from '../lib/backend';
import { useAssist } from './assist';

const read = () => useAssist.getState().copilotModels;

describe('modèles de GitHub Copilot', () => {
  beforeEach(() => useAssist.setState({ copilotModels: null }));

  it('les lit une fois par compte, et de nouveau à la demande', async () => {
    const ask = vi.spyOn(backend, 'copilotModels').mockResolvedValue(['auto', 'gpt']);
    const load = useAssist.getState().loadCopilotModels;
    await Promise.all([load('a'), load('a')]);
    await load('a');
    expect(ask).toHaveBeenCalledTimes(1);
    expect(read()).toEqual({ account: 'a', models: ['auto', 'gpt'] });
    await load('b');
    await load('b', true);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it('retente après un échec', async () => {
    const ask = vi.spyOn(backend, 'copilotModels').mockRejectedValueOnce(new Error('hors ligne'));
    ask.mockClear();
    await useAssist.getState().loadCopilotModels('a');
    expect(read()?.error).toBeInstanceOf(Error);
    ask.mockResolvedValueOnce(['auto']);
    await useAssist.getState().loadCopilotModels('a');
    expect(read()?.models).toEqual(['auto']);
  });
});
