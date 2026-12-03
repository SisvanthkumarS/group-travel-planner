// A small, safe Markdown reader for AI chat answers. It builds a tree that
// React renders as elements, so no HTML string is ever injected. It covers
// what the assistant writes: headings, paragraphs, bullet and numbered lists
// (one level of nesting), quotes, code, rules, tables, **bold**, *italic*,
// `code` and http(s) links. Anything else stays plain text.

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: Inline[] }
  | { type: 'em'; children: Inline[] }
  | { type: 'code'; text: string }
  | { type: 'link'; href: string; children: Inline[] }
  | { type: 'break' };

export type ListItem = { content: Inline[]; children: Block[] };

export type Block =
  | { type: 'heading'; level: number; content: Inline[] }
  | { type: 'paragraph'; content: Inline[] }
  | { type: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | { type: 'quote'; children: Block[] }
  | { type: 'code'; text: string }
  | { type: 'rule' }
  | {
      type: 'table';
      header: Inline[][];
      align: ('left' | 'center' | 'right' | null)[];
      rows: Inline[][][];
    };

// Inline

const INLINE = new RegExp(
  [
    /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/.source, // 1,2 code
    /\*\*(?=\S)([\s\S]*?\S)\*\*/.source, // 3 strong
    /__(?=\S)([\s\S]*?\S)__(?!\w)/.source, // 4 strong
    /\*(?=[^\s*])([^*\n]*?[^\s*])\*/.source, // 5 em
    /(?<![\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?!\w)/.source, // 6 em
    /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/.source, // 7,8 link
    /(https?:\/\/[^\s<]*[^\s<.,;:!?)\]'"*_])/.source, // 9 bare url
  ].join('|'),
);

export function parseInline(source: string): Inline[] {
  const nodes: Inline[] = [];
  const pushText = (text: string) => {
    if (!text) return;
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      if (i > 0) nodes.push({ type: 'break' });
      if (!line) return;
      const last = nodes.at(-1);
      if (last?.type === 'text') last.text += line;
      else nodes.push({ type: 'text', text: line });
    });
  };
  let rest = source;
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m) {
      pushText(rest);
      break;
    }
    pushText(rest.slice(0, m.index));
    if (m[2] !== undefined) nodes.push({ type: 'code', text: m[2].trim() });
    else if (m[3] !== undefined || m[4] !== undefined)
      nodes.push({ type: 'strong', children: parseInline(m[3] ?? m[4]) });
    else if (m[5] !== undefined || m[6] !== undefined)
      nodes.push({ type: 'em', children: parseInline(m[5] ?? m[6]) });
    else if (m[7] !== undefined)
      nodes.push({ type: 'link', href: m[8], children: parseInline(m[7]) });
    else
      nodes.push({
        type: 'link',
        href: m[9],
        children: [{ type: 'text', text: m[9] }],
      });
    rest = rest.slice(m.index + m[0].length);
  }
  return nodes;
}

// Blocks

const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^ {0,3}([-*_])(\s*\1){2,}\s*$/;
const FENCE = /^ {0,3}(```|~~~)/;
const QUOTE = /^ {0,3}>\s?/;
const ITEM = /^(\s*)([-*+•]|\d{1,9}[.)])\s+(.*)$/;
const TABLE_DIVIDER = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

const indentOf = (s: string) => s.replace(/\t/g, '    ').length;

function cells(line: string): string[] {
  let row = line.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1);
  return row.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

function startsBlock(line: string, next: string | undefined): boolean {
  return (
    HEADING.test(line) ||
    RULE.test(line) ||
    FENCE.test(line) ||
    QUOTE.test(line) ||
    ITEM.test(line) ||
    (line.includes('|') && next !== undefined && TABLE_DIVIDER.test(next))
  );
}

function parseList(lines: string[], from: number): [Block, number] {
  const first = ITEM.exec(lines[from])!;
  const baseIndent = indentOf(first[1]);
  const ordered = /\d/.test(first[2]);
  const items: ListItem[] = [];
  let i = from;
  while (i < lines.length) {
    const m = ITEM.exec(lines[i]);
    if (!m || indentOf(m[1]) !== baseIndent || /\d/.test(m[2]) !== ordered)
      break;
    const text = [m[3]];
    const nested: string[] = [];
    i++;
    // Continuation lines and deeper items belong to this item.
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) {
        const next = lines[i + 1];
        const deeper =
          next !== undefined && indentOf(next.match(/^\s*/)![0]) > baseIndent;
        if (deeper && (nested.length || ITEM.test(next))) {
          i++;
          continue;
        }
        break;
      }
      const sub = ITEM.exec(line);
      if (sub && indentOf(sub[1]) <= baseIndent) break;
      if (sub || nested.length) nested.push(line);
      else if (
        indentOf(line.match(/^\s*/)![0]) > baseIndent ||
        !startsBlock(line, lines[i + 1])
      )
        text.push(line.trim());
      else break;
      i++;
    }
    const minIndent = Math.min(
      ...nested
        .filter((l) => l.trim())
        .map((l) => indentOf(l.match(/^\s*/)![0])),
    );
    items.push({
      content: parseInline(text.join('\n')),
      children: nested.length
        ? parseBlocks(
            nested
              .map((l) => l.slice(Math.min(minIndent, l.length)))
              .join('\n'),
          )
        : [],
    });
    // A blank line between items of the same list keeps the list going.
    if (i < lines.length && !lines[i].trim()) {
      const next = ITEM.exec(lines[i + 1] ?? '');
      if (
        next &&
        indentOf(next[1]) === baseIndent &&
        /\d/.test(next[2]) === ordered
      )
        i++;
    }
  }
  const start = ordered ? Number.parseInt(first[2], 10) : 1;
  return [{ type: 'list', ordered, start, items }, i];
}

export function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1]))
        body.push(lines[i++]);
      i++; // closing fence (or end of text)
      blocks.push({ type: 'code', text: body.join('\n') });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({
        type: 'heading',
        level: heading[1].length,
        content: parseInline(heading[2]),
      });
      i++;
      continue;
    }
    if (RULE.test(line)) {
      blocks.push({ type: 'rule' });
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      const body: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i]))
        body.push(lines[i++].replace(QUOTE, ''));
      blocks.push({ type: 'quote', children: parseBlocks(body.join('\n')) });
      continue;
    }
    if (ITEM.test(line)) {
      const [list, next] = parseList(lines, i);
      blocks.push(list);
      i = next;
      continue;
    }
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      TABLE_DIVIDER.test(lines[i + 1])
    ) {
      const header = cells(line);
      const align = cells(lines[i + 1]).map((c) =>
        c.startsWith(':') && c.endsWith(':')
          ? 'center'
          : c.endsWith(':')
            ? 'right'
            : c.startsWith(':')
              ? 'left'
              : null,
      );
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        const row = cells(lines[i++]);
        rows.push(header.map((_, c) => parseInline(row[c] ?? '')));
      }
      blocks.push({
        type: 'table',
        header: header.map((h) => parseInline(h)),
        align,
        rows,
      });
      continue;
    }
    const body: string[] = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !startsBlock(lines[i], lines[i + 1])
    )
      body.push(lines[i++]);
    blocks.push({
      type: 'paragraph',
      content: parseInline(body.join('\n').trim()),
    });
  }
  return blocks;
}
