const SANDBOX = 'https://waba-sandbox.360dialog.io'
const PRODUCTION = 'https://waba-v2.360dialog.io'
const routePrefix = '/webhook/360dialog/'
const bodyLimit = 128 * 1024

function settings(env) {
  const apiKey = env.D360_API_KEY
  const webhookUrl = env.D360_WEBHOOK_URL
  const apiBase = env.D360_API_BASE_URL || SANDBOX
  if (!apiKey || /\s/.test(apiKey)) throw Error('Проверьте D360_API_KEY.')
  if (![SANDBOX, PRODUCTION].includes(apiBase)) throw Error('Проверьте D360_API_BASE_URL.')
  let parsed
  try { parsed = new URL(webhookUrl) } catch { parsed = null }
  if (!parsed || parsed.protocol !== 'https:' || parsed.search || parsed.hash ||
      !new RegExp('^' + routePrefix.replaceAll('/', '\\/') + '[a-z\\d_-]{24,128}$', 'i').test(parsed.pathname)) {
    throw Error('Для D360_WEBHOOK_URL нужен HTTPS-адрес с защищённым путём /webhook/360dialog/<секрет>.')
  }
  return {
    apiKey,
    apiBase,
    webhookUrl,
    webhookPath: parsed.pathname,
    messageUrl: apiBase === SANDBOX ? SANDBOX + '/v1/messages' : PRODUCTION + '/messages',
    configUrl: apiBase + '/v1/configs/webhook',
  }
}

async function readJson(req) {
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > bodyLimit) return null
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return null }
}

function inboundMessages(payload) {
  const result = []
  if (!payload || !Array.isArray(payload.entry)) return result
  for (const entry of payload.entry) {
    for (const change of entry?.changes || []) {
      const value = change?.value
      if (change?.field !== 'messages' || !Array.isArray(value?.messages)) continue
      for (const message of value.messages) {
        const id = message?.id
        const phone = message?.from
        const userId = message?.from_user_id
        const isPhone = typeof phone === 'string' && /^\+?\d{7,15}$/.test(phone)
        const isUserId = typeof userId === 'string' && /^[a-z\d._:-]{4,128}$/i.test(userId)
        if (typeof id !== 'string' || !/^[a-z\d._:-]{4,256}$/i.test(id) || (!isPhone && !isUserId)) continue
        const text = message?.type === 'text' && typeof message?.text?.body === 'string'
          ? message.text.body
          : 'Пришлите текстовое сообщение до 500 символов.\n500 таңбаға дейін мәтін жіберіңіз.'
        result.push({
          id,
          senderId: isPhone ? 'whatsapp:+' + phone.replace(/^\+/, '') : 'whatsapp:bsuid:' + userId,
          destination: isPhone ? { to: phone.replace(/^\+/, '') } : { recipient: userId },
          text,
        })
      }
    }
  }
  return result
}

async function sendMessage(config, destination, text, fetchImpl = fetch) {
  const response = await fetchImpl(config.messageUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'D360-API-KEY': config.apiKey },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...destination,
      type: 'text',
      text: { body: text },
    }),
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw Error('360dialog send failed: HTTP ' + response.status)
}

async function configureWebhook({ env = process.env, fetchImpl = fetch } = {}) {
  const config = settings(env)
  const response = await fetchImpl(config.configUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'D360-API-KEY': config.apiKey },
    body: JSON.stringify({ url: config.webhookUrl }),
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw Error('360dialog webhook setup failed: HTTP ' + response.status)
  return true
}

function createHandler({ bot, env = process.env, fetchImpl = fetch, log = console.error }) {
  if (!bot || typeof bot.reply !== 'function') throw new TypeError('Нужен чат-бот.')
  const config = settings(env)
  return async (req, res) => {
    const send = (status, body = '') => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(body)
    }
    if (req.method !== 'POST' || req.url !== config.webhookPath) return send(404)
    if ((req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() !== 'application/json')
      return send(200, '{"ok":true}')

    const payload = await readJson(req)
    const messages = inboundMessages(payload)
    // Acknowledge first. 360dialog retries deliveries that do not receive HTTP 200 quickly.
    send(200, '{"ok":true}')
    if (!messages.length) return
    setImmediate(() => {
      void (async () => {
        for (const message of messages) {
          try {
            const reply = await bot.reply(message.senderId, message.text, message.id)
            if (reply) await sendMessage(config, message.destination, reply, fetchImpl)
          } catch (error) {
            log('360dialog message processing failed', Number(error?.message?.match(/HTTP (\d+)/)?.[1]) || '')
          }
        }
      })()
    })
  }
}

module.exports = { createHandler, configureWebhook, settings, inboundMessages, sendMessage }
