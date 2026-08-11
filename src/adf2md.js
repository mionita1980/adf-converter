'use strict';

const { MarkdownSerializer, MarkdownSerializerState } = require('prosemirror-markdown');

/**
 * Atlaskit ships no ADF -> Markdown path: MarkdownTransformer.encode() is a stub that throws "This is not implemented yet".
 * So we use ADF JSON -> JSONTransformer.parse() -> ProseMirror node -> this serializer
 * and reuse prosemirror-markdown's escaping/wrapping remapped onto ADF's node and mark names (bulletList, not bullet_list) plus table support, which prosemirror-markdown doesn't provide at all.
 */

// Pick a backtick run long enough to fence any backticks inside inline code.
function backticksFor(node, side) {
  const ticks = /`+/g;
  let len = 0;
  if (node.isText) {
    let m;
    while ((m = ticks.exec(node.text))) {
      len = Math.max(len, m[0].length);
    }
  }
  let result = len > 0 && side > 0 ? ' `' : '`';
  for (let i = 0; i < len; i++) result += '`';
  if (len > 0 && side < 0) result += ' ';
  return result;
}

function inlineFallback(state, text) {
  if (text) state.text(text, false);
}

const nodes = {
  paragraph(state, node) {
    state.renderInline(node);
    state.closeBlock(node);
  },

  text(state, node) {
    state.text(node.text);
  },

  heading(state, node) {
    state.write(`${state.repeat('#', node.attrs.level || 1)} `);
    state.renderInline(node);
    state.closeBlock(node);
  },

  blockquote(state, node) {
    state.wrapBlock('> ', null, node, () => state.renderContent(node));
  },

  codeBlock(state, node) {
    state.write(`\`\`\`${node.attrs.language || ''}\n`);
    state.text(node.textContent, false);
    state.ensureNewLine();
    state.write('```');
    state.closeBlock(node);
  },

  bulletList(state, node) {
    state.renderList(node, '  ', () => '- ');
  },

  orderedList(state, node) {
    const start = node.attrs.order == null ? 1 : node.attrs.order;
    const maxWidth = String(start + node.childCount - 1).length;
    const space = state.repeat(' ', maxWidth + 2);
    state.renderList(node, space, (i) => {
      const label = String(start + i);
      return `${state.repeat(' ', maxWidth - label.length)}${label}. `;
    });
  },

  listItem(state, node) {
    state.renderContent(node);
  },

  rule(state, node) {
    state.write('---');
    state.closeBlock(node);
  },

  hardBreak(state, node, parent, index) {
    for (let i = index + 1; i < parent.childCount; i++) {
      if (parent.child(i).type !== node.type) {
        state.write('\\\n');
        return;
      }
    }
  },

  // --- ADF-specific blocks -------------------------------------------------

  // Markdown has no panel. A blockquote with a bold label is the closest readable equivalent; the panelType attribute is preserved as that label.
  panel(state, node) {
    const type = String(node.attrs.panelType || 'info').toUpperCase();
    state.wrapBlock('> ', null, node, () => {
      state.write(`**${type}:** `);
      state.renderContent(node);
    });
  },

  expand(state, node) {
    state.write(`<details><summary>${node.attrs.title || 'Details'}</summary>\n\n`);
    state.renderContent(node);
    state.ensureNewLine();
    state.write('</details>');
    state.closeBlock(node);
  },

  taskList(state, node) {
    state.renderList(node, '  ', (i) =>
      node.child(i).attrs.state === 'DONE' ? '- [x] ' : '- [ ] '
    );
  },

  taskItem(state, node) {
    state.renderInline(node);
    state.closeBlock(node);
  },

  decisionList(state, node) {
    state.renderList(node, '  ', () => '- ');
  },

  decisionItem(state, node) {
    state.renderInline(node);
    state.closeBlock(node);
  },

  mediaSingle(state, node) {
    state.renderContent(node);
  },

  mediaGroup(state, node) {
    state.renderContent(node);
  },

  media(state, node) {
    const { url, id, alt, collection } = node.attrs || {};
    const target = url || (id ? `media:${id}${collection ? `?collection=${collection}` : ''}` : '');
    state.write(`![${alt || ''}](${target})`);
    state.closeBlock(node);
  },

  mediaInline(state, node) {
    const { url, id, alt } = node.attrs || {};
    state.write(`![${alt || ''}](${url || (id ? `media:${id}` : '')})`);
  },

  image(state, node) {
    const { src, alt, title } = node.attrs || {};
    state.write(`![${alt || ''}](${src || ''}${title ? ` "${title}"` : ''})`);
  },

  caption(state, node) {
    state.renderInline(node);
    state.closeBlock(node);
  },

  blockCard(state, node) {
    const url = (node.attrs && node.attrs.url) || '';
    state.write(url ? `<${url}>` : '');
    state.closeBlock(node);
  },

  embedCard(state, node) {
    nodes.blockCard(state, node);
  },

  layoutSection(state, node) {
    state.renderContent(node);
  },

  layoutColumn(state, node) {
    state.renderContent(node);
  },

  // --- ADF-specific inline -------------------------------------------------

  mention(state, node) {
    const a = node.attrs || {};
    inlineFallback(state, a.text || (a.id ? `@${a.id}` : ''));
  },

  emoji(state, node) {
    const a = node.attrs || {};
    inlineFallback(state, a.text || a.shortName || '');
  },

  date(state, node) {
    const ts = node.attrs && node.attrs.timestamp;
    const n = Number(ts);
    inlineFallback(state, Number.isFinite(n) ? new Date(n).toISOString().slice(0, 10) : String(ts || ''));
  },

  status(state, node) {
    inlineFallback(state, (node.attrs && node.attrs.text) || '');
  },

  inlineCard(state, node) {
    const url = (node.attrs && node.attrs.url) || '';
    if (url) state.write(`<${url}>`);
  },

  placeholder(state, node) {
    inlineFallback(state, (node.attrs && node.attrs.text) || '');
  },

  // --- Tables --------------------------------------------------------------
  // prosemirror-markdown has no table support, so create GFM pipe tables.
  table(state, node) {
    const rows = [];
    node.forEach((row) => {
      const cells = [];
      let isHeaderRow = row.childCount > 0;
      row.forEach((cell) => {
        if (cell.type.name !== 'tableHeader') isHeaderRow = false;
        cells.push(serializeCell(state, cell));
      });
      rows.push({ cells, isHeaderRow });
    });

    if (rows.length === 0) return;

    const width = rows.reduce((max, r) => Math.max(max, r.cells.length), 0);
    const pad = (cells) => {
      const out = cells.slice();
      while (out.length < width) out.push('');
      return out;
    };
    const line = (cells) => `| ${pad(cells).join(' | ')} |`;

    // GFM requires a header row. If the ADF table has none, create a blank one so the remaining rows still parse as a table.
    let body = rows;
    let header = new Array(width).fill('');
    if (rows[0].isHeaderRow) {
      header = rows[0].cells;
      body = rows.slice(1);
    }

    state.write(line(header));
    state.ensureNewLine();
    state.write(`|${' --- |'.repeat(width)}`);
    state.ensureNewLine();
    for (const row of body) {
      state.write(line(row.cells));
      state.ensureNewLine();
    }
    state.closeBlock(node);
  },
};

// Render one cell to a single line: pipes escaped, newlines collapsed.
function serializeCell(state, cell) {
  const sub = new MarkdownSerializerState(state.nodes, state.marks, state.options || {});
  cell.forEach((child) => {
    if (child.isTextblock) {
      sub.renderInline(child);
      sub.closeBlock(child);
    } else {
      sub.render(child, cell, 0);
    }
  });
  return sub.out.replace(/\|/g, '\\|').replace(/\s*\n+\s*/g, ' ').trim();
}

const marks = {
  strong: { open: '**', close: '**', mixable: true, expelEnclosingWhitespace: true },
  em: { open: '_', close: '_', mixable: true, expelEnclosingWhitespace: true },
  strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
  // No Markdown equivalent — fall back to HTML, which renderers accept.
  underline: { open: '<u>', close: '</u>', mixable: true, expelEnclosingWhitespace: true },
  subsup: {
    open: (_state, mark) => (mark.attrs.type === 'sub' ? '<sub>' : '<sup>'),
    close: (_state, mark) => (mark.attrs.type === 'sub' ? '</sub>' : '</sup>'),
    mixable: true,
  },
  link: {
    open(state, mark, parent, index) {
      state.inAutolink = isPlainURL(mark, parent, index);
      return state.inAutolink ? '<' : '[';
    },
    close(state, mark) {
      const autolink = state.inAutolink;
      state.inAutolink = undefined;
      if (autolink) return '>';
      const href = mark.attrs.href || '';
      const title = mark.attrs.title ? ` "${mark.attrs.title.replace(/"/g, '\\"')}"` : '';
      return `](${href.replace(/[()]/g, '\\$&')}${title})`;
    },
    mixable: true,
  },
  code: {
    open(_state, _mark, parent, index) {
      return backticksFor(parent.child(index), -1);
    },
    close(_state, _mark, parent, index) {
      return backticksFor(parent.child(index - 1), 1);
    },
    escape: false,
  },
  // Colour and layout marks have no Markdown representation; drop them.
  textColor: { open: '', close: '', mixable: true },
  backgroundColor: { open: '', close: '', mixable: true },
  annotation: { open: '', close: '', mixable: true },
  alignment: { open: '', close: '', mixable: true },
  indentation: { open: '', close: '', mixable: true },
  fontSize: { open: '', close: '', mixable: true },
  border: { open: '', close: '', mixable: true },
};

function isPlainURL(mark, parent, index) {
  if (mark.attrs.title || !/^\w+:/.test(mark.attrs.href || '')) return false;
  const content = parent.child(index);
  if (!content.isText || content.text !== mark.attrs.href || content.marks[content.marks.length - 1] !== mark) {
    return false;
  }
  return index === parent.childCount - 1 || !mark.isInSet(parent.child(index + 1).marks);
}

const adfMarkdownSerializer = new MarkdownSerializer(nodes, marks);

module.exports = { adfMarkdownSerializer, nodes, marks };
