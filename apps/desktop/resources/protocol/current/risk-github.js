import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { withScratch } from '../../storage/scratch.js';
import { digest, identity, requireThat } from './contracts.js';
import { detail } from './risk-render.js';

const managed = /^(?:risk:(?:low|moderate|high|critical|unknown)|review:(?:expedited|standard|detailed|specialist))$/u;
const unsafe = ['risk:low','review:expedited'];
const labelNames = pr => (pr.labels ?? []).map(label => label.name.toLowerCase()).filter(x => managed.test(x));
// Host transport can recognize these exact ephemeral commands. This capability
// is process-local and cannot be serialized by a managed workload.
const effects = new WeakMap();
export function scopedReviewEffect(args,repository,number) {
  return effects.get(args) === repository.toLowerCase()+'#'+number;
}
async function github(target,args) {
  effects.set(args,target.ownerRepo.toLowerCase()+'#'+target.number);
  try { return await target.run(target.repository.path,args); }
  finally { effects.delete(args); }
}
const api = (t,endpoint,...args) => github(t,['api','repos/'+t.ownerRepo+'/'+endpoint,...args]);
const issue = t => 'issues/'+t.number;
const exact = (t,pr) => requireThat(pr.headRefOid === t.pin.head && pr.state === 'OPEN' && !pr.isCrossRepository,
  'PR changed while publishing review evidence');
export function assertSafeLabels(pr,desired) {
  requireThat(!labelNames(pr).some(name => unsafe.includes(name) && !desired.includes(name)),
    'Remove misleading risk:low or review:expedited labels before handoff',{publicationMismatch:true});
}
async function ensureLabel(target,name,warnings) {
  const apply = () => api(target,issue(target)+'/labels','--method','POST','-F','labels[]='+name);
  try { await apply(); }
  catch { /* GitHub can reject a missing label or lose the response. Verify before creating. */ }
  const observed = await target.read();
  exact(target,observed);
  if (labelNames(observed).includes(name)) return;
  try {
    await api(target,'labels','--method','POST','-f','name='+name,'-f','color='+(name.startsWith('risk:')?'d4c5f9':'bfdadc'));
    await apply();
  } catch { warnings.push('Label creation or application unavailable for '+name); }
}

export async function classify(target,pr,desired) {
  const warnings = [];
  const before = labelNames(pr);
  const missing = desired.filter(name => !before.includes(name));
  for (const name of before.filter(x => !desired.includes(x))) {
    try { await api(target,issue(target)+'/labels/'+encodeURIComponent(name),'--method','DELETE'); }
    catch { warnings.push('Could not confirm removal of '+name); }
  }
  for (const name of missing) {
    if (!Array.isArray(pr.labels)) break;
    await ensureLabel(target,name,warnings);
  }
  const live = await target.read();
  if (desired.length) exact(target,live);
  assertSafeLabels(live,desired);
  const labels = labelNames(live);
  for (const name of desired) if (!labels.includes(name)) warnings.push('Missing GitHub label '+name);
  return { warnings, labels };
}

async function comments(target) {
  const pages = JSON.parse(await api(target,issue(target)+'/comments?per_page=100','--paginate','--slurp'));
  return pages.flat();
}
function commentReceipt(target,row,body) {
  requireThat(Number.isSafeInteger(row.id) && row.body === body,'Cannot verify managed detail comment');
  return { id:row.id, digest:digest(body), url:'https://github.com/'+target.ownerRepo+'/pull/'+target.number+'#issuecomment-'+row.id };
}
export async function checkComments(target,receipts) {
  if (!receipts.length) return;
  const rows = await comments(target);
  for (const ref of receipts) {
    const row = rows.find(item => item.id === ref.id);
    requireThat(row && digest(row.body) === ref.digest,'Managed review comment changed or missing. Republish the current review.',{publicationMismatch:true});
  }
}
async function ensureComment(target,body) {
  const find = async () => (await comments(target)).find(item => item.body === body);
  let row = await find();
  if (!row) {
    exact(target,await target.read());
    try { await api(target,issue(target)+'/comments','--method','POST','-f','body='+body); }
    catch { /* An interrupted write may have succeeded. Only readback counts. */ }
    row = await find();
  }
  requireThat(row,'Unable to verify managed review comment. Retry publication.');
  return commentReceipt(target,row,body);
}
// Split on paragraph/line boundaries. Refuse an unbreakable disclosure
// instead of silently eliding it. Each fragment is independently readable.
function overflowParts(section) {
  const match = section.match(/^<details><summary>(.*?)<\/summary>\n\n([\s\S]*)\n\n<\/details>$/u);
  requireThat(match,'Unknown disclosure format');
  const parts = [];
  let current = '';
  for (const line of match[2].split('\n')) {
    requireThat(line.length < 58000,'One review detail exceeds the managed comment budget');
    if (current.length + line.length >= 60000) { parts.push(current); current = ''; }
    current += line+'\n';
  }
  if (current) parts.push(current);
  return parts.map((body,i) => {
    const part = detail(match[1]+' · '+(i+1)+'/'+parts.length,body.trimEnd());
    return '<!-- gatereeve:review-detail:'+digest(part).slice(7)+' -->\n'+part;
  });
}

export async function budgetSections(target,rendered,limit) {
  const parts = [rendered.summary], receipts = [], pending = [];
  const budgets = [12000,18000,22000,6000];
  for (const [index,section] of rendered.sections.entries()) {
    const next = parts.join('\n\n').length + section.length + 2;
    if (section.length <= budgets[index] && next <= limit - 512) parts.push(section);
    else pending.push(...overflowParts(section));
  }
  const size = () => parts.join('\n\n').length + pending.length*(128+target.ownerRepo.length);
  while (parts.length > 1 && size() > limit) pending.unshift(...overflowParts(parts.pop()));
  const reserve = pending.length*(128+target.ownerRepo.length);
  requireThat(parts.join('\n\n').length + reserve <= limit,'Essential review evidence exceeds the PR description budget. Shorten the author description.');
  for (const body of pending) {
    const scope = 'Review evidence for '+target.pin.head+'. Use the current PR description to select active evidence.';
    const receipt = await ensureComment(target,scope+'\n\n'+body);
    receipts.push(receipt);
    parts.push('[Review evidence '+receipts.length+']('+receipt.url+')');
  }
  const content = parts.join('\n\n');
  requireThat(content.length <= limit,'Review links exceed available PR description space');
  return { content, comments:receipts };
}

const acceptedUrl = /^https:\/\/github\.com\/user-attachments\/(?:assets|files)\/[a-zA-Z0-9._/-]+$/u;
const marker = (id,nonce) => '<!-- gatereeve:visual:'+id+':'+nonce+' -->';
function rewritten(body,tag) {
  const sections = body.split(tag);
  if (sections.length !== 2) return null;
  const url = sections[1].trimStart().split(/\s/u)[0].replace(/^!\[capture\]\(/u,'').replace(/\)$/u,'');
  return acceptedUrl.test(url) ? url : null;
}
async function upload(target,pr,media,tag) {
  return withScratch({purpose:'review-visual'},async scratch=>{
    const name = media.digest.slice(7)+'.'+media.type;
    const asset = join(scratch.path,name), body = join(scratch.path,'review.md');
    const bytes = await target.store.get(media.media);
    requireThat(media.approved && digest(bytes) === media.digest,'Unverified visual derivative');
    const reference = media.type === 'mp4' ? './'+name : '![capture](./'+name+')';
    const draft = target.withSummary(pr.body,target.wrap('Review evidence update in progress for '+target.pin.head+'\n\n'+tag+'\n'+reference,pr.headRefName));
    requireThat(draft.length <= 65536,'Insufficient attachment space');
    await writeFile(asset,bytes,{flag:'wx',mode:0o600});
    await writeFile(body,draft,{flag:'wx',mode:0o600});
    await github(target,['pr','edit',String(target.number),'--repo',target.ownerRepo,'--body-file',body,'--attach',asset]);
  });
}
async function supportsAttachments(target) {
  try { return /\s--attach\b/u.test(await github(target,['pr','edit','--help'])); }
  catch { return false; }
}
export async function visualAssets(target,visuals) {
  const journal = target.assetStore ?? target.store;
  // Reuse one upload per digest, regardless of how often a frame appears.
  const unique = new Map(visuals.filter(media => media.approved).map(media => [media.digest,media]));
  const entries = new Map(), warnings = [];
  let supported;
  for (const media of unique.values()) {
    const key = 'asset_'+identity([target.ownerRepo,target.number,media.digest]).slice(7);
    const saved = await journal.handoff(key);
    const cached = saved ? await journal.json(saved.handoff) : null;
    if (cached?.digest === media.digest && acceptedUrl.test(cached.url)) {
      entries.set(media.digest,cached);
      continue;
    }
    const pr = await target.read();
    exact(target,pr);
    const tag = cached?.tag ?? marker(media.digest,crypto.randomUUID());
    if (!rewritten(pr.body,tag)) {
      supported ??= await supportsAttachments(target);
      if (!supported) {
        warnings.push('Upgrade GitHub CLI to a release with gh pr edit --attach. Some visual proof could not be published.');
        continue;
      }
      requireThat(pr.headRefName,'Cannot attach evidence without the PR branch');
      await journal.saveHandoff(key,{handoff:await journal.putJson({tag,digest:media.digest})});
      try { await upload(target,pr,media,tag); }
      catch { /* Reconcile the returned body before deciding whether the write succeeded. */ }
    }
    const live = await target.read();
    exact(target,live);
    const url = rewritten(live.body,tag);
    if (!url) { warnings.push('Native attachment not confirmed. Check GitHub upload permissions and retained evidence.'); continue; }
    const asset = { url,digest:media.digest };
    await journal.saveHandoff(key,{handoff:await journal.putJson(asset)});
    entries.set(media.digest,asset);
  }
  return { attachments:[...entries.values()],warnings:[...new Set(warnings)] };
}
