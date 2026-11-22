export const entra = {
  auth: 'Authentification',
  methods: {
    sql: 'Compte SQL Server (identifiant et mot de passe)',
    windows: 'Windows (compte de la session)',
    'azure-cli': 'Microsoft Entra ID — session d’Azure CLI',
    'service-principal': 'Microsoft Entra ID — principal de service',
  },
  help: {
    'azure-cli':
      'Le compte connecté à Azure CLI sur ce poste (« az login ») : aucun mot de passe dans Datanuki, comme « Active Directory Default » de SSMS.',
    'service-principal':
      'Une application d’Entra ID : son identifiant (client) et un secret client, gardé dans le trousseau.',
  },
  tenant: 'Locataire (tenant)',
  tenantHelp: 'Identifiant ou domaine du locataire Entra ID de l’application.',
  clientId: 'ID de l’application (client)',
  secret: 'Secret client',
};
