# Engine core: specification

- **ENG-001** The engine SHALL run every node after all nodes it declares as inputs. Test: `tests/graph.test.ts`.
- **ENG-002** The run order SHALL NOT depend on the order nodes are registered in; ties SHALL be broken alphabetically by node id. Test: `tests/graph.test.ts`.
- **ENG-003** The engine SHALL refuse to start if node ids repeat, a node reads an unknown node, or the dependencies form a cycle. Test: `tests/graph.test.ts`.
- **ENG-004** On its first run the engine SHALL run every node. Test: `tests/engine.test.ts`.
- **ENG-005** On later runs the engine SHALL run a node only when its input hash (id, version, declared datasets and settings, and upstream output hashes) differs from the cached one, and SHALL otherwise reuse the cached result. Test: `tests/engine.test.ts`.
- **ENG-006** Output hashes SHALL be the same for the same content regardless of object key order or input row order where the node aggregates. Tests: `tests/engine.test.ts`, `tests/hash.test.ts`.
- **ENG-007** A node SHALL NOT be able to change its inputs; an attempt SHALL make that node fail. Test: `tests/engine.test.ts`.
- **ENG-008** Every node result SHALL be validated against the Table contract before it is cached. Test: `tests/engine.test.ts`.
- **ENG-009** The hash function SHALL produce standard SHA-256 of the UTF-8 canonical JSON text. Test: `tests/hash.test.ts`.
- **ENG-010** A node that fails SHALL have its error message recorded in the run report and no result; nodes that read it SHALL be skipped; all other nodes SHALL still run. Test: `tests/engine.test.ts`.
- **ENG-011** A run SHALL be cancellable at node boundaries; a cancelled run SHALL leave the cache so that the next run gives the same output hashes as a fresh engine. Test: `tests/engineRun.test.ts`.
- **ENG-012** The engine SHALL report each node to an optional callback as soon as that node is done, in run (dependency) order, with its status and, when it has one, its result. Test: `tests/engineRun.test.ts`.
- **ENG-013** The engine worker SHALL post each node's result as soon as it is done and then a done message with the run report, so the app can show a result before the rest of the model finishes. Test: `tests/engineRun.test.ts`.
- **ENG-014** A newer request to the engine worker SHALL stop the run in progress at its next node boundary; the stopped run SHALL post nothing more, and the app SHALL ignore messages from any run but the newest. Test: `tests/engineRun.test.ts`.
- **ENG-015** The engine SHALL run the model on a named mix (a base version, with chosen datasets taken from other versions, contract `RunMix`) and SHALL return each node's result labelled with the mix: the mix's label (by default "Board + traffic from High pax") in place of the version. Test: `tests/engineMix.test.ts`.
- **ENG-016** A mix that takes every dataset from one version SHALL give exactly that version's results of a normal run, labelled with the version's own name, for every node except those that compare one version with another (a `Base version` column: comparison, wash-up), which have no other version in a mix. Test: `tests/engineMix.test.ts`.
- **ENG-017** A mix SHALL be refused if it names an unknown version, or takes a dataset that is not loaded or has no versions. Test: `tests/engineMix.test.ts`.
- **ENG-018** When a node's result (run or reused) has a column named `Warning`, the engine SHALL copy its non-blank values into the run report's `warnings` under that node's id; nodes without warnings SHALL be left out. Test: `tests/engine.test.ts`.
