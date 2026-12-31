# Interview — acceptance and browser journeys (#329)

Trent approved the original redesign plan with full rigor and goal autonomy and authorized the split and concurrent work. This scope carries forward the [original interview](../../tb-gatereeve-desktop-redesign/interview.md). The old review stopped at round 12. Only #329 is in this run.

**Question:** What belongs in the clean acceptance image?

**Answer:** Preserve the CLI adjudication test and consume the same Core projection as Web. Prove the staging boundary in isolation.

**Answered by:** agent

**Options:** Include the browser bundle, copy one re-export, or depend directly on the Core function.

**Decision:** Use Core and keep the existing server-only Web inputs. Check both static and dynamic imports from the CLI suite.

**Reversibility:** Test-only changes can be reverted without affecting operator data.

**Question:** How can browser integration be proven before the other two scopes finish?

**Answer:** Exercise the real local HTTP service with synthetic evidence and compare the browser to the studies. Record precise revisions and separate the combined rerun.

**Answered by:** agent

**Options:** Reuse screenshots, test against live projects, or replay disposable data behind a test identity.

**Decision:** Use a private fixture socket with simulated ingress and preserve existing studies. Do not release, deploy, change ingress or retire Desktop.

**Reversibility:** Fixture and capture changes are local to tests. No operator configuration changes.
