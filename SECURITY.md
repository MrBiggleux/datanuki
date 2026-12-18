# Security

Only the latest released version of Datanuki is maintained.

## Reporting a vulnerability

**Do not open a public issue.** Use GitHub's private reporting instead: **Security › Report a
vulnerability** in this repository. Describe the problem, the version concerned and, if you
can, the steps to reproduce it. Leave out anything sensitive (server names, passwords, data).

Reports are read by the author only; the fix is published with a release note once available.

## Scope

Datanuki is a desktop application: connections and settings stay on the computer, passwords in
the system keyring. Reports about these are especially welcome: a password or a token leaving
the keyring or the engine, data sent to an AI provider beyond what the settings allow, a file
read or written outside what the user chose, a downloaded component (Oracle Instant Client,
SQL*Plus, utPLSQL) used without its checksum being checked.
