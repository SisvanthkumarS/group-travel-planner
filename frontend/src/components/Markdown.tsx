import { Fragment, useMemo, type ReactNode } from 'react';
import { parseBlocks, type Block, type Inline } from '../lib/markdown';

function renderInline(nodes: Inline[]): ReactNode {
  return nodes.map((node, i) => {
    switch (node.type) {
      case 'text':
        return <Fragment key={i}>{node.text}</Fragment>;
      case 'break':
        return <br key={i} />;
      case 'strong':
        return <strong key={i}>{renderInline(node.children)}</strong>;
      case 'em':
        return <em key={i}>{renderInline(node.children)}</em>;
      case 'code':
        return <code key={i}>{node.text}</code>;
      case 'link':
        return (
          <a
            key={i}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer nofollow"
          >
            {renderInline(node.children)}
          </a>
        );
    }
  });
}

function renderBlocks(blocks: Block[]): ReactNode {
  return blocks.map((block, i) => {
    switch (block.type) {
      case 'heading': {
        // Chat answers sit inside a page that already has h1–h3.
        const Tag = block.level <= 2 ? 'h4' : 'h5';
        return <Tag key={i}>{renderInline(block.content)}</Tag>;
      }
      case 'paragraph':
        return <p key={i}>{renderInline(block.content)}</p>;
      case 'list': {
        const items = block.items.map((item, j) => (
          <li key={j}>
            {renderInline(item.content)}
            {item.children.length > 0 && renderBlocks(item.children)}
          </li>
        ));
        return block.ordered ? (
          <ol key={i} start={block.start !== 1 ? block.start : undefined}>
            {items}
          </ol>
        ) : (
          <ul key={i}>{items}</ul>
        );
      }
      case 'quote':
        return <blockquote key={i}>{renderBlocks(block.children)}</blockquote>;
      case 'code':
        return (
          <pre key={i}>
            <code>{block.text}</code>
          </pre>
        );
      case 'rule':
        return <hr key={i} />;
      case 'table':
        return (
          <div key={i} className="md__table">
            <table>
              <thead>
                <tr>
                  {block.header.map((cell, c) => (
                    <th
                      key={c}
                      style={{ textAlign: block.align[c] ?? undefined }}
                    >
                      {renderInline(cell)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, c) => (
                      <td
                        key={c}
                        style={{ textAlign: block.align[c] ?? undefined }}
                      >
                        {renderInline(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  });
}

/** Renders Markdown text as React elements; no HTML from the text is ever used. */
export function Markdown({
  text,
  className = '',
}: {
  text: string;
  className?: string;
}) {
  const blocks = useMemo(() => parseBlocks(text), [text]);
  return <div className={`md ${className}`.trim()}>{renderBlocks(blocks)}</div>;
}
