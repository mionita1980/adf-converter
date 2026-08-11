'use strict';

const { JSONTransformer } = require('@atlaskit/editor-json-transformer');
const { MarkdownTransformer } = require('@atlaskit/editor-markdown-transformer');
const { adfMarkdownSerializer } = require('./adf2md');

/**
 * `defaultSchema` lives at the package root in older @atlaskit/adf-schema
 * releases and under the `/schema-default` subpath in newer ones (v40+).
 * Try both so the tool isn't pinned to one line of releases.
 */
function resolveDefaultSchema() {
  for (const specifier of ['@atlaskit/adf-schema/schema-default', '@atlaskit/adf-schema']) {
    try {
      const mod = require(specifier);
      if (mod && mod.defaultSchema) return mod.defaultSchema;
    } catch (err) {
      if (err.code !== 'MODULE_NOT_FOUND' && err.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') {
        throw err;
      }
    }
  }
  throw new Error(
    'Could not load `defaultSchema` from @atlaskit/adf-schema. ' +
      'Check that the package is installed and its version is supported.'
  );
}

// Transformers are stateless, so build them once per process.
let cached = null;
function getTransformers() {
  if (!cached) {
    cached = {
      json: new JSONTransformer(),
      markdown: new MarkdownTransformer(resolveDefaultSchema()),
    };
  }
  return cached;
}

/**
 * Convert a Markdown string into an ADF document.
 *
 * @param {string} markdown
 * @returns {object} { version: 1, type: 'doc', content: [...] }
 */
function markdownToAdf(markdown) {
  if (typeof markdown !== 'string') {
    throw new TypeError(`Expected a string of Markdown, received ${typeof markdown}`);
  }
  const { json, markdown: md } = getTransformers();
  return json.encode(md.parse(markdown));
}

/**
 * Convert an ADF document into Markdown.
 *
 * Atlaskit provides no reverse transformer -- MarkdownTransformer.encode()
 * throws "This is not implemented yet" -- so this parses the ADF into a
 * ProseMirror node and runs it through our own serializer.
 *
 * @param {object|string} adf ADF document, or a JSON string of one.
 * @param {object} [options]
 * @param {boolean} [options.tightLists=true] Omit blank lines between list items.
 * @returns {string} Markdown
 */
function adfToMarkdown(adf, options = {}) {
  let doc = adf;

  if (typeof doc === 'string') {
    try {
      doc = JSON.parse(doc);
    } catch (err) {
      throw new SyntaxError(`Input is not valid JSON: ${err.message}`);
    }
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new TypeError('Expected an ADF document object.');
  }
  if (doc.type !== 'doc') {
    throw new TypeError(`Expected an ADF document with type "doc", received "${doc.type}".`);
  }

  const { json } = getTransformers();
  let pmNode;
  try {
    pmNode = json.parse(doc);
  } catch (err) {
    throw new Error(`Could not parse ADF document: ${err.message}`);
  }

  return adfMarkdownSerializer.serialize(pmNode, {
    tightLists: options.tightLists !== false,
  });
}

/**
 * Guess whether a chunk of input is ADF or Markdown.
 * ADF is always a JSON object with type "doc"; anything else is Markdown.
 *
 * @param {string} source
 * @returns {'adf'|'markdown'}
 */
function detectFormat(source) {
  const trimmed = String(source).trim();
  if (!trimmed.startsWith('{')) return 'markdown';
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && parsed.type === 'doc' ? 'adf' : 'markdown';
  } catch {
    return 'markdown';
  }
}

module.exports = { markdownToAdf, adfToMarkdown, detectFormat, resolveDefaultSchema };
