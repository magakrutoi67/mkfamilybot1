const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHmac, randomBytes } = require('node:crypto')
const { createWebServer } = require('../web')

async function start(t, options) {
  const server = createWebServer(options)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => new Promise((resolve) => server.close(resolve)))
  const base = 'http://127.0.0.1:' + server.address().port
  return { base, get: (path) => fetch(base + path) }
}

test('Веб-чат · проверка здоровья и статические файлы', async (t) => {
  const { get } = await start(t, { bot: { reply: () => 'ответ' }, env: {} })
  assert.deepEqual(await (await get('/health')).json(), { ok: true })
  const html = await get('/')
  assert.equal(html.status, 200)
  assert.match(html.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  assert.match(await html.text(), /MK Family/)
  assert.match(await (await get('/styles.css')).text(), /\.chat-card/)
  assert.match(await (await get('/app.js')).text(), /api\/chat/)
  assert.equal((await get('/.env')).status, 404)
  assert.equal((await get('/api/chat')).status, 405)
})

test('Веб-чат · текст проходит в общую логику, сессия остаётся анонимной', async (t) => {
  let input
  const { base } = await start(t, {
    env: {},
    bot: { async reply(...args) { input = args; return 'Ответ из меню' } },
  })
  const response = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ sessionId: 'test-session-123456', text: 'Нас двое, хочу плов' }),
  })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { reply: 'Ответ из меню' })
  assert.equal(input[0], 'test-session-123456')
  assert.equal(input[1], 'Нас двое, хочу плов')
  assert.ok(typeof input[2] === 'string' && input[2].length >= 30)
})

test('Веб-чат · отклоняет неверные форматы и кросс-сайтовые запросы', async (t) => {
  const { base } = await start(t, { bot: { reply: () => 'не должен вызваться' }, env: {} })
  const post = (body, headers = {}) => fetch(base + '/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body,
  })
  assert.equal((await post('{}')).status, 400)
  assert.equal((await post(JSON.stringify({ sessionId: 'test-session-123456', text: '   ' }))).status, 400)
  assert.equal((await post(JSON.stringify({ sessionId: 'test-session-123456', text: 'x'.repeat(501) }))).status, 400)
  assert.equal((await post(JSON.stringify({ sessionId: 'test-session-123456', text: 'Привет' }), { Origin: 'https://other.invalid' })).status, 403)
  assert.equal((await post('{}', { 'Content-Type': 'text/plain' })).status, 415)
})

test('Веб-чат · сохраняет Twilio endpoint в общем Render-сервисе', async (t) => {
  const token = randomBytes(16).toString('hex')
  const url = 'https://chat.invalid/webhook/twilio'
  const fields = new URLSearchParams({
    MessageSid: 'SM' + randomBytes(16).toString('hex'),
    From: 'whatsapp:+00000000000', NumMedia: '0', Body: 'Сәлем',
  })
  const signature = createHmac('sha1', token).update(url + [...fields.keys()].sort().map((key) => key + fields.get(key)).join('')).digest('base64')
  let received
  const { base } = await start(t, {
    env: { TWILIO_AUTH_TOKEN: token, TWILIO_WEBHOOK_URL: url },
    bot: { async reply(...args) { received = args; return 'Қайырлы күн' } },
  })
  const response = await fetch(base + '/webhook/twilio', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': signature }, body: fields,
  })
  assert.equal(response.status, 200)
  assert.match(await response.text(), /Қайырлы күн/)
  assert.equal(received[1], 'Сәлем')
})
