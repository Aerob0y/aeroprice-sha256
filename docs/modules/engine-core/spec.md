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
