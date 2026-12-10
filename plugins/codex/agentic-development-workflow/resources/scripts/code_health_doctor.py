"""Code-health readiness for workflow-doctor (tb-code-health-step, spec AC7).

The checks themselves live in the bundled Node wrapper
(``resources/code-health/cli.js doctor``), so the doctor and the wrapper
resolve tools the same way. This module runs it and maps its entries to
doctor checks. Nothing is installed.
"""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Callable, Mapping


def check(identifier: str, status: str, message: str, remedy: str | None = None) -> dict[str, str]:
    result = {"id": identifier, "status": status, "message": message}
    if remedy:
        result["remedy"] = remedy
    return result


def _default_code_health_runner(command: list[str], environment: Mapping[str, str]) -> str:
    return subprocess.run(command, capture_output=True, text=True, timeout=180, env=dict(environment), check=False).stdout


def code_health_checks(
    *,
    plugin_root: Path,
    repository: Path,
    node_executable: str | None,
    environment: Mapping[str, str],
    runner: Callable[[list[str], Mapping[str, str]], str] | None = None,
) -> list[dict[str, str]]:
    wrapper = plugin_root / "resources" / "code-health" / "cli.js"
    if not node_executable or not wrapper.is_file():
        return [check("code-health", "fail", "Code health cannot be inspected: Node.js or the bundled code-health wrapper is missing", "Install Node.js 22.13+ and reinstall the plugin")]
    command = [node_executable, str(wrapper), "doctor", "--cwd", str(repository), "--json"]
    try:
        entries = json.loads((runner or _default_code_health_runner)(command, environment))
    except (OSError, subprocess.SubprocessError, ValueError) as error:
        return [check("code-health", "fail", f"Code health inspection failed: {error}", "Run `gatereeve code-health doctor` in the repository")]
    if not isinstance(entries, list):
        return [check("code-health", "fail", "Code health inspection returned an unexpected result", "Run `gatereeve code-health doctor` in the repository")]
    return [
        check(str(entry.get("id", "code-health")), str(entry.get("status", "fail")), str(entry.get("message", "")), entry.get("remedy"))
        for entry in entries
        if isinstance(entry, dict)
    ]
