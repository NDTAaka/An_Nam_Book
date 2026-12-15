export function selectBooks(ranks, popular, products, excluded = new Set()) {
  const allowed = new Map(products.filter(p => p.visible && p.stock > 0 && !excluded.has(p.id)).map(p => [p.id, p]));
  const list = [];
  for (const rank of [...ranks, ...popular]) {
    const product = allowed.get(rank.id);
    if (product) { list.push({ ...product, reason: rank.reason, ...(rank.score!=null?{score:rank.score}:{}) });
      allowed.delete(rank.id); }
    if (list.length === 5) break;
  }
  return list;
}
