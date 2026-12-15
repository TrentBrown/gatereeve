// Only the isolated parser sees repository bytes. Never hand pyproject.toml, a
// user-supplied requirements line or an index option to the audit process.
export const PARSE = String.raw`
import configparser, json, re, shlex, sys
try:
    import tomllib
except ImportError:
    sys.exit(3)
try:
    doc = tomllib.load(sys.stdin.buffer)
except (ValueError, RecursionError):
    sys.exit(2)
project = doc.get("project")
tools = doc.get("tool", {})
if not isinstance(project, dict) or not isinstance(tools, dict):
    sys.exit(2)
# Inspect package-management settings, never arbitrary file globs or
# wheel layout keys. A private index cannot be audited against public PyPI.
resolver_keys = {
    "uv": {"index", "index-url", "extra-index-url", "find-links", "no-index",
           "sources", "workspace", "constraint-dependencies", "override-dependencies",
           "dev-dependencies", "dependency-metadata"},
    "uv.pip": {"index", "index-url", "extra-index-url", "find-links", "no-index"},
    "pixi": {"project", "workspace", "pypi-options", "dependencies", "pypi-dependencies", "feature", "target"},
    "poetry": {"source", "dependencies", "dev-dependencies", "group", "extras"},
    "pdm": {"source", "dev-dependencies", "resolution"},
    "rye": {"sources", "dev-dependencies", "workspace"},
    "setuptools": {"dynamic", "install-requires", "extras-require", "dependency-links"},
    "hatch.metadata": {"hooks"},
    "pip": {"index-url", "extra-index-url", "find-links", "no-index"},
    **{name: {"index-url", "extra-index-url", "find-links", "no-index", "constraint", "constraints"}
       for name in ("pip-tools", "pip-tools.compile", "pip-tools.sync")},
}
def active(table, keys):
    for name, value in table.items():
        key = name.replace("_", "-")
        if key not in keys:
            continue
        if (key == "no-index" and value is False) or value == [] or value == {}:
            continue
        return True
    return False
def alternative(name, keys):
    settings = tools
    for key in name.split("."):
        if not isinstance(settings, dict):
            return True
        settings = settings.get(key, {})
    return not isinstance(settings, dict) or active(settings, keys)
if ("dynamic" in project or "optional-dependencies" in project or
    "dependency-groups" in doc or
    any(alternative(name, keys) for name, keys in resolver_keys.items())):
    sys.exit(2)
# Read only structured environment options, never run commands or
# evaluate substitutions. Hatch overrides can use strings or arrays.
source_vars = {prefix + key for prefix in ("PIP_", "UV_") for key in (
    "INDEX", "DEFAULT_INDEX", "INDEX_URL", "EXTRA_INDEX_URL", "NO_INDEX", "FIND_LINKS",
    "CONSTRAINT", "BUILD_CONSTRAINT", "OVERRIDE", "REQUIREMENT", "CONFIG_FILE")}
source_name = re.compile(r"\b(?:" + "|".join(source_vars) + r")\b", re.I)
disabled = re.compile(r"\b(?:PIP|UV)_NO_INDEX\s*=\s*(?:0|false|off|no)(?=\s|$)", re.I)
def inactive(key, value):
    return key.upper() in {"PIP_NO_INDEX", "UV_NO_INDEX"} and str(value).casefold() in {"0", "false", "off", "no"}

def source_variable(value):
    if isinstance(value, list):
        return any(source_variable(item) for item in value)
    if isinstance(value, dict):
        for key, item in value.items():
            if key == "key" and isinstance(item, str) and inactive(item, value.get("value")):
                continue
            if (key.upper() in source_vars and not inactive(key, item)) or source_variable(item):
                return True
        return False
    return isinstance(value, str) and source_name.search(disabled.sub("", value))

def tox_options(table):
    if not isinstance(table, dict):
        sys.exit(2)
    for key, item in table.items():
        option = key.lower().replace("-", "_")
        if item and option in {"deps", "constraints"}:
            sys.exit(4)
        if item and option in {"indexserver", "index_server", "install_command"}:
            sys.exit(5)
        if option in {"setenv", "set_env", "env_vars", "environment"} and source_variable(item):
            sys.exit(5)

def check_tox(settings):
    tox_options(settings)
    for key, item in settings.items():
        option = key.lower().replace("-", "_")
        if option == "legacy_tox_ini":
            if not isinstance(item, str):
                sys.exit(2)
            ini = configparser.ConfigParser(interpolation=None)
            try:
                ini.read_string("[DEFAULT]\n" + item)
            except configparser.Error:
                sys.exit(2)
            for section in ini:
                tox_options(dict(ini[section]))
        elif option == "env":
            if not isinstance(item, dict):
                sys.exit(2)
            for options in item.values():
                tox_options(options)
        elif option in {"env_run_base", "env_pkg_base", "testenv"}:
            tox_options(item)
check_tox(tools.get("tox", {}))

# Accept known non-source pip options only. A proxy or build argument can
# contain a URL or path. Positional requirements and unknown flags fail closed.
# Preserve array elements exactly. Only the string form needs tokenization.
value_options = {"--cache-dir", "--log", "--log-file", "--local-log", "--report",
    "--cert", "--client-cert", "--python", "--target", "--prefix", "--root",
    "--src", "--source", "--source-dir", "--source-directory", "--wheel-dir",
    "--dest", "--destination-dir", "--destination-directory", "-d", "-t", "-w",
    "--proxy", "--config-settings", "-C", "--global-option", "--build-option",
    "--platform", "--python-version", "--implementation", "--abi", "--upgrade-strategy",
    "--no-binary", "--only-binary", "--progress-bar", "--root-user-action",
    "--keyring-provider", "--retries", "--timeout", "--default-timeout", "--exists-action",
    "--trusted-host", "--use-feature", "--use-deprecated", "--resume-retries"}
switches = {"--break-system-packages", "--check-build-dependencies", "--compile", "--debug",
    "--disable-pip-version-check", "--dry-run", "--force-reinstall", "--help", "--ignore-installed",
    "--ignore-requires-python", "--isolated", "--no-build-isolation", "--no-cache-dir", "--no-clean",
    "--no-color", "--no-compile", "--no-dependencies", "--no-deps", "--no-input", "--no-user",
    "--no-python-version-warning", "--no-use-pep517", "--no-verify", "--no-warn-conflicts",
    "--no-warn-script-location", "--pre", "--prefer-binary", "--quiet", "--require-hashes",
    "--require-venv", "--require-virtualenv", "--upgrade", "--use-pep517", "--user", "--verbose", "--version"}
def installer_source(value):
    if isinstance(value, str):
        try:
            value = shlex.split(value)
        except ValueError:
            return True
    if not isinstance(value, list) or not all(isinstance(arg, str) for arg in value):
        return True
    args = iter(value)
    for arg in args:
        key, equals, parameter = arg.partition("=")
        if key in value_options:
            if not equals:
                parameter = next(args, "")
                if parameter.startswith("-") and parameter != "-":
                    return True
            if not parameter:
                return True
        elif arg[:2] in {"-C", "-d", "-t", "-w"}:
            continue
        elif arg not in switches and not re.fullmatch(r"-[IUVhqv]+", arg):
            return True
    return False

for name in ("pip", "pip-tools", "pip-tools.compile", "pip-tools.sync", "uv.pip"):
    settings = tools
    for part in name.split("."):
        settings = settings.get(part, {})
    for key, value in settings.items():
        if key.replace("_", "-") in {"pip-args", "install-command"} and installer_source(value):
            sys.exit(2)

def configured_source(table):
    if not isinstance(table, dict):
        return True
    options = {"env_vars", "set_env_vars", "set_env", "setenv", "environment", "env"}
    return any(key.replace("-", "_") in options and source_variable(item) for key, item in table.items())

# Matrix and environment names are arbitrary. Inspect each option table
# only after descending through those names, even if one is "scripts".
def hatch_dependencies(table):
    if not isinstance(table, dict):
        return True
    fields = {"dependencies", "extra-dependencies", "features", "dependency-groups"}
    if active(table, fields | {"set-" + key for key in fields}):
        return True
    if configured_source(table):
        sys.exit(2)
    overrides = table.get("overrides", {})
    if not isinstance(overrides, dict):
        return True
    return any(not isinstance(matrix, dict) or any(hatch_dependencies(options) for options in matrix.values())
               for matrix in overrides.values())
hatch = tools.get("hatch", {})
if configured_source(hatch) or any(source_variable(tools.get(key)) for key in ("pytest_env", "pytest-env")):
    sys.exit(2)
pytest = tools.get("pytest", {})
if not isinstance(pytest, dict) or configured_source(pytest) or configured_source(pytest.get("ini_options", {})):
    sys.exit(2)
envs = hatch.get("envs", {})
if not isinstance(envs, dict) or any(hatch_dependencies(env) for env in envs.values()):
    sys.exit(6)
pins = project.get("dependencies")
if not isinstance(pins, list) or not all(isinstance(pin, str) for pin in pins):
    sys.exit(2)
print(json.dumps(pins))
`;
