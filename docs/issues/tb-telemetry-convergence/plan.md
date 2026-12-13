# Plan - tb-telemetry-convergence

P1. Exercise the existing convergence suite on the base. Add focused fixtures to cli/test/convergence-metrics.test.js for cutoffs, repeated instances, explicit and inferred waivers, retries, older results and fixed snapshot overlap. Confirm failures before repair (R1–R4).

P2. In performance/convergence.js reuse scope grouping and waiver resolution across dated and undated analysis. Retain exact result associations within their source and workflow. Verify both cutoff directions and the unfiltered path (R1–R3).

P3. In performance/fleet.js admit compatible replay enrichment in combineSnapshots, exercising export, import and conflict handling in both directions (R4).

P4. Explain the limits in PERFORMANCE.md and verify date errors, CLI output, existing convergence behavior, code health and portable checks. Run independent acceptance review and hosted checks for the single feature PR (R1–R5).
