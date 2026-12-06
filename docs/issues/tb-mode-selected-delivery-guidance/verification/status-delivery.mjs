#!/usr/bin/env node
// R1 receipt: this branch's bundled adapter reports `delivery` on the real run
// for this feature, from its recorded state, through both `status` and `next`.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const adapter = fileURLToPath(new URL('../../../../plugin-src/shared/resources/protocol/plugin-adapter.js', import.meta.url));
const ask = operation => JSON.parse(execFileSync(process.execPath, [adapter], { input: JSON.stringify({ operation, cwd: process.cwd() }), encoding: 'utf8' }));
const status = ask('status'), next = ask('next');
const delivery = next.data?.delivery;
const failures = [];
if (!status.ok || !next.ok) failures.push('the adapter refused status or next');
if (JSON.stringify(status.data?.delivery) !== JSON.stringify(delivery)) failures.push('status and next report different delivery');
if (delivery?.basis?.sliceDelivery !== 'local') failures.push(`recorded sliceDelivery is ${delivery?.basis?.sliceDelivery}`);
if (delivery?.basis?.managed !== false) failures.push('a standalone run is reported as managed');
if (delivery?.scope !== 'FEATURE' || delivery?.mode !== 'hosted') failures.push(`a FEATURE candidate is reported as ${delivery?.scope}/${delivery?.mode}`);
if (delivery?.procedure?.path !== 'resources/commands/delivery-hosted.md' || !delivery?.procedure?.absolutePath) failures.push('the hosted procedure is not named');
if (delivery?.requirements?.path !== 'resources/commands/pr-boundary.md') failures.push('the requirements file is not named');
if (typeof delivery?.next?.step !== 'string') failures.push('no next step');
console.log(JSON.stringify({ mode: delivery?.mode, scope: delivery?.scope, basis: delivery?.basis, procedure: delivery?.procedure?.path, next: delivery?.next?.step,
  command: delivery?.next?.command, missing: delivery?.next?.missing, failures }, null, 2));
process.exit(failures.length ? 1 : 0);
