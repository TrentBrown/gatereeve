from __future__ import annotations

import hashlib
import json
import os
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace
from pathlib import Path


SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))

from workflow_doctor import REQUIRED_SKILLS, run_doctor  # noqa: E402
import workflow_doctor  # noqa: E402
import code_health_doctor  # noqa: E402
from workflow_setup import configure  # noqa: E402


def write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class WorkflowDoctorTests(unittest.TestCase):
    def test_required_skills_match_the_canonical_plugin_inventory(self) -> None:
        inventory_path = SCRIPTS.parents[2] / "contracts" / "workflow-inventory.json"
        if not inventory_path.exists():
            self.skipTest("Canonical source inventory is not shipped in installed packages")
        inventory = json.loads(inventory_path.read_text(encoding="utf-8"))
        declared = {skill["name"] for skill in inventory["skills"] if skill["state"] == "existing"}
        self.assertEqual(set(REQUIRED_SKILLS), declared)

    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="workflow doctor ")
        self.root = Path(self.temporary.name)
        self.plugin_root = self.root / "plugin with spaces"
        self.home = self.root / "home"
        self.home.mkdir()
        self.git = shutil.which("git")
        if self.git is None:
            self.skipTest("Git is required")
        self.environment = os.environ.copy()
        self.environment["GIT_CONFIG_GLOBAL"] = str(self.root / "global.gitconfig")
        self._build_package()

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def _build_package(self) -> None:
        shared_files = {
            "resources/policy/profiles/portable-core.md": "portable\n",
            "resources/policy/profiles/quality-code.md": "quality\n",
            "resources/scripts/workflow_doctor.py": "doctor script\n",
        }
        for name in REQUIRED_SKILLS:
            shared_files[f"skills/{name}/SKILL.md"] = f"{name}\n"
        entries = []
        for relative_path, content in shared_files.items():
            target = self.plugin_root / relative_path
            write(target, content)
            entries.append(
                {
                    "path": relative_path,
                    "type": "file",
                    "size": target.stat().st_size,
                    "sha256": sha256(target),
                }
            )
        write(
            self.plugin_root / ".workflow-build/shared-files.json",
            json.dumps({"schemaVersion": 1, "files": entries}),
        )
        write(
            self.plugin_root / ".workflow-build/provenance.json",
            '{"schemaVersion":1}\n',
        )
        write(self.plugin_root / ".codex-plugin/plugin.json", '{"name":"agentic-development-workflow"}\n')
        write(
            self.plugin_root / "hooks/hooks.json",
            json.dumps(
                {
                    "hooks": {
                        "SessionStart": [
                            {"hooks": [{"type": "command", "command": "python3 session_start.py"}]}
                        ]
                    }
                }
            ),
        )

    def _lookup(self, name: str) -> str | None:
        if name == "git":
            return self.git
        if name in {"python3", "node", "gh", "codex"}:
            return f"/fixture/{name}"
        return None

    def _configure(self) -> None:
        configure(
            plugin_root=self.plugin_root,
            profile="quality-code",
            branch_prefix="dev-",
            scope="global",
            repository=None,
            git_executable=self.git,
            environment=self.environment,
        )

    def _run(
        self,
        *,
        activation_observed: bool = True,
        node_version: tuple[int, int, str] = (22, 13, "22.13.0"),
    ) -> dict[str, object]:
        return run_doctor(
            plugin_root=self.plugin_root,
            home=self.home,
            repository=None,
            activation_observed=activation_observed,
            environment=self.environment,
            executable_lookup=self._lookup,
            gh_auth_check=lambda executable, environment: True,
            node_version_check=lambda executable, environment: node_version,
        )

    @staticmethod
    def _failed_ids(result: dict[str, object]) -> set[str]:
        return {
            item["id"]
            for item in result["checks"]
            if item["status"] == "fail"
        }

    def test_ready_package_passes_and_optional_integrations_do_not_block(self) -> None:
        self._configure()
        result = self._run()
        self.assertTrue(result["ready"])
        optional = next(item for item in result["checks"] if item["id"] == "optional-integrations")
        self.assertEqual(optional["status"], "info")

    def test_old_node_runtime_blocks_readiness(self) -> None:
        self._configure()
        result = self._run(node_version=(22, 12, "22.12.0"))
        self.assertFalse(result["ready"])
        self.assertIn("node-version", self._failed_ids(result))

    def test_storage_is_read_only_and_never_blocks_readiness(self) -> None:
        self._configure()
        write(self.plugin_root / "resources/storage/scratch.js", "// fixture")
        write(self.plugin_root / "resources/storage/installers.js", "// fixture")
        import subprocess
        original = subprocess.run

        def observe(arguments, **kwargs):
            if "inspect" in arguments:
                self.assertEqual(arguments[-2:], ["inspect", "--quick"])
                self.assertNotIn("--apply", arguments)
                return SimpleNamespace(stdout=json.dumps({"error": "unsafe scratch root", "entries": []}))
            return original(arguments, **kwargs)

        with patch("workflow_doctor.subprocess.run", side_effect=observe):
            result = self._run()
        self.assertTrue(result["ready"])
        storage = next(item for item in result["checks"] if item["id"] == "temporary-storage")
        self.assertEqual(storage["status"], "info")
        self.assertIn("unsafe scratch root", storage["message"])
        installers = next(item for item in result["checks"] if item["id"] == "local-installers")
        self.assertEqual(installers["status"], "info")
        self.assertIn("unsafe scratch root", installers["message"])

    def test_missing_configuration_fails_with_actionable_checks(self) -> None:
        result = self._run()
        self.assertFalse(result["ready"])
        self.assertTrue({"profile", "branch-prefix"}.issubset(self._failed_ids(result)))

    def test_unobserved_activation_is_pending_but_disabled_hooks_fail(self) -> None:
        self._configure()
        unobserved = self._run(activation_observed=False)
        self.assertNotIn("activation-observed", self._failed_ids(unobserved))
        self.assertEqual(unobserved["activation"], "pending")
        self.assertTrue(unobserved["ready"])

        codex_home = self.home / ".codex"
        write(codex_home / "config.toml", "[features]\nhooks = false\n")
        disabled = self._run()
        self.assertIn("codex-hook-feature", self._failed_ids(disabled))

        write(codex_home / "config.toml", "allow_managed_hooks_only = true\n")
        managed_only = self._run()
        self.assertIn("codex-hook-feature", self._failed_ids(managed_only))

    def test_missing_or_changed_resource_fails_integrity(self) -> None:
        self._configure()
        (self.plugin_root / "resources/scripts/workflow_doctor.py").unlink()
        result = self._run()
        self.assertIn("package-integrity", self._failed_ids(result))

    def test_duplicate_legacy_skill_fails(self) -> None:
        self._configure()
        duplicate = self.home / ".agents/skills/software-development-workflow"
        duplicate.mkdir(parents=True)
        result = self._run()
        self.assertIn("duplicate-legacy-skills", self._failed_ids(result))


class CodeHealthDoctorTest(unittest.TestCase):
    """Spec AC7 / R10: code-health readiness through the bundled wrapper."""

    def setUp(self) -> None:
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root, True)
        self.plugin_root = self.root / "plugin"
        (self.plugin_root / "resources" / "code-health").mkdir(parents=True)
        (self.plugin_root / "resources" / "code-health" / "cli.js").write_text("// wrapper\n")
        self.repository = self.root / "repo"
        self.repository.mkdir()
        self.calls: list[list[str]] = []

    def _checks(self, entries, *, opted_out=False, node="/fixture/node"):
        def runner(command, environment):
            self.calls.append(command)
            return entries if isinstance(entries, str) else json.dumps(entries)
        return code_health_doctor.code_health_checks(
            plugin_root=self.plugin_root, repository=self.repository, node_executable=node,
            environment={}, opted_out=opted_out, runner=runner,
        )

    def test_entries_from_the_wrapper_become_doctor_checks(self) -> None:
        checks = self._checks([
            {"id": "code-health-habit-sensors", "status": "fail", "message": "habit-sensors is not installed", "remedy": "pip install habit-hooks"},
            {"id": "code-health-thresholds", "status": "info", "message": "Effective thresholds: ESLint functionLines=40"},
        ])
        self.assertEqual([item["id"] for item in checks], ["code-health-habit-sensors", "code-health-thresholds"])
        self.assertEqual(checks[0]["remedy"], "pip install habit-hooks")
        self.assertEqual(checks[1]["status"], "info")
        self.assertEqual(self.calls[0][2:], ["doctor", "--cwd", str(self.repository), "--json"])
        self.assertTrue(self.calls[0][1].endswith("resources/code-health/cli.js"))

    def test_an_opted_out_run_is_not_checked(self) -> None:
        checks = self._checks([{"id": "x", "status": "fail", "message": "never"}], opted_out=True)
        self.assertEqual([item["status"] for item in checks], ["info"])
        self.assertEqual(self.calls, [])

    def test_missing_node_wrapper_or_bad_output_fails_without_installing(self) -> None:
        self.assertEqual(self._checks([], node=None)[0]["status"], "fail")
        self.assertEqual(self._checks("not json")[0]["status"], "fail")
        self.assertEqual(self._checks({"not": "a list"})[0]["status"], "fail")
        (self.plugin_root / "resources" / "code-health" / "cli.js").unlink()
        self.assertEqual(self._checks([])[0]["status"], "fail")

    def test_run_doctor_includes_code_health_only_with_a_repository(self) -> None:
        captured = []
        def runner(command, environment):
            captured.append(command)
            return json.dumps([{"id": "code-health-config", "status": "fail", "message": "Code health is not set up"}])
        kwargs = dict(plugin_root=self.plugin_root, home=self.root, activation_observed=True, environment={},
                      executable_lookup=lambda name: shutil.which(name) if name == "git" else f"/fixture/{name}", gh_auth_check=lambda executable, environment: True,
                      node_version_check=lambda executable, environment: (22, 13, "22.13.0"), code_health_runner=runner)
        without = workflow_doctor.run_doctor(repository=None, **kwargs)
        self.assertFalse(any(item["id"].startswith("code-health") for item in without["checks"]))
        with_repo = workflow_doctor.run_doctor(repository=self.repository, **kwargs)
        self.assertIn("code-health-config", {item["id"] for item in with_repo["checks"] if item["status"] == "fail"})
        self.assertFalse(with_repo["ready"])
        opted = workflow_doctor.run_doctor(repository=self.repository, code_health_opted_out=True, **kwargs)
        self.assertFalse(any(item["id"] == "code-health-config" for item in opted["checks"]))


if __name__ == "__main__":
    unittest.main()
