export function discountPercent(price, listPrice) {
  if (!(price > 0 && listPrice > price)) return null;
  return Math.round(((listPrice - price) / listPrice) * 100) || null;
}

// Allocate whole đồng in productId order. Cumulative rounding preserves the exact total.
export function allocateDiscount(weights, discount) {
  if (!discount) return weights.map(() => 0);
  const total = weights.reduce((sum, amount) => sum + BigInt(amount), 0n);
  const value = BigInt(discount);
  if (value < 0n || value > total) throw new RangeError('Số tiền giảm không hợp lệ.');
  let running = 0n,
    allocated = 0n;
  return weights.map((amount) => {
    running += BigInt(amount);
    const target = (running * value + total / 2n) / total;
    const part = target - allocated;
    allocated = target;
    return Number(part);
  });
}

export function lineRevenue(order) {
  const gross = order.items.map((i) => i.price * i.quantity);
  const discounts = order.items.every((i) => i.lineDiscount != null)
    ? order.items.map((i) => i.lineDiscount)
    : allocateDiscount(gross, order.discount - order.shippingDiscount);
  return gross.map((amount, index) => amount - discounts[index]);
}
