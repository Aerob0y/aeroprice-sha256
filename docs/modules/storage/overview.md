# Storage: overview (planned, step 8)

**Takes in:** a model state, a password and an audience (full model, airline view, published view).
**Gives out:** an encrypted `.aero` file (AES-256-GCM, key from PBKDF2), signed by the airport; and the reverse.
**Must never:** change the content of the model state. A restricted view is a separate file holding only what that audience may see.
