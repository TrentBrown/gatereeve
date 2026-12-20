# Review prompt budget

The independent design review passed. The specification validated. Stage 1 covers review evidence and admission only. PR #301 remains parked. Follow-ups #305 and #306 address context policy and benchmarking.

The planning reviewer requested explicit tests for large inputs already within the limit, the sealed file contract and both positions in an asymmetric pair. The revised plan passed. The first two regression cases failed before implementation. The revised code handles exact equality, lossless projection, read-only original evidence, unequal self-validation requirements and a refusal before an extra recovery job. Local and managed materialization agreed on request identity. R1 through R4 are ready for integration verification.

At 28dcc8b8 all five verification receipts passed (201 Desktop and 396 CLI tests). In the first pair Claude passed and Codex found checkpoint growth. A new test reproduced four full gate inputs for two launches. In-memory preflight now checks the retained-object limit without storing the extra copies. The same test observed only two inputs after the change. The borrowed-prior test confirms neither peer starts. The metrics notes now identify where to find size refusals. The offline replay from the parked PR is described in docs/RUN-SCALING.md. No live PR #301 attempts were made.
