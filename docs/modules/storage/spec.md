# Storage: specification

- **STO-001** A saved file SHALL open with the right password to exactly the saved state; a wrong password or any change to the encrypted content SHALL be refused. Test: `tests/app.test.ts`.
- **STO-002** Each save SHALL use a fresh random salt and nonce, PBKDF2-SHA-256 with 600,000 iterations by default, AES-256-GCM, and a password of at least 8 characters. Test: `tests/app.test.ts`.
- **STO-003** The file header SHALL carry the format version; opening a file from a newer format version SHALL be refused, and a file from an older one SHALL be brought up to date step by step on open. Test: `tests/app.test.ts`.
- **STO-004** Opening a file that lacks a setting a new model has (such as `pricingPeriods`, `cashFlowTiming` or `priceEscalation` in files saved before pricing) SHALL add that setting with the new-model default, list the added settings for the user, and record each as a `setSetting` edit in the edit log; a current file SHALL open unchanged. Test: `tests/app.test.ts`.
