const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const { mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { createBot } = require('..')
const { execute } = require('../operator')
const { inferPreference } = require('../lib/preference')

const daytime = { dbPath: ':memory:', time: () => 750 }
function open(t, options = {}) {
  const bot = createBot({ ...daytime, ...options })
  t.after(() => bot.close())
  return { bot, send: (text, sid) => bot.reply('guest-1', text, sid) }
}

function toReview(send) {
  for (const text of ['Хочу плов', '1', 'нет', '2', '19:00', '1']) send(text)
  assert.match(send('1'), /Подтвердить тестовый заказ/)
}

test('В библиотеке достаточно идентификатора и строки. Пошаговый выбор без кнопок', (t) => {
  const { bot, send } = open(t)
  assert.match(send('Нас трое, хотим что-нибудь вкусное до 12 000'), /1\. Сытное/)
  assert.match(send('1'), /2\. /)
  send('2')
  assert.match(send('нет'), /1\. Доставка/)
  assert.match(send('9'), /Выберите номер/)
  assert.match(send('1'), /2\. За город/)
  assert.match(send('1'), /Тестовая/)
  assert.match(send('Тестовая 12'), /время/)
  assert.match(send('через 10 минут'), /13:30/)
  assert.match(send('19:00'), /Картой/)
  assert.match(send('2'), /Без комментария/)
  assert.match(send('2'), /Нужны приборы/)
  assert.equal(bot.orders().length, 0)
  assert.match(send('подтверждаю'), /MK-[A-F0-9]{8}/)
  const [order] = bot.orders()
  assert.equal(order.people, 3)
  assert.equal(order.pay, 'cash')
  assert.equal(order.addr, 'Тестовая, 12')
  assert.ok(order.total <= 12000)
})

test('Правки в момент подтверждения требуют согласия на обновлённый чек', (t) => {
  const { bot, send } = open(t)
  toReview(send)
  assert.match(send('Да, но поменяй время'), /На какое время/)
  assert.equal(bot.orders().length, 0)
  assert.match(send('20:00'), /20:00/)
  send('изменить')
  assert.match(send('3'), /Наличными/)
  assert.match(send('2'), /наличные/)
  assert.equal(bot.orders().length, 0)
  send('подтверждаю')
  assert.match(bot.orders()[0].at, /20:00/)
  assert.equal(bot.orders()[0].pay, 'cash')
})

test('Состав корзины меняется по номеру строки. Итог пересчитывается по каждому ресторану', (t) => {
  const { send } = open(t)
  assert.match(send('Плов из Afsona и кофе из другого кафе'), /4 580 ₸/)
  send('да')
  send('нет')
  assert.match(send('/cart'), /2\. Капучино/)
  assert.match(send('количество 1 2'), /7 970 ₸/)
  assert.match(send('Удали 9'), /Проверьте номер/)
  assert.match(send('Удали 2'), /Итого 6 780 ₸/)
  assert.doesNotMatch(send('корзина'), /Капучино/)
  assert.match(send('/cancel'), /очищена/)
})

test('Явная смена уже выбранного варианта заменяет позицию', (t) => {
  const { send } = open(t)
  send('хочу плов')
  send('1')
  send('нет')
  send('нет лучше второй вариант')
  const cart = send('корзина')
  assert.match(cart, /Afsona Family/)
  assert.doesNotMatch(cart, /чайханский/)
})

test('Нельзя подменить текст действием или прочитать заказ другого отправителя', (t) => {
  const { bot, send } = open(t)
  assert.throws(() => send({ type: 'confirm' }), TypeError)
  toReview(send)
  send('Подтверждаю')
  const id = bot.orders()[0].id
  assert.doesNotMatch(bot.reply('other', 'Статус ' + id), /MK-/)
  bot.reply('other', 'Отменить заказ ' + id)
  assert.equal(bot.orders()[0].status, 'new')
  send('Не отменяй заказ')
  assert.equal(bot.orders()[0].status, 'new')
  assert.match(send('Отмени заказ ' + id), /отменён/)
})

test('Оператор видит проверяемый состав, меняет статус, гость может отменить заявку', (t) => {
  const { bot, send } = open(t)
  for (const line of ['Плов без лука', '1', 'нет', 'самовывоз', '19:00', 'карта', 'нет', 'да']) send(line)
  const id = bot.orders()[0].id
  assert.match(execute(bot, 'список'), new RegExp(id))
  assert.match(execute(bot, id), /лук/)
  assert.match(execute(bot, 'принять ' + id), /принят/)
  assert.match(send('/status'), /принят/)
  assert.match(execute(bot, 'Готов ' + id), /готов/)
  assert.match(send('статус'), /готов/)
  assert.match(send('/cancel'), /отменён/)
  assert.match(execute(bot, 'список'), /отменён/)
})

test('Два канала оформляют один и тот же заказ по одним правилам', (t) => {
  const a = open(t)
  const b = open(t, { channel: 'whatsapp' })
  for (const line of ['Плов из Afsona и кофе из другого кафе', '1', 'нет', 'доставка', 'Келешек',
    'Сынақ 12', '19:00', 'картой', 'без комментария']) {
    assert.equal(a.send(line), b.send(line))
  }
  a.send('подтверждаю')
  b.send('подтверждаю')
  const [one] = a.bot.orders()
  const [two] = b.bot.orders()
  assert.equal(two.channel, 'whatsapp')
  assert.equal(one.channel, 'chat')
  assert.deepEqual(one.groups, two.groups)
  assert.equal(two.fee, 1200)
  assert.equal(two.total, 5780)
})

test('При перезапуске сохраняются заявки и защита от повтора, без хранения номера', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mk-bot-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const dbPath = path.join(dir, 'trial.sqlite')
  const config = { ...daytime, dbPath, channel: 'whatsapp', sessionSecret: randomBytes(24) }
  const user = 'whatsapp:+00000000000'
  let bot = createBot(config)
  const send = (text, sid) => bot.reply(user, text, sid)
  try {
    toReview(send)
    send('Подтверждаю', 'event-1')
    const [order] = bot.orders()
    bot.close()
    bot = createBot(config)
    assert.equal(send('Подтверждаю', 'event-1'), null)
    assert.equal(bot.orders().length, 1)
    assert.ok(send('статус').includes(order.id))
    assert.match(send('отмени заказ'), /отменён/)
  } finally {
    bot.close()
  }
  assert.equal(readFileSync(dbPath).includes('00000000000'), false)
})

test('Казахская раскладка, подсказки и отказ от варианта', (t) => {
  const { send } = open(t)
  assert.match(send('Екінші нұсқа'), /Таңдайтын нұсқа жоқ/)
  assert.match(send('/help'), /Тағамды/)
  assert.match(send('мейрамханалар'), /Wok Point/)
  assert.match(send('Маган еки адамга 7000 га тамак керек'), /Тойымды/)
  assert.match(send('1'), /7 000 ₸/)
  assert.match(send('жоқ'), /өзгертеміз/)
  assert.match(send('/cart'), /бос/)
})

test('Косвенные пожелания распознаются по фразе. Явное блюдо остаётся приоритетным', (t) => {
  const { send } = open(t)
  assert.equal(inferPreference('Нам бы взбодриться'), 'кофе')
  assert.equal(inferPreference('шолдеп турмын'), 'напиток')
  assert.equal(inferPreference('Закажите луну с доставкой'), null)
  assert.match(send('мне бы взбодриться с утра'), /Капучино/)
  send('/new')
  assert.match(send('что-то без тяжести'), /лёгкого обеда/)
  send('/new')
  assert.match(send('съел бы слона'), /сытного обеда/)
  send('/new')
  assert.match(send('Хочу немного перекусить'), /лёгкого обеда/)
  send('/new')
  assert.match(send('Может взбодриться, но хочу плов'), /Плов чайханский/)
})
