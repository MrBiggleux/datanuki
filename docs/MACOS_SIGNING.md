# macOS signing and notarization

Signed with a **Developer ID Application** certificate and **notarized** by Apple, the downloaded
application opens normally. Without them, its first launch must be allowed in System Settings ›
Privacy & Security.

`release.yml` signs and notarizes the macOS installer as soon as the secrets below exist
(`scripts/macos-signing.sh`). Without `APPLE_CERTIFICATE`, the bundle gets an ad-hoc signature, like
local builds. With the certificate but an incomplete API key, the macOS job fails rather than
publishing an application that macOS would still block.

## 1. Certificate

It takes the **Account Holder** role of the Apple Developer account. On developer.apple.com ›
Certificates › **+** › “Developer ID Application”, choose the **G2 Sub-CA** profile: certificates from
the previous authority expire on February 1, 2027. Open the downloaded `.cer` to add it to the
keychain, then in Keychain Access › **My Certificates**, export it with its private key (`.p12`, with
a password). As base64, for the secret:

```sh
base64 -i certificate.p12 | pbcopy
```

Applications already signed stay valid after the certificate expires (timestamped signature).

## 2. Notarization key

App Store Connect › Users and Access › Integrations › **App Store Connect API** (team keys) › **+**,
“Developer” access. Note the **Issuer ID** and the **Key ID**, and download `AuthKey_….p8` (offered
only once).

## 3. GitHub secrets

Repository › Settings › Secrets and variables › Actions:

| Secret                       | Content                                |
| ---------------------------- | -------------------------------------- |
| `APPLE_CERTIFICATE`          | the `.p12` as base64                   |
| `APPLE_CERTIFICATE_PASSWORD` | its password                           |
| `APPLE_API_ISSUER`           | Issuer ID                              |
| `APPLE_API_KEY`              | Key ID                                 |
| `APPLE_API_PRIVATE_KEY`      | content of the `.p8` file (whole text) |

Only the macOS job of `release.yml` reads them, into a temporary keychain removed at its end.

## 4. Check

Actions › Release › **Run workflow** without a tag builds the installers without publishing them.
Once the application is installed:

```sh
spctl --assess --verbose=4 /Applications/Datanuki.app
# expected: accepted, source=Notarized Developer ID
codesign --verify --deep --strict --verbose=2 /Applications/Datanuki.app
```

## Hardened runtime

Notarization requires it; it is on for every build, so that local builds behave like the published
ones. `src-tauri/Entitlements.plist` only lifts library validation: Oracle Instant Client, chosen by
the user and loaded at run time, is not signed by the same developer. macOS ignores
`DYLD_LIBRARY_PATH` for such an application: the Instant Client folder is chosen in the settings.
