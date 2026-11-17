import { describe, expect, it } from 'vitest';
import {
  azureSteps,
  downloadPage,
  keyringSteps,
  libaioSteps,
  oracleSteps,
  packaging,
} from './prerequisites';
import type { Prerequisites } from './types';

const base: Prerequisites = {
  os: 'linux',
  arch: 'x86_64',
  distribution: { id: 'ubuntu', like: ['debian'], version: '24.04', name: 'Ubuntu 24.04.1 LTS' },
  oracle: { version: null, error: 'DPI-1047', directory: null, restartNeeded: false },
  libaio: { found: false, t64Only: null },
  keyringError: null,
  azureCli: true,
};

describe('prérequis selon le poste', () => {
  it('reconnaît les paquets de la distribution', () => {
    expect(packaging(base)).toBe('deb');
    expect(
      packaging({ distribution: { id: 'ol', like: ['fedora'], version: '9', name: null } }),
    ).toBe('rpm');
    expect(packaging({ distribution: { id: 'arch', like: [], version: null, name: null } })).toBe(
      'other',
    );
    expect(packaging({ distribution: null })).toBe('other');
  });

  it('donne la page de téléchargement du système et du processeur', () => {
    expect(downloadPage('linux', 'aarch64')).toContain('linux-arm-aarch64');
    expect(downloadPage('macos', 'aarch64')).toContain('macos-arm64');
    expect(downloadPage('windows', 'x86_64')).toContain('winx64');
  });

  it('Instant Client : zip sous Debian / Ubuntu, rpm sous Fedora, dmg sous macOS', () => {
    expect(oracleSteps(base).map((s) => s.text)).toEqual([
      'download',
      'unzipLinux',
      'chooseFolder',
      'ldconfig',
    ]);
    const fedora = { ...base, distribution: { id: 'fedora', like: [], version: '41', name: null } };
    expect(oracleSteps(fedora)[1].command).toContain('dnf install ./oracle-instantclient');
    const mac = oracleSteps({ ...base, os: 'macos', arch: 'aarch64' });
    expect(mac[1].command).toContain('instantclient-basiclite-macos.arm64-23.*.dmg');
    expect(oracleSteps({ ...base, os: 'windows' }).map((s) => s.text)).toContain('vcRuntime');
  });

  it('libaio : libaio1t64 et son lien sous Ubuntu 24.04, lien seul s’il est déjà là', () => {
    expect(libaioSteps(base).map((s) => s.command)).toEqual([
      'sudo apt install libaio1t64',
      'sudo ln -s /usr/lib/x86_64-linux-gnu/libaio.so.1t64 /usr/lib/x86_64-linux-gnu/libaio.so.1',
    ]);
    const older = {
      ...base,
      distribution: { id: 'ubuntu', like: [], version: '22.04', name: null },
    };
    expect(libaioSteps(older)[0].command).toBe('sudo apt install libaio1');
    expect(
      libaioSteps({
        ...base,
        libaio: { found: false, t64Only: '/lib/x86_64-linux-gnu/libaio.so.1t64' },
      }),
    ).toEqual([
      {
        text: 'linkLibaio',
        command:
          'sudo ln -s /lib/x86_64-linux-gnu/libaio.so.1t64 /lib/x86_64-linux-gnu/libaio.so.1',
      },
    ]);
    expect(libaioSteps({ ...base, libaio: { found: true, t64Only: null } })).toEqual([]);
  });

  it('trousseau et Azure CLI', () => {
    expect(keyringSteps(base)).toEqual([]);
    expect(keyringSteps({ ...base, keyringError: 'no secret service' })[0].command).toBe(
      'sudo apt install gnome-keyring',
    );
    expect(azureSteps(base)).toEqual([]);
    expect(azureSteps({ ...base, azureCli: false, os: 'macos' })[0].command).toBe(
      'brew install azure-cli',
    );
  });
});
