# Separate protected-main dev-tooling remediation

Status: outstanding follow-up; not a Stage B code change.

The actual dependency-scan gate on Stage B candidate `15958cd4` was FAIL,
result `sha256:3fe3d65ca2504ad57387c802d0c35d8c04e15f58bf3cb4f394d0e02690f39f5b`.
Its original feature base predates the root development-tooling lockfile
introduced on protected main. The current target's root manifest and lock
blobs (`7fd715c6950f0d4a3d3ea86dc17eb6463e08bedc` and
`e56bf33aa0f4bfcd2399b36aaecccb6afe98a170`) are identical to Stage B.
No dependency manifest or policy changed in this remediation.

Trent explicitly approved a Stage B findings-scoped waiver, retained event
`sha256:8ce5fd257eb71a241046e046a3a8c553e954e5dcf7414145839875a4fb082820`.
This leaves the failed scan intact, is not a PASS or a general waiver, and
does not authorize merging. Rebind only these same confirmed unchanged
findings to the exact final Stage B candidate:

- SNYK-JS-CROSSSPAWN-23184491 (`cross-spawn`)
- SNYK-JS-CROSSSPAWN-23184493 (`cross-spawn`)
- SNYK-JS-CROSSSPAWN-23184495 (`cross-spawn`)
- SNYK-JS-URIJS-19963963 (`uri-js`)

Separate follow-up: assess and update the protected-main root ESLint/AJV
development dependency chain, test tooling compatibility and independently
rescan/review the isolated remediation. Do not exclude or suppress the
findings merely because they predate Stage B. No tooling change or separate
remediation implementation is authorized by this waiver.
