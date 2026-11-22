import type { Messages } from '../../index';

export const entra: Messages['entra'] = {
  auth: 'Autentifikacija',
  methods: {
    sql: 'SQL Server nalog (korisničko ime i lozinka)',
    windows: 'Windows (nalog sesije)',
    'azure-cli': 'Microsoft Entra ID — Azure CLI sesija',
    'service-principal': 'Microsoft Entra ID — principal servisa',
  },
  help: {
    'azure-cli':
      'Nalog prijavljen u Azure CLI na ovom računaru („az login”): bez lozinke u Datanukiju, kao „Active Directory Default” u SSMS-u.',
    'service-principal':
      'Entra ID aplikacija: njen ID (klijenta) i tajni ključ klijenta, čuvan u priveskom ključeva.',
  },
  tenant: 'Zakupac (tenant)',
  tenantHelp: 'ID ili domen Entra ID zakupca aplikacije.',
  clientId: 'ID aplikacije (klijenta)',
  secret: 'Tajni ključ klijenta',
};
