# Unused approval regression checks

The Node test harness ran against synthetic repositories with isolated stores.
These excerpts retain the failing test names, counts and durations before each
repair. The failures used the new tests in the working tree with the production
sources at the named commit. They were focused local runs outside the workflow
runner. The candidate verification runs the complete updated one-pair file.

## Before the first review repairs

Production source at `b43e6282`. The approval test observed `review-cutoff/1`
where the new grant required `pair-verification/1`. The amended authority
test still saw a pair. The planning test saw a null replacement prompt.
After receipt loss, verification stopped with “Current implementation
authorization is required”. The marker test now also injects a transaction
abort at the metadata write. The round 12 projection test was added after
the first repair and has no pre-fix capture.

```text
✖ approval preserves the protected store and a legacy contract cannot be mistaken for a fresh activation (3887.682328ms)
✖ a superseding implementation decision with identical commitments invalidates a proposed pair (6138.939579ms)
✖ an intervening planning assessment blocks automatic refresh (7907.142253ms)
✖ a lost original receipt allows fresh verification but cannot silently carry approval (5719.744361ms)
ℹ tests 4
ℹ suites 0
ℹ pass 0
ℹ fail 4
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 23865.319253
```

## Before the second review repairs

Production source at `0b66603e`. A new validator receipt incorrectly permitted
automatic refresh. Both preparation cases reported “Missing expected rejection.”
They inject an edit or receipt loss when the baseline has been written, after
the reviewer prompts have been prepared and before reservation.

```sh
node cli/scripts/isolated-test.js --test-name-pattern='during preparation leaves|new specification validation' cli/test/one-pair.test.js
```

```text
✖ a new specification validation blocks automatic refresh even with unchanged documents (5670.106907ms)
✖ losing the original proof during preparation leaves the pair unused (7940.499242ms)
✖ editing an agent decision during preparation leaves the pair unused (9040.300612ms)
ℹ tests 3
ℹ suites 0
ℹ pass 0
ℹ fail 3
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 22834.984989
```

The same three cases and the normal equivalent rerun after repair all passed.

```text
✔ a disclosed equivalent rerun freezes the latest verification for both jobs and provider recovery (12882.404827ms)
✔ a new specification validation blocks automatic refresh even with unchanged documents (8922.186994ms)
✔ losing the original proof during preparation leaves the pair unused (15333.966627ms)
✔ editing an agent decision during preparation leaves the pair unused (15796.932856ms)
ℹ tests 4
ℹ suites 0
ℹ pass 4
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 53115.647604
```

## Before the third review repairs

Production source at `25922e21`. The first case saw an approval prompt
while the planning assessment was still running. The other two cases lost
the refresh as soon as the human cleared the same park.

```text
✖ an open planning start blocks pair approval until its matching publication (4593.225703ms)
✖ clearing the approved park preserves equivalent refresh with resume first (7544.428906ms)
✖ clearing the approved park preserves equivalent refresh with verification first (9354.851017ms)
ℹ tests 3
ℹ suites 0
ℹ pass 0
ℹ fail 3
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 21662.969378
```
