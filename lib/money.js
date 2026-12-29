const { dish, venue, rules } = require('./catalog')
const money = (n) => n.toLocaleString('ru-RU').replace(/[\u00a0\u202f]/g, ' ') + ' ₸'
const priceOf = (list) => list.reduce((s, l) => s + dish(l.id).price * l.qty, 0)
function calculate(lines, mode, zone) {
  const groups = []
  for (const r of new Set(lines.map((l) => dish(l.id).r))) {
    const subset = lines.filter((l) => dish(l.id).r === r)
    const subtotal = priceOf(subset)
    const threshold = mode === 'delivery' && zone ? rules.free[zone] : null
    const gap = threshold == null ? null : Math.max(0, threshold - subtotal)
    const fee = mode === 'pickup' ? 0 : gap === null ? null : gap ? rules.minimum : 0
    groups.push({ r, name: venue(r).name, lines: subset, subtotal, threshold, gap, fee })
  }
  const subtotal = priceOf(lines)
  const fee = groups.some((g) => g.fee === null) ? null : groups.reduce((s, g) => s + g.fee, 0)
  return {
    groups,
    subtotal,
    fee,
    total: subtotal + (fee || 0),
    count: lines.reduce((s, l) => s + l.qty, 0),
  }
}
function combine(lines, extra) {
  const counts = new Map()
  for (const { id, qty } of [...lines, ...extra]) {
    if (!dish(id) || !Number.isInteger(qty)) throw new Error('Некорректная позиция')
    counts.set(id, (counts.get(id) || 0) + qty)
  }
  return [...counts].map(([id, qty]) => ({ id, qty })).filter((l) => l.qty > 0)
}
module.exports = { money, priceOf, calculate, combine }
