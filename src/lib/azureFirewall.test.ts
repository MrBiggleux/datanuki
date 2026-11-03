import { describe, expect, it } from 'vitest';
import {
  defaultRuleName,
  firewallBlock,
  isIpv4,
  subnetRange,
  validRange,
  validRuleName,
} from './azureFirewall';

// Message d'Azure SQL (erreur 40615), tel que le moteur le rend (code `sql`, détail).
const DETAIL =
  "Cannot open server 'sql-exemple-staging' requested by the login. Client with IP address '198.51.100.212' is not allowed to access the server.  To enable access, use the Azure Management Portal or run sp_set_firewall_rule on the master database to create a firewall rule for this IP address or address range.  It may take up to five minutes for this change to take effect.";

describe('pare-feu Azure SQL', () => {
  it('reconnaît le refus du pare-feu et en tire le serveur et l’adresse', () => {
    expect(firewallBlock({ code: 'sql', detail: DETAIL })).toEqual({
      server: 'sql-exemple-staging',
      ip: '198.51.100.212',
    });
    expect(firewallBlock({ code: 'authFailed', detail: 'Login failed for user' })).toBeNull();
    expect(firewallBlock(new Error(DETAIL))?.server).toBe('sql-exemple-staging');
    expect(firewallBlock(undefined)).toBeNull();
  });

  it('propose une règle : nom daté, adresse ou plage /24', () => {
    expect(defaultRuleName(new Date(2026, 10, 2, 4, 42, 25))).toBe(
      'ClientIPAddress_20261102044225',
    );
    expect(subnetRange('198.51.100.212')).toEqual(['198.51.100.0', '198.51.100.255']);
  });

  it('vérifie adresses, plage et nom', () => {
    expect(isIpv4('198.51.100.212')).toBe(true);
    expect(isIpv4('198.51.100.256')).toBe(false);
    expect(isIpv4('01.2.3.4')).toBe(false);
    expect(validRange('10.0.0.1', '10.0.0.9')).toBe(true);
    expect(validRange('10.0.1.0', '10.0.0.255')).toBe(false);
    expect(validRuleName('ClientIPAddress_20261102044225')).toBe(true);
    expect(validRuleName('poste/ada')).toBe(false);
    expect(validRuleName(' ')).toBe(false);
  });
});
