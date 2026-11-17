export const prerequisites = {
  title: 'Prérequis du poste',
  menu: 'Prérequis du poste…',
  checking: 'Vérification du poste…',
  again: 'Vérifier de nouveau',
  failed: 'Vérification des prérequis impossible',
  system: 'Ce poste : {system}',
  os: { windows: 'Windows', macos: 'macOS', linux: 'Linux' },
  open: 'Ouvrir la page',
  copy: 'Copier la commande',
  copied: 'Commande copiée',
  copyFailed: 'Copie impossible',
  oracle: {
    title: 'Oracle Instant Client',
    found: 'Chargé : version {version}',
    missing: 'Introuvable : nécessaire pour les connexions Oracle',
    restart:
      'Dossier pris en compte au prochain lancement de Datanuki (client déjà chargé, ou Linux : le dossier est donné au démarrage).',
    folder: 'Dossier d’Oracle Instant Client',
    folderAuto: 'Emplacements du système',
    folderHelp:
      'Facultatif : le dossier qui contient libclntsh (oci.dll sous Windows). Vide : PATH, ldconfig, ~/lib sous macOS.',
    pick: 'Choisir le dossier',
  },
  libaio: {
    title: 'libaio (Linux)',
    found: 'Installée',
    missing: 'Absente : Instant Client en a besoin',
    t64: 'Seule {path} est installée : il manque le lien libaio.so.1',
  },
  keyring: {
    title: 'Trousseau du système',
    found: 'Disponible : les mots de passe y sont rangés',
    missing: 'Indisponible : les mots de passe ne peuvent pas être enregistrés',
  },
  azure: {
    title: 'Azure CLI (facultative)',
    found: 'Installée : règles de pare-feu d’Azure SQL depuis Datanuki',
    missing: 'Absente : seulement utile pour les règles de pare-feu d’Azure SQL',
  },
  steps: {
    download: 'Téléchargez Instant Client Basic Light ({file}) sur le site d’Oracle.',
    unzipLinux: 'Décompressez-le dans /opt/oracle :',
    ldconfig:
      'Ou rendez-le visible de tout le système (au lieu de choisir son dossier dans Datanuki) :',
    chooseFolder: 'Choisissez ensuite son dossier ci-dessous ({folder}).',
    installRpm: 'Installez le paquet (la bibliothèque est déclarée au système) :',
    mountDmg: 'Installez-le depuis l’image disque (copie dans ~/Downloads) :',
    chooseFolderMac: 'Choisissez ensuite son dossier ci-dessous ({folder}).',
    unzipWindows:
      'Décompressez-le (par exemple dans C:\\oracle), puis choisissez son dossier ci-dessous, ou ajoutez-le au PATH.',
    vcRuntime:
      'Toujours introuvable ? Installez le Redistribuable Visual C++ de Microsoft (exigé par Instant Client).',
    installLibaio: 'Installez libaio :',
    linkLibaio: 'Créez le lien attendu par Instant Client :',
    libaioOther: 'Installez le paquet libaio de votre distribution.',
    installKeyring: 'Installez un trousseau (Secret Service), puis rouvrez votre session :',
    keyringOther: 'Vérifiez que le trousseau du système est accessible à votre compte.',
    installAzure: 'Installez Azure CLI :',
  },
};
