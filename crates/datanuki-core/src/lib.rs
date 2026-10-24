//! Moteur de Datanuki, sans Tauri (testable seul) : pilotes de bases de données (SQLite,
//! PostgreSQL, SQL Server, Oracle, MySQL et MariaDB, DuckDB) derrière un même contrat, sessions et résultats paginés,
//! plans d'exécution normalisés et analysés, export CSV et Excel.

pub mod driver;
pub mod drivers;
mod error;
pub mod export;
pub mod plan;
pub mod session;
pub mod types;

pub use error::{Error, ErrorCode, Result};
pub use session::{test_connection, Sessions};

#[cfg(test)]
mod tests;
