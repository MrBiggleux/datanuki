## Description

<!-- What and why. The PR title follows Conventional Commits (feat:, fix:, perf:…):
     it becomes the commit message. -->

Closes #

## Checks

- [ ] `npm run format:check && npm run lint && npm run typecheck && npm test`
- [ ] `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
- [ ] Tested in the application (`npm run app`) if the UI or the engine changes
- [ ] New visible feature: a line in `CHANGELOG.md` (in English) and its translations
      (`src/help/changelog/fr.md`, `sr.md`), and the help topic (fr, en, sr)

## Screenshots

<!-- For a visual change. -->
