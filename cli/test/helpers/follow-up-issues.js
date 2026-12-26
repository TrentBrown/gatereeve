// GitHub issues double: list and create, recording every call.
export function issues(f, { fail = () => false, searchLag = false } = {}) {
  const host = { issues: [], calls: [] };
  const previous = f.core.runtime.gh;
  f.core.runtime.gh = async (root, args) => {
    if (args[0] !== 'issue') return previous(root, args);
    host.calls.push(args);
    const repo = args[args.indexOf('--repo') + 1];
    if (fail(args, host)) throw Object.assign(new Error('Command failed: gh issue'), { stderr: 'HTTP 502' });
    // searchLag: the search index has not seen any issue yet; a plain list has.
    if (args[1] === 'list') return JSON.stringify(searchLag && args.includes('--search') ? [] : host.issues.filter(issue => issue.repo === repo && issue.state === 'open'));
    if (args[1] === 'create') {
      const number = host.issues.length + 100;
      host.issues.push({ repo, number, url: `https://github.com/${repo}/issues/${number}`, title: args[args.indexOf('--title') + 1], body: args[args.indexOf('--body') + 1], state: 'open' });
      return `https://github.com/${repo}/issues/${number}\n`;
    }
    throw new Error(`Unexpected gh issue call ${args.join(' ')}`);
  };
  return host;
}
