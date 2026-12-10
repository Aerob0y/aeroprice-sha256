# Storage: specification

- **STO-001** A saved file SHALL open with the right password to exactly the saved state; a wrong password or any change to the encrypted content SHALL be refused. Test: `tests/app.test.ts`.
- **STO-002** Each save SHALL use a fresh random salt and nonce, PBKDF2-SHA-256 with 600,000 iterations by default, AES-256-GCM, and a password of at least 8 characters. Test: `tests/app.test.ts`.
