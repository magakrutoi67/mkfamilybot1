const test = require('node:test')
const assert = require('node:assert/strict')
const { initial, turn } = require('../lib/bot')
const { dish } = require('../lib/catalog')
const { has } = require('../lib/recommend')
const { Store } = require('../lib/store')

const noon = 12 * 60 + 30
function chat(...messages) {
  const state = initial('ru', 'whatsapp')
  for (const message of messages) turn(state, message, noon)
  return state
}

test('Смешанная речь сохраняет бюджет и выбор второго предложения', () => {
  const state = chat('плов хочу жасандар 8 мын бар на двоих')
  assert.equal(state.lang, 'mix')
  assert.equal(state.budget, 8000)
  assert.equal(state.people, 2)
  assert.equal(state.cards.length, 2)
  for (const card of state.cards) {
    assert.ok(card.total <= 8000)
    assert.ok(card.lines.every((line) => has(dish(line.id), 'плов')))
    assert.equal(card.lines[0].qty, 2)
  }
  const second = state.cards[1].lines
  turn(state, 'Выбираю второй', noon)
  assert.equal(state.lang, 'ru')
  assert.deepEqual(state.cart, second)
})

test('Сумма без пробела перед валютой и разговорные числительные', () => {
  for (const [request, people, amount] of [
    ['Таңғы ас керек 2 адамға 8 000тг', 2, 8000],
    ['заказ на 3х, до 7000тг', 3, 7000],
    ['что-нибудь за 7к, нас двое', 2, 7000],
    ['менде 8мын бар екеумиз', 2, 8000],
    ['Төртеумізге он бес мыңға палау керек', 4, 15000],
    ['биз екеу, палау керек он мын тенге', 2, 10000],
    ['екеумізге 7,5 мыңға тамақ керек', 2, 7500],
    ['Нас 4чел, по 3к на человека', 4, 12000],
  ]) {
    const state = chat(request)
    assert.equal(state.people, people, request)
    assert.equal(state.budget, amount, request)
  }
})

test('Слово «торт» в ответе на казахском это четыре гостя, а в запросе про десерт это блюдо', () => {
  const group = chat('тамак керек', 'торт')
  assert.equal(group.people, 4)
  assert.deepEqual(group.q.wants, [])
  turn(group, 'барибир', noon)
  assert.ok(group.cards.length > 0)
  assert.equal(group.q.unknown, false)
  const dessert = chat('Хочу торт')
  assert.deepEqual(dessert.q.wants, ['торт'])
  assert.equal(dessert.people, null)
})

test('Явная поправка выбирает второе предложение в обеих раскладках', () => {
  for (const text of ['не первый, а второй', 'бірінші нұсқа емес, екіншісін аламын', 'иа тандаймын 2']) {
    const state = chat('Маған палау керек')
    const chosen = state.cards[1].lines
    turn(state, text, noon)
    assert.deepEqual(state.cart, chosen, text)
  }
})

test('Ограничения перед названием блюда исключают только названные ингредиенты', () => {
  const state = chat('Без лука и молока плов')
  assert.deepEqual(state.q.wants, ['плов'])
  assert.deepEqual(state.q.exclude, ['лук', 'молоко'])
  assert.match(state.last.text, /не указано/)
  const rolls = chat('без острого роллы')
  assert.deepEqual(rolls.q.wants, ['роллы'])
  assert.equal(rolls.q.spice, 'mild')
  assert.ok(rolls.cards.every((card) => card.lines.every((l) => dish(l.id).spicy !== true)))
})

test('«Пияз қоспаңыз» и «пияз керек емес» обозначают запрет', () => {
  for (const text of ['Палау керек, пияз қоспаңыз', 'палау керек пияз керек емес']) {
    const state = chat(text)
    assert.deepEqual(state.q.wants, ['плов'])
    assert.deepEqual(state.q.include, [])
    assert.deepEqual(state.q.exclude, ['лук'])
    assert.match(state.last.text, /сайтта көрсетілмеген/)
  }
})

test('Казахский без спецбукв позволяет сменить белок, затем переключиться на кофе', () => {
  const state = chat('тауык ети бар палау 2 адамга 8мын', 'жок сиыр ети болсын')
  assert.deepEqual(state.q.wants, ['плов'])
  assert.deepEqual(state.q.include, ['говядина'])
  turn(state, 'тек кофе', noon)
  assert.deepEqual(state.q.include, [])
  assert.deepEqual(state.q.wants, ['кофе'])
  assert.equal(state.q.only, true)
  assert.equal(state.people, 2)
  assert.equal(state.budget, 8000)
})

test('Полностью текстовый заказ на казахском от идеи до отмены', (t) => {
  const db = new Store()
  t.after(() => db.close())
  const send = (text) => db.act('whatsapp:test', text, noon)
  const offers = send('Маған екі адамға 7 мыңға ыстық тамақ керек')
  const wanted = offers.cards[1].lines
  send('Екінші нұсқа')
  assert.deepEqual(db.session('whatsapp:test').s.cart, wanted)
  for (const text of ['жоқ', 'жеткізу', 'қала іші', 'Сынақ 12', 'ертең 14:00', 'картамен', 'пікір жоқ'])
    send(text)
  assert.equal(db.session('whatsapp:test').s.stage, 'review')
  assert.equal(db.list().length, 0)
  send('растаймын')
  const [order] = db.list()
  assert.equal(order.channel, 'whatsapp')
  assert.equal(order.mode, 'delivery')
  assert.ok(order.total <= 7000)
  assert.equal(order.status, 'new')
  send('тапсырысты болдырма')
  assert.equal(db.list()[0].status, 'cancelled')
})
