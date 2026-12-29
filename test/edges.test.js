const { test } = require('node:test')
const assert = require('node:assert/strict')
const { items, dish, venue } = require('../lib/catalog')
const { initial, turn } = require('../lib/bot')
const { calculate } = require('../lib/money')
const { Store } = require('../lib/store')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')

test('65 • Ровно на пороге доставка бесплатна в обеих зонах', () => {
  const stock = items.filter((d) => d.r === 'taksimfastfood')
  for (const [zone, total] of [
    ['city', 7000],
    ['outer', 15000],
  ]) {
    const sums = new Map([[0, []]])
    for (const [amount, lines] of sums) {
      for (const d of stock) {
        const x = amount + d.price
        if (x <= total && !sums.has(x)) sums.set(x, [...lines, { id: d.id, qty: 1 }])
      }
    }
    const basket = calculate(sums.get(total), 'delivery', zone)
    assert.equal(basket.subtotal, total)
    assert.equal(basket.fee, 0)
  }
})
test('66 • Вопрос об условиях не меняет заказ', () => {
  const s = initial()
  turn(s, 'плов', 750)
  const snapshot = structuredClone(s.cards)
  const msg = turn(s, 'Сколько стоит доставка?', 750)
  assert.match(msg.text, /7 000 ₸/)
  assert.match(msg.text, /15 000 ₸/)
  assert.deepEqual(s.cards, snapshot)
})
test('67 • Время работы двух точек кофейни', () => {
  const msg = turn(initial(), "До скольки работает Traveler's Coffee?", 750)
  assert.match(msg.text, /07:00–01:00/)
  assert.match(msg.text, /08:00–02:00/)
})
test('68 • Количества задаются отдельно для каждой части заказа', () => {
  const c = turn(initial(), 'Три плова и один капучино', 750).cards[0]
  assert.deepEqual(
    c.lines.map((l) => l.qty),
    [3, 1],
  )
  assert.equal(c.total, 11360)
})
test('69 • Непохожее слово приветствия не становится салатом', () => {
  const s = initial()
  turn(s, 'Салам маган еки адамга тамак керек 7 мынга', 750)
  assert.equal(s.lang, 'kk')
  assert.equal(s.stage, 'taste')
  assert.deepEqual(s.q.wants, [])
})
test('70 • После перезапуска тестовый заказ остаётся в SQLite', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mk-guide-')),
    file = path.join(dir, 'trial.sqlite')
  let db = new Store(file)
  try {
    for (const line of ['плов', 'первый', 'нет', 'самовывоз', '19:00', 'карта', 'нет', 'подтверждаю'])
      db.act('guest', line, 750)
    const id = db.list('guest')[0].id
    db.close()
    db = new Store(file)
    assert.equal(db.list('guest')[0].id, id)
    assert.equal(db.list('another').length, 0)
    assert.equal(db.session('guest').s.cart.length, 0)
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
test('71 • Раздельная выдача на одном филиале и изменение способа оплаты', () => {
  const s = initial()
  for (const msg of ['только кофе', 'первый', 'самовывоз', '52а', '18:00', 'картой', 'нет'])
    turn(s, msg, 750)
  assert.equal(s.stage, 'review')
  assert.match(s.last.text, /52а/)
  turn(s, { type: 'edit' }, 750)
  turn(s, { type: 'change', value: 'pay' }, 750)
  turn(s, 'наличными', 750)
  assert.equal(s.pay, 'cash')
  assert.equal(s.stage, 'review')
})
test('72 • Состав неизвестен, но явный аллерген из названия отсекается', () => {
  const s = initial()
  const m = turn(s, 'Кофе, аллергия на молоко', 750)
  assert.ok(m.cards.length)
  assert.ok(m.cards.flatMap((c) => c.lines).every((l) => !/молок|сливоч/i.test(dish(l.id).name)))
  assert.match(m.text, /не подтверждена/)
})
