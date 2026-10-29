import { describe, expect, it } from 'vitest';
import { openShare, sealShare } from './backend/demoShare';
import { extractShare, generatePassphrase, qrModules, qrPath, uniqueName } from './share';
import type { ConnectionConfig } from './types';

const config = {
  id: '',
  name: 'Ventes',
  provider: 'postgres',
  host: 'db.exemple.fr',
  port: 5432,
  database: 'ventes',
  username: 'lecture',
} as ConnectionConfig;

describe('phrase de passe', () => {
  it('cinq groupes de quatre, sans caractère ambigu', () => {
    const phrase = generatePassphrase();
    expect(phrase).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){4}$/);
    expect(phrase).not.toMatch(/[01ilo]/);
    expect(generatePassphrase()).not.toBe(phrase);
  });

  it('octets hors de la plage rejetés (tirage sans biais)', () => {
    let call = 0;
    // Premier tirage : uniquement des octets rejetés (≥ 248), puis des zéros.
    const random = (b: Uint8Array) => b.fill(call++ === 0 ? 255 : 0);
    expect(generatePassphrase(2, random)).toBe('aaaa-aaaa');
  });
});

describe('texte reçu', () => {
  it('retrouvé dans un message, retours à la ligne ôtés', () => {
    expect(extractShare('Voici la connexion :\nDNK1.abc_-\nDEF\n\nÀ bientôt')).toBe(
      'DNK1.abc_-DEF',
    );
    expect(extractShare('rien ici')).toBeNull();
    expect(extractShare('DNK1.')).toBeNull();
  });
});

describe('QR code', () => {
  it('modules carrés, tracé décalé de la zone de silence', () => {
    const modules = qrModules('DNK1.test');
    expect(modules.length).toBe(modules[0].length);
    // Coin du motif de repérage en haut à gauche : sombre.
    expect(modules[0][0]).toBe(true);
    expect(qrPath([[true, true, false, true]], 4)).toBe('M4 4h2v1h-2zM7 4h1v1h-1z');
  });

  it('un partage complet tient dans un QR code', () => {
    const modules = qrModules(`DNK1.${'a'.repeat(1400)}`);
    expect(modules.length).toBeLessThanOrEqual(177);
  });
});

describe('format du moteur', () => {
  it('chiffré puis ouvert ; phrase fausse, expiration', async () => {
    const text = await sealShare(
      { config, password: 's3cret!', sharedAt: 1_000, expiresAt: 5_000 },
      'phrase de passe',
    );
    expect(text.startsWith('DNK1.')).toBe(true);
    expect(text).not.toContain('s3cret');
    const opened = await openShare(text.replace(/(.{60})/g, '$1\n'), 'phrase de passe', 2_000);
    expect(opened.password).toBe('s3cret!');
    expect(opened.config.host).toBe('db.exemple.fr');
    await expect(openShare(text, 'autre phrase', 2_000)).rejects.toMatchObject({
      code: 'wrongPassword',
    });
    await expect(openShare(text, 'phrase de passe', 6_000)).rejects.toMatchObject({
      code: 'shareExpired',
    });
    await expect(openShare('bonjour', 'phrase de passe')).rejects.toMatchObject({
      code: 'unsupported',
    });
  });

  it('phrase trop courte refusée', async () => {
    await expect(sealShare({ config, sharedAt: 0 }, 'court')).rejects.toMatchObject({
      code: 'missingParameter',
    });
  });
});

describe('nom de la connexion importée', () => {
  it('numéroté si déjà pris', () => {
    expect(uniqueName('Ventes', ['Achats'])).toBe('Ventes');
    expect(uniqueName('Ventes', ['ventes', 'Ventes (2)'])).toBe('Ventes (3)');
  });
});
