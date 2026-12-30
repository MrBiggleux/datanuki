import { expect, it } from 'vitest';
import { imposesCopyleft } from './licences.mjs';

it('une licence GPL ne gêne que si elle est imposée', () => {
  for (const free of [
    'MIT',
    'MIT/Apache-2.0',
    'MPL-2.0',
    'GPL-2.0-only OR MIT',
    'Apache-2.0 WITH LLVM-exception OR MIT',
    '(MIT OR Apache-2.0) AND Unicode-3.0',
    'MIT AND (LGPL-2.1-or-later OR BSD-3-Clause)',
  ])
    expect(imposesCopyleft(free), free).toBe(false);
  for (const strong of [
    'GPL-3.0-or-later',
    'LGPL-2.1',
    'AGPL-3.0-only',
    'MIT AND GPL-2.0-only',
    '(GPL-2.0-only OR LGPL-3.0) AND MIT',
    'inconnue',
  ])
    expect(imposesCopyleft(strong), strong).toBe(true);
});
