import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { briefScope } from '../../plugin-src/shared/resources/protocol/current/delegation.js';

const scope = body => briefScope(Buffer.from(`# Brief\n\n## Goal\nExport.\n\n## Scope\n${body}\n\n## Findings log\n- none\n`));

for (const [layout, opener] of [
  ['later indented continuation', 'Paragraph\n    continued\n    <pre>'],
  ['list paragraph continuation', '- Paragraph\n    continued\n    <pre>'],
  ['mixed tab continuations', 'Paragraph\n\tcontinued\n  \tmore\n\t<pre>'],
  ['empty comment', '<!--><pre>'],
  ['escaped backtick', 'Show \\`<pre>`'],
  ['literal fence in successive blocks', '<pre>\n~~~\n</pre>\n<pre>\n~~~'],
  ['literal backtick fence in successive blocks', '<pre>\n```\n</pre>\n<pre>\n```'],
  ['unmatched inline delimiter before block', 'Start `example\n<pre>'],
  ['interrupted comment before block', 'Text <!--\n<pre>'],
  ['continued text after an empty comment', 'Text <!--> <pre>'],
  ['code followed by markup', 'Show `<pre>` then <pre>'],
  ['comment ends before real opener', 'Text <!--\nexample <pre>\n--> <pre>'],
]) {
  test(`brief scope preserves raw content after ${layout}`, () => {
    const body = `${opener}\na  b\n</pre>\nEnd \``;
    assert.notEqual(scope(body), scope(body.replace('a  b', 'a b')));
  });
}

for (const name of ['PRE', 'textarea', 'script', 'style']) {
  test(`brief scope recognizes <${name}/> as an opener`, () => {
    const body = `<${name}/>\r\na  b\r\n</${name.toLowerCase()}>\r\nAfter  prose.`;
    assert.notEqual(scope(body), scope(body.replace('a  b', 'a b')));
    assert.equal(scope(body), scope(body.replace('After  prose', 'After prose')));
  });
}

for (const example of [
  'See [x](<pre>).',
  'See [x](<textarea>).',
  'Show `a <pre> b`.',
  'Example:\n\n    <pre/>',
  'Text <!-- start\nshow <pre>\nend -->.',
  'Show `wrapped\nexample <pre>`.',
  'Show ``wrapped `\nexample <pre>``.',
  'Show \\\\`<pre>`.',
  'Example:\n\n    line\n    <pre>',
  '```html\n<pre>\n```',
]) {
  test(`brief scope folds prose after ${JSON.stringify(example)}`, () => {
    assert.equal(scope(`${example}\n\nAfter  prose.`), scope(`${example}\n\nAfter prose.`));
  });
}

test('brief scope preserves spaces in a wrapped code span independently of surrounding prose', () => {
  const body = 'Show  `a  b\nexample <pre> c  d` here  please.';
  for (const value of ['a  b', 'c  d']) assert.notEqual(scope(body), scope(body.replace(value, value.replace('  ', ' '))));
  assert.equal(scope(body), scope(body.replace('Show  ', 'Show ').replace('here  ', 'here ')));
});

test('literal fences do not turn paragraphs after a raw close into code', () => {
  for (const marker of ['~~~', '```']) {
    const first = `<pre>\n${marker}\n</pre>\nAfter  prose.`;
    assert.equal(scope(first), scope(first.replace('After  prose', 'After prose')));
    const second = `${first}\n    continued\n    <pre>\n${marker}\na  b\n</pre>`;
    assert.notEqual(scope(second), scope(second.replace('a  b', 'a b')));
    assert.equal(scope(second), scope(second.replace('After  prose', 'After prose')));
  }
});

test('link labels can contain a less-than comparison without turning the destination into markup', () => {
  for (const label of ['a < b', 'x<5', 'x<y']) {
    const example = `See [${label}](<pre>).\n\nAfter  prose.`;
    assert.equal(scope(example), scope(example.replace('After  prose', 'After prose')));
  }
});

test('prose and hard breaks after an inline raw close retain their own whitespace rules', () => {
  for (const opening of ['Keep <pre>', '<pre>\n']) {
    const body = `${opening}a  b</pre> then  prose.  \nNext line.`;
    assert.equal(scope(body), scope(body.replace('then  prose', 'then prose')));
    assert.notEqual(scope(body), scope(body.replace('a  b', 'a b')));
    assert.notEqual(scope(body), scope(body.replace('prose.  ', 'prose.')));
  }
});

test('a literal fence marker does not hide subsequent real fenced examples', () => {
  for (const [marker, info] of [['~~~', 'html'], ['~~~', ''], ['```', 'html']]) {
    const body = `<pre>\n~~~\n</pre>\n\n${marker}${info}\n<pre>\na  b\n${marker}\n\nAfter  prose.`;
    assert.notEqual(scope(body), scope(body.replace('a  b', 'a b')));
    assert.equal(scope(body), scope(body.replace('After  prose', 'After prose')));
  }
});

test('a matching marker finishes a raw example before unrelated later markers', () => {
  for (const marker of ['~~~', '```']) {
    const first = `<pre>\n${marker}\n</pre>\n${marker}\n\nAfter  prose.\n\n`;
    const second = `${first}<pre>\n${marker}\na  b\n</pre>`;
    assert.notEqual(scope(second), scope(second.replace('a  b', 'a b')));
    const fenced = `${first}${marker}html\n<pre>\na  b\n${marker}\n\nMore  prose.`;
    assert.equal(scope(fenced), scope(fenced.replace('After  prose', 'After prose').replace('More  prose', 'More prose')));
    assert.notEqual(scope(fenced), scope(fenced.replace('a  b', 'a b')));
  }
});

test('prose on a raw closing line can start a paragraph with wrapped inline examples', () => {
  for (const prefix of ['<pre>a  b</pre>', '<pre>\na  b\n</pre>', '<pre>\na  b\n    </pre>']) {
    for (const example of ['`c  d\nexample <pre>`', '<!-- comment\nexample <pre> -->']) {
      const body = `${prefix} Show  ${example}.\n\nAfter  prose.`;
      assert.equal(scope(body), scope(body.replace('Show  ', 'Show ').replace('After  prose', 'After prose')));
      assert.notEqual(scope(body), scope(body.replace('a  b', 'a b')));
      if (example.startsWith('`')) assert.notEqual(scope(body), scope(body.replace('c  d', 'c d')));
    }
  }
  const continued = '<pre>\n~~~\n</pre> Start prose.\n    <pre>\n~~~\na  b\n</pre>';
  assert.notEqual(scope(continued), scope(continued.replace('a  b', 'a b')));
});

test('escaped label punctuation leaves link destinations literal', () => {
  for (const label of ['print \\<pre>', 'literal \\`', 'bracket \\]']) {
    const body = `[${label}](<pre>)\n\nAfter  prose.`;
    assert.equal(scope(body), scope(body.replace('After  prose', 'After prose')));
  }
  const raw = '[print <pre>](<pre>)\na  b\n</pre>';
  assert.notEqual(scope(raw), scope(raw.replace('a  b', 'a b')));
});

test('a genuine adjacent bare fence protects code and releases prose after its close', () => {
  for (const marker of ['~~~', '```']) {
    for (const example of ['a  b', '\na  b', 'a  b\n\nc  d', 'a  b\n<pre>']) {
      const body = `<pre>\n${marker}\n</pre>\n${marker}\n${example}\n${marker}\n\nAfter  prose.`;
      assert.notEqual(scope(body), scope(body.replace('a  b', 'a b')));
      assert.equal(scope(body), scope(body.replace('After  prose', 'After prose')));
    }
  }
});

test('indented paragraph continuations fold prose after inline examples', () => {
  for (const example of ['`c  d\n    example <pre>`', '<!-- comment\n    example <pre> -->', '\n    [x](<pre>)']) {
    const body = `<pre>\na  b\n</pre> Show ${example} then  prose.`;
    assert.equal(scope(body), scope(body.replace('then  prose', 'then prose')));
    assert.notEqual(scope(body), scope(body.replace('a  b', 'a b')));
    if (example.startsWith('`')) assert.notEqual(scope(body), scope(body.replace('c  d', 'c d')));
  }
});

test('indentation after a block boundary still protects code', () => {
  for (const boundary of ['Title\n---', '  ### Heading', '***', 'Example:\n']) {
    const body = `${boundary}\n    a  b`;
    assert.notEqual(scope(body), scope(body.replace('a  b', 'a b')));
  }
});

test('a raw block straddling a marker is distinct from markup shown inside a fence', () => {
  for (const marker of ['~~~', '```']) {
    const start = `<pre>\n${marker}\n</pre>\n${marker}\n`;
    for (const gap of ['', '\n', 'Start\n    continued\n    ']) {
      for (const tag of ['pre', 'textarea', 'script', 'style']) {
        const body = `${start}${gap}<${tag}>\n${marker}\na  b\n</${tag}>\n\nAfter  prose.`;
        assert.notEqual(scope(body), scope(body.replace('a  b', 'a b')));
        assert.equal(scope(body), scope(body.replace('After  prose', 'After prose')));
      }
    }
    for (const sample of ['# Heading', '<pre>', '<textarea>', '<pre>sample</pre>', '<!-- sample -->']) {
      const body = `${start}\na  b\n\n${sample}\n${marker}\n\nAfter  prose.`;
      assert.notEqual(scope(body), scope(body.replace('a  b', 'a b')));
      assert.equal(scope(body), scope(body.replace('After  prose', 'After prose')));
    }
  }
});
