# Accuracy protocol

Question: are the numbers right, and the same every time?

1. Golden results on Southlake Regional unchanged, or changed with a stated reason in the same change (a one-line reason while in early development).
2. Identities hold (property tests on random inputs, from step 4): book value roll-forward to the cent; allocated
   totals equal pool totals; revenue requirement equals the sum of its blocks; NPV of the price path at WACC equals
   the NPV of the revenue requirement.
3. Hand check: one asset line and one charge worked by hand (or in a short spreadsheet) match the engine.
4. ComCom proof (from step 6): S18 and S19 IRR equals the target WACC; S20 demand ties to the volumes node.
5. Independent check (from step 10): the same inputs run through the existing ZQN or DUD engine on Michael's machine give the same prices within rounding. Client data never enters this repository.
6. Repeat-run check: the same file gives identical output hashes in Chrome, Firefox, Safari and Node.
