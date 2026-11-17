// Instructions des prérequis selon le poste : système, processeur, distribution Linux (paquets
// deb ou rpm), et ce que le moteur a trouvé (client Oracle chargé ou message d'ODPI-C, libaio,
// trousseau, Azure CLI). Module sans état, testé (`prerequisites.test.ts`).

import type { Prerequisites } from './types';

/** Étape : un texte (clé de `prerequisites.steps`), et une commande ou un lien éventuels. */
export interface Step {
  text: StepText;
  params?: Record<string, string>;
  /** Commande à copier dans un terminal. */
  command?: string;
  /** Page à ouvrir (téléchargement, documentation). */
  url?: string;
}

export type StepText =
  | 'download'
  | 'unzipLinux'
  | 'ldconfig'
  | 'chooseFolder'
  | 'installRpm'
  | 'mountDmg'
  | 'chooseFolderMac'
  | 'unzipWindows'
  | 'vcRuntime'
  | 'installLibaio'
  | 'linkLibaio'
  | 'libaioOther'
  | 'installKeyring'
  | 'keyringOther'
  | 'installAzure';

/** Paquets du système : Debian / Ubuntu (deb), Fedora / RHEL / Oracle Linux (rpm). */
export function packaging(p: Pick<Prerequisites, 'distribution'>): 'deb' | 'rpm' | 'other' {
  const ids = p.distribution ? [p.distribution.id, ...p.distribution.like] : [];
  if (ids.some((id) => ['debian', 'ubuntu', 'linuxmint', 'pop'].includes(id))) return 'deb';
  if (ids.some((id) => ['fedora', 'rhel', 'centos', 'ol', 'rocky', 'almalinux'].includes(id)))
    return 'rpm';
  return 'other';
}

const arm = (arch: string) => /aarch64|arm64/i.test(arch);

/** Page de téléchargement d'Instant Client pour ce poste. */
export function downloadPage(os: Prerequisites['os'], arch: string): string {
  const base = 'https://www.oracle.com/database/technologies/instant-client/';
  if (os === 'windows') return `${base}winx64-64-downloads.html`;
  if (os === 'macos')
    return `${base}${arm(arch) ? 'macos-arm64-downloads.html' : 'macos-intel-x86-downloads.html'}`;
  return `${base}${arm(arch) ? 'linux-arm-aarch64-downloads.html' : 'linux-x86-64-downloads.html'}`;
}

/** Version numérique « 24.04 » → 24.04 (comparaisons de versions de distribution). */
const versionOf = (p: Prerequisites) => Number.parseFloat(p.distribution?.version ?? '') || 0;

/** libaio renommée libaio1t64 (Ubuntu 24.04, Debian 13 et suivantes). */
function t64(p: Prerequisites) {
  const id = p.distribution?.id;
  return (id === 'ubuntu' && versionOf(p) >= 24.04) || (id === 'debian' && versionOf(p) >= 13);
}

/** Dossier des bibliothèques de l'architecture (Debian, Ubuntu). */
const libDir = (arch: string) => `/usr/lib/${arm(arch) ? 'aarch64' : 'x86_64'}-linux-gnu`;

/** Étapes pour installer Oracle Instant Client (Basic Light suffit). */
export function oracleSteps(p: Prerequisites): Step[] {
  const url = downloadPage(p.os, p.arch);
  if (p.os === 'windows')
    return [
      { text: 'download', params: { file: 'instantclient-basiclite-windows.x64-23.*.zip' }, url },
      { text: 'unzipWindows' },
      { text: 'vcRuntime', url: 'https://aka.ms/vs/17/release/vc_redist.x64.exe' },
    ];
  if (p.os === 'macos') {
    const dmg = `instantclient-basiclite-macos.${arm(p.arch) ? 'arm64' : 'x64'}-23.*`;
    return [
      { text: 'download', params: { file: `${dmg}.dmg` }, url },
      {
        text: 'mountDmg',
        command: `cd ~/Downloads && hdiutil mount ${dmg}.dmg && /Volumes/${dmg}/install_ic.sh && hdiutil unmount /Volumes/${dmg}`,
      },
      { text: 'chooseFolderMac', params: { folder: '~/Downloads/instantclient_23_…' } },
    ];
  }
  const file = `instantclient-basiclite-linux.${arm(p.arch) ? 'arm64' : 'x64'}-23.*`;
  if (packaging(p) === 'rpm')
    return [
      {
        text: 'download',
        params: {
          file: `oracle-instantclient-basiclite-23.*.${arm(p.arch) ? 'aarch64' : 'x86_64'}.rpm`,
        },
        url,
      },
      {
        text: 'installRpm',
        command: 'cd ~/Downloads && sudo dnf install ./oracle-instantclient-basiclite-*.rpm',
      },
    ];
  return [
    { text: 'download', params: { file: `${file}.zip` }, url },
    {
      text: 'unzipLinux',
      command: `sudo mkdir -p /opt/oracle && sudo unzip -o ~/Downloads/${file}.zip -d /opt/oracle`,
    },
    { text: 'chooseFolder', params: { folder: '/opt/oracle/instantclient_23_…' } },
    {
      text: 'ldconfig',
      command:
        'echo /opt/oracle/instantclient_23_* | sudo tee /etc/ld.so.conf.d/oracle-instantclient.conf && sudo ldconfig',
    },
  ];
}

/** Étapes pour libaio (Linux), exigée par Instant Client. */
export function libaioSteps(p: Prerequisites): Step[] {
  if (!p.libaio || p.libaio.found) return [];
  if (p.libaio.t64Only)
    return [
      {
        text: 'linkLibaio',
        command: `sudo ln -s ${p.libaio.t64Only} ${p.libaio.t64Only.replace(/1t64$/, '1')}`,
      },
    ];
  const kind = packaging(p);
  if (kind === 'rpm') return [{ text: 'installLibaio', command: 'sudo dnf install libaio' }];
  if (kind === 'deb') {
    if (!t64(p)) return [{ text: 'installLibaio', command: 'sudo apt install libaio1' }];
    const lib = `${libDir(p.arch)}/libaio.so.1`;
    return [
      { text: 'installLibaio', command: 'sudo apt install libaio1t64' },
      { text: 'linkLibaio', command: `sudo ln -s ${lib}t64 ${lib}` },
    ];
  }
  return [{ text: 'libaioOther' }];
}

/** Trousseau inutilisable (Linux sans service Secret Service). */
export function keyringSteps(p: Prerequisites): Step[] {
  if (!p.keyringError) return [];
  if (p.os !== 'linux') return [{ text: 'keyringOther' }];
  const kind = packaging(p);
  if (kind === 'deb')
    return [{ text: 'installKeyring', command: 'sudo apt install gnome-keyring' }];
  if (kind === 'rpm')
    return [{ text: 'installKeyring', command: 'sudo dnf install gnome-keyring' }];
  return [{ text: 'keyringOther' }];
}

/** Azure CLI (facultative : règles de pare-feu d'Azure SQL). */
export function azureSteps(p: Prerequisites): Step[] {
  if (p.azureCli) return [];
  if (p.os === 'windows')
    return [{ text: 'installAzure', url: 'https://aka.ms/installazurecliwindows' }];
  if (p.os === 'macos') return [{ text: 'installAzure', command: 'brew install azure-cli' }];
  if (packaging(p) === 'deb')
    return [
      { text: 'installAzure', command: 'curl -sL https://aka.ms/InstallAzureCLIDeb | sudo bash' },
    ];
  return [
    {
      text: 'installAzure',
      url: 'https://learn.microsoft.com/cli/azure/install-azure-cli-linux',
    },
  ];
}
