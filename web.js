const { randomUUID } = require('node:crypto')
const fs = require('node:fs/promises')
const http = require('node:http')
const path = require('node:path')
const { createBot } = require('./index')
const { createHandler: createTwilioHandler } = require('./webhook')
const { createHandler: createDialog360Handler, configureWebhook: configureDialog360Webhook } = require('./lib/dialog360')

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/styles.css', ['styles.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
])

async function readBody(req, limit = 4096) {
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > limit) return null
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function createWebServer({ bot, whatsappBot, env = process.env, publicDir = path.join(__dirname, 'public') }) {
  if (!bot || typeof bot.reply !== 'function') throw new TypeError('Нужен чат-бот.')
  const twilioEnabled = Boolean(env.TWILIO_AUTH_TOKEN && env.TWILIO_WEBHOOK_URL)
  const twilioHandler = twilioEnabled ? createTwilioHandler({ bot: whatsappBot || bot, env }) : null
  const dialog360Enabled = Boolean(env.D360_API_KEY && env.D360_WEBHOOK_URL)
  const dialog360Handler = dialog360Enabled ? createDialog360Handler({ bot: whatsappBot || bot, env }) : null

  return http.createServer(async (req, res) => {
    const send = (status, body = '', type = 'text/plain') => {
      res.writeHead(status, {
        'Content-Type': type + '; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      })
      res.end(body)
    }

    const pathname = new URL(req.url || '/', 'http://localhost').pathname
    if (req.method === 'GET' && pathname === '/health') return send(200, '{"ok":true}', 'application/json')
    if (pathname.startsWith('/webhook/360dialog/')) {
      if (!dialog360Handler) return send(503, '360dialog не настроен.')
      return dialog360Handler(req, res)
    }
    if (pathname === '/webhook/twilio') {
      if (!twilioHandler) return send(503, 'WhatsApp Sandbox не настроен.')
      return twilioHandler(req, res)
    }

    const asset = files.get(pathname)
    if (req.method === 'GET' && asset) {
      try {
        const content = await fs.readFile(path.join(publicDir, asset[0]))
        return send(200, content, asset[1])
      } catch {
        return send(500, 'Файл чата недоступен.')
      }
    }
    if (pathname !== '/api/chat') return send(404)
    if (req.method !== 'POST') return send(405)

    const origin = req.headers.origin
    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.host) return send(403, 'Запрос отклонён.')
      } catch {
        return send(403, 'Запрос отклонён.')
      }
    }
    if (!(req.headers['content-type'] || '').toLowerCase().startsWith('application/json'))
      return send(415, 'Ожидается JSON.')

    try {
      const raw = await readBody(req)
      if (raw === null) return send(413, 'Сообщение слишком большое.')
      const payload = JSON.parse(raw)
      const sessionId = payload?.sessionId
      const text = payload?.text
      if (typeof sessionId !== 'string' || !/^[a-z\d_-]{16,128}$/i.test(sessionId))
        return send(400, 'Начните новый диалог.')
      if (typeof text !== 'string' || !text.trim() || text.trim().length > 500)
        return send(400, 'Напишите сообщение до 500 символов.')
      const reply = await bot.reply(sessionId, text.trim(), randomUUID())
      return send(200, JSON.stringify({ reply: reply || 'Сообщение уже принято.' }), 'application/json')
    } catch {
      return send(400, 'Не удалось прочитать сообщение. Попробуйте ещё раз.')
    }
  })
}

function main() {
  if (process.env.NODE_ENV !== 'production') {
    const envFile = path.join(__dirname, '.env')
    require('node:fs').existsSync(envFile) && process.loadEnvFile(envFile)
  }
  const env = process.env
  const port = Number(env.PORT || 8000)
  const host = env.HOST || '0.0.0.0'
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Проверьте PORT.')
  if (!/^[a-z\d._:-]+$/i.test(host)) throw new Error('Проверьте HOST.')

  const secret = env.WEB_SESSION_SECRET || env.TWILIO_AUTH_TOKEN || env.D360_API_KEY
  const bot = createBot({ channel: 'chat', sessionSecret: secret })
  const whatsappBot = (env.TWILIO_AUTH_TOKEN && env.TWILIO_WEBHOOK_URL) || (env.D360_API_KEY && env.D360_WEBHOOK_URL)
    ? createBot({ channel: 'whatsapp', sessionSecret: env.TWILIO_AUTH_TOKEN || env.D360_API_KEY })
    : null
  const server = createWebServer({ bot, whatsappBot, env })
  server.once('close', () => {
    bot.close()
    whatsappBot?.close()
  })
  server.on('error', (error) => {
    console.error('Ошибка запуска веб-чата. Проверьте HOST и PORT.', error.code)
    process.exitCode = 1
    server.close()
  })
  server.listen(port, host, () => console.log('MK Family · веб-чат · порт ' + port))
  if (env.D360_API_KEY && env.D360_WEBHOOK_URL) {
    void configureDialog360Webhook({ env }).catch((error) => {
      console.error('360dialog не смог принять адрес webhook. Проверьте настройки ключа и адреса.', error.message)
    })
  }
  process.once('SIGINT', () => server.close())
  process.once('SIGTERM', () => server.close())
}

if (require.main === module) {
  try { main() } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

module.exports = { createWebServer }
