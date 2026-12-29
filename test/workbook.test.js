const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { readWorkbook } = require('../lib/workbook')
const { rows, items, dish, decode, loadCatalog, rules, venue, source } = require('../lib/catalog')
const { initial, turn } = require('../lib/bot')
const { money } = require('../lib/money')
const { execute } = require('../operator')
const { createBot } = require('..')

const root = path.resolve(__dirname, '..')
const workbook = path.join(root, 'data', 'MK_Family_menu_database.xlsx')
const sheet = readWorkbook(workbook)
const noon = 12 * 60 + 30

test('Книга с 763 кодами и 9 филиалами читается целиком', () => {
  assert.equal(source.file, path.basename(workbook))
  assert.equal(source.rows, 763)
  assert.equal(source.restaurants, 8)
  assert.equal(source.branches, 9)
  assert.equal(new Set(rows.map((d) => d.id)).size, sheet.menu.length)
  assert.equal(rows.filter((d) => d.composition).length, 25)
  assert.equal(rows.filter((d) => d.spicy === true).length, 8)
  assert.equal(rows.filter((d) => d.spicy == null).length, 755)
  assert.equal(venue('travelerscoffee').branches.length, 2)
})

test('Все блюда и поля в точности соответствуют строкам Excel', () => {
  for (const [i, d] of rows.entries()) {
    const x = sheet.menu[i]
    assert.deepEqual(
      [d.id, venue(d.r).name, d.name, d.category, d.price, d.portion,
        d.weightG, d.volumeMl, d.composition, d.spicy],
      [x.id, x.restaurant, x.name, x.category, x.price_kzt, x.portion == null ? null : String(x.portion),
        x.weight_g, x.volume_ml, x.composition, x.spicy == null ? null : x.spicy === 'да'],
      x.id,
    )
  }
})

test('Все доступные коды возвращают исходную цену и карточку именно этой позиции', () => {
  for (const d of items) {
    const price = turn(initial(), 'Цена ' + d.id, noon)
    assert.ok(price.text.includes(d.name) && price.text.includes(money(d.price)), d.id)
    const result = turn(initial(), d.id, noon)
    assert.equal(result.cards.length, 1, d.id)
    assert.deepEqual(result.cards[0].lines, [{ id: d.id, qty: 1 }])
    assert.equal(result.cards[0].total, d.price)
  }
})

test('Десять исключённых из демо строк недоступны и по их коду', () => {
  assert.equal(items.length, 753)
  for (const row of rows.filter((d) => !d.allowed)) {
    assert.equal(dish(row.id), undefined)
    const result = turn(initial(), row.id, noon)
    assert.match(result.text, /совпадения в меню нет/)
    assert.ok(result.cards.every((c) => c.lines.every((l) => l.id !== row.id)))
  }
})

test('Параметры кухни и доставки приходят из книги, включая переход через полночь', () => {
  const copy = structuredClone(sheet)
  const r = copy.restaurants.find((r) => r.name === 'AFSONA')
  r.opens = 0.5
  r.closes = '01:30'
  r.address = 'Тестовая, 12'
  copy.delivery.find((v) => v.parameter === 'min_minutes').value = 75
  copy.delivery.find((v) => v.parameter === 'free_from_city_kzt').value = 8000
  const result = decode(copy)
  const [location] = result.venue('afsona').branches
  assert.equal(location.address, r.address)
  assert.deepEqual([location.open, location.close], [720, 1530])
  assert.deepEqual([result.rules.lead, result.rules.free.city], [75, 8000])
  assert.deepEqual([rules.lead, rules.free.city, rules.free.outer, rules.minimum], [60, 7000, 15000, 600])
})

test('Дубли кодов, потерянные строки и неизвестная острота не проходят проверку', () => {
  const copy = structuredClone(sheet)
  const id = copy.menu[1].id
  copy.menu[1].id = copy.menu[0].id
  assert.throws(() => decode(copy), /код меню/)
  copy.menu[1].id = id
  copy.menu[1].spicy = 'возможно'
  assert.throws(() => decode(copy), /spicy/)
  copy.menu.shift()
  copy.menu[0].spicy = null
  assert.throws(() => decode(copy), /число позиций/)
})

test('Загрузчик отклоняет URL, файлы других форматов и отсутствующие книги', () => {
  for (const url of ['https://example.invalid/menu.xlsx', 'file:///x.xlsx', 'menu.json', '//server/menu.xlsx'])
    assert.throws(() => loadCatalog(url), /локальный файл/)
  assert.throws(() => loadCatalog(path.join(root, 'missing.xlsx')), /не найден/)
})

test('При неверном пути в настройках нет подмены каталога даже при наличии встроенной книги', () => {
  const proc = spawnSync(process.execPath, ['cli.js'], {
    cwd: root, encoding: 'utf8', input: 'плов\n/exit\n', timeout: 5000,
    env: { ...process.env, MK_FAMILY_XLSX: 'missing.xlsx' },
  })
  assert.equal(proc.status, 1)
  assert.match(proc.stderr, /Меню не загружено.*Excel не найден/)
  assert.equal(proc.stdout, '')
})

test('Справка по коду работает ночью и не заменяет выбор гостя', () => {
  const s = initial()
  turn(s, 'Плов чайханский', noon)
  const before = structuredClone(s.cards)
  const answer = turn(s, 'Состав MK001', 3 * 60)
  assert.match(answer.text, /дурум из курицы, фри, кола 0,5/)
  assert.match(answer.text, /Острота — на сайте не указано/)
  assert.deepEqual(s.cards, before)
  assert.match(turn(s, 'Состав MK053', noon).text, /Острота — острое/)
  assert.match(turn(s, 'МК302 бағасы', noon).text, /Плов чайханский.*3 390 ₸/)
})

test('Несуществующий код не подменяется составом случайного блюда', () => {
  const result = turn(initial(), 'Состав MK999', noon)
  assert.match(result.text, /Точного совпадения в меню нет/)
  assert.doesNotMatch(result.text, /Состав —/)
  assert.ok(result.cards.length > 0)
})

test('Названия комбо распознаются целиком и не удваивают число порций', () => {
  const message = turn(initial(), 'Завтра к 14:00 хочу Вок на двоих до 9 000 ₸', noon)
  const [{ id, qty }] = message.cards[0].lines
  assert.equal(dish(id).name, 'Вок на двоих')
  assert.equal(qty, 1)
  assert.equal(message.cards[0].total, dish(id).price)
  const shared = turn(initial(), 'Два бургера и наггетсы', noon)
  assert.deepEqual(shared.cards[0].lines, [{ id: 'MK003', qty: 1 }])
})

test('Заказ по кодам разных заведений считает сумму по Excel', () => {
  const result = turn(initial(), 'MK302 и MK741', noon)
  assert.deepEqual(result.cards[0].lines, [{ id: 'MK302', qty: 1 }, { id: 'MK741', qty: 1 }])
  assert.equal(result.cards[0].total, 4580)
})

test('Одинаковые названия с разным весом представлены разными вариантами', () => {
  const s = initial()
  const both = turn(s, 'Пахлава фисташковая из AFSONA', noon)
  assert.deepEqual(both.cards.map((c) => c.lines[0].id), ['MK358', 'MK359'])
  turn(s, 'выбираю второй', noon)
  assert.deepEqual(s.cart, [{ id: 'MK359', qty: 1 }])
  const single = initial()
  const answer = turn(single, 'Пахлава фисташковая из AFSONA 500 г', noon)
  assert.equal(single.budget, null)
  assert.equal(answer.cards.length, 1)
  assert.equal(answer.cards[0].total, 3790)
})

test('Вес, код и текущая цена сохраняются в чеке оператора', (t) => {
  const bot = createBot({ dbPath: ':memory:', time: () => noon })
  t.after(() => bot.close())
  const send = (msg) => bot.reply('test', msg)
  const answer = send('Завтра к 14:00, Пахлава фисташковая из AFSONA 500 г до 4000')
  assert.match(answer, /Пахлава фисташковая \(500гр\)/)
  for (const text of ['да', 'самовывоз', 'картой']) send(text)
  const review = send('Без комментария')
  assert.match(review, /Пахлава фисташковая \(500гр\)/)
  assert.match(review, /Итоговую цену уточняет оператор/)
  assert.match(send('Подтверждаю'), /у оператора/)
  const order = bot.orders()[0]
  assert.equal(order.total, 3790)
  assert.match(execute(bot, order.id), /MK359 · Пахлава фисташковая \(500гр\) — 1 × 3 790 ₸/)
})
