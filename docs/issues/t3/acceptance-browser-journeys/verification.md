# Clean image and browser verification for #329

The comparison base is `2d3906fa42320168d3f53843cf76ec8acf3bb9a0`. The implementation is `f49933c8ee99ff963a0a4d2c841e5744e2b82d05`. The GateReeve verification receipts identify the tested delivery commit, including this note, environment, command output, failures and skips. A green local checkout alone cannot qualify the image.

## Reproduction and rerun

On Linux x86-64 with Docker Buildx, construct a tar context from the pinned commit's Dockerfile, ignore file and tracked COPY sources. Do not add generated CLI resources, installed packages, workflow stores or a checkout mount. Use an isolated builder and check free space between versions.

At the base, running `npm test --prefix cli -- '--test-name-pattern=autonomous adjudication accepts' test/current-autonomous.test.js` inside Ubuntu 22.04 with networking disabled failed 1 of 1 with ERR_MODULE_NOT_FOUND for `/workspace/apps/web/client/verdict.js`. The same failure occurred in an isolated source copy on Node 24.19.0. The revised focused test passed. The Web context check traverses the local import graph, including lazy test helpers. Its negative probe fails resolution of the old browser import. Computed paths and packages used at runtime still require the real suites.

For each of 22.04 and 24.04, in order, build with `docker buildx build --load --build-arg UBUNTU_VERSION="$version" -f Dockerfile.acceptance -t "$tag" -` and run `docker run --rm "$tag"`. The default command is `bash ci/portable-acceptance.sh`, including the complete CLI suite, npm audit, Python tests and plugin validation, lint, deterministic packaging, setup and doctor. The Dockerfile checks the absence of the client. Keep the two image outcomes separate and preserve failed attempts. The public npm audit endpoint requires network access. No credentials or live workflow inputs are passed.

## Visual comparison

Use `SHOTS=/absolute/private/directory npm test --prefix apps/web` after npm ci and Playwright Chromium shell installation. The initial local run passed 77 tests with no skips on Chromium 161, including service, retained evidence and responsive journeys. The Desktop contract command `npm run check --prefix apps/desktop` passed 200 tests including byte comparison of staged protocol sources, with one sandboxed Electron viewport test skipped because this host lacks a display.

| Study | Browser observation with raw output closed |
|---|---|
| [Overview](../../tb-gatereeve-desktop-redesign/visuals/screens/overview.png) | The single Atlas project has two blue advisories at R5. The words identify the rise from two blockers to three and the reopened Duplicate chunk. The R7 request to review PR #42 leads on a fresh visit. |
| [Workflow](../../tb-gatereeve-desktop-redesign/visuals/screens/workflow.png) | The selected revision 81b3a75 and 18 minutes sit above two equally sized lanes and the dashed repair return. Findings sit beside the loop in place of the study's short summary. |
| [Convergence](../../tb-gatereeve-desktop-redesign/visuals/screens/convergence.png) | R5 remains highlighted with three distinct blockers despite two reports per reviewer. The returned issue points to AC2. The R7 banner separately names ce68e20, both passing lanes and the human review. |
| [Gates](../../tb-gatereeve-desktop-redesign/visuals/screens/gates.png) | Text replaces several symbols. DEMO-37 sits below the R5 selection. The R6 cell shows 2.4.3 and R7 identifies reused proof. |

The project rail closes and reopens at 1260 and 1020 px. At 728, 390 and 320 px keyboard activation opens the drawer and touch reaches the unified comparison, linear state history and attempt. Back restores the R5 detail. The 390 px dark capture stacks findings below the loop. At 320 px the gate grid scrolls internally and the selected round and evidence remain below it. The suite checks the review metadata contrast threshold of 4.5 in both themes, a visible focus outline, a spoken round label and disabled transition under reduced motion. The socket fixture uses synthetic records, Core transition projection and simulated identity. It is independent of live ingress and physical devices.

## Required combined check

Isolated evidence covers only #329. Record the independently verified #327 and #328 SHAs and the combined head. Repeat both image builds and runs, Web suite and study comparison, staged Desktop contracts, CLI and plugin checks, document safety and projection regressions on that same head. Assess the complete parent P11 rubric before release. No deployment until document safety and combined verification pass and separate rollout authority exists. Desktop remains available.
