import './helpers/private-scratch.js';
import { RUN_STORE_DIRECTORY } from '../../plugin-src/shared/resources/protocol/current/run-store.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm, realpath, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executionEnvironment, environmentChanges, assertEnvironmentCurrent } from '../../plugin-src/shared/resources/protocol/current/environment.js';
import { runnerEnvironment } from '../../plugin-src/shared/resources/protocol/current/runner-profile.js';
import { runCheckProcess } from '../../plugin-src/shared/resources/protocol/current/execution.js';

// Removed dependency-cache tests are replaced by the new no-traversal contract.
test('execution context never traverses dependency or declared runtime trees', async t => {
  const home = await realpath(await mkdtemp(join(tmpdir(),'execution-context-')));
  t.after(()=>rm(home,{recursive:true,force:true}));
  // The runner comparison key lives in the run store (issue #173).
  const context={featureHome:home,[RUN_STORE_DIRECTORY]:home,repositories:[{alias:'app',path:home}]}, candidate={repositories:[{alias:'app',head:'a'.repeat(40)}]};
  await mkdir(join(home,'huge-tool-output'));
  await symlink(home,join(home,'huge-tool-output','cycle'));
  const config={externalRuntimeInputs:{app:[join(home,'huge-tool-output')]},environment:{inherit:['DECLARED_SETTING']}};
  const environment={PATH:process.env.PATH,DECLARED_SETTING:'before'};
  const before=await executionEnvironment(context,candidate,config,true,environment);
  await writeFile(join(home,'huge-tool-output','arbitrary-generated-tool-file'),'changed');
  assert.deepEqual(await executionEnvironment(context,candidate,config,true,environment),before);
  assert.equal(before.assurance.includes('not snapshotted'),true);
  const changed=await executionEnvironment(context,candidate,config,true,{...environment,DECLARED_SETTING:'after'});
  assert.deepEqual(environmentChanges(before,changed),[{kind:'effectiveEnvironment'}]);
  assert.throws(()=>assertEnvironmentCurrent(before,changed),/context changed/);
  assert.equal(JSON.stringify(changed).includes('after'),false);
  const source=await executionEnvironment(context,{repositories:[{alias:'app',head:'b'.repeat(40)}]},config,true,environment);
  assert.deepEqual(environmentChanges(before,source),[], 'Source is independently qualified through the candidate contract');
  assert.deepEqual(await executionEnvironment(context,candidate,config,false,environment),{kind:'pinned-review-inputs'});
});

test('controlled profile executes additions and strips incidental host inputs', async () => {
  const configuration = { environment: { inherit: ['PROJECT_SETTING'], required: ['PROJECT_SETTING'], publicValues: { FIXED_SETTING: 'fixed' } } };
  assert.throws(() => runnerEnvironment(configuration, {}), /PROJECT_SETTING/);
  const env = runnerEnvironment(configuration, { PATH: process.env.PATH, PROJECT_SETTING: 'project', INCIDENTAL: 'agent-session' });
  const result = await runCheckProcess({ command: process.execPath, args: ['-e', 'console.log(JSON.stringify([process.env.PROJECT_SETTING,process.env.FIXED_SETTING,process.env.INCIDENTAL]))'] }, configuration, process.cwd(), env);
  assert.equal(result.outcome, 'PASS');
  assert.deepEqual(JSON.parse(result.stdout), ['project', 'fixed', null]);
});

test('ambiguous private literal values are rejected before a profile can be retained', () => {
  assert.throws(() => runnerEnvironment({environment:{values:{PASSWORD:'private'}}}), /inherit.*publicValues/);
  assert.equal(runnerEnvironment({environment:{publicValues:{NODE_ENV:'test'}}}).NODE_ENV, 'test');
});

test('only implicit Codex arg0 helpers disappear from both execution and comparison', async t => {
  const home = await mkdtemp(join(tmpdir(), 'controlled-path-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const context = { [RUN_STORE_DIRECTORY]: home };
  const stable = '/opt/toolchain:/opt/project/tmp/arg0/codex-arg0A::/usr/bin:/bin';
  const first = { PATH: '/home/user/.codex/tmp/arg0-linux/codex-arg0A:' + stable };
  const later = { PATH: stable + ':/home/user/.codex/tmp/arg0/codex-arg0B' };
  const observe = (env, environment = {}) => executionEnvironment(context, {}, { environment }, true, env);
  const before = await observe(first);
  assert.deepEqual(before, await observe(later));
  assert.deepEqual(before, await observe({ PATH: stable }));
  assert.notDeepEqual(before, await observe({ PATH: '/opt/other:' + stable }));
  assert.notDeepEqual(before, await observe({ PATH: stable.replace('/usr/bin:/bin', '/bin:/usr/bin') }));
  const child = await runCheckProcess({ command: process.execPath, args: ['-p', 'process.env.PATH'] },
    {}, home, runnerEnvironment({}, first));
  assert.equal(child.stdout.trim(), stable);
  const explicit = { inherit: ['PATH'] };
  assert.notDeepEqual(await observe(first, explicit), await observe(later, explicit));
  assert.equal(runnerEnvironment({ environment: explicit }, first).PATH, first.PATH);
  const pinned = { publicValues: { PATH: '/tools:/usr/bin' } };
  assert.deepEqual(await observe(first, pinned), await observe(later, pinned));
  assert.equal(runnerEnvironment({ environment: pinned }, first).PATH, pinned.publicValues.PATH);
  assert.throws(() => runnerEnvironment({}, { PATH: '/home/me/.codex/tmp/arg0/codex-arg0X' }), /explicit runner PATH/);
});

test('managed scratch fingerprints actual root, explicit settings and ordered execution, ignoring overwritten temp and set order', async t => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'managed-profile-')));
  t.after(() => rm(home, { recursive: true, force: true }));
  const context = { [RUN_STORE_DIRECTORY]: home };
  const profile = { checks: [{ args: ['a', 'b'] }], environment: { required: ['PATH', 'HOME'], inherit: ['A', 'B'] },
    validation: { ciRequiredChecks: { app: ['one', 'two'] } } };
  const observe = (configuration, TEMP) => executionEnvironment(context, {}, configuration, true, { PATH: '/bin', HOME: home, TEMP });
  const before = await observe(profile, '/first');
  const other = structuredClone(profile);
  other.environment.required.reverse();
  other.environment.inherit.reverse();
  other.validation.ciRequiredChecks.app.reverse();
  assert.deepEqual(await observe(other, '/second'), before);
  other.checks[0].args.reverse();
  assert.notDeepEqual(await observe(other, '/second'), before);
  other.environment.inherit.push('TEMP');
  assert.notDeepEqual(await observe(other, '/first'), await observe(other, '/second'));
  const root = process.env.GATEREEVE_SCRATCH_ROOT;
  try {
    delete process.env.GATEREEVE_SCRATCH_ROOT;
    const defaultRoot = await observe(profile, '/first');
    process.env.GATEREEVE_SCRATCH_ROOT = join(tmpdir(), 'gatereeve');
    assert.notDeepEqual(await observe(profile, '/first'), defaultRoot);
    await symlink(home, join(home, 'alias'));
    process.env.GATEREEVE_SCRATCH_ROOT = join(home, 'alias', 'managed');
    const aliased = await observe(profile, '/first');
    const { DEPENDENCY_SCAN_CONFIGURATION: scan } = await import('../../plugin-src/shared/resources/protocol/current/dependency-scan.js');
    const firstScan = await observe(scan, '/first');
    assert.deepEqual(await observe(scan, '/second'), firstScan);
    const check = { command: process.execPath, args: ['-v'] };
    const refused = await runCheckProcess(check, profile, process.cwd(), runnerEnvironment(profile));
    assert.equal(refused.outcome, 'UNAVAILABLE');
    await assert.rejects(realpath(join(home, 'managed')), { code: 'ENOENT' });
    process.env.GATEREEVE_SCRATCH_ROOT = join(home, 'managed');
    assert.deepEqual(await observe(profile, '/second'), aliased);
    process.env.GATEREEVE_SCRATCH_ROOT = home;
    assert.notDeepEqual(await observe(profile, '/first'), before);
    assert.notDeepEqual(await observe(scan, '/second'), firstScan);
  } finally { process.env.GATEREEVE_SCRATCH_ROOT = root; }
});
