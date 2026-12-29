const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHmac, randomBytes } = require('node:crypto')
const { createServer } = require('../webhook')
const { twiml } = require('../lib/whatsapp')

const route = '/webhook/twilio'
const env = {
  TWILIO_WEBHOOK_URL: 'https://sandbox.invalid' + route,
  TWILIO_AUTH_TOKEN: randomBytes(16).toString('hex'),
}
const inbound = (text) => ({
  MessageSid: 'SM' + randomBytes(16).toString('hex'),
  From: 'whatsapp:+00000000000',
  NumMedia: '0',
  Body: text,
})
function sign(fields) {
  const sorted = Object.entries(fields).sort(([a], [b]) => a.localeCompare(b, 'en'))
  return createHmac('sha1', env.TWILIO_AUTH_TOKEN)
    .update(env.TWILIO_WEBHOOK_URL + sorted.flat().join(''))
    .digest('base64')
}

async function start(t, bot) {
  const server = createServer({ bot, env })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    bot.close?.()
  })
  const base = 'http://127.0.0.1:' + server.address().port
  const get = (path) => fetch(base + path)
  const post = (fields, signature = sign(fields), body = new URLSearchParams(fields)) =>
    fetch(base + route, { method: 'POST', headers: { 'X-Twilio-Signature': signature }, body })
  return { get, post }
}

test('Twilio · проверка параметров до запуска', () => {
  for (const bad of [
    { TWILIO_WEBHOOK_URL: 'http://sandbox.invalid' + route },
    { TWILIO_WEBHOOK_URL: env.TWILIO_WEBHOOK_URL + '?query=1' },
    { TWILIO_AUTH_TOKEN: '' },
    { PORT: '-1' },
    { HOST: 'http://localhost' },
  ]) assert.throws(() => createServer({ bot: {}, env: { ...env, ...bad } }), /Проверьте|HTTPS/)
})

test('Twilio · проверка доступности и отсутствие веб-интерфейса', async (t) => {
  const { get } = await start(t, {})
  assert.deepEqual(await (await get('/health')).json(), { ok: true })
  for (const path of ['/', '/chat', '/api/operator', '/.env']) assert.equal((await get(path)).status, 404)
  assert.equal((await get(route)).status, 405)
})

test('Twilio · некорректные запросы отклоняются до вызова бота', async (t) => {
  let called = false
  const { post } = await start(t, { reply() { called = true } })
  const fields = inbound('Привет')
  assert.equal((await post({ ...fields, Body: 'Иное' }, sign(fields))).status, 403)
  assert.equal((await post(fields, '')).status, 403)
  assert.equal((await post({ ...fields, From: 'sms:+00000000000' })).status, 400)
  assert.equal((await post({ ...fields, MessageSid: '' })).status, 400)
  const duplicate = new URLSearchParams(fields)
  duplicate.append('Body', 'подтверждаю')
  assert.equal((await post(fields, sign(fields), duplicate)).status, 403)
  assert.equal((await post(fields, sign(fields), '{}')).status, 415)
  assert.equal((await post(inbound('x'.repeat(17000)))).status, 413)
  assert.equal(called, false)
})

test('Twilio · пустой текст и подписи к вложениям не подтверждают заказ', async (t) => {
  let called = false
  const { post } = await start(t, { reply() { called = true } })
  for (const fields of [
    inbound(' '),
    { ...inbound('да'), NumMedia: '1' },
    { ...inbound('да'), MessageType: 'image' },
    inbound('x'.repeat(501)),
  ]) {
    const response = await post(fields)
    assert.equal(response.status, 200)
    assert.match(await response.text(), /Пришлите текст/)
  }
  assert.equal(called, false)
})

test('Twilio · передаёт исходное сообщение и идентификаторы, экранирует TwiML', async (t) => {
  let input
  const { post } = await start(t, {
    async reply(...args) {
      input = args
      return 'Қайсысы? & <тест> "ок"'
    },
  })
  const fields = inbound('Сәлем! 2 адамға')
  const response = await post(fields)
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /^text\/xml/)
  assert.equal(await response.text(), '<Response><Message>Қайсысы? &amp; &lt;тест&gt; &quot;ок&quot;</Message></Response>')
  assert.deepEqual(input, [fields.From, fields.Body, fields.MessageSid])
})

test('Twilio · длинный чек сохраняет все строки и символы', () => {
  const receipt = 'A'.repeat(1499) + '🍛\n' + 'Тағам · 2 порции\n'.repeat(120) + 'Подтвердить заказ?'
  const messages = [...twiml(receipt).matchAll(/<Message>(.*?)<\/Message>/gs)].map((m) => m[1])
  assert.ok(messages.length > 1)
  assert.ok(messages.every((m) => m.length <= 1500 && m.isWellFormed()))
  assert.equal(messages.join(''), receipt)
})

test('Twilio · диалог через HTTP, создание заявки, повтор подтверждения и отмена', async (t) => {
  const { createBot } = require('../index')
  const bot = createBot({
    channel: 'whatsapp', sessionSecret: env.TWILIO_AUTH_TOKEN, dbPath: ':memory:', time: () => 750,
  })
  const { post } = await start(t, bot)
  const send = async (fields) => {
    const response = await post(fields)
    assert.equal(response.status, 200)
    return response.text()
  }
  for (const line of ['Плов', 'первый', 'нет', 'самовывоз', '19:00', 'картой', 'нет']) {
    assert.match(await send(inbound(line)), /<Message>/)
  }
  const confirmation = inbound('подтверждаю')
  const reply = await send(confirmation)
  const [order] = bot.orders()
  assert.ok(order)
  assert.equal(order.status, 'new')
  assert.ok(reply.includes(order.id))
  assert.equal(await send(confirmation), '<Response/>')
  assert.equal(bot.orders().length, 1)
  assert.match(await send(inbound('отмени заказ')), /отменён/)
  assert.equal(bot.orders()[0].status, 'cancelled')
})
