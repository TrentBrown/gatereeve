"""Qualify retained, real native-provider pilot outputs; do not launch a pilot.

This checker reads a private archived, disposable pilot store. Its stdout is
deliberately bounded to evidence identities, provider receipts, gate outcomes,
and exact Git pins; no raw model transcripts or private paths are emitted.
"""
import hashlib
from datetime import datetime
import json
import pathlib
import subprocess
import sys

archive = pathlib.Path(sys.argv[1])
stores = list((archive / "run-stores" / "stores").iterdir())
assert len(stores) == 1, "Expected exactly one archived pilot store"
objects = stores[0] / "objects"
seen = set()


def load(ref):
    digest = ref["hash"]
    assert digest.startswith("sha256:") and len(digest) == 71
    body = (objects / digest[7:]).read_bytes()
    assert len(body) == ref["bytes"] and hashlib.sha256(body).hexdigest() == digest[7:], digest
    if ref.get("format") == "json":
        return json.loads(body)
    return None


def close(value):
    if isinstance(value, dict):
        if isinstance(value.get("hash"), str) and isinstance(value.get("bytes"), int):
            if value["hash"] not in seen:
                seen.add(value["hash"])
                close(load(value))
        else:
            for item in value.values():
                close(item)
    elif isinstance(value, list):
        for item in value:
            close(item)


def read(name):
    result = json.loads((archive / name).read_text())
    assert result["ok"], name
    return result["data"]


def git(*args):
    return subprocess.check_output(["git", "-C", str(archive / "repo"), *args], text=True).strip()


previous = None
for index, (checkpoint_file, tag_file, pair_file) in enumerate(
    [("016-slice.read.json", "017-slice.tag.json", "011-review.execute.json"),
     ("027-slice.read.json", "028-slice.tag.json", "022-review.execute.json")], 1
):
    checkpoint = read(checkpoint_file)["checkpoint"]
    receipt = load(checkpoint["receipt"])
    close(checkpoint["receipt"])
    assert receipt["kind"] == "local-slice-integration"
    assert receipt["id"] == checkpoint["id"] and receipt["candidate"] == checkpoint["candidate"]
    assert receipt["repositories"] == checkpoint["repositories"]
    pin, = receipt["repositories"]
    assert previous is None or pin["base"] == previous
    assert pin["head"] != pin["base"]
    subprocess.run(["git", "-C", str(archive / "repo"), "merge-base", "--is-ancestor", pin["base"], pin["head"]], check=True)
    tag = read(tag_file)["event"]["payload"]
    assert tag["checkpoint"] == checkpoint["id"] and tag["head"] == pin["head"]
    assert git("cat-file", "-t", tag["ref"]) == "tag" and git("rev-parse", tag["ref"] + "^{commit}") == pin["head"]
    outcomes = {row["id"]: row for row in receipt["outcomes"]}
    assert set(outcomes) == {"context", "review", "verification", "dependency-scan", "packet"}
    assert all(row["outcome"] == "PASS" and row["satisfied"] for row in outcomes.values())
    verify = load(outcomes["verification"]["result"])
    assert not verify["provenance"]["hostedCi"]
    assert all(row["source"] == pin["head"] and row["outcome"] == "PASS"
               for row in verify["provenance"]["agentRun"])
    assert verify["provenance"]["agentRun"]
    pair = read(pair_file)["event"]["payload"]
    assert pair["candidate"]["hash"] == checkpoint["candidate"]["hash"]
    refs = outcomes["review"]["reviews"]
    assert {ref["hash"] for ref in refs} == {
        ref["hash"] for row in pair["outcomes"] for ref in row["results"]
    }
    providers = []
    for ref in refs:
        verdict = load(ref)
        assert verdict["gate"] == "review" and verdict["outcome"] == "PASS"
        native = [(artifact, value) for artifact in verdict["artifacts"]
                  if isinstance(value := load(artifact), dict) and value.get("kind") == "gatereeve-agent-workflow-receipt"]
        (native_ref, native_receipt), = native
        assert native_receipt["stage"] == "review" and native_receipt["status"] == "completed"
        assert native_receipt["isolation"]["freshContext"] and native_receipt["isolation"]["inheritedTurns"] == 0
        assert native_receipt["policy"] == {"networkAccess": "deny", "repositoryAccess": "read-only", "scratch": "isolated"}
        execution = load(verdict["receipt"])
        assert execution["role"] == "independent" and execution["evaluator"]["contextId"] == native_receipt["provider"]["contextId"]
        providers.append({"result": ref["hash"], "executionReceipt": verdict["receipt"]["hash"],
                          "nativeReceipt": native_ref["hash"], "provider": native_receipt["provider"],
                          "isolation": native_receipt["isolation"], "policy": native_receipt["policy"],
                          "digests": native_receipt["digests"], "outcome": verdict["outcome"]})
    assert {row["provider"]["id"] for row in providers} == {"codex", "claude-code"}
    ready_file, integrated_file = (("008-candidate.ready.json", "015-slice.integrate.json") if index == 1
                                   else ("019-candidate.ready.json", "026-slice.integrate.json"))
    ready_event, integrate_event = read(ready_file)["event"], read(integrated_file)["event"]
    start, end = (datetime.fromisoformat(event["recordedAt"].replace("Z", "+00:00"))
                  for event in (ready_event, integrate_event))
    assert integrate_event["payload"]["id"] == checkpoint["id"] and end >= start
    print(json.dumps({"slice": index, "readyAt": ready_event["recordedAt"], "integratedAt": integrate_event["recordedAt"],
                      "readyToIntegratedSeconds": (end-start).total_seconds(),
                      "hostedCIInvocations": 0,
                      "checkpoint": checkpoint["id"], "receipt": checkpoint["receipt"]["hash"],
                      "candidate": checkpoint["candidate"]["hash"], "base": pin["base"], "head": pin["head"],
                      "tag": tag["ref"], "gates": {key: row["outcome"] for key, row in outcomes.items()},
                      "verification": outcomes["verification"]["result"]["hash"], "hostedCI": [],
                      "reviewPair": outcomes["review"]["reviewPair"], "reviewers": providers}, sort_keys=True))
    previous = pin["head"]
print(f"PASS: archived native pilot; {len(seen)} retained object references checked; two exact checkpoints and tags, no hosted CI.")
