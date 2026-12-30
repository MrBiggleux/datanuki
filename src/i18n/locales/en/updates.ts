import type { Messages } from '../../index';

export const updates: Messages['updates'] = {
  availableTitle: 'Datanuki {version} is available',
  availableDetail: 'Click the update badge in the tab bar to read what’s new and install it.',
  dialogTitle: 'Datanuki update',
  versions: 'Version {current} → {version}',
  published: 'Published on {date}',
  whatsNew: 'What’s new',
  noNotes: 'No notes for this version: see the release page.',
  download: 'Download',
  downloading: 'Downloading…',
  received: '{received} of {total}',
  receivedUnknown: '{received} received',
  verified: 'Package downloaded and signature verified.',
  restartNote:
    'Datanuki restarts to install the update: your worksheets and tabs are saved, and you will be asked to commit or roll back any open transaction.',
  manualSteps:
    'The browser downloads the APK: open it afterwards, and Android installs it over this version. The first time, it asks you to let the browser install applications.',
  manualNote:
    'Commit or roll back open transactions first: Android closes Datanuki. Connections, passwords and worksheets are kept; an APK signed by someone else is refused.',
  install: 'Restart and install',
  installing: 'Installing…',
  later: 'Later',
  skip: 'Skip this version',
  releasePage: 'Release page',
  openFailed: 'Could not open the releases page',
  badgeAvailable: 'Datanuki {version} is available',
  badgeDownloading: 'Downloading Datanuki {version}…',
  badgeReady: 'Datanuki {version} is ready to install',
  settingsTitle: 'Updates',
  check: 'Check automatically',
  checkDesc:
    'At startup, then every six hours, among the Datanuki releases published on GitHub. Nothing is downloaded or installed without your consent.',
  checkNow: 'Check now',
  checking: 'Checking…',
  upToDate: 'Datanuki is up to date.',
  available: 'Version {version} available.',
  show: 'Show',
  allReleases: 'All releases',
  disabled:
    'Automatic updates are disabled on this computer (DATANUKI_UPDATES): your IT department deploys them.',
  unsupported: 'Updates are handled by this device’s system.',
};
