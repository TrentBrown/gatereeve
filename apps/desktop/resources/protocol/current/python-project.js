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
# Variable names and installer arguments have different grammars. Do not
# interpret dictionary keys inside an environment as tox options.
def source_variable(value):
    if isinstance(value, list):
        return any(source_variable(item) for item in value)
    if isinstance(value, dict):
        return any(key.upper() in source_vars or source_variable(item) for key, item in value.items())
    return isinstance(value, str) and source_name.search(value)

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

# A destination, interpreter or certificate path does not name a package.
# Preserve array elements exactly. Only the string form needs tokenization.
path_options = {"--cache-dir", "--log", "--log-file", "--local-log", "--report",
    "--cert", "--client-cert", "--python", "--target", "--prefix", "--root",
    "--src", "--source", "--source-dir", "--source-directory", "--wheel-dir",
    "--dest", "--destination-dir", "--destination-directory", "-d", "-t", "-w"}
index_flag = re.compile(r"^(?:--(?:index(?:-url)?|pypi-url|default-index|extra-index-url|find-links|no-index|requirement|(?:build-)?constraint|editable|group)\b|-[ifrec])")
location = re.compile(r"://|file:|[/\\]|\.(?:whl|zip|tar\.gz)\b", re.I)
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
        key, equals, path = arg.partition("=")
        if key in path_options:
            if not equals:
                path = next(args, "")
            if not path or path.startswith("-"):
                return True
        elif arg[:2] in {"-d", "-t", "-w"}:
            continue
        elif source_name.search(arg) or index_flag.search(arg) or location.search(arg):
            return True
    return False

def configured_source(value):
    if isinstance(value, list):
        return any(configured_source(item) for item in value)
    if not isinstance(value, dict):
        return False
    for key, item in value.items():
        option = key.lower().replace("-", "_")
        # Environment names and script names are user-defined, not options.
        if option in {"scripts", "tasks", "commands"}:
            continue
        if option == "envs" and isinstance(item, dict):
            if any(configured_source(settings) for settings in item.values()):
                return True
        elif option in {"env_vars", "set_env", "setenv", "environment", "pytest_env", "env"}:
            if source_variable(item):
                return True
        elif option in {"install_command", "pip_args"}:
            if installer_source(item):
                return True
        elif configured_source(item):
            return True
    return False
# Matrix and environment names are arbitrary. Inspect each option table
# only after descending through those names, even if one is "scripts".
def hatch_dependencies(table):
    if not isinstance(table, dict):
        return True
    if active(table, {"dependencies", "extra-dependencies", "features", "dependency-groups"}):
        return True
    if configured_source({key: item for key, item in table.items() if key != "overrides"}):
        sys.exit(2)
    overrides = table.get("overrides", {})
    if not isinstance(overrides, dict):
        return True
    return any(not isinstance(matrix, dict) or any(hatch_dependencies(options) for options in matrix.values())
               for matrix in overrides.values())
hatch = tools.get("hatch", {})
if configured_source({key: item for key, item in tools.items() if key not in {"tox", "hatch"}}):
    sys.exit(2)
if configured_source({key: item for key, item in hatch.items() if key != "envs"}):
    sys.exit(2)
envs = hatch.get("envs", {})
if not isinstance(envs, dict) or any(hatch_dependencies(env) for env in envs.values()):
    sys.exit(6)
pins = project.get("dependencies")
if not isinstance(pins, list) or not all(isinstance(pin, str) for pin in pins):
    sys.exit(2)
print(json.dumps(pins))
`;
