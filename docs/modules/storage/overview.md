# Storage: overview

**Takes in:** the app state and a password. **Gives out:** an `.aero` file; and the reverse.

The file is JSON with a readable header (format version, engine version, encryption settings) and the encrypted
state: every uploaded file's raw cells, column markings, hierarchies, settings, saved charts and the edit log. It
uses the browser's own Web Crypto: PBKDF2-SHA-256 (600,000 rounds) turns the password into a key, AES-256-GCM
encrypts and seals the content. A lost password cannot be recovered.

Opening a file brings it up to date: each format version has a step in `src/state/app.ts` (`upgradeState`), and
any setting a new model has but the file lacks is added with its default, shown to the user and logged as an edit.
When the saved state changes shape, bump `FORMAT_VERSION` in `src/storage/aero.ts` and add a step.

Not yet built: share files restricted to an audience (airline view, published view), and signing.
