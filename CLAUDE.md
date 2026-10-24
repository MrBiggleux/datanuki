# Datanuki — notes pour les agents

Client de bases de données de bureau (l'équivalent rapide de SQL Developer) : Tauri 2 + React 19 /
TypeScript (Vite) + moteur Rust. Windows, macOS et Linux. Voir docs/ARCHITECTURE.md.

- Moteur : `crates/datanuki-core` (sans Tauri, testable seul) : pilotes SQLite (rusqlite),
  PostgreSQL (tokio-postgres), SQL Server (tiberius), Oracle (crate `oracle`, Instant Client chargé
  à l'exécution), MySQL et MariaDB (mysql_async), DuckDB (crate `duckdb`, compilé avec
  l'application : long à la première compilation) derrière le trait `Driver` (`driver.rs`) ; sessions et résultats paginés
  (`session.rs`), plans d'exécution normalisés et analysés (`plan.rs`), export CSV / Excel
  (`export.rs`). Commandes Tauri, connexions enregistrées et trousseau : `src-tauri/src/`.
- Interface : `src/` (zustand, CodeMirror 6, @tanstack/react-virtual, motion, lucide-react).
  Panneaux ancrables façon Visual Studio (repris de Makeneko) : `lib/docking.ts` (testé),
  `store/layout.ts`, `components/workspace/Dock.tsx` ; nouveau panneau : `TOOL_PANELS`,
  `PANEL_INFO` (`dockMenu.tsx`), son contenu dans `Workspace` (`DockContent`). Le
  contrat interface ↔ moteur est `src/lib/backend/index.ts` + `src/lib/types.ts` ; garder
  `tauri.ts`, `demo.ts` et les commandes Rust (`src-tauri/src/commands.rs`) alignés. Les types
  Rust sont sérialisés en camelCase (énumérations en kebab-case).
- `npm run dev` fait tourner l'interface dans un navigateur avec le moteur de démo (`demo.ts` :
  vraies bases SQLite en WebAssembly par sql.js, présentées comme SQL Server, PostgreSQL, Oracle
  et SQLite) : pratique pour développer et faire des captures (`npm run screenshots`).
- Feuilles enregistrées (`lib/worksheetActions.ts`) et fichiers .sql (`lib/fileActions.ts`,
  encodage détecté et conservé par `src-tauri/src/files.rs`) ; une feuille est liée à l'un ou
  à l'autre (`savedId` ou `file`), `savedSql` signale les modifications. Sans demande explicite,
  un fichier s'ouvre dans l'onglet « Fichiers » (onglet sans connexion, `connectionId` nul), avec
  le dialecte de la feuille (`lib/sql/dialect.ts`) ; nouvelle base : `Provider` (Rust et TS),
  `PROVIDER_DIALECTS`, logo dans `src/assets/providers/`, traductions, démo.
- Fenêtres de conception (`components/designer/`) : le SQL est produit par `lib/ddl/` (testé,
  par dialecte) et exécuté par `lib/ddlActions.ts`. Diagrammes : `components/diagram/`,
  enregistrés par le moteur (`diagrams.json`, `src-tauri/src/store.rs`). EDMX (Entity
  Framework 6) : `lib/edmx/` (testé) ; une mise à jour ne touche que les différences du modèle
  conceptuel pour garder les renommages faits dans Visual Studio. Après un changement de
  l'EDMX, le faire valider par EF 6 (.NET 8, voir `tools/edmx-check/README.md`) :
  `DATANUKI_EDMX_SAMPLES=/tmp/edmx npx vitest run src/lib/edmx`, puis
  `dotnet run --project tools/edmx-check -- /tmp/edmx/*.edmx`. Code EF Core :
  `lib/efcore/` ; le compiler et l'exécuter avec `tools/efcore-check` (voir son README).
- Découpage des scripts en instructions (`src/lib/sql/split.ts`, testé) : côté interface, pour
  « exécuter l'instruction sous le curseur » ; le moteur exécute une instruction à la fois.
  Commandes SQL*Plus (PROMPT, `@fichier`, EXIT…) : traitées par `runStatements`
  (`lib/sql/sqlplus.ts`). Le moteur ne renvoie aucun texte à afficher : des codes d'erreur.
- Erreurs : `notify` (`store/toasts.ts`) les garde dans le centre de notifications et le
  journal en fichiers (`src-tauri/src/applog.rs`) ; `record` pour l'historique seul.
- Vérifications : `npm run format:check && npm run lint && npm run typecheck && npm test` et
  `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
  (sous Linux, `src-tauri` exige `dist/` : `mkdir -p dist && touch dist/index.html`). Tests
  PostgreSQL réels : `DATANUKI_TEST_PG=hôte:port:base:utilisateur:mot de passe cargo test -p datanuki-core` ;
  MySQL / MariaDB : `DATANUKI_TEST_MYSQL=hôte:port:utilisateur:mot de passe`.
- Raccourcis : déclarés une seule fois dans `src/lib/shortcuts.ts` (`SHORTCUTS`, variante macOS
  si une touche de fonction est peu pratique) et affichés par `shortcutText` / `withShortcut` /
  `<Keys>` (⌘⇧S sur macOS, Ctrl+Maj+S ailleurs) ; jamais « Ctrl+… » en dur dans un texte.
- Secrets : mots de passe uniquement dans le trousseau du système (crate `keyring`), jamais dans
  `connections.json` ni envoyés à l'interface.
- Thèmes : palettes en variables CSS (`src/styles/themes.css`, liste dans `src/lib/themes.ts`) ;
  jamais de couleur en dur dans les composants. Icônes des objets : `src/components/objectIcons.tsx`.
- Textes de l'interface, commentaires et docs en français ; traductions anglaise et serbe
  (latin) obligatoires (`src/i18n/locales/`, le français est la référence typée). Quelques
  « astuce React : … » en commentaire sont bienvenus (l'auteur apprend React).
- Titres de PR / commits en Conventional Commits.
