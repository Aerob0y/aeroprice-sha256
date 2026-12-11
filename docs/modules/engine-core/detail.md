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

## Cancelling and per-node results

`Engine.run(state, options)` takes two optional hooks that leave its contract unchanged: `cancelled()` is checked
before each node and stops the run there, and `onNode(event)` is called as each node finishes, in run order, with its
status (ran, reused, failed, skipped) and its result. `Engine.runAsync` does the same but awaits a `pause()` before
each node. A cancelled run marks its report `cancelled`; nodes it did not reach keep their earlier cached results with
their earlier input hashes, so the next run recalculates exactly what changed and gives the same hashes as a fresh
engine.

The app runs the engine in a Web Worker (`src/app/engine.worker.ts`, logic in `src/app/engineHost.ts`). The worker
yields to its event loop between nodes through a `MessageChannel`, so a newer edit arrives mid-run and cancels the
older run at its next node boundary; the cancelled run posts nothing more. Each node's result is posted as soon as it
is done, then a done message with the run report. `useEngine` overlays the newest run's node results on the last
completed run, so a chart whose inputs are ready updates before the rest finishes, and ignores messages from any older
run.

On Southlake Regional (17 nodes; Node 22, 4-core container, median of 15) a full run takes about 150 ms and changing
one opex amount, which reruns 4 nodes and reuses 13, about 62 ms.

## Mixed runs

`runMix(engine, state, mix, mixState)` (`src/engine/mix.ts`) prices a mix: a base version, with chosen datasets taken
from other versions (contract `RunMix` in `src/contracts/run.ts`), for example `{ base: "Board", from: { traffic:
"High pax" } }`. It is what the price bridge (C05), capex against passengers (C06) and options side by side (C22)
are built on.

The engine holds no version logic. The caller passes the calculation module's `mixState` (contract `MixState`), which
turns the state into one with a single version named after the mix: each versioned dataset is resolved, with
inheritance, from the version the mix takes it from, and the versions list holds the label alone. The engine then runs
that state like any other, so every result row carries the mix's label in place of the version.

Choices made:

- The label is the base, then `<dataset> from <version>` for each dataset taken from elsewhere, in dataset-name
  order ("Board + traffic from High pax"); a `label` in the request overrides it. A `from` entry equal to the base is
  left out of the label, so a mix of only Board is labelled "Board" and its results equal Board's rows of a normal run
  exactly, Version column included.
- A mix is by dataset, not by setting. Settings (including the per-dataset `trafficVersion`-style settings) are passed
  through unchanged; an option that is a setting (C22) is run as a normal state with that setting changed.
- Datasets with no `Version` column (assets, asset classes, charges) are the same in every version and are kept as
  they are; naming one in `from` is an error, as is an unknown version or dataset.
- A mixed run computes one version only, so it costs about one version's share of a full run. Give each mix its own
  `Engine` to keep its cache between runs; reusing one engine gives the same results but reruns more nodes.
- **In the app** (#46): the engine worker takes a second kind of request, `{ type: "mix", id, channel, model, mixes,
  nodes }` (`MixRequest` in `src/app/engineHost.ts`), and answers with one `mixes` message holding a `MixedRun` per mix
  with only the asked nodes' results (a full result set per mix would be large to post). The worker keeps one engine
  per mix (up to 16, oldest dropped; all dropped when the set of nodes changes), apart from the model's own engine, so
  a mixed run never throws away the normal run's cache. A newer mix request on the same `channel` stops an older one
  between mixes (it answers `cancelled`); other channels and normal runs are not touched, so the bridge and the capex x
  traffic chart each keep their own. `useEngine` returns `runMixes(channel, mixes, nodes)`, a promise of that answer,
  bound to the current model. No contract change was needed: the request carries the `RunMix` contract as it is.
