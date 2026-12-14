// Text that does not survive the write and read-back unchanged (#155).
// Observed 2026-11-26 with gh 2.97.0: GitHub stores the description bytes
// exactly, except that it drops a raw NUL. gh's control-character sanitizer
// then rewrites what it reads, before `--json` sees it: a JSON-style escape
// for most C0 and all C1 controls (backslash, `u00`, two hex digits), with
// any number of backslashes before it, becomes caret notation (`^@`), and so
// do most raw C0 and C1 control characters. All of C0, DEL and C1 (a small
// superset) is neutralized in the rendered section, so the exact read-back
// comparison still holds:
// - the backslash before such an escape becomes the entity `&#92;`, which
//   GitHub's Markdown renders as the same backslash (a code span shows the
//   entity itself);
// - a raw control character other than tab and line feed becomes U+FFFD.
const ESCAPED_CONTROL = /\\(?=u00(?:[01][0-9a-fA-F]|7[fF]|[89][0-9a-fA-F]))/gu;
const RAW_CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/gu;
const neutralize = text => text.replace(ESCAPED_CONTROL, '&#92;').replace(RAW_CONTROL, '\uFFFD');

// Match credential assignments and payloads, not ordinary discussion of
// diagnostic terms. Omit the whole field so a multiline value cannot leak.
const assignment = /(?:api[-_ ]?key|pass(?:word|wd|phrase)|token|secret(?: (?:access )?key)?|access[-_ ]?key|private[-_ ]?key|database[-_ ]?url|connection[-_ ]?string|authorization|credentials?)[\w.-]*["']?\s*[:=]/iu;
const providerKey = /github_pat_|gh[pousr]_|npm_[a-z0-9]{12}|glpat-|xox[a-z]-|AIza[\w-]{20}|eyJ[\w-]+\.[\w-]+\.|\b(?:sk-|[sr]k_(?:live|test)_)[\w-]+|\b(?:AKIA|ASIA)[A-Z0-9]{16}/iu;
const credential = /-----BEGIN .*KEY|[?&](?:sig|signature|x-amz-)|\/\/[^\s/?#]+@|(?:^|\s)(?:-u|--user)(?:=|\s+)["']?\S+:/iu;
const diagnostic = /\b(?:raw logs?|traceback|stack trace|prompt|stdout|stderr)\b["']?[ \t]*[:=]|Traceback \(most recent call last\)|^\s+at .+:\d+:\d+\)?$/imu;
const logHeader = /^(?:\[(?:warn(?:ing)?|info|debug|fatal|trace|error)\]|(?:warn(?:ing)?|info|debug|fatal|trace|error)(?:[:!]|\s+-)|\w*Error(?:\s+\[[\w.-]+\])?:|ERR_(?:PNPM|YARN)_|##\[error\]|\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d)/iu;
const tool = /^(?:npm (?:err!|error|warn|notice|verbose|info|silly|timing)\s|yarn (?:error|warning)|error Couldn't|warning (?:[^ ]+\.json:|Resolution field)|node:internal\/|(?:error|warning) TS\d+:)/iu;
// A path can follow punctuation, markup or a quotation mark. Exclude
// separators within a repository path and the double slash of a URL.
const local = /(?:^|[^\p{L}\p{N}_@./+%-])(?:[A-Za-z]:[\\/]|~?\/(?!\/)(?=\S)|\\\\(?!u00)|\.\.[\\/])|file:\/\//u;

// Bare authentication schemes also occur in prose. Check the following
// value's shape instead of maintaining a list of allowed English nouns.
function authValue(text) {
  for (const [, scheme, value] of text.matchAll(/\b(basic|bearer)[ \t]+([a-z0-9_+/=.~-]+)/giu)) {
    const token = value.replace(/\.$/u, '');
    if (scheme.toLowerCase() === 'basic') {
      // A Basic value encodes user:password. Punctuation or mixed case in
      // ordinary text such as 'basic GitHub checks' is not a credential.
      if (/^[a-z0-9+/]+={0,2}$/iu.test(token) && Buffer.from(token, 'base64').includes(58)) return true;
    } else if (token.length >= 20 || (token.length >= 8 && /[\d_+/=.~-]|[a-z][A-Z]/u.test(token))) return true;
  }
  return false;
}
function toolOutput(text) {
  if (/\bnpm ERR!|\b\w*Error \[ERR_[A-Z_]+\]:|\bnpm error (?:code|errno|syscall|path|ERESOLVE)\b/iu.test(text)) return true;
  return text.split(/[\r\n\x60]|:\s+["']/u).some(line => {
    const content = line.replace(/^[\s>"'|+*-]+/u, '');
    return logHeader.test(content) || tool.test(content);
  });
}
function privateContent(text) {
  // Inspect both the original and what a formatted label says. Do not render
  // or fetch untrusted Markdown. Only fold delimiters for detection.
  const plain = text.normalize('NFKC').replace(/[*~\x60]|__|\\(?=[_*:\x60])/gu, '').replace(/_+(?=["']?\s*[:=])/gu, '');
  if ([assignment, providerKey, credential, diagnostic, local].some(pattern => pattern.test(text) || pattern.test(plain))) return true;
  return authValue(plain) || toolOutput(text) || toolOutput(plain);
}
export function publicText(value) {
  const text = String(value ?? '');
  if (privateContent(text)) return '[withheld]';
  // A Markdown reference definition inside details can redirect links
  // anywhere in the author's description. Neutralize its delimiter.
  return neutralize(text).replace(/\](?=:)/gu, '&#93;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;')
    .replace(/&lt;(path|redacted)&gt;/gu, '<$1>')
    .replace(/\x60{3,}/gu, run => '&#96;'.repeat(run.length)).replace(/~{3,}/gu, run => '&#126;'.repeat(run.length));
}
