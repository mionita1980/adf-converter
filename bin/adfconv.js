#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { parseArgs } = require('util');

const { markdownToAdf, adfToMarkdown, detectFormat } = require('../src/convert');
const pkg = require('../package.json');

const USAGE = `
${pkg.name} — convert between Markdown and Atlassian Document Format (ADF)

Usage:
  adfconv [options] [file]

Converts in both directions. The input format is detected automatically: JSON with type "doc" is treated as ADF, anything else as Markdown.

Arguments:
  file                 File to convert. Use "-" or omit to read stdin.

Options:
  -t, --to <format>    Force output format: "adf" or "md". Overrides detection.
  -o, --output <file>  Write to this file instead of stdout.
  -c, --compact        Minify JSON output (ADF only; default is pretty-printed).
  -i, --indent <n>     Indent width for pretty JSON. Default: 2.
      --loose-lists    Put blank lines between list items (Markdown output only).
  -h, --help           Show this help.
  -v, --version        Show version.

Examples:
  adfconv notes.md                    # Markdown -> ADF
  adfconv notes.adf.json              # ADF -> Markdown
  adfconv notes.md -o notes.json      # write to a file
  cat doc.json | adfconv              # ADF -> Markdown from stdin
  adfconv notes.md --to md            # normalise Markdown via a round trip
  adfconv doc.json | adfconv --to adf  # round trip back to ADF
`.trim();

function fail(message, code = 1) {
  process.stderr.write(`adfconv: ${message}\n`);
  process.exit(code);
}

function main() {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        to: { type: 'string', short: 't' },
        output: { type: 'string', short: 'o' },
        compact: { type: 'boolean', short: 'c', default: false },
        indent: { type: 'string', short: 'i', default: '2' },
        'loose-lists': { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
        version: { type: 'boolean', short: 'v', default: false },
      },
    });
  } catch (err) {
    fail(`${err.message}\nRun adfconv --help for usage.`, 2);
  }

  const { values, positionals } = parsed;

  if (values.help) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  if (values.version) {
    process.stdout.write(`${pkg.version}\n`);
    return;
  }
  if (positionals.length > 1) {
    fail(`expected at most one input file, received ${positionals.length}.`, 2);
  }

  const indent = Number(values.indent);
  if (!Number.isInteger(indent) || indent < 0 || indent > 10) {
    fail(`--indent must be an integer between 0 and 10, received "${values.indent}".`, 2);
  }

  // Normalise the --to alias set.
  let target = null;
  if (values.to !== undefined) {
    const t = String(values.to).toLowerCase();
    if (['adf', 'json'].includes(t)) target = 'adf';
    else if (['md', 'markdown'].includes(t)) target = 'markdown';
    else fail(`--to must be "adf" or "md", received "${values.to}".`, 2);
  }

  const input = positionals[0];
  let source;

  if (!input || input === '-') {
    if (process.stdin.isTTY) {
      fail('no input. Pass a file path or pipe data into stdin. See --help.', 2);
    }
    try {
      source = fs.readFileSync(0, 'utf8');
    } catch (err) {
      if (err.code === 'EAGAIN') fail('no input available on stdin. See --help.', 2);
      throw err;
    }
  } else {
    try {
      source = fs.readFileSync(path.resolve(input), 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') fail(`file not found: ${input}`, 2);
      if (err.code === 'EISDIR') fail(`${input} is a directory, not a file.`, 2);
      if (err.code === 'EACCES') fail(`permission denied reading ${input}`, 2);
      throw err;
    }
  }

  // Strip a UTF-8 BOM; both parsers treat it as literal content otherwise.
  source = source.replace(/^\uFEFF/, '');

  // If --to wasn't given, the output format is the opposite of the input's.
  const inputFormat = detectFormat(source);
  if (!target) target = inputFormat === 'adf' ? 'markdown' : 'adf';

  let result;
  try {
    if (target === 'adf') {
      const adf = inputFormat === 'adf' ? JSON.parse(source) : markdownToAdf(source);
      result = values.compact ? JSON.stringify(adf) : JSON.stringify(adf, null, indent);
    } else {
      const adf = inputFormat === 'adf' ? source : markdownToAdf(source);
      result = adfToMarkdown(adf, { tightLists: !values['loose-lists'] });
    }
  } catch (err) {
    fail(`conversion failed: ${err.message}`);
  }

  const out = result.endsWith('\n') ? result : `${result}\n`;

  if (values.output) {
    try {
      fs.writeFileSync(path.resolve(values.output), out, 'utf8');
    } catch (err) {
      fail(`could not write ${values.output}: ${err.message}`);
    }
  } else {
    process.stdout.write(out);
  }
}

main();
