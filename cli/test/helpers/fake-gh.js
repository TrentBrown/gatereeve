// Fakes for transient GitHub read tests (#255): `gh` failures shaped like the
// live ones, a scripted `gh`, and an open coordinator retry window.
import assert from 'node:assert/strict';
import { readGitHubJson } from '../../../plugin-src/shared/resources/protocol/current/github-read.js';
import { githubIssueTracker } from '../../../plugin-src/shared/resources/protocol/current/github-issues.js';

export const BAD_GATEWAY = 'gh: Server Error (HTTP 502)';
export const ghError = (stderr, extra = {}) => Object.assign(new Error('Command failed: gh api …\n' + stderr), { code: 1, stderr, ...extra });

// Each matching request takes the next scripted response (an Error is
// thrown); the last response repeats. Requests are recorded.
export function fakeGh(script) {
  const calls = [];
  const exec = async (_command, args) => {
    calls.push(args.join(' '));
    const key = Object.keys(script).find(part => args.some(arg => arg.includes(part)));
    assert.ok(key, 'unexpected gh request ' + args.join(' '));
    const next = script[key].length > 1 ? script[key].shift() : script[key][0];
    if (next instanceof Error) throw next;
    return { stdout: next };
  };
  return { exec, calls };
}

export const openWindow = (events, deadline = Date.now() + 600000) => ({ deadline, wait: async () => {}, onObserved: event => events.push(event) });
export const trackerOn = exec => githubIssueTracker({ api: path => readGitHubJson(['api', '--hostname', 'github.com', path], { exec }) });
export const prRow = (proof, repository = 'example/project') => JSON.stringify([{ number: 2, html_url: 'https://github.com/example/project/pull/2', state: 'open',
  head: { sha: proof.commit, ref: proof.branch, repo: { full_name: repository } }, base: { ref: 'main', repo: { full_name: 'example/project' } } }]);
export const retries = events => events.filter(event => event.phase === 'transient-retry');
