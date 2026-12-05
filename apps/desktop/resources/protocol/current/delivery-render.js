// Rendering for delivery steps (issue #220): one command per operation,
// through the entry points this installation has, with the exact input.
import { adapterRequest } from './entry-point.js';

export const quote = value => `'${String(value).replaceAll("'", "'\\''")}'`;

// `input` is the exact operation input; a CLI form that takes a request file
// names it. `human` lists input fields only the human can supply (their
// instruction and its context), shown as placeholders in the command.
export function render(entry, { operation, cli, input, cwd, human }) {
  const exact = { ...(input === undefined ? {} : { input }), ...(human ? { humanInput: human } : {}) };
  if (entry.cli && cli) return { operation, entryPoint: 'cli', command: cli, ...exact };
  if (entry.adapter) return { operation, entryPoint: 'adapter', command: `node ${quote(entry.adapter)} --request-file <request.json>`,
    request: adapterRequest(operation, { cwd, input }), ...exact };
  return { operation, entryPoint: 'none', command: null, ...exact };
}
const RUN_FIELDS = ['input', 'request', 'humanInput', 'variants'];
export function step(name, label, run = null, extra = {}) {
  return { step: name, label, operation: run?.operation ?? null, entryPoint: run?.entryPoint ?? null, command: run?.command ?? null,
    ...Object.fromEntries(RUN_FIELDS.filter(field => run?.[field] !== undefined).map(field => [field, run[field]])), ...extra };
}

// A human decision: the fields only the human can supply stay placeholders.
const HUMAN = ['authority.instruction', 'authority.context', 'reason', 'consequences'];
const HUMAN_FLAGS = "--instruction '<the human's own words>' --context '<where they said it>' --reason '<why>' --consequences '<what follows>'";
export function humanDecision(ctx, kind, subject) {
  return render(ctx.entry, { operation: 'human.decide', cwd: ctx.cwd, human: HUMAN,
    input: { kind, subject, authority: { kind: 'human-confirmed', instruction: '<the human\'s own words>', context: '<where they said it>' },
      reason: '<why>', consequences: '<what follows>' },
    cli: `gatereeve decide ${kind} --subject ${subject} ${HUMAN_FLAGS}` });
}
export function humanFollowUps(ctx) {
  return render(ctx.entry, { operation: 'followup.decide', cwd: ctx.cwd, human: ['authority.instruction', 'authority.context', 'reason'],
    input: { select: { status: 'undecided' }, defaults: true, reason: '<why>',
      authority: { kind: 'human-confirmed', instruction: '<the human\'s own words>', context: '<where they said it>' } },
    cli: 'gatereeve follow-ups decide <file holding delivery.next.input>' });
}
