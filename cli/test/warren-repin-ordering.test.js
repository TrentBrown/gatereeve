import './helpers/private-scratch.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRepinGrant, repinWarrenPackage } from '../../plugin-src/shared/resources/protocol/current/warren-repin.js';
import { hash, human, workflow, grantFor, verificationFor, inventories } from './helpers/repin-fixture.js';

// #269: repin orders packages by SemVer when both are stamped by pack:release,
// and moves a pre-stamping 0.1.0 pin (rc.42's) to a stamped release on the
// evidence of the verified inventories. Everything else still refuses.

const pin = (version, build = version) => ({ version, digest: hash('package ' + build) });
const { stamped, preStamping, unstamped } = inventories;

async function move(t, { from, fromFiles = stamped, to, toFiles = stamped, verified }) {
  const f = await workflow(t, { pinned: from, files: fromFiles(verified ?? from), verified });
  return { f, grant: grantFor(f, { previous: from, package: to }), verification: verificationFor(to, 'fixture', toFiles(to)) };
}

async function accepts(t, options) {
  const { f, grant, verification } = await move(t, options);
  const result = repinWarrenPackage(f.ledger, f.id, 'repin', grant, verification);
  assert.equal(result.replayed, false);
  const { lifecycle } = f.ledger.status(f.id);
  assert.deepEqual(lifecycle.packagePin, options.to);
  assert.deepEqual(lifecycle.packagePins.at(-1).previous, options.from);
  assert.deepEqual(lifecycle.verification.package, verification.package);
}

async function refuses(t, options, pattern) {
  const { f, grant, verification } = await move(t, options), before = f.ledger.status(f.id);
  assert.throws(() => repinWarrenPackage(f.ledger, f.id, 'repin', grant, verification), pattern);
  assert.deepEqual(f.ledger.status(f.id), before);
}

test('R3 stamped 0.1.0-rc.45 moves to stamped 0.1.0-rc.46: same base version, different RC', async t => {
  await accepts(t, { from: pin('0.1.0-rc.45'), to: pin('0.1.0-rc.46') });
});

test('R3 pre-stamping 0.1.0 pin (the rc.42 case) moves to stamped 0.1.0-rc.46', async t => {
  await accepts(t, { from: pin('0.1.0', 'rc.42'), fromFiles: preStamping, to: pin('0.1.0-rc.46') });
});

test('R3 stamped 0.1.0-rc.46 moves to stamped stable 0.1.0', async t => {
  await accepts(t, { from: pin('0.1.0-rc.46'), to: pin('0.1.0') });
});

test('R3 an older RC and the same RC with another digest refuse with the ledger unchanged', async t => {
  await refuses(t, { from: pin('0.1.0-rc.46'), to: pin('0.1.0-rc.45') }, /newer package version/);
  await refuses(t, { from: pin('0.1.0-rc.46'), to: pin('0.1.0-rc.46', 'rebuilt rc.46') }, /newer package version/);
});

test('R3 an unstamped new package refuses even when SemVer says newer', async t => {
  await refuses(t, { from: pin('0.1.0-rc.46'), to: pin('0.2.0'), toFiles: unstamped }, /packed with pack:release/);
  await refuses(t, { from: pin('0.1.0', 'rc.42'), fromFiles: preStamping, to: pin('0.1.0-rc.46'), toFiles: preStamping }, /packed with pack:release/);
});

test('R3 an unstamped stamping-era previous package refuses even when SemVer says newer', async t => {
  await refuses(t, { from: pin('0.1.0', 'unstamped rc.47'), fromFiles: unstamped, to: pin('0.2.0-rc.1') }, /unstamped build of stamping-era source/);
});

test('R3 the pre-stamping exception covers only 0.1.0, towards 0.1.0 or higher', async t => {
  await refuses(t, { from: pin('0.2.0'), fromFiles: preStamping, to: pin('0.2.0-rc.1') }, /newer package version/);
  await refuses(t, { from: pin('0.1.0', 'rc.42'), fromFiles: preStamping, to: pin('0.0.9-rc.1') }, /newer package version/);
  // A newer base version needs no exception.
  await accepts(t, { from: pin('0.2.0'), fromFiles: preStamping, to: pin('0.3.0-rc.1') });
});

test('R3 a retained verification of another package refuses', async t => {
  await refuses(t, { from: pin('0.1.0-rc.45'), verified: pin('0.1.0-rc.44'), to: pin('0.1.0-rc.46') }, /retained verification does not observe the current package/);
});

test('R3 readRepinGrant refuses an obvious rollback before any observation', () => {
  const grant = (previous, next) => ({ authority: human, checkpointId: hash('checkpoint'), previous: pin(previous), package: pin(next) });
  assert.throws(() => readRepinGrant(grant('0.1.0-rc.46', '0.1.0-rc.45')), /newer package version/);
  assert.throws(() => readRepinGrant(grant('0.1.0', '0.0.9-rc.1')), /newer package version/);
  assert.throws(() => readRepinGrant(grant('0.2.0', '0.2.0-rc.1')), /newer package version/);
  assert.deepEqual(readRepinGrant(grant('0.1.0', '0.1.0-rc.46')).package, pin('0.1.0-rc.46'));
  assert.deepEqual(readRepinGrant(grant('0.1.0-rc.45', '0.1.0-rc.46')).package, pin('0.1.0-rc.46'));
});
