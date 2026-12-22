#!/usr/bin/env bash
# CI (Linux x64): unpacks Oracle Instant Client into the given folder. Same package as the one
# Datanuki offers to download: address and SHA-256 are read from `oracle_client_kit.rs`, the only
# place to update for a new version.
set -euo pipefail

target=${1:?usage: ci-oracle-client.sh <folder>}
kit=$(dirname "$0")/../src-tauri/src/oracle_client_kit.rs
package=$(grep -A2 'instantclient-basiclite-linux\.x64' "$kit")
url=$(sed -n 's/.*url: "\([^"]*\)".*/\1/p' <<<"$package")
sha256=$(sed -n 's/.*sha256: "\([0-9a-f]\{64\}\)".*/\1/p' <<<"$package")
[ -n "$url" ] && [ -n "$sha256" ] || { echo "Package not found in $kit" >&2; exit 1; }

mkdir -p "$target"
archive=$(mktemp)
trap 'rm -f "$archive"' EXIT
curl --fail --silent --show-error --location --retry 3 --output "$archive" "$url"
echo "$sha256  $archive" | sha256sum --check --quiet
unzip -q -o "$archive" -d "$target"

client=$(echo "$target"/instantclient_*)
# Ubuntu 24.04 and later: libaio renamed, the client still asks for its old name.
aio=/usr/lib/x86_64-linux-gnu/libaio.so.1
[ -e "$aio" ] || ln -sf "${aio}t64" "$client/libaio.so.1"
echo "$client"
