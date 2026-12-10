# Protocols

Four checklists, run against one module at a time and repeated every release, so the product improves in rounds.
Each run writes a short report in `docs/protocols/reports/YYYY-MM-DD-<protocol>-<module>.md`:

```
# <Protocol> run: <module>, <date>
Checked by: <name>
Engine version: <version or commit>

| Check | Result | Finding | Action |
| --- | --- | --- | --- |

Issues logged: <links>
```

| Protocol | Question |
| --- | --- |
| [Functionality](functionality.md) | Does it do what the specification says? |
| [Form](form.md) | Is it clear and pleasant to use and to read? |
| [Accuracy](accuracy.md) | Are the numbers right, and the same every time? |
| [Security](security.md) | Can data leak, or the product be misused? |

Reviewer agents (one per protocol) raise improvement issues automatically: see [reviewers.md](reviewers.md).
