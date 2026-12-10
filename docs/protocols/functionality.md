# Functionality protocol

Question: does the module do what its specification says, including at the edges?

1. Every SHALL in the module's `spec.md` has a passing test (`npm test`, traceability check green).
2. Read each requirement against its test: does the test prove the statement, or only touch it?
3. Edge cases tried, each with a test or a recorded reason it cannot happen:
   - empty inputs; a single row; a single year horizon
   - zero passengers in a year or unit
   - an asset fully depreciated, or commissioned in the last year
   - negative values where allowed (credits) and refused where not
   - a dataset version that matches no rows
4. Error messages name the dataset, row or setting at fault in words a user understands.
5. Behaviour not in the specification is either added to it or removed.
