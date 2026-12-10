# Engine core: detail

## Building the graph

Each node declares the nodes it reads. At start-up the engine builds a dependency graph from these declarations
and sorts it so every node comes after the nodes it reads. Where two nodes could go in either order, they are
taken alphabetically, so the order never depends on how nodes were registered. Duplicate ids, a dependency on a
node that does not exist, and cycles are refused at start-up.

## Deciding what to recalculate

For each node, in order, the engine works out an input hash from:

- the node's id and version,
- the datasets and settings the node declares (their full content),
- the output hashes of the nodes it reads.

If the input hash equals the one stored with the cached result, the cached result is reused. Otherwise the node
runs, its result is checked against the Table contract, and the result and its output hash are cached. Because an
upstream node that reran but produced the same output keeps the same output hash, its dependents are reused too.

## Protecting inputs

A node receives a deep copy of its inputs that is frozen. Any attempt to change them throws an error.

## Hashing

SHA-256 over canonical JSON (object keys sorted). The SHA-256 is plain TypeScript so it runs identically in a
browser, a Web Worker and Node.

## Not yet built

Running in a Web Worker, cancelling a run when a new edit arrives, and per-node progress events come with the UI
(step 7). They will wrap `Engine.run` without changing its contract.
