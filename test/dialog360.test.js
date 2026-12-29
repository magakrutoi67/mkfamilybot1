const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createServer } = require('node:http')
const { createHandler, configureWebhook, inboundMessages, settings, sendMessage } = require('../lib/dialog360')

const path = '/webhook/360dialog/' + 'a'.repeat(32)
const env = {
  D360_API_KEY: 'sandbox-test-key',
  D360_WEBHOOK_URL: 'https://chat.invalid' + path,
}

test('360dialog · требует HTTPS, секретный путь и известный API host', () => {
  assert.equal(settings(env).messageUrl, 'https://waba-sandbox.360dialog.io/v1/messages')
  for (const bad of [
    { D360_WEBHOOK_URL: 'http://chat.invalid' + path },
    { D360_WEBHOOK_URL: 'https://chat.invalid/webhook/360dialog/public' },
    { D360_WEBHOOK_URL: env.D360_WEBHOOK_URL + '?key=leak' },
    { D360_API_BASE_URL: 'https://attacker.invalid' },
    { D360_API_KEY: '' },
  ]) assert.throws(() => settings({ ...env, ...bad }))
})

test('360dialog · извлекает текст, игнорирует статусы и поддерживает BSUID', () => {
  const payload = { entry: [{ changes: [{ field: 'messages', value: { messages: [
    { from: '77001234567', id: 'wamid.abc123', type: 'text', text: { body: 'Сәлем' } },
    { from_user_id: 'KZ.user123', id: 'wamid.def456', type: 'text', text: { body: 'Сәлеметсіз бе' } },
    { from: '77001234567', id: 'wamid.media123', type: 'image' },
  ], statuses: [{ status: 'delivered' }] } }] }] }
  assert.deepEqual(inboundMessages(payload), [
    { id: 'wamid.abc123', senderId: 'whatsapp:+77001234567', destination: { to: '77001234567' }, text: 'Сәлем' },
    { id: 'wamid.def456', senderId: 'whatsapp:bsuid:KZ.user123', destination: { recipient: 'KZ.user123' }, text: 'Сәлеметсіз бе' },
    {
      id: 'wamid.media123', senderId: 'whatsapp:+77001234567', destination: { to: '77001234567' },
      text: 'Пришлите текстовое сообщение до 500 символов.\n500 таңбаға дейін мәтін жіберіңіз.',
    },
  ])
})

test('360dialog · отправляет правильный JSON и ставит webhook через API key', async () => {
  const calls = []
  const fetchImpl = async (url, options) => {
    calls.push({ url, options })
    return { ok: true, status: 200 }
  }
  const config = settings(env)
  await sendMessage(config, { to: '77001234567' }, 'Қайырлы күн', fetchImpl)
  await sendMessage(config, { recipient: 'KZ.user123' }, 'Сәлем', fetchImpl)
  await configureWebhook({ env, fetchImpl })
  assert.equal(calls[0].url, 'https://waba-sandbox.360dialog.io/v1/messages')
  assert.equal(calls[0].options.headers['D360-API-KEY'], env.D360_API_KEY)
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    messaging_product: 'whatsapp', recipient_type: 'individual', to: '77001234567',
    type: 'text', text: { body: 'Қайырлы күн' },
  })
  assert.deepEqual(JSON.parse(calls[1].options.body), {
    messaging_product: 'whatsapp', recipient_type: 'individual', recipient: 'KZ.user123',
    type: 'text', text: { body: 'Сәлем' },
  })
  assert.equal(calls[2].url, 'https://waba-sandbox.360dialog.io/v1/configs/webhook')
  assert.deepEqual(JSON.parse(calls[2].options.body), { url: env.D360_WEBHOOK_URL })
})

test('360dialog · быстро подтверждает входящий webhook и обрабатывает его после HTTP 200', async (t) => {
  const calls = []
  const bot = { async reply(...args) { calls.push(args); return 'Жауап' } }
  const fetchImpl = async (url, options) => {
    calls.push([url, JSON.parse(options.body)])
    return { ok: true, status: 200 }
  }
  const handler = createHandler({ bot, env, fetchImpl, log() {} })
  const server = createServer(handler)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const payload = { entry: [{ changes: [{ field: 'messages', value: { messages: [
    { from: '77001234567', id: 'wamid.http123', type: 'text', text: { body: 'Нас двое, нужен плов' } },
  ] } }] }] }
  const response = await fetch('http://127.0.0.1:' + server.address().port + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ok: true })
  for (let i = 0; i < 30 && calls.length < 2; i++) await new Promise((resolve) => setTimeout(resolve, 10))
  assert.deepEqual(calls[0], ['whatsapp:+77001234567', 'Нас двое, нужен плов', 'wamid.http123'])
  assert.equal(calls[1][0], 'https://waba-sandbox.360dialog.io/v1/messages')
})

test('360dialog · игнорирует чужой путь и webhook статуса', async (t) => {
  const calls = []
  const server = createServer(createHandler({
    bot: { async reply(...args) { calls.push(args); return 'ответ' } }, env,
    fetchImpl: async () => ({ ok: true, status: 200 }), log() {},
  }))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const base = 'http://127.0.0.1:' + server.address().port
  assert.equal((await fetch(base + path.slice(0, -1) + 'b', { method: 'POST' })).status, 404)
  const response = await fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { statuses: [{ status: 'read' }] } }] }] }),
  })
  assert.equal(response.status, 200)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(calls, [])
})
