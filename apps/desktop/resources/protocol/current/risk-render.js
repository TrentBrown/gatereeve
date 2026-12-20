import { digest, requireThat } from './contracts.js';

export const redact = value => redactSecrets(value).replace(/(?:\/(?:Users|home|private|tmp|var|root|opt)\/|[A-Za-z]:\\)[^\s"'<>]+/gu,'[local path]');

export function redactSecrets(value) {
  return String(value ?? '').replace(/\b(?:gh[pousr]_[\w-]{8,}|github_pat_\S+|sk-[\w-]{12,}|AKIA[A-Z0-9]{16})/gu,'[redacted]')
    .replace(/\b(?:(?:api[-_ ]?key|token|password|secret|authorization)\s*[:=]\s*(?:bearer\s+)?|bearer\s+)\S+/giu,'[redacted]')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/gu,'�');
}
export function publicText(value) {
  return redact(value).replace(/(?:https?|file|javascript|data):[^\s]+/giu,'[external reference]').replace(/&/gu,'&amp;').replace(/</gu,'&lt;').replace(/>/gu,'&gt;')
    .replace(/[\x60\[\]@*~_#|]/gu,char => '&#'+char.charCodeAt(0)+';')
    .replace(/\s+/gu,' ').trim();
}
const text = publicText;
const bullets = lines => [...new Set(lines.filter(Boolean))].map(line => '- '+line).join('\n');
const detail = (title,body) => '<details><summary>'+title+'</summary>\n\n'+body+'\n\n</details>';
const untrusted = publicText;
function exceptionLines(report,lines) {
  for (const exception of report.exceptions) {
    lines.push('**'+text(exception.gate)+' waived** — '+text(exception.reason)
      +(exception.findings?.length ? ' (findings '+exception.findings.map(text).join(', ')+')' : '')
      +(exception.consequences ? ' · '+untrusted(exception.consequences) : '')
      +(exception.coverage.length ? ' · waived by human decision: '+exception.coverage.map(text).join(', ') : ''));
  }
}

function gateLines(report) {
  const lines = [];
  for (const row of report.gates) {
    const title = row.gate === 'code-health' ? 'Habit Hooks' : 'Dependency scan';
    if (row.observed !== 'PASS' || row.gaps.length)
      lines.push('**'+title+' '+row.observed+'** — '+row.impact+' '+(row.gaps.length ? 'Coverage gap in '+row.gaps.map(text).join(', ')+'. ' : '')+'Review the evidence or rerun this check.');
    for (const item of row.findings) {
      if (item.disposition === 'pre-existing' || item.severity === 'low') continue;
      const duplicate = report.findings.some(f => f.path.endsWith(item.path) && f.evidence.includes(item.label));
      if (!duplicate) lines.push(title+' · '+text(item.severity)+' · '+text(item.label)+' — '+text(item.path)+
        (item.disposition === 'fixed by rerun' ? ' · fixed on rerun' : ' · '+row.impact+' Resolve or review the exception.'));
    }
  }
  exceptionLines(report,lines);
  return lines;
}

function scenarioLines(s,lines) {
      lines.push(text(s.id)+' · '+untrusted(s.trigger)+' → '+untrusted(s.cause)+' → '+untrusted(s.harm)+' ('+untrusted(s.consumer)+') · '+s.evidence.map(text).join(', '));
      for (const p of [s.immediate,s.activation].filter(Boolean)) {
        for (const [key,proof] of Object.entries(p.credits ?? {})) {
          if (proof?.reason) lines.push(text(key)+' mitigation claim · '+untrusted(proof.reason)+' · '+text(proof.reference));
        }
      }
      if (s.approval?.reason) lines.push('Activation approval claim · '+untrusted(s.approval.reason)+' · '+text(s.approval.reference));
      if (s.assumptions.length) lines.push('Assumptions · '+s.assumptions.map(untrusted).join(', '));
    }

function assessmentLines(provider,scenario,lines) {
  for (const side of ['immediate','activation']) {
    const profile = scenario[side];
    if (!profile) continue;
    const dimensions = ['likelihood','severity','reach','recovery','detection']
      .map(k=>k+' '+profile.inherent[k]+' → '+profile.residual[k]);
    lines.push(text(provider+'/'+scenario.id)+' · '+side+' · '+profile.before.rating+' → '+profile.after.rating+
      ' · '+dimensions.join(', '));
    if (profile.denied.length) lines.push('No credit · '+profile.denied.join(', '));
    for (const k of profile.before.modifiers) lines.push('Inherent '+k+' · '+untrusted(profile.inherent.reasons[k]));
    for (const k of profile.after.modifiers) lines.push('Residual '+k+' · '+untrusted(profile.residual.reasons[k]));
  }
}

function reviewerLines(r,lines) {
    if (r.error) { lines.push(text(r.provider)+' · '+r.error); return; }
    const v = r.value;
    lines.push('**'+text(r.provider)+'** · '+v.inherent+' → '+v.residual+' · '+v.confidence+' confidence · '+v.verification+' verification · '+untrusted(v.reason));
    for (const s of v.scenarios) scenarioLines(s,lines);
    for (const row of v.previous ?? []) lines.push(text(row.id)+' · '+text(row.status)+' · '+untrusted(row.reason));
    for (const [key,why] of Object.entries(v.clearances)) lines.push(text(key)+' clearance · '+untrusted(why));
    if (!v.scenarios.length) lines.push('No credible scenario · '+untrusted(v.none));
    for (const scenario of r.scenarios) assessmentLines(r.provider,scenario,lines);
}

function gateDetails(report,lines) {
  for (const row of report.gates) {
    lines.push(row.gate+' v'+row.version+' · '+row.impact+' '+row.observed+' · '+text(row.applicability)+' · '+(row.receipt?.hash ?? 'no current receipt'));
    lines.push(row.gate+' scope · '+row.coverage.length+' files or manifests · '+row.coverage.slice(0,10).map(text).join(', '));
    if (row.retained) lines.push('Retained local code-health receipt · '+row.retained.hash);
    if (Number.isSafeInteger(row.preExisting)) lines.push(row.preExisting+' pre-existing health findings · '+row.advisory+' advisories');
    for (const found of row.findings) lines.push(text(found.label)+' · '+text(found.path)+' · '+text(found.disposition)+(found.count ? ' × '+found.count : '')+(found.prior ? ' · '+found.prior.hash : ''));
  }
}

function evidenceLines(report) {
  const { assessment, facts, mutation } = report;
  const lines = ['Inherent '+assessment.inherent+' → residual '+assessment.residual+' · calculated '+assessment.calculated,
    facts.paths.length+' changed files · '+(facts.counts ? '+'+facts.counts.added+' / −'+facts.counts.deleted : 'line counts unavailable')+
    ' · '+facts.modules.length+' top-level areas · consumer count unavailable'];
  for (const path of facts.policy.hard) lines.push('Mandatory review · '+text(path));
  if (facts.policy.floors.length) lines.push('Applicable severity floors · '+facts.policy.floors.join(', '));
  for (const test of facts.checks) lines.push((facts.historicalReceipts?.includes(test.id) ? 'Historical · ' : '')+test.outcome+' · '+text(test.test)+' · '+test.id);
  gateDetails(report,lines);
  for (const r of assessment.reports) reviewerLines(r,lines);
  for (const row of assessment.trace) {
    lines.push(row.ids.map(text).join(' + ')+' · '+text(row.reason)+' · '+row.inherent+' → '+row.residual+
      ' · '+['likelihood','severity','reach','recovery','detection'].map(k => k+' '+row.before[k]+' → '+row.after[k]).join(', '));
  }
  if (mutation) lines.push('Mutation testing advisory · '+text(mutation.status)+' · '+(mutation.counts ? text(JSON.stringify(mutation.counts)) : text(mutation.reason)));
  return bullets(lines);
}

function showExposure(focus,a,views) {
  for (const r of a.reports) {
    const judgment = r.value ? r.value.confidence+' confidence · '+r.value.verification+' verification' : 'risk unavailable';
    focus.push(text(r.provider)+' '+text(r.verdict)+' · '+judgment);
  }
  for (const v of views) {
    focus.push(untrusted(v.purpose),'**Check** '+untrusted(v.focus));
    for (const s of v.scenarios) focus.push(untrusted(s.consumer)+' — '+untrusted(s.harm));
    for (const [label,values] of Object.entries({Dependency:v.dependencies,Sequencing:v.sequencing,Decision:v.decisions,Assumption:v.assumptions}))
      for (const value of values) focus.push(label+' · '+untrusted(value));
  }
  for (const row of a.trace) {
    focus.push(row.ids.map(text).join(' + ')+' · '+row.after.severity+' harm · '+row.after.likelihood+' likelihood · '+row.after.reach+' reach · '+row.after.recovery+' recovery · '+row.after.detection+' detection');
    if (row.activation) focus.push('Immediate '+row.immediate.residual+' · activation '+row.activation.residual+(row.separate ? ' (separate approval enforced)' : ''));
  }
}

export function adjudicationHeading({dispositions}) {
  if (dispositions.length && dispositions.every(row=>row.outcome==='accepted-risk'))
    return 'Autonomous adjudication accepted residual risk';
  return dispositions.some(row=>row.outcome==='accepted-risk')
    ? 'Autonomous adjudication with mixed dispositions' : 'Autonomous adjudication rebutted the objections';
}

function showAdjudication(focus,decision) {
  const {dispositions,reason} = decision;
  focus.push('**'+adjudicationHeading(decision)+'** · '+untrusted(reason));
  for (const item of dispositions)
    focus.push(text(item.findingId)+' · '+text(item.outcome)+' · Residual risk · '+untrusted(item.residualRisk));
}

export function renderRisk(report, attachments, warnings, clean = String) {
  const { assessment: a, facts } = report;
  const identifiers = new Set([facts.head,facts.base,facts.target,...facts.checks.map(row => row.id)]);
  for (const gate of report.gates) {
    identifiers.add(gate.receipt?.hash);
    identifiers.add(gate.retained?.hash);
    for (const item of gate.findings) identifiers.add(item.prior?.hash);
  }
  const publish = value => clean(value,identifiers);
  const views = a.reports.filter(r => r.value).map(r => r.value);
  const lines = ['### '+a.residual.toUpperCase()+' residual risk · '+a.recommendation+' review',
    '**Reviewed head** \x60'+facts.head+'\x60 · '+report.verdict+' · inherent '+a.inherent+' → residual '+a.residual];
  const focus = [];
  if (facts.revoked) focus.push('Earlier test receipts receive no credit for checks without a current local pass.');
  if (report.adjudication) showAdjudication(focus,report.adjudication);
  if (!views.length) focus.push('Inspect the diff and test results. Neither reviewer supplied a usable risk assessment.');
  showExposure(focus,a,views);
  if (a.expertise.length) focus.push('**Expertise** '+a.expertise.map(untrusted).join(', '));
  if (a.disagreement) focus.push('Assessments differ. See both judgments below.');
  for (const finding of report.findings) if (finding.severity !== 'low')
    focus.push(text(finding.severity)+' finding '+text(finding.id)+(finding.followUp ? ' · follow-up '+text(finding.followUp) : '')+
      ' · '+untrusted(finding.failureScenario ?? finding.evidence));
  for (const gap of report.limitations ?? []) focus.push('Review limitation · '+untrusted(gap));
  for (const item of report.material) focus.push('Follow-up · '+untrusted(item));
  focus.push(...a.disqualifiers.map(text),...warnings.map(text));
  lines.push(bullets(focus));
  const gates = gateLines(report);
  if (gates.length) lines.push('**Gate findings**\n\n'+bullets(gates));
  return { summary: publish(lines.filter(Boolean).join('\n\n')).replace(/<[^>\n]*>/gu,text), sections: support(report,attachments,publish) };
}

function support(report,attachments,clean) {
  const { facts } = report;
  const safe = value => text(clean(value));
  const visual = facts.visuals.flatMap(v => {
    const asset = attachments.find(x => x.digest === v.digest);
    if (!asset) return [];
    const caption = [v.revision === facts.head ? 'Current' : 'Base',v.outcome,v.scenario,v.caption,v.viewport,v.revision,v.test].map(safe).join(' · ');
    return [caption+'\n\n'+(v.type === 'mp4' ? asset.url : '!['+safe(v.caption)+']('+asset.url+')')];
  });
  const files = facts.paths.slice(0,100).map(path => clean(path) !== path ? safe(path) : '['+text(path)+'](https://github.com/'+report.ownerRepo+'/blob/'+(report.removed.includes(path)?facts.base:facts.head)+'/'+path.split('/').map(x=>encodeURIComponent(x).replaceAll(')','%29')).join('/')+')');
  return [
    ...(visual.length ? [detail('Visual evidence',visual.join('\n\n'))] : []),
    detail('Risk calculation and local evidence',clean(evidenceLines(report)).replace(/<[^>\n]*>/gu,text)),
    detail('Independent reviews, criteria and decisions',report.detail),
    ...(files.length ? [detail('Changed files (first 100)',bullets(files))] : []),
  ];
}

// Split on paragraph/line boundaries. Refuse an unbreakable disclosure
// instead of silently eliding it. Each fragment is independently readable.
export function overflowParts(section) {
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
