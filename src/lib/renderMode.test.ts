import { describe, expect, it } from 'vitest';
import { isSoftwareRenderer, liteActive } from './renderMode';

describe('affichage allégé', () => {
  it('reconnaît les rendus sans carte graphique', () => {
    expect(
      isSoftwareRenderer(
        'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
      ),
    ).toBe(true);
    expect(
      isSoftwareRenderer(
        'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0)',
      ),
    ).toBe(true);
    expect(isSoftwareRenderer('llvmpipe (LLVM 17.0.6, 256 bits)')).toBe(true);
    // Pas de WebGL du tout : accélération absente ou désactivée.
    expect(isSoftwareRenderer(null)).toBe(true);
    expect(
      isSoftwareRenderer('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)'),
    ).toBe(false);
    expect(isSoftwareRenderer('Apple M2')).toBe(false);
  });

  it('suit le réglage, ou l’environnement en automatique', () => {
    const gpu = { software: false, remote: false };
    expect(liteActive('auto', gpu)).toBe(false);
    expect(liteActive('auto', { software: true, remote: false })).toBe(true);
    expect(liteActive('auto', { software: false, remote: true })).toBe(true);
    expect(liteActive('on', gpu)).toBe(true);
    expect(liteActive('off', { software: true, remote: true })).toBe(false);
  });
});
