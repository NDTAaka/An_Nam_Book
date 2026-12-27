import React from 'react';

function inline(text) {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, i) => (i % 2 ? <strong key={i}>{part.slice(2, -2)}</strong> : part));
}

// Render only the supported text markers. HTML in an article remains plain text.
export default function ArticleBody({ content }) {
  const blocks = [];
  for (const line of content.split(/\r?\n/)) {
    if (line.startsWith('- ')) {
      if (!Array.isArray(blocks.at(-1))) blocks.push([]);
      blocks.at(-1).push(line.slice(2));
    } else blocks.push(line);
  }
  return blocks.map((block, i) => {
    if (Array.isArray(block))
      return (
        <ul key={i}>
          {block.map((v, j) => (
            <li key={j}>{inline(v)}</li>
          ))}
        </ul>
      );
    if (block.startsWith('## ')) return <h2 key={i}>{inline(block.slice(3))}</h2>;
    return block.trim() ? <p key={i}>{inline(block)}</p> : null;
  });
}
