'use strict';

const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { markdownToAdf, adfToMarkdown, detectFormat } = require('../src/convert');

const CLI = path.join(__dirname, '..', 'bin', 'adfconv.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'adfconv-'));

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}\n        ${err.message}`);
    process.exitCode = 1;
  }
}
function run(args, options = {}) {
  return execFileSync(process.execPath, [CLI, ...args], { encoding: 'utf8', ...options });
}

console.log('markdown -> adf:');

test('produces a valid ADF doc envelope', () => {
  const adf = markdownToAdf('# Title');
  assert.strictEqual(adf.version, 1);
  assert.strictEqual(adf.type, 'doc');
  assert.strictEqual(adf.content[0].type, 'heading');
  assert.strictEqual(adf.content[0].attrs.level, 1);
});

test('maps inline marks', () => {
  const adf = markdownToAdf('**bold** and _em_ and `code`');
  const marks = adf.content[0].content.flatMap((n) => (n.marks || []).map((m) => m.type));
  assert.deepStrictEqual(marks, ['strong', 'em', 'code']);
});

test('maps block nodes', () => {
  const md = '- a\n- b\n\n> quote\n\n```js\nlet x;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |';
  const types = markdownToAdf(md).content.map((n) => n.type);
  assert.deepStrictEqual(types, ['bulletList', 'blockquote', 'codeBlock', 'table']);
});

test('preserves code block language', () => {
  assert.strictEqual(markdownToAdf('```python\nx = 1\n```').content[0].attrs.language, 'python');
});

test('rejects non-string input', () => {
  assert.throws(() => markdownToAdf(null), TypeError);
});

console.log('adf -> markdown:');

test('serialises headings and marks', () => {
  const md = adfToMarkdown(markdownToAdf('## Sub\n\n**b** _i_ `c` ~~s~~'));
  assert.match(md, /^## Sub/m);
  assert.match(md, /\*\*b\*\* _i_ `c` ~~s~~/);
});

test('serialises tight lists by default', () => {
  assert.strictEqual(adfToMarkdown(markdownToAdf('- a\n- b')).trim(), '- a\n- b');
});

test('loose lists when tightLists is false', () => {
  const md = adfToMarkdown(markdownToAdf('- a\n- b'), { tightLists: false });
  assert.match(md, /- a\n\n- b/);
});

test('serialises ordered lists with start offset', () => {
  assert.match(adfToMarkdown(markdownToAdf('3. c\n4. d')), /3\. c/);
});

test('serialises tables as GFM pipe tables', () => {
  const md = adfToMarkdown(markdownToAdf('| a | b |\n|---|---|\n| 1 | 2 |'));
  assert.match(md, /\| a \| b \|/);
  assert.match(md, /\| --- \| --- \|/);
  assert.match(md, /\| 1 \| 2 \|/);
});

test('escapes pipes inside table cells', () => {
  const adf = {
    version: 1,
    type: 'doc',
    content: [{
      type: 'table',
      content: [{
        type: 'tableRow',
        content: [{
          type: 'tableCell',
          attrs: {},
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a|b' }] }],
        }],
      }],
    }],
  };
  assert.match(adfToMarkdown(adf), /a\\\|b/);
});

test('serialises panels as labelled blockquotes', () => {
  const adf = {
    version: 1, type: 'doc',
    content: [{
      type: 'panel', attrs: { panelType: 'warning' },
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Careful.' }] }],
    }],
  };
  assert.match(adfToMarkdown(adf), /> \*\*WARNING:\*\* Careful\./);
});

test('serialises task lists as checkboxes', () => {
  const adf = {
    version: 1, type: 'doc',
    content: [{
      type: 'taskList', attrs: { localId: 't' },
      content: [
        { type: 'taskItem', attrs: { localId: 'a', state: 'DONE' }, content: [{ type: 'text', text: 'done' }] },
        { type: 'taskItem', attrs: { localId: 'b', state: 'TODO' }, content: [{ type: 'text', text: 'todo' }] },
      ],
    }],
  };
  const md = adfToMarkdown(adf);
  assert.match(md, /- \[x\] done/);
  assert.match(md, /- \[ \] todo/);
});

test('serialises mentions, status and dates as text', () => {
  const adf = {
    version: 1, type: 'doc',
    content: [{
      type: 'paragraph',
      content: [
        { type: 'mention', attrs: { id: '1', text: '@Alice' } },
        { type: 'text', text: ' ' },
        { type: 'status', attrs: { text: 'DONE', color: 'green' } },
        { type: 'text', text: ' ' },
        { type: 'date', attrs: { timestamp: '1740787200000' } },
      ],
    }],
  };
  assert.match(adfToMarkdown(adf), /@Alice DONE 2025-03-01/);
});

test('accepts a JSON string as input', () => {
  assert.match(adfToMarkdown(JSON.stringify(markdownToAdf('# S'))), /# S/);
});

test('rejects malformed JSON and non-doc input', () => {
  assert.throws(() => adfToMarkdown('{oops'), SyntaxError);
  assert.throws(() => adfToMarkdown({ type: 'paragraph' }), TypeError);
  assert.throws(() => adfToMarkdown(null), TypeError);
});

console.log('round trip:');

test('markdown survives md -> adf -> md unchanged', () => {
  const md = [
    '# Title',
    '',
    'Some **bold**, _em_, `code`, ~~struck~~ and a [link](https://x.com).',
    '',
    '- one',
    '- two',
    '',
    '> quoted',
    '',
    '```js',
    'const x = 1;',
    '```',
    '',
    '| a | b |',
    '| --- | --- |',
    '| 1 | 2 |',
    '',
    '---',
  ].join('\n');
  assert.strictEqual(adfToMarkdown(markdownToAdf(md)).trim(), md.trim());
});

test('adf survives adf -> md -> adf unchanged', () => {
  const original = markdownToAdf('# H\n\ntext with **bold**\n\n- a\n- b');
  const again = markdownToAdf(adfToMarkdown(original));
  assert.deepStrictEqual(again, original);
});

console.log('detectFormat:');

test('identifies adf and markdown', () => {
  assert.strictEqual(detectFormat('{"version":1,"type":"doc","content":[]}'), 'adf');
  assert.strictEqual(detectFormat('# Heading'), 'markdown');
  assert.strictEqual(detectFormat('{"type":"paragraph"}'), 'markdown');
  assert.strictEqual(detectFormat('{ not json'), 'markdown');
});

console.log('cli:');

test('converts a markdown file to adf', () => {
  const file = path.join(tmp, 'in.md');
  fs.writeFileSync(file, '# Hi');
  assert.strictEqual(JSON.parse(run([file])).content[0].content[0].text, 'Hi');
});

test('converts an adf file back to markdown', () => {
  const file = path.join(tmp, 'in.json');
  fs.writeFileSync(file, JSON.stringify(markdownToAdf('# Reverse')));
  assert.strictEqual(run([file]).trim(), '# Reverse');
});

test('auto-detects direction from stdin', () => {
  assert.strictEqual(JSON.parse(run([], { input: '## Piped' })).content[0].attrs.level, 2);
  const adf = JSON.stringify(markdownToAdf('## Piped back'));
  assert.strictEqual(run([], { input: adf }).trim(), '## Piped back');
});

test('--to md forces markdown output from markdown input', () => {
  assert.strictEqual(run(['--to', 'md'], { input: '# Norm' }).trim(), '# Norm');
});

test('--to adf passes adf input through', () => {
  const adf = JSON.stringify(markdownToAdf('# Same'));
  assert.deepStrictEqual(JSON.parse(run(['--to', 'adf'], { input: adf })), JSON.parse(adf));
});

test('cli round trips through a pipe', () => {
  const adf = run([], { input: '# Pipe **me**\n\n- x\n- y' });
  assert.strictEqual(run([], { input: adf }).trim(), '# Pipe **me**\n\n- x\n- y');
});

test('--loose-lists adds blank lines between items', () => {
  const adf = JSON.stringify(markdownToAdf('- a\n- b'));
  assert.match(run(['--loose-lists'], { input: adf }), /- a\n\n- b/);
});

test('writes to --output', () => {
  const src = path.join(tmp, 'out-src.md');
  const dest = path.join(tmp, 'out.json');
  fs.writeFileSync(src, 'hello');
  run([src, '-o', dest]);
  assert.strictEqual(JSON.parse(fs.readFileSync(dest, 'utf8')).type, 'doc');
});

test('--compact emits single-line JSON', () => {
  assert.strictEqual(run(['--compact'], { input: '# A\n\n# B' }).trim().split('\n').length, 1);
});

test('--indent controls pretty width', () => {
  assert.ok(run(['--indent', '4'], { input: '# A' }).includes('\n    "version"'));
});

test('strips a UTF-8 BOM', () => {
  assert.strictEqual(JSON.parse(run([], { input: '\uFEFF# Clean' })).content[0].content[0].text, 'Clean');
});

test('invalid --to exits 2', () => {
  try {
    run(['--to', 'xml'], { input: '# A', stdio: 'pipe' });
    assert.fail('expected non-zero exit');
  } catch (err) {
    assert.strictEqual(err.status, 2);
    assert.match(err.stderr, /--to must be/);
  }
});

test('missing file exits 2 with a message on stderr', () => {
  try {
    run([path.join(tmp, 'nope.md')], { stdio: 'pipe' });
    assert.fail('expected non-zero exit');
  } catch (err) {
    assert.strictEqual(err.status, 2);
    assert.match(err.stderr, /file not found/);
  }
});

test('bad --indent exits 2', () => {
  try {
    run(['--indent', 'x'], { input: '# A', stdio: 'pipe' });
    assert.fail('expected non-zero exit');
  } catch (err) {
    assert.strictEqual(err.status, 2);
  }
});

test('--help mentions both directions', () => {
  assert.match(run(['--help']), /both directions/);
});

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} passed`);
