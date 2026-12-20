import { identity, requireThat } from './contracts.js';

const index = run => 'calibration_'+identity(run).slice(7);
const tally = values => {
  const counts = new Map();
  for (const value of values) counts.set(value,(counts.get(value) ?? 0)+1);
  return Object.fromEntries(counts);
};

export function measure(assessment, reviews, activeMs = null) {
  const start = Date.parse(assessment.published);
  const first = reviews.filter(row => row.commit_id === assessment.head && ['APPROVED','CHANGES_REQUESTED'].includes(row.state)
    && Date.parse(row.submitted_at) >= start).sort((a,b) => Date.parse(a.submitted_at)-Date.parse(b.submitted_at))[0];
  return { outcome:first?.state ?? null, decisionAt:first?.submitted_at ?? null,
    latencyMs:first ? Date.parse(first.submitted_at)-start : null, activeMs };
}

async function records(store,run) {
  const current = await store.handoff(index(run));
  return current ? store.json(current.handoff) : [];
}
async function save(store,run,rows) {
  await store.saveHandoff(index(run),{ runId:run, handoff:await store.putJson(rows) });
}
export async function publishedAssessment(store,target,report,receipt,published = new Date().toISOString()) {
  const run = target.state.runId;
  const rows = await records(store,run);
  const a = report.assessment;
  const groups = report.groups.map(g => identity([g.repository,[...g.ids].sort()])).sort();
  const id = identity([report.subject,a.labels,[...a.disqualifiers].sort(),groups]);
  if (!rows.some(row => row.id === id)) {
    rows.push({ id,repository:target.pin.alias,head:target.pin.head,ownerRepo:target.ownerRepo,number:target.number,
      original:receipt,published,risk:a.residual,recommendation:a.recommendation,
      disagreement:a.disagreement,disqualifiers:a.disqualifiers,incrementalTokens:null,incrementalMs:null,
      feedback:[],outcome:null,decisionAt:null,latencyMs:null,activeMs:null });
    await save(store,run,rows);
  }
  return id;
}
function appendFeedback(row,input,operation) {
  requireThat(input.feedback === undefined || ['overclassified','underclassified'].includes(input.feedback),'Invalid classification feedback');
  requireThat(input.reason === undefined || typeof input.reason === 'string' && input.reason.length <= 1000,'Invalid reason');
  requireThat(input.activeMs === undefined || Number.isSafeInteger(input.activeMs) && input.activeMs >= 0,'Invalid measured activity');
  const previous = row.feedback.find(item => item.operation.id === operation.id);
  requireThat(!previous || previous.operation.hash === operation.hash,'Feedback identity reused');
  if (previous) return;
  row.feedback.push({ operation, feedback:input.feedback ?? null, reason:input.reason ?? null,
    activeMs:input.activeMs ?? null, recordedAt:new Date().toISOString() });
  row.activeMs = input.activeMs ?? row.activeMs;
}

export async function calibration(core,input,operation,run) {
  const { state } = await core.state();
  const rows = await records(core.store,state.runId);
  const before = identity(rows);
  if (input.id) {
    const row = rows.find(item => item.id === input.id);
    requireThat(row,'Unknown assessment identity');
    if (input.feedback !== undefined || input.activeMs !== undefined) {
      appendFeedback(row,input,operation);
    }
  } else requireThat(input.feedback === undefined && input.activeMs === undefined,'Select the assessment being corrected');
  for (const row of rows.filter(r => !r.outcome && (!input.id || r.id === input.id))) {
    const repo = core.context.repositories.find(repository => repository.alias === row.repository);
    try {
      const pages = JSON.parse(await run(repo.path,['api','repos/'+row.ownerRepo+'/pulls/'+row.number+'/reviews?per_page=100','--paginate','--slurp']));
      Object.assign(row,measure(row,pages.flat(),row.activeMs),{ observation:'current' });
    } catch { row.observation = 'unavailable'; }
  }
  if (identity(rows) !== before) await save(core.store,state.runId,rows);
  return { rows, risks:tally(rows.map(row => row.risk)), recommendations:tally(rows.map(row => row.recommendation)),
    disagreement:tally(rows.map(row => String(row.disagreement))), disqualifiers:tally(rows.flatMap(row => row.disqualifiers)),
    outcomes:tally(rows.map(row => row.outcome ?? 'pending')) };
}
