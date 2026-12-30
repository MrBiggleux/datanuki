# Privacy policy

Datanuki is a database client that runs on your device. It has no account, no server of its own, no
advertising, no analytics and no crash reporting: **its author receives nothing** about you, your
databases or your use of the application. This applies to every version: Windows, macOS, Linux,
iPad and Android.

## What stays on your device

- Connections, worksheets, snippets, history, diagrams, health checks, settings and the log file:
  in the application's own folder.
- Passwords and keys: in the system's vault (Windows Credential Manager, macOS and iOS keychain,
  Secret Service on Linux, Android Keystore), never in a readable file.

Removing a connection removes its password. What the application stores otherwise goes away with its
folder; on a tablet, uninstalling the application is enough (iOS may keep keychain entries).

## What leaves your device, to whom, and when

| Recipient                                      | When                                                                                                                                                 | What                                                                                                           |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Your database servers, SSH tunnels, Salesforce | when you open a connection                                                                                                                           | your credentials and your statements                                                                           |
| GitHub                                         | search for a new version: at startup, then every six hours. Can be turned off (Settings › About). Never on iPad nor when installed by the Play Store | a request for the public list of versions and their notes, with the version of Datanuki                        |
| The AI provider you choose                     | only if you turn AI on, and when you use a helper                                                                                                    | your request and the structure of the schema; rows of your tables only if you attach a sample ([AI.md](AI.md)) |
| OpenStreetMap                                  | only if you turn map tiles on (Settings)                                                                                                             | the area of the map displayed                                                                                  |
| Microsoft Azure                                | only if you use the Azure SQL firewall helper or sign in with Entra ID                                                                               | your Azure session, the server and the address to allow                                                        |
| Oracle, GitHub (utPLSQL), DuckDB               | only when you install the Oracle client or utPLSQL, or when DuckDB needs one of its extensions                                                       | a download request                                                                                             |
| The people you share a connection with         | when you share it                                                                                                                                    | the connection, encrypted; its password only if you ask for it                                                 |

As for any request on the Internet, each recipient sees your IP address, and its own privacy policy
applies.

## Permissions on a tablet

- **Local network** (iPad): to reach the database servers of your network.
- **Files**: only those you choose in the system's picker.

## Questions and changes

Ask in the [issues](https://github.com/MrBiggleux/datanuki/issues) (public), or privately as described
in [SECURITY.md](../SECURITY.md). The history of this file shows every change.
