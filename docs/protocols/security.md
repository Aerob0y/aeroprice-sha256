# Security protocol

Question: can client data leak, and can the product be misused?

1. No model data leaves the browser: the Content Security Policy allows network calls to the licence server only, and a test confirms the page makes no other request while loading, calculating and saving.
2. The licence request carries the licence key and app version only.
3. Save files: AES-256-GCM, PBKDF2-SHA-256 with at least 600,000 rounds, a fresh random salt and nonce per save; tampering is detected on open.
4. Share files: a field audit confirms a restricted file holds only the fields its audience may see (no asset lines in an airline view unless chosen).
5. The licence check cannot be bypassed by editing browser storage or the clock (from step 9).
6. Dependencies: `npm audit` clean or each finding assessed; no new dependency without a reason in the pull request.
7. No real client data in the repository: a check for known airport codes and client names in `src/`, `tests/` and `docs/`.
