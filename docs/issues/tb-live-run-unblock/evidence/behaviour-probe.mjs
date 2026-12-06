// Behavioural probes run against a tree given as argv[2]: the same calls on
// the pre-fix base and on HEAD, printing what each tree does (#241, #248, #249, #247).
import { readFile, mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const tree = process.argv[2], mod = name => import(join(tree, 'plugin-src/shared/resources/protocol/current', name));
const { channelDue } = await mod('warren-park-ledger.js');
console.log('#241 leftover two-step Slack pending is retried:', channelDue({ posts: { k: { slack: { status: 'pending', attempts: 1, twoStep: true } } } }, 'k', 'slack'));
const { warrenQuestionsClient } = await mod('warren-questions.js');
console.log('#248 loopback baseUrl page link:', warrenQuestionsClient({ baseUrl: 'http://127.0.0.1:8090', token: 't' }).pageUrl('qst_1'));
const operator = await readFile(join(tree, 'plugin-src/shared/resources/protocol/current/warren-operator.js'), 'utf8');
const serve = operator.slice(operator.indexOf('export async function serveWarrenOperator'), operator.indexOf('export async function cancelWarrenOperator'));
console.log('#247 serve throws at the bound and always closes (removes) the leases:',
  serve.includes('Bounded host observation expired') && /finally\{\s*try\{if\(connected\)await connected\.close\(\)\}/u.test(serve));
// #249: a dispatch whose burrow.toml omits the lease directory.
const { dispatchWarrenWorkflow } = await mod('warren-controller.js');
const root = await mkdtemp(join(tmpdir(), 'probe-')), clone = join(root, 'clone'), lease = join(root, 'lease'), pkg = join(root, 'pkg');
for (const dir of [clone, lease, pkg]) await mkdir(dir);
await writeFile(join(clone, 'burrow.toml'), `[sandbox]\nread_only_paths = ${JSON.stringify([pkg, process.execPath])}\n`);
let posted = false, reserved = false;
const ledger = { status: () => ({ admission: { preparation: { repository: 'o/r', source: { head: 'a'.repeat(40), base: 'b'.repeat(40), target: 'main', branch: 'f' }, authority: {} }, warren: { projectId: 'p' } },
  lifecycle: { verification: { admissionId: 'x', native: { receipts: ['claude-code', 'codex'].map(id => ({ provider: id, result: { receipt: { provider: { id, model: 'm', reasoningEffort: 'high' } } } })) } }, workloads: [] } }),
  reserve: () => { reserved = true; throw new Error('probe stops at reserve'); } };
ledger.status().admission.admissionId = 'x';
const status = ledger.status; ledger.status = () => { const s = status(); s.admission.admissionId = 'x'; return s; };
const client = { instance: async () => ({ runtime: 'local', capabilities: { governedDelivery: true } }), project: async () => ({ id: 'p', gitUrl: 'https://github.com/o/r', defaultBranch: 'main', localPath: clone }),
  runs: async () => [], dispatch: async () => { posted = true; throw new Error('probe'); } };
const tracker = { observeProtection: async () => ({ name: 'main', protected: true, sha: 'b'.repeat(40) }), observeBranch: async () => 'a'.repeat(40) };
let refusal = null;
try { await dispatchWarrenWorkflow({ ledger, workflowId: 'wf-' + '0'.repeat(32), requestId: 'probe', client, tracker, bootstrapConfig: { packageRoot: pkg, nodePath: process.execPath, leaseDirectory: lease } }); }
catch (error) { refusal = String(error.message).split('.')[0].replace(root, '<tmp>'); }
console.log('#249 dispatch with an unmounted lease directory reaches reserve:', reserved, '| refused with:', refusal);
