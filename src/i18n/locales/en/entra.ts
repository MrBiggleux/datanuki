import type { Messages } from '../../index';

export const entra: Messages['entra'] = {
  auth: 'Authentication',
  methods: {
    sql: 'SQL Server account (user name and password)',
    windows: 'Windows (session account)',
    'azure-cli': 'Microsoft Entra ID — Azure CLI session',
    'service-principal': 'Microsoft Entra ID — service principal',
  },
  help: {
    'azure-cli':
      'The account signed in to Azure CLI on this computer (“az login”): no password in Datanuki, like SSMS’s “Active Directory Default”.',
    'service-principal':
      'An Entra ID application: its (client) ID and a client secret, kept in the keychain.',
  },
  tenant: 'Tenant',
  tenantHelp: 'ID or domain of the application’s Entra ID tenant.',
  clientId: 'Application (client) ID',
  secret: 'Client secret',
};
