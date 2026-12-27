# Archive

Superseded documents, kept because a report is evidence of what was believed at
the time. They are **not** current guidance: each one opens with a notice saying
when it was written and what replaced it.

| Document | Written | Why it is here |
| --- | --- | --- |
| [`PHASE7_FINAL_REPORT.md`](PHASE7_FINAL_REPORT.md) | Phase 7 close-out | Phase 8 and later passes superseded it; the current state lives in [`../TEST_RESULTS.md`](../TEST_RESULTS.md) and [`../DEVELOPMENT_CHANGELOG.md`](../DEVELOPMENT_CHANGELOG.md). |
| [`NOVA_PHASE2_EVALUATION_PLAN.md`](NOVA_PHASE2_EVALUATION_PLAN.md) | Phase 2 planning | The evaluation protocol it defines moved into [`../NOVA_EVALUATION_FRAMEWORK.md`](../NOVA_EVALUATION_FRAMEWORK.md); only the plan itself is historical. |

The rule for adding to this folder: the document must be *replaced* by something
current, and moving it must not break a link. `npm run test:docs-links` enforces
the second half.
