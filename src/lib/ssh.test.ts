import { describe, expect, it } from 'vitest';
import { unknownHostKey } from './ssh';

describe('unknownHostKey', () => {
  it('lit l’hôte et l’empreinte d’une clé de serveur SSH inconnue', () => {
    expect(
      unknownHostKey({ code: 'sshUnknownHost', subject: 'bastion:22', detail: 'SHA256:abc' }),
    ).toEqual({ host: 'bastion:22', fingerprint: 'SHA256:abc' });
  });

  it('ignore les autres erreurs, et une erreur incomplète', () => {
    expect(unknownHostKey({ code: 'sshHostKeyChanged', subject: 'b:22', detail: 'x' })).toBeNull();
    expect(unknownHostKey({ code: 'sshUnknownHost', subject: 'b:22' })).toBeNull();
    expect(unknownHostKey(new Error('sshUnknownHost'))).toBeNull();
  });
});
