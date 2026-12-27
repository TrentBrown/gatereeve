# CLI dependency audit

## D1 — Which dependency needs to change?

**Question:** Does the CLI still require linkedom to validate whiteboards?

**Answer:** The generated artifact validator introduced with 6ba38284 was deleted in 5433a606. The remaining whiteboard validator checks a recorded engine name. Desktop uses its own copy for DOM tests and its package contract explicitly includes it.

**Answered by:** agent

**Options:** Remove the unused CLI dependency, upgrade the direct dependency, or replace the transitive parser versions. A direct upgrade can retain the affected parser tree and overriding transitive ranges risks breaking runtime assumptions.

**Decision:** Remove only the CLI dependency and regenerate its lock. Preserve the whiteboard evidence format and desktop graph.

**Reversibility:** Revert the two manifest changes together if a supported consumer surfaces, then reassess the audit before shipping.

## D2 — How can a clean source test miss a packaging failure?

**Question:** Which tests guard against accidentally resolving a dependency from a parent directory?

**Answer:** The staged protocol and packaged command can resolve imports differently from tests in a checkout. An isolated tarball installation and a scan of dynamic loads cover that gap.

**Answered by:** agent

**Options:** Rely solely on source tests or also exercise an installed tarball outside the repository and verify the desktop contract independently.

**Decision:** Use both, including the supported Node floor, and retain the existing full CI audit.

**Reversibility:** These checks use disposable directories and add no installation requirement.

## Conclusion

The only intended product change is the CLI dependency graph. A hidden runtime consumer or a failed audit would invalidate this approach.
