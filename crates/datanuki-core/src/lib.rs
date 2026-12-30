//! Moteur de Datanuki, sans Tauri (testable seul) : pilotes de bases de données (SQLite,
//! PostgreSQL, SQL Server, Oracle, MySQL et MariaDB, DuckDB) derrière un même contrat, sessions et résultats paginés,
//! plans d'exécution normalisés et analysés, export CSV et Excel, lecture des deux côtés d'une
//! comparaison de schémas et de données.

pub mod anonymize;
pub mod attach;
pub mod azure_cli;
pub mod blob;
pub mod check;
pub mod compare;
pub mod copy;
pub mod datafile;
pub mod dbcli;
mod dependencies;
pub mod documents;
pub mod driver;
pub mod drivers;
pub mod entra;
mod error;
pub mod export;
pub mod import;
pub mod masking;
pub mod newdb;
pub mod notifications;
pub mod oracle_client;
pub mod parquet;
pub mod plan;
pub mod session;
pub mod sqlplus;
pub mod ssh;
pub mod subset;
pub mod tns;
pub mod types;
mod vaultee;

pub use error::{Error, ErrorCode, Result};
pub use session::{connection_schemas, test_connection, Sessions};

#[cfg(test)]
mod tests;
