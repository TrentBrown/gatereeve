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

// The package every runtime comparison uses: the latest recorded re-pin,
// otherwise the admitted one.
export function effectivePackage(admission, lifecycle) {
  return lifecycle?.packagePin ?? admission.package;
}

export function readRepinGrant(grant) {
  requireThat(exact(grant, ['authority', 'checkpointId', 'previous', 'package']) && HASH.test(grant.checkpointId)
    && pin(grant.previous) && pin(grant.package) && grant.previous.digest !== grant.package.digest,
  'Re-pin grant needs exactly a human authority, the retained checkpoint and distinct previous and new package pins');
  requireThat(newerVersion(grant.package.version, grant.previous.version), 'Re-pin moves only to a newer package version; a rollback is a cancellation and new dispatch');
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
    requireThat(same(models(state.verification.native), models(verification.native)),
      'Re-pin native qualification names a different reviewer pair');
    state.packagePins = [...state.packagePins ?? [], { previous: structuredClone(grant.previous), package: structuredClone(grant.package),
      previousInventoryDigest: state.verification.package.inventoryDigest, inventoryDigest: observed.inventoryDigest,
      checkpointId: grant.checkpointId, authority: structuredClone(grant.authority) }];
    state.packagePin = structuredClone(grant.package);
    state.verification = { ...state.verification, package: structuredClone(observed), native: structuredClone(verification.native) };
  });
}
