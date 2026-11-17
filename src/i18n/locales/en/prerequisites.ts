import type { Messages } from '../../index';

export const prerequisites: Messages['prerequisites'] = {
  title: 'Computer prerequisites',
  menu: 'Computer prerequisites…',
  checking: 'Checking this computer…',
  again: 'Check again',
  failed: 'Could not check the prerequisites',
  system: 'This computer: {system}',
  os: { windows: 'Windows', macos: 'macOS', linux: 'Linux' },
  open: 'Open the page',
  copy: 'Copy the command',
  copied: 'Command copied',
  copyFailed: 'Could not copy',
  oracle: {
    title: 'Oracle Instant Client',
    found: 'Loaded: version {version}',
    missing: 'Not found: needed for Oracle connections',
    restart:
      'The folder will be used the next time Datanuki starts (client already loaded, or Linux: the folder is given at startup).',
    folder: 'Oracle Instant Client folder',
    folderAuto: 'System locations',
    folderHelp:
      'Optional: the folder holding libclntsh (oci.dll on Windows). Empty: PATH, ldconfig, ~/lib on macOS.',
    pick: 'Choose the folder',
  },
  libaio: {
    title: 'libaio (Linux)',
    found: 'Installed',
    missing: 'Missing: Instant Client needs it',
    t64: 'Only {path} is installed: the libaio.so.1 link is missing',
  },
  keyring: {
    title: 'System keychain',
    found: 'Available: passwords are stored in it',
    missing: 'Unavailable: passwords cannot be saved',
  },
  azure: {
    title: 'Azure CLI (optional)',
    found: 'Installed: Azure SQL firewall rules from Datanuki',
    missing: 'Missing: only needed for Azure SQL firewall rules',
  },
  steps: {
    download: 'Download Instant Client Basic Light ({file}) from Oracle’s website.',
    unzipLinux: 'Unzip it into /opt/oracle:',
    ldconfig: 'Or make it visible system-wide (instead of choosing its folder in Datanuki):',
    chooseFolder: 'Then choose its folder below ({folder}).',
    installRpm: 'Install the package (the library is registered with the system):',
    mountDmg: 'Install it from the disk image (copied to ~/Downloads):',
    chooseFolderMac: 'Then choose its folder below ({folder}).',
    unzipWindows:
      'Unzip it (for instance into C:\\oracle), then choose its folder below, or add it to the PATH.',
    vcRuntime:
      'Still not found? Install Microsoft’s Visual C++ Redistributable (required by Instant Client).',
    installLibaio: 'Install libaio:',
    linkLibaio: 'Create the link Instant Client expects:',
    libaioOther: 'Install your distribution’s libaio package.',
    installKeyring: 'Install a keychain (Secret Service), then log in again:',
    keyringOther: 'Check that the system keychain is reachable from your account.',
    installAzure: 'Install Azure CLI:',
  },
};
