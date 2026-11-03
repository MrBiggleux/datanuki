import type { Messages } from '../../index';

export const azure: Messages['azure'] = {
  addRule: 'Add an Azure firewall rule…',
  title: 'Azure firewall rule',
  intro:
    'Azure refuses the connection to server {server}: this computer’s address {ip} is not allowed by its firewall.',
  checking: 'Looking for Azure CLI…',
  missing: 'Azure CLI is not installed on this computer.',
  missingHint:
    'Datanuki uses the Azure CLI session to change the firewall: install it, sign in, then check again.',
  install: 'Install Azure CLI',
  checkAgain: 'Check again',
  login: 'Sign in to Azure',
  loginHint:
    'Sign in with the Azure account that can reach the server (Azure CLI opens the browser).',
  signingIn: 'Signing in through the browser…',
  finding: 'Looking for the server in your Azure subscriptions…',
  account: 'Azure account',
  subscription: 'Subscription',
  resourceGroup: 'Resource group',
  server: 'Server',
  ruleName: 'Rule name',
  mine: 'My IP address ({ip})',
  range: 'An address range',
  from: 'From',
  to: 'To',
  badRange: 'Invalid range: two IPv4 addresses, the first before the second.',
  badName: 'Invalid name: 1 to 128 characters, without < > * % & : \\ / ?',
  add: 'Add the rule',
  adding: 'Creating the rule…',
  waiting:
    'Rule created. Azure may take up to five minutes to apply it: next connection attempt in {seconds} s.',
  tryNow: 'Try now',
  connected: 'Firewall open: connected to {name}',
  stillBlocked:
    'The connection is still refused after five minutes: check the rule in the Azure portal (address seen by Azure: {ip}).',
};
