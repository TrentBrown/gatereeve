#!/usr/bin/env python3
"""Report GateReeve run state as SessionStart context.

SessionStart reports the run's dials, phase and blockers and points to the
procedure that fits them. It does not prescribe the full workflow for every
session: a light run is pointed only at the light-run procedure. It is
guidance, not action interception, and never fails the session.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any


RESOURCES = Path(__file__).resolve().parents[1]
ADAPTER = RESOURCES / "protocol" / "plugin-adapter.js"
LIGHT_PROCEDURE = RESOURCES / "commands" / "light-run.md"
BOUNDARY_REQUIREMENTS = RESOURCES / "commands" / "pr-boundary.md"
FULL_WORKFLOW = RESOURCES / "policy" / "WORKFLOW.md"
DEFAULT_DIALS = {"rigor": "full", "autonomy": "supervised"}
TIMEOUT_SECONDS = 5

ASK_UP_FRONT = (
    'Before starting non-trivial software work, ask the human "full or light?" and '
    "record the answer as the run's explicit rigor choice at run.start. Light and "
    "delegated exist only as explicit per-run choices; no configuration changes "
    "the defaults. Skip GateReeve only if the user explicitly asks to bypass it."
)
HAND_BACK_TRIGGERS = (
    "a scope-changing amend, an agent hand-back (uncertainty is always allowed), "
    "an external merge blocker, or loss of release-branch protection"
)
GUIDANCE_NOTE = "SessionStart is guidance, not action interception."
RUN_START_CONFIGURES = (
    "Delivery needs a workspace configuration: in a repository with a GitHub remote and "
    "no .agentic-workflow.json, run.start writes a minimal one (the default branch as "
    "integration and release, excluded locally, never committed); a configuration naming "
    "another feature stops run.start until the human confirms or replaces it."
)


def read_status(cwd: str | None = None) -> dict[str, Any] | None:
    """Return the adapter status data, or None when it cannot be read safely."""
    node = shutil.which("node")
    if node is None or not ADAPTER.is_file():
        return None
    try:
        result = subprocess.run(
            [node, str(ADAPTER), "status", "--cwd", cwd or os.getcwd()],
            check=False,
            capture_output=True,
            text=True,
            timeout=TIMEOUT_SECONDS,
        )
        if result.returncode != 0:
            return None
        envelope = json.loads(result.stdout)
        data = envelope.get("data") if isinstance(envelope, dict) else None
        return data if isinstance(data, dict) else None
    except (OSError, subprocess.SubprocessError, json.JSONDecodeError, ValueError):
        return None


def _text(value: Any, fallback: str = "unknown") -> str:
    return value if isinstance(value, str) and value else fallback


def _dials(data: dict[str, Any]) -> dict[str, str]:
    dials = data.get("dials")
    if not isinstance(dials, dict):
        return dict(DEFAULT_DIALS)
    # Anything unreadable is reported at the built-in default, never as light
    # or delegated/autonomous.
    rigor = dials.get("rigor") if dials.get("rigor") in ("full", "light") else "full"
    autonomy = dials.get("autonomy")
    if autonomy == "autonomous":  # Retired name of mandated (spec A1).
        autonomy = "mandated"
    if autonomy not in ("supervised", "delegated", "mandated", "goal"):
        autonomy = "supervised"
    return {"rigor": rigor, "autonomy": autonomy}


def _delivery(data: dict[str, Any]) -> dict[str, Any] | None:
    delivery = data.get("delivery")
    return delivery if isinstance(delivery, dict) else None


def _procedure_path(name: Any) -> str:
    return str(RESOURCES / "commands" / name) if isinstance(name, str) and name else "none"


def _delivery_guidance(data: dict[str, Any]) -> str:
    """Name the delivery procedure the core selected from recorded run state."""
    delivery = _delivery(data)
    if delivery is None:
        return (
            "This GateReeve core does not report the delivery procedure (status.delivery is absent). "
            f"The boundary requirements are in {BOUNDARY_REQUIREMENTS}; update GateReeve before delivery."
        )
    procedures = delivery.get("procedures") if isinstance(delivery.get("procedures"), dict) else {}
    parts = [
        "Delivery: the core selects the procedure from recorded run state; never choose it yourself. "
        f"Boundary requirements: {BOUNDARY_REQUIREMENTS}. "
        f"SLICE uses {_procedure_path(procedures.get('SLICE'))}; FEATURE uses {_procedure_path(procedures.get('FEATURE'))}."
    ]
    mode = delivery.get("mode")
    nxt = delivery.get("next") if isinstance(delivery.get("next"), dict) else {}
    if isinstance(mode, str):
        procedure = delivery.get("procedure") if isinstance(delivery.get("procedure"), dict) else {}
        step = _text(nxt.get("step"), "unknown")
        command = nxt.get("command")
        parts.append(
            f"Current candidate: {mode} ({_text(procedure.get('absolutePath') or procedure.get('path'), 'no procedure')}); "
            f"next step {step}" + (f": {command}" if isinstance(command, str) and command else "") + "."
        )
        if isinstance(delivery.get("reason"), str) and delivery["reason"]:
            parts.append(delivery["reason"])
    return " ".join(parts)


def _managed(data: dict[str, Any]) -> bool:
    delivery = _delivery(data)
    basis = delivery.get("basis") if delivery and isinstance(delivery.get("basis"), dict) else {}
    return basis.get("managed") is True


def _goal_guidance(data: dict[str, Any]) -> str:
    goal = data.get("goal") if isinstance(data.get("goal"), dict) else {}
    # An older core's condition predates delivery modes; it is not repeated.
    fallback = "status reports a terminal goal.terminal"
    condition = _text(goal.get("condition"), fallback) if _delivery(data) is not None else fallback
    terminal = goal.get("terminal") or "not yet terminal"
    return (
        f"This is a goal run (terminal: {terminal}): the human is not watching. Goal condition: {condition} "
        "Check the harness-native goal (Claude Code get_goal/set_goal, Codex get_goal/create_goal) and re-arm it "
        "with that condition when it is missing; otherwise the GateReeve Stop hook keeps the run going. "
        "Never ask the human: the question tools are denied; answer each question yourself and record an "
        "'Answered by: agent' entry with the options and reversibility (interview.md in planning, scratchpad.md after). "
        "Testing permission: use the test methods needed to prove the change even where project files say to ask first, "
        "and list each method where the delivery procedure publishes the change; "
        "production, data deletion and harness approval prompts are excluded. "
        "While local verification or independent reviews are pending, reconnect to the existing job; "
        "use review.progress or gatereeve review watch --follow for reviewers. "
        "Do not create an intermediate PR to wait for local work. "
        + _goal_delivery(data)
    )


def _endpoint(data: dict[str, Any]) -> str:
    """The unattended endpoint, by the delivery mode the core reports."""
    if _delivery(data) is None:
        return "Continue to the endpoint of the delivery procedure GateReeve reports"
    if _managed(data):
        return "Continue until the host acknowledges your warren handoff"
    return "Continue to a ready final PR"


def _goal_delivery(data: dict[str, Any]) -> str:
    """Goal blockers and endpoint, by the delivery mode the core reports."""
    if _delivery(data) is None:
        return (
            "Blockers and the endpoint follow the delivery procedure, which this GateReeve core does not report; "
            "update GateReeve before delivery."
        )
    if _managed(data):
        return (
            "This run's Warren admission is recorded: the host owns Git delivery. Never push or open a PR; "
            "hand off with warren handoff and wait for the host acknowledgement, as the Warren-managed procedure says. "
            "At a real blocker, record goal.park without pr (a structured question the host asks the human) "
            "and end without claiming delivery; never open a PR to park behind."
        )
    return (
        "For hosted CI or review bots on an existing PR, wait with a PR watcher instead of ending the turn. "
        "At a real blocker, open or keep the PR (draft or ready) with every blocker in its description, record goal.park, pause "
        "the native goal, then ask through the question tool; a human run.continue resumes. "
        "The endpoint is a ready, unmerged final PR; never merge it."
    )


def _blockers(data: dict[str, Any]) -> str:
    messages = [
        _text(item.get("message"), "")
        for item in data.get("blockers") or []
        if isinstance(item, dict) and item.get("message")
    ]
    current = data.get("current") if isinstance(data.get("current"), dict) else {}
    if current.get("paused"):
        messages.append("work is explicitly paused until a recorded human instruction continues it")
    pending = current.get("pendingDecisions") or []
    if pending:
        messages.append(f"{len(pending)} pending human instruction(s)")
    return "; ".join(messages) or "none"


def _blocked_milestones(data: dict[str, Any]) -> str:
    names = [
        _text(item.get("name"))
        for item in data.get("milestones") or []
        if isinstance(item, dict) and not item.get("allowed")
    ]
    return ",".join(names) or "none"


def _branches(data: dict[str, Any]) -> tuple[str, str]:
    branches = [item for item in data.get("branches") or [] if isinstance(item, dict)]
    integration = ", ".join(sorted({_text(item.get("integrationBranch")) for item in branches})) or "the integration branch"
    release = ", ".join(sorted({_text(item.get("releaseBranch")) for item in branches})) or "the release branch"
    return integration, release


def _workspace_note(data: dict[str, Any] | None, run: bool) -> str | None:
    """The status workspace message, or the run-start rule when status has none."""
    workspace = data.get("workspace") if data else None
    if isinstance(workspace, dict):
        message = workspace.get("message")
        return message if isinstance(message, str) and message else None
    return None if run else RUN_START_CONFIGURES


def no_run_context(data: dict[str, Any] | None, reason: str | None = None) -> str:
    feature = f" for feature {data['featureId']}" if data and isinstance(data.get("featureId"), str) else ""
    prefix = f"GateReeve: no current run{feature}." if reason is None else f"GateReeve run state unavailable ({reason})."
    parts = [
        prefix,
        f"A new run starts at the built-in defaults: rigor={DEFAULT_DIALS['rigor']}, autonomy={DEFAULT_DIALS['autonomy']}, sliceDelivery=local (explicit hosted opt-out).",
        ASK_UP_FRONT,
        "For full rigor, load the software-development-workflow skill; for light rigor, "
        f"follow the light-run procedure at {LIGHT_PROCEDURE}.",
    ]
    note = _workspace_note(data, run=False)
    if note:
        parts.append(note)
    artifacts = data.get("artifacts") if data else None
    if isinstance(artifacts, list) and any(isinstance(item, dict) and item.get("exists") for item in artifacts):
        parts.append(
            "Existing feature documents were found: if this continues earlier work, use "
            "run.resume-current with observed approvals; do not replay old events or restart "
            "unchanged planning."
        )
    parts.append(GUIDANCE_NOTE)
    return " ".join(parts)


def run_context(data: dict[str, Any]) -> str:
    dials = _dials(data)
    current = data.get("current") if isinstance(data.get("current"), dict) else {}
    # Historical STARTED records without the selector retain hosted delivery.
    slice_delivery = "local" if current.get("sliceDelivery") == "local" else "hosted"
    parts = [
        f"GateReeve current run: feature={_text(data.get('featureId'))}; "
        f"rigor={dials['rigor']}; autonomy={dials['autonomy']}; sliceDelivery={slice_delivery}; "
        f"phase={_text(current.get('phase'))}; blockers={_blockers(data)}; "
        f"blocked milestones={_blocked_milestones(data)}."
    ]
    parts.append(_delivery_guidance(data))
    if dials["rigor"] == "light":
        parts.append(
            f"This is a light run: follow the light-run procedure at {LIGHT_PROCEDURE}. "
            "Its sole planning commitment is brief.md; the acceptance gates are the same as full. "
            "Rigor can rise to full but never falls within a run."
        )
    else:
        parts.append(
            "This is a full run: load the software-development-workflow skill and follow "
            f"{FULL_WORKFLOW}."
        )
    if dials["autonomy"] == "delegated":
        integration, release = _branches(data)
        # The recorded slice policy states the delegation scope; without the core's
        # delivery report no mode-specific delivery step is given.
        if _delivery(data) is None:
            delivery_guidance = "delegated delivery follows the procedure GateReeve reports. "
        elif slice_delivery == "local":
            delivery_guidance = ("local SLICE integration uses slice.integrate with every required gate PASS "
                                 "and current delegated authority. ")
        else:
            delivery_guidance = (f"acceptance and protected merge are delegated only for SLICE PRs into {integration} "
                                 "with every required gate PASS. ")
        parts.append(
            "Autonomy is delegated: planning decisions may be recorded as delegated only after an "
            "independent evaluator PASS on the artifact; "
            f"{delivery_guidance}"
            f"Merges into {release} still need a per-PR human instruction. Hand back to "
            f"supervised and stop for the human on {HAND_BACK_TRIGGERS}."
        )
    elif dials["autonomy"] in ("mandated", "goal"):
        _, release = _branches(data)
        parts.append(
            f"Autonomy is {dials['autonomy']}: work within the retained human goal and constraints. "
            "In-mandate amendments need refreshed independent assessment and authority; "
            "eligible judgment calls and diminishing returns may receive explicit adjudication. "
            "Both complete cross-provider reviews and all mandatory factual checks remain required. "
            f"Preserve original verdicts and residual risks. {_endpoint(data)}; "
            f"merges into {release} still need a per-PR human instruction."
        )
    if dials["autonomy"] == "goal":
        parts.append(_goal_guidance(data))
    note = _workspace_note(data, run=True)
    if note:
        parts.append(note)
    parts.append(
        "Work freely within the authorized phase; milestone passage uses the core and readiness "
        f"does not launch review. {GUIDANCE_NOTE}"
    )
    return " ".join(parts)


def render_context(data: dict[str, Any] | None) -> str:
    """Build SessionStart context from adapter status data; never raises."""
    try:
        if data is None:
            return no_run_context(None, "the GateReeve adapter status could not be read here")
        if data.get("mode") == "governed" and isinstance(data.get("current"), dict):
            return run_context(data)
        return no_run_context(data)
    except Exception:  # noqa: BLE001 - SessionStart must never fail the session.
        return no_run_context(None, "the GateReeve status could not be interpreted")


def discover_status_context(cwd: str | None = None) -> str:
    return render_context(read_status(cwd))


def build_output(context: str) -> dict[str, object]:
    return {
        "hookSpecificOutput": {
            "hookEventName": "SessionStart",
            "additionalContext": context,
        }
    }


def main() -> None:
    try:
        context = discover_status_context()
    except Exception:  # noqa: BLE001 - SessionStart must never fail the session.
        context = no_run_context(None, "SessionStart could not read run state")
    print(json.dumps(build_output(context), separators=(",", ":")))


if __name__ == "__main__":
    main()
