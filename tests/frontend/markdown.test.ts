import { describe, expect, it } from 'vitest';
import {
  parseBlocks,
  parseInline,
  type Block,
} from '../../frontend/src/lib/markdown';

const text = (t: string) => ({ type: 'text', text: t });

describe('inline Markdown', () => {
  it('reads bold, italic, code and links', () => {
    expect(parseInline('**Central Park** – *free* to `wander`')).toEqual([
      { type: 'strong', children: [text('Central Park')] },
      text(' – '),
      { type: 'em', children: [text('free')] },
      text(' to '),
      { type: 'code', text: 'wander' },
    ]);
    expect(parseInline('See [the Met](https://www.metmuseum.org).')).toEqual([
      text('See '),
      {
        type: 'link',
        href: 'https://www.metmuseum.org',
        children: [text('the Met')],
      },
      text('.'),
    ]);
  });

  it('only links http(s) and keeps everything else as text', () => {
    expect(parseInline('[x](javascript:alert(1)) <b>hi</b>')).toEqual([
      text('[x](javascript:alert(1)) <b>hi</b>'),
    ]);
    expect(parseInline('Go to https://example.com/a.')).toEqual([
      text('Go to '),
      {
        type: 'link',
        href: 'https://example.com/a',
        children: [text('https://example.com/a')],
      },
      text('.'),
    ]);
  });

  it('leaves lone symbols and snake_case alone, and keeps line breaks', () => {
    expect(parseInline('2 * 3 and snake_case_name')).toEqual([
      text('2 * 3 and snake_case_name'),
    ]);
    expect(parseInline('one\ntwo')).toEqual([
      text('one'),
      { type: 'break' },
      text('two'),
    ]);
  });
});

describe('block Markdown', () => {
  it('reads the AI answer from the chat as paragraphs and a list', () => {
    const answer = [
      'Happy to! Your trip is New York City, Dec 12–16.',
      'That leaves plenty of daytime room. Some ideas:',
      '',
      '- **Central Park** – free to wander.',
      '- **Top of the Rock or Edge** – skyline views; roughly $40–50.',
      '- **A Broadway show** – evening option.',
      '',
      'Want me to turn any of these into a proposal?',
    ].join('\n');
    const blocks = parseBlocks(answer);
    expect(blocks.map((b) => b.type)).toEqual([
      'paragraph',
      'list',
      'paragraph',
    ]);
    const list = blocks[1] as Extract<Block, { type: 'list' }>;
    expect(list.ordered).toBe(false);
    expect(list.items).toHaveLength(3);
    expect(list.items[0].content[0]).toEqual({
      type: 'strong',
      children: [text('Central Park')],
    });
  });

  it('reads headings, numbered lists with a start, nesting and rules', () => {
    const blocks = parseBlocks(
      [
        '### Day 1',
        '',
        '3. Morning',
        '   - Coffee',
        '   - Walk',
        '4. Afternoon',
        '',
        '---',
        '> Bring a coat',
      ].join('\n'),
    );
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'list',
      'rule',
      'quote',
    ]);
    const list = blocks[1] as Extract<Block, { type: 'list' }>;
    expect([list.ordered, list.start, list.items.length]).toEqual([true, 3, 2]);
    const nested = list.items[0].children[0] as Extract<
      Block,
      { type: 'list' }
    >;
    expect(nested.items.map((i) => i.content)).toEqual([
      [text('Coffee')],
      [text('Walk')],
    ]);
  });

  it('keeps a list going across blank lines between items', () => {
    const blocks = parseBlocks('1. One\n\n2. Two\n\nAfter');
    expect(blocks.map((b) => b.type)).toEqual(['list', 'paragraph']);
    expect((blocks[0] as Extract<Block, { type: 'list' }>).items).toHaveLength(
      2,
    );
  });

  it('reads tables and fenced code', () => {
    const blocks = parseBlocks(
      [
        '| Time | Plan |',
        '| :--- | ---: |',
        '| 10:00 | **Met** |',
        '',
        '```',
        'raw *text*',
        '```',
      ].join('\n'),
    );
    expect(blocks[0]).toMatchObject({
      type: 'table',
      header: [[text('Time')], [text('Plan')]],
      align: ['left', 'right'],
      rows: [[[text('10:00')], [{ type: 'strong', children: [text('Met')] }]]],
    });
    expect(blocks[1]).toEqual({ type: 'code', text: 'raw *text*' });
  });
});
