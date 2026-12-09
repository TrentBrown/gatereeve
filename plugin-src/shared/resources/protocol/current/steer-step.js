// The delivery step for steer governance (issue #267): an unassessed steer is
// assessed first, and a scope change parks for the human's grant. A park
// already recorded is the run's own `parked` step.
import { steerBlockers } from './steers.js';
import { render, step } from './delivery-render.js';

export function steerStep(state, { entry, cwd }) {
  const blockers = steerBlockers(state);
  const assess = blockers.find(item => item.kind === 'assess');
  if (assess) return step('steer', `${assess.message}: judge it against the fixed mandate. A steer that would change the scope is assessed scope-change and is never applied.`,
    render(entry, { operation: 'steer.assess', input: { steerId: assess.steerId, assessment: '<in-mandate | scope-change>', reason: '<why>' }, cwd,
      cli: 'gatereeve steer assess <file holding steerId, assessment and reason>' }), { actor: 'agent', steers: blockers.map(item => item.message) });
  const park = blockers.find(item => item.kind === 'park');
  if (park) return step('park', `${park.message}. Advance as far as the mandate allows first.`,
    render(entry, { operation: 'goal.park', cwd, cli: `gatereeve run park <file holding ${state.warren ? 'blockers, evidence and question; no pr' : 'pr, blockers, evidence and question'}>` }),
    { actor: 'agent', steers: blockers.map(item => item.message) });
  return null;
}
