import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { briefScope } from '../../plugin-src/shared/resources/protocol/current/delegation.js';

function scope(body, newline = '\n') {
  const brief = `# Brief\n\n## Goal\nExport.\n\n## Scope\n${body}\n\n## Findings log\n- none\n`;
  return briefScope(Buffer.from(brief.replaceAll('\n', newline)));
}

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

test('a label or a different marker distinguishes a later fenced example across a blank', () => {
  for (const [marker, info] of [['~~~', 'html'], ['~~~', ''], ['```', 'html'], ['```', '']]) {
    const body = `<pre>\n~~~\n</pre>\n\n${marker}${info}\n<pre>\na  b\n${marker}\n\nAfter  prose.`;
    assert.notEqual(scope(body), scope(body.replace('a  b', 'a b')));
    // The same bare marker may be literal inside a second unclosed raw block.
    const ambiguous = marker === '~~~' && !info;
    assert.equal(scope(body) === scope(body.replace('After  prose', 'After prose')), !ambiguous);
  }
});

test('a disputed bare fence protects its body even when it contains a separate example', () => {
  for (const marker of ['~~~', '```']) {
    const first = `<pre>\n${marker}\n</pre>\n${marker}\n\nAfter  prose.\n\n`;
    const second = `${first}<pre>\n${marker}\na  b\n</pre>`;
    assert.notEqual(scope(second), scope(second.replace('a  b', 'a b')));
    assert.notEqual(scope(second), scope(second.replace('After  prose', 'After prose')));
    const fenced = `${first}${marker}html\n<pre>\na  b\n${marker}\n\nMore  prose.`;
    assert.notEqual(scope(fenced), scope(fenced.replace('After  prose', 'After prose')));
    assert.equal(scope(fenced), scope(fenced.replace('More  prose', 'More prose')));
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

test('an adjacent bare fence without a competing raw opener releases prose after its close', () => {
  for (const marker of ['~~~', '```']) {
    for (const example of ['a  b', '\na  b', 'a  b\n\nc  d', 'a  b\n<pre>sample</pre>']) {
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

test('a raw block straddling a marker is distinct from markup shown inside a labelled fence', () => {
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
      const body = `${start.trimEnd()}html\n\na  b\n\n${sample}\n${marker}\n\nAfter  prose.`;
      assert.notEqual(scope(body), scope(body.replace('a  b', 'a b')));
      assert.equal(scope(body), scope(body.replace('After  prose', 'After prose')));
    }
  }
});

for (const [ending, newline] of [['LF', '\n'], ['CRLF', '\r\n']]) {
  const compare = (body, from, to, equal) => {
    const changed = body.replace(from, to);
    assert.notEqual(body, changed);
    assert.equal(scope(body, newline) === scope(changed, newline), equal, JSON.stringify(body));
  };

  for (const [marker, other] of [['~~~', '```'], ['```', '~~~']]) {
    const prefix = `<pre>\n${marker}\n</pre>\n`;
    const adjacent = `${prefix}${marker}\n`;
    const labelled = `${prefix}${marker}html\n`;

    test(`${ending} ${marker} keeps a disputed marker across blanks and introductory prose`, () => {
      for (const gap of ['\n', 'See  below.\n', '\nSee  below.\n\n', 'First\n    continued\n']) {
        compare(`${prefix}${gap}${marker}\n\nExample  text.`, 'Example  text', 'Example text', false);
        for (const tag of ['pre', 'textarea', 'script', 'style']) {
          const start = `${prefix}${gap}${marker}\n<${tag}>\n${marker}\na  b`;
          compare(start, 'a  b', 'a b', false);
          const closed = `${start}\n</${tag}>\nAfter  prose.`;
          compare(closed, 'a  b', 'a b', false);
          compare(closed, 'After  prose', 'After prose', true);
          if (gap.includes('See')) compare(closed, 'See  below', 'See below', true);
          compare(`${prefix}${gap}${marker}html\n<${tag}>\n${marker}\na  b`, 'a  b', 'a b', true);
        }
      }
    });

    test(`${ending} ${marker} keeps raw fence markers independent of the other style`, () => {
      for (const suffix of [other, other + '\n' + other]) {
        const before = ['<pre>', marker, suffix, '</pre>', ''].join('\n');
        for (const gap of ['', '\n\tcode  here\n']) {
          const start = before + gap + [marker, '<textarea>', marker, 'a  b'].join('\n');
          compare(start, 'a  b', 'a b', false);
          const closed = start + '\n</textarea>\nAfter  prose.';
          compare(closed, 'a  b', 'a b', false);
          compare(closed, 'After  prose', 'After prose', true);
          if (gap) compare(closed, 'code  here', 'code here', false);
          const example = before + gap + [marker + 'html', '<textarea>', marker, 'After  prose.'].join('\n');
          compare(example, 'After  prose', 'After prose', true);
        }
      }
      const paired = ['<pre>', marker, other, marker, '</pre>', marker, '<pre>', marker, 'After  prose.'];
      compare(paired.join('\n'), 'After  prose', 'After prose', true);
    });

    test(`${ending} ${marker} standalone indented code cannot settle an earlier raw marker`, () => {
      for (const gap of ['\n    example  code\n', '\n\texample  code\n\nMore  prose.\n']) {
        const start = prefix + gap + [marker, '<textarea>', marker, 'a  b'].join('\n');
        compare(start, 'example  code', 'example code', false);
        compare(start, 'a  b', 'a b', false);
        compare(start + '\n</textarea>', 'a  b', 'a b', false);
        if (gap.includes('More')) compare(start, 'More  prose', 'More prose', true);
      }
    });

    test(`${ending} ${marker} preserves new raw content after a disputed closing tag`, () => {
      const start = `${adjacent}<pre>\n${marker}\nval \`</pre> <textarea>\``;
      for (const end of ['', '\n</textarea>\nAfter  prose.']) {
        const body = `${start}\na  b${end}`;
        compare(body, 'a  b', 'a b', false);
        if (end) compare(body, 'After  prose', 'After prose', true);
      }
      const inline = `${adjacent}<pre>\n${marker}\nval \`</pre> <textarea>\`a  b</textarea> After  prose.`;
      compare(inline, 'a  b', 'a b', false);
      compare(inline, 'After  prose', 'After prose', true);
      const plain = `${adjacent}<pre>\n${marker}\nval </pre> then  prose \`<textarea>\`\nAfter  prose.`;
      compare(plain, 'then  prose', 'then prose', true);
      compare(plain, 'After  prose', 'After prose', true);
      const chained = `${start}\n</textarea> then  prose <style>\na  b\n</style> After  prose.`;
      compare(chained, 'then  prose', 'then prose', true);
      compare(chained, 'a  b', 'a b', false);
      compare(chained, 'After  prose', 'After prose', true);
    });

    test(`${ending} ${marker} keeps an unclosed labelled alternative strict through end of input`, () => {
      for (const fence of [other, marker + marker]) {
        const body = `${adjacent}a\n${fence}html\n${marker}\nExample  text.\n\nMore  code.`;
        compare(body, 'Example  text', 'Example text', false);
        compare(body, 'More  code', 'More code', false);
        const closed = `${body}\n${fence}\nAfter  prose.`;
        compare(closed, 'After  prose', 'After prose', true);
      }
    });

    test(`${ending} ${marker} a final matching marker releases a separate prose paragraph`, () => {
      compare(`${adjacent}\nAfter  prose.`, 'After  prose', 'After prose', true);
      compare(`${adjacent}\nAfter  prose.\n\n<pre>\na  b`, 'a  b', 'a b', false);
      for (const start of [labelled, `${prefix}${other}\n`, `${marker}\n`]) {
        compare(`${start}\na  b`, 'a  b', 'a b', false);
      }
    });

    test(`${ending} ${marker} only a competing raw marker keeps the text after a fence strict`, () => {
      for (const before of [`<!--\n${marker}\n-->\n`, `<pre>\n${other}\n</pre>\n`, '\n']) {
        const body = `${before}${marker}\n<pre>\na  b\n${marker}\nAfter  prose.`;
        compare(body, 'a  b', 'a b', false);
        compare(body, 'After  prose', 'After prose', true);
      }
      const disputed = `${prefix}\n${marker}\n<pre>\na  b\n${marker}\nAfter  prose.`;
      compare(disputed, 'a  b', 'a b', false);
      compare(disputed, 'After  prose', 'After prose', false);
      compare(disputed.replace('After', '</pre> After'), 'After  prose', 'After prose', true);
    });

    test(`${ending} ${marker} protects raw text through indented closes and paired marker samples`, () => {
      for (const tag of ['pre', 'textarea', 'script', 'style']) {
        for (const sample of ['', `${other}\nsample\n${other}\n`, `${marker}js\nsample\n${marker}\n`]) {
          const raw = `${adjacent}Intro.\n<${tag}>\n${marker}\na  b\n${sample}c  d\n\n`;
          const body = `${raw}    </${tag}> After  prose.\nEnd  prose.`;
          compare(body, 'a  b', 'a b', false);
          compare(body, 'c  d', 'c d', false);
          // The indented closing line is also possible code in the fenced reading.
          compare(body, 'After  prose', 'After prose', false);
          compare(body, 'End  prose', 'End prose', true);
          compare(`${raw}</${tag}> After  prose.`, 'After  prose', 'After prose', true);
        }
      }
    });

    test(`${ending} ${marker} an introduction cannot hide an unclosed raw block`, () => {
      for (const intro of ['Intro.', '\nIntro.\n', 'Intro.\n    continued']) {
        const body = `${adjacent}${intro}\n<pre>\n${marker}\na  b\n\nLater  line.`;
        compare(body, 'a  b', 'a b', false);
        compare(body, 'Later  line', 'Later line', false);
      }
    });

    test(`${ending} ${marker} a label disambiguates a leading raw tag sample`, () => {
      for (const opener of ['<pre>', '\n<textarea>', 'a  line\n<script>', 'style\n<style>']) {
        const tail = `${opener}\na  b\n${marker}\nAfter  prose.`;
        compare(adjacent + tail, 'After  prose', 'After prose', false);
        compare(labelled + tail, 'After  prose', 'After prose', true);
        compare(adjacent + tail, 'a  b', 'a b', false);
        compare(labelled + tail, 'a  b', 'a b', false);
      }
    });

    test(`${ending} ${marker} neither a later label nor an indented end tag can release earlier code`, () => {
      for (const tail of [`\na  b\n\n${marker}html\n<pre>\n${marker}`, `a  b\n<pre>\n${marker}\n\n    </pre>`]) {
        compare(adjacent + tail, 'a  b', 'a b', false);
      }
    });

    test(`${ending} ${marker} protects literals in both readings until they agree again`, () => {
      const start = `${adjacent}Intro.\n<pre>\n${marker}\n`;
      for (const sample of [
        `${other}html\n</pre>\na  b\n${other}`,
        '<textarea>\n</pre>\na  b\n</textarea>',
        'Show `</pre> a  b` here.',
      ]) {
        const body = `${start}${sample}\nAfter  prose.`;
        compare(body, 'a  b', 'a b', false);
        compare(body, 'After  prose', 'After prose', true);
      }
    });

    test(`${ending} ${marker} a labelled example can span the competing bare closer`, () => {
      const body = `${adjacent}a  b\n${other}html\n${marker}\nc  d\n${other}\nAfter  prose.`;
      compare(body, 'a  b', 'a b', false);
      compare(body, 'c  d', 'c d', false);
      compare(body, 'After  prose', 'After prose', true);
    });

    test(`${ending} ${marker} keeps raw content strict across blanks on both sides of a marker`, () => {
      for (const tag of ['pre', 'textarea', 'script', 'style']) {
        for (const intro of ['\n', 'Introduction.\n', 'Start\n    continued\n    ']) {
          const raw = `${adjacent}${intro}<${tag}>\n${marker}\n\na  b\n</${tag}>`;
          compare(raw, 'a  b', 'a b', false);
          compare(raw, '\n\na  b', '\n \na  b', false);
          compare(`${raw}\nAfter  prose.`, 'After  prose', 'After prose', true);
        }
      }
    });

    test(`${ending} ${marker} preserves a possible code prefix and folds unambiguous prose`, () => {
      for (const intro of ['After  prose.\n', '\nAfter  prose.\n\n', 'After  prose.\n    continued\n    ']) {
        for (const gap of ['', '\n']) {
          const body = `${adjacent}${intro}<pre>\n${marker}\n${gap}a  b\n</pre>`;
          compare(body, 'After  prose', 'After prose', false);
          compare(body.slice(adjacent.length), 'After  prose', 'After prose', true);
          compare(body, 'a  b', 'a b', false);
        }
      }
    });

    test(`${ending} ${marker} recognizes raw endings after another literal marker or indentation`, () => {
      for (const tail of [`${marker}\n</PRE>`, '\n    </pre>', 'value</pre>', 'a <!-- note -->\n</pre>']) {
        const body = `${adjacent}Some  prose.\n<pre>\n${marker}\n\na  b\n${tail}\nEnd  prose.`;
        compare(body, 'a  b', 'a b', false);
        compare(body, 'Some  prose', 'Some prose', false);
        compare(body, 'End  prose', 'End prose', true);
      }
    });

    test(`${ending} ${marker} releases immediate prose after a labelled raw tag sample`, () => {
      for (const suffix of [
        '', '\nUse `</pre>` here.', '\n<!-- </pre> -->', '\nSee [x](</pre>).', '\n\\</pre>',
        `\n${other}html\n</pre>\n${other}`, `\n${marker}\n</pre>\n${marker}`,
      ]) {
        const body = `${labelled}alpha\n<pre>\n${marker}\nAfter  prose.${suffix}`;
        compare(body, 'After  prose', 'After prose', true);
        compare(body.replace('alpha', 'a  b'), 'a  b', 'a b', false);
      }
    });

    test(`${ending} ${marker} protects leading code before an info marker in a blank-leading fence`, () => {
      for (const sample of [`${marker}html\n<p>x</p>`, `${marker}js\nconst x = 1;`, `${other}js\nb\n${other}`]) {
        const body = `${adjacent}\na  b\n\n${sample}\n${marker}`;
        compare(body, 'a  b', 'a b', false);
        compare(`${body}\nAfter  prose.`, 'After  prose', 'After prose', true);
      }
    });

    test(`${ending} ${marker} keeps a second raw block strict through literal markers or end of input`, () => {
      for (const tag of ['pre', 'textarea', 'script', 'style']) {
        for (const tail of ['', `\n${marker}\n</${tag}>`]) {
          for (const gap of ['', '\n']) {
            compare(`${adjacent}<${tag}>\n${marker}\n${gap}a  b${tail}`, 'a  b', 'a b', false);
          }
        }
      }
    });

    test(`${ending} ${marker} ignores other marker styles and info strings inside a real fence`, () => {
      for (const sample of [`${other}\nb`, `${other}js\nconst x = 1;\n${other}`, `${marker}js\nconst x = 1;`]) {
        const body = `${adjacent}a  b\n\n${sample}\n${marker}\n\nAfter  prose.`;
        compare(body, 'a  b', 'a b', false);
        compare(body, 'After  prose', 'After prose', true);
      }
    });

    test(`${ending} ${marker} does not pair tag examples on opposite sides of a genuine closer`, () => {
      const body = `${adjacent}Show \`sample\ninline <pre>\`\na  b\n${marker}\n\nAfter  prose.\n\nUse \`</pre>\` here.`;
      compare(body, 'a  b', 'a b', false);
      compare(body, 'After  prose', 'After prose', true);
    });
  }

  test(`${ending} keeps angle destinations literal on indented paragraph continuations`, () => {
    for (const indent of ['    ', '\t', '  \t', '     ']) {
      for (const tag of ['pre', 'textarea', 'script', 'style']) {
        for (const wrap of ['', '\n  ']) {
          const link = `See [x](\n${indent}<${tag}>${wrap}).`;
          compare(`${link}\n\nAfter  prose.`, 'After  prose', 'After prose', true);
          compare(`${link} <${tag}>a  b</${tag}>`, 'a  b', 'a b', false);
        }
      }
    }
  });

  test(`${ending} an interrupted or incomplete link cannot swallow raw content`, () => {
    for (const link of ['See [x](\n<pre>)', 'See [x](\n   <pre>)', 'See [x](\n    <pre>', 'See [x]\\(\n    <pre>)']) {
      compare(`${link}\na  b\n</pre>`, 'a  b', 'a b', false);
    }
  });

  test(`${ending} keeps an angle destination literal across a wrapped closing parenthesis`, () => {
    for (const indent of ['', '  ', '\t']) {
      compare(`See [x](<pre>\n${indent}).\n\nAfter  prose.`, 'After  prose', 'After prose', true);
    }
  });

  test(`${ending} a real thematic break still interrupts an unmatched span`, () => {
    for (const separator of ['***', '_ _ _', '-\t-\t-']) {
      compare(`See \`example\n${separator}\nsample <pre>\na  b\n</pre>\nEnd \``, 'a  b', 'a b', false);
    }
  });

  test(`${ending} empty list items cannot interrupt wrapped code or comments`, () => {
    for (const empty of ['+', '+ ', '* \t', '1. ', '1)\t', '   +  \t']) {
      const span = 'Show `a  b\n' + empty + '\nsample <pre>`.\n\nAfter  prose.';
      const comment = 'Show <!-- start\n' + empty + '\nsample <pre>\nend -->.\n\nAfter  prose.';
      compare(span, 'a  b', 'a b', false);
      compare(span, 'After  prose', 'After prose', true);
      compare(comment, 'After  prose', 'After prose', true);
    }
    for (const boundary of ['+ item', '*\titem', '1. item', '1) item', '>', '- ']) {
      const body = 'Show `a  b\n' + boundary + '\nsample <pre>`.\nc  d\n</pre>';
      compare(body, 'a  b', 'a b', true);
      compare(body, 'c  d', 'c d', false);
    }
  });

  test(`${ending} mixed punctuation continues wrapped code and comments`, () => {
    for (const separator of ['*-*', '_*_', '-_-']) {
      const span = `See \`a  b\n${separator}\nsample <pre>\`.\n\nAfter  prose.`;
      const comment = `See <!-- start\n${separator}\nsample <pre>\nend -->.\n\nAfter  prose.`;
      compare(span, 'a  b', 'a b', false);
      compare(span, 'After  prose', 'After prose', true);
      compare(comment, 'After  prose', 'After prose', true);
    }
  });
}
