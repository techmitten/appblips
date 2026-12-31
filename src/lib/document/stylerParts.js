// The document as { title: [blocks], parts: [{ heading?, blocks }] }: a part is
// everything under one main heading.
export function partsOf(blocks) {
  const title = [];
  const parts = [];
  const levels = [...new Set(blocks.filter((b) => b.type === 'heading').map((b) => b.level))].sort();
  blocks.forEach((block, i) => {
    if (block.type === 'title' || (block.type === 'subtitle' && title.length && blocks.slice(0, i).every((b) => ['title', 'subtitle'].includes(b.type)))) { title.push(block); return; }
    const own = block.type === 'heading' ? { ...block, depth: levels.indexOf(block.level) + 1 } : block;
    if (!parts.length || own.depth === 1) parts.push({ blocks: [] });
    parts.at(-1).blocks.push(own);
  });
  return { title, parts };
}
