// Explicit host re-pin of a parked or ended Warren workflow to another
// GateReeve package (#254). The admission stays immutable: its admissionId,
// mandate, authority and checkpoint bind the run store and leases. The
// ledger records the new package beside it, replaces the current package
// verification and keeps the full history. Nothing here runs implicitly.
import { identity, requireThat, authority } from './contracts.js';

const HASH = /^sha256:[0-9a-f]{64}$/u;
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === [...keys].sort().join(',');
const pin = value => exact(value, ['version', 'digest']) && typeof value.version === 'string' && value.version.length > 0
  && HASH.test(value.digest);
const same = (a, b) => identity(a) === identity(b);
const models = native => (native?.receipts ?? []).map(row => ({ provider: row.provider, model: row.result?.receipt?.provider?.model ?? null }))
  .sort((a, b) => a.provider.localeCompare(b.provider));

// SemVer 2.0.0 precedence (#254 entry 13): a re-pin only moves forward.
// Build metadata parses and is ignored, as SemVer precedence ignores it;
// an unparseable version refuses.
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u;
const numeric = part => /^\d+$/u.test(part);
// Exact for any length: SemVer numerals have no leading zeros, so a longer
// numeral is larger and equal lengths compare as strings.
const compareNumbers = (a, b) => a.length !== b.length ? Math.sign(a.length - b.length) : a < b ? -1 : a > b ? 1 : 0;
// A numeric identifier ranks below an alphanumeric one; same kinds compare
// numerically or in ASCII order.
function compareIdentifier(a, b) {
  if (numeric(a) !== numeric(b)) return numeric(a) ? -1 : 1;
  return numeric(a) ? compareNumbers(a, b) : a < b ? -1 : a > b ? 1 : 0;
}
// A release ranks above its pre-releases; otherwise the first differing
// identifier decides, and a longer list ranks above its prefix.
function comparePrerelease(a, b) {
  if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? 1 : -1;
  const [p, q] = [a.split('.'), b.split('.')];
  const differing = p.findIndex((part, i) => i < q.length && part !== q[i]);
  return differing >= 0 ? compareIdentifier(p[differing], q[differing]) : Math.sign(p.length - q.length);
}
function precedence(a, b) {
  const [x, y] = [SEMVER.exec(a), SEMVER.exec(b)];
  requireThat(x && y, 'Re-pin package versions must be Semantic Versioning 2.0.0 versions');
  const core = [1, 2, 3].map(i => compareNumbers(x[i], y[i])).find(order => order !== 0);
  return core ?? comparePrerelease(x[4], y[4]);
}
export const newerVersion = (candidate, current) => precedence(candidate, current) > 0;

// Release identity in the package itself (#269). `pack:release` stamps the
// tag's version into package.json and adds the release record; source built
// with that command also carries the command. Never remove or rename either
// path: repin orders packages by their presence.
export const RELEASE_RECORD = 'resources/package-release.json';
export const STAMPING_SOURCE = 'scripts/pack-release.js';
const CANONICAL = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-rc\.(0|[1-9]\d*))?$/u;
// The only base version released before stamping existed. It was released
// only as RCs (no v0.1.0 tag), so a pre-stamping 0.1.0 is an RC built from
// older source than every stamped package.
const PRE_STAMPING_RC_BASE = '0.1.0';

// A valid record names exactly the package's own canonical version.
export function readReleaseRecord(text, version) {
  let record = null;
  try { record = JSON.parse(text); } catch { record = null; }
  requireThat(exact(record, ['schemaVersion', 'tag', 'version', 'sourceCommit']) && record.schemaVersion === 1
    && typeof record.version === 'string' && CANONICAL.test(record.version) && record.version === version
    && record.tag === `v${record.version}` && typeof record.sourceCommit === 'string' && /^[0-9a-f]{40}$/u.test(record.sourceCommit),
  'Package release record is not valid for the package version');
  return record;
}

// stamped: packed by pack:release. pre-stamping: built before the stamping
// command existed. unstamped: stamping-era source packed without it.
export function packageClass(inventory) {
  requireThat(Array.isArray(inventory?.fileDigests), 'Re-pin needs the package file inventory');
  const paths = new Set(inventory.fileDigests.map(file => file.path));
  return paths.has(RELEASE_RECORD) ? 'stamped' : paths.has(STAMPING_SOURCE) ? 'unstamped' : 'pre-stamping';
}
const coreOf = version => {
  const match = SEMVER.exec(version);
  requireThat(match, 'Re-pin package versions must be Semantic Versioning 2.0.0 versions');
  return match.slice(1, 4).join('.');
};
// The one exception to strict SemVer: from a pre-stamping 0.1.0 to a version
// whose X.Y.Z is 0.1.0 or higher.
const preStampingMove = (current, candidate) => current === PRE_STAMPING_RC_BASE && !newerVersion(PRE_STAMPING_RC_BASE, coreOf(candidate));
const ROLLBACK = 'Re-pin moves only to a newer package version; a rollback is a cancellation and new dispatch';

// The ordering decision once both inventories are known.
export function requireRepinOrder(previous, previousInventory, candidate, candidateInventory) {
  requireThat(packageClass(candidateInventory) === 'stamped',
    'Re-pin moves only to a package packed with pack:release; it carries resources/package-release.json');
  const from = packageClass(previousInventory);
  requireThat(from !== 'unstamped',
    'The current package is an unstamped build of stamping-era source; its release cannot be ordered, so cancel and dispatch again');
  requireThat(newerVersion(candidate.version, previous.version) || (from === 'pre-stamping' && preStampingMove(previous.version, candidate.version)), ROLLBACK);
}

// The package every runtime comparison uses: the latest recorded re-pin,
// otherwise the admitted one.
export function effectivePackage(admission, lifecycle) {
  return lifecycle?.packagePin ?? admission.package;
}

export function readRepinGrant(grant) {
  requireThat(exact(grant, ['authority', 'checkpointId', 'previous', 'package']) && HASH.test(grant.checkpointId)
    && pin(grant.previous) && pin(grant.package) && grant.previous.digest !== grant.package.digest,
  'Re-pin grant needs exactly a human authority, the retained checkpoint and distinct previous and new package pins');
  // Before any observation: refuse what no package inventory could order.
  requireThat(newerVersion(grant.package.version, grant.previous.version) || preStampingMove(grant.previous.version, grant.package.version), ROLLBACK);
  authority(grant.authority);
  return structuredClone(grant);
}

// `verification` is the host's fresh observation under the new package:
// `package` from observeWarrenPackage and `native` from the reviewer pair
// qualification. Same operation ID and grant replay; another grant refuses.
// The state retains the verification; the operation receipt retains both.
export function repinWarrenPackage(ledger, workflowId, operationId, grant, verification) {
  readRepinGrant(grant);
  const observed = verification?.package;
  requireThat(exact(verification, ['package', 'native']) && observed?.version === grant.package.version
    && observed.digest === grant.package.digest && HASH.test(observed.inventoryDigest)
    && Number.isSafeInteger(observed.files) && observed.files > 0
    && Array.isArray(verification.native?.receipts) && verification.native.packageDigest === grant.package.digest,
  'Re-pin verification does not observe the granted package and native reviewer pair');
  // The operation identity binds the grant only: a retry re-observes the
  // package and re-qualifies the pair (fresh nonces), then replays.
  return ledger.change(workflowId, operationId, { kind: 'repin-package', grant }, (state, admission) => {
    requireThat(!state.cancelled && !state.active && !state.pending && state.workloads.length > 0
      && ['workload-ended', 'parked'].includes(state.phase),
    'Re-pin requires a reconciled ended or parked workflow, not active, pending, cancelled or undispatched work');
    requireThat(state.verification?.admissionId === admission.admissionId && state.verification.package?.inventoryDigest,
      'Re-pin requires the verified host admission and its package inventory');
    requireThat(state.checkpoint?.checkpointId === grant.checkpointId, 'Re-pin grant does not bind the retained checkpoint');
    requireThat(same(effectivePackage(admission, state), grant.previous), 'Re-pin grant does not name the current package pin');
    requireThat(state.verification.package.digest === grant.previous.digest, 'Re-pin retained verification does not observe the current package');
    requireRepinOrder(grant.previous, state.verification.package, grant.package, observed);
    requireThat(same(models(state.verification.native), models(verification.native)),
      'Re-pin native qualification names a different reviewer pair');
    state.packagePins = [...state.packagePins ?? [], { previous: structuredClone(grant.previous), package: structuredClone(grant.package),
      previousInventoryDigest: state.verification.package.inventoryDigest, inventoryDigest: observed.inventoryDigest,
      checkpointId: grant.checkpointId, authority: structuredClone(grant.authority) }];
    state.packagePin = structuredClone(grant.package);
    state.verification = { ...state.verification, package: structuredClone(observed), native: structuredClone(verification.native) };
  });
}
