#!/bin/bash
# R3 receipt: 0.1.0 was released only as RCs, so no v0.1.0 stable tag exists
# (the pre-stamping exception relies on it).
set -uo pipefail
listing=$(git ls-remote --tags --refs origin 'refs/tags/v*') || { echo "cannot list remote tags: FAIL"; exit 1; }
tags=$(printf '%s\n' "$listing" | sed 's#.*refs/tags/##' | sort -V)
[ -n "$tags" ] || { echo "remote listed no release tags: FAIL"; exit 1; }
echo "release tags on origin ($(printf '%s\n' "$tags" | grep -c .)): $(printf '%s\n' "$tags" | tr '\n' ' ')"
stable=$(printf '%s\n' "$tags" | grep -v -- '-rc\.' || true)
echo "stable tags: ${stable:-none}"
if printf '%s\n' "$tags" | grep -qx 'v0.1.0'; then echo "a v0.1.0 stable tag exists: FAIL"; exit 1; fi
echo "no v0.1.0 stable tag: PASS"
