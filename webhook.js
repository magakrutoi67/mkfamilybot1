const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { validate, handle } = require('./lib/whatsapp')

const route = '/webhook/twilio'

function settings(env) {
  const token = env.TWILIO_AUTH_TOKEN
  const url = env.TWILIO_WEBHOOK_URL
  if (!token || /\s/.test(token)) throw Error('Проверьте TWILIO_AUTH_TOKEN.')
  const parsed = URL.parse(url)
  if (!parsed || parsed.protocol !== 'https:' || parsed.origin + route !== url)
    throw Error('Для TWILIO_WEBHOOK_URL нужен точный HTTPS-адрес с путём ' + route + '.')
  const port = Number(env.PORT || 8000)
  const host = env.HOST || '127.0.0.1'
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Проверьте PORT.')
  if (!/^[a-z0-9._:-]+$/i.test(host)) throw Error('Проверьте HOST.')
  return { token, url, port, host }
}

async function readForm(req) {
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > 16384) return null
    chunks.push(chunk)
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'))
}

function createHandler({ bot, env = process.env }) {
  const { token, url } = settings(env)
  return async (req, res) => {
    function send(code, data = '', mime = 'text/plain') {
      res.writeHead(code, { 'Content-Type': mime + '; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(data)
    }
    if (req.method === 'GET' && req.url === '/health') return send(200, '{"ok":true}', 'application/json')
    if (req.url !== route) return send(404)
    if (req.method !== 'POST') return send(405)
    const mime = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
    if (mime !== 'application/x-www-form-urlencoded') return send(415)
    try {
      const form = await readForm(req)
      if (!form) return send(413)
      if (!validate(url, token, form, req.headers['x-twilio-signature'])) return send(403)
      const xml = await handle(form, bot)
      if (xml === null) return send(400)
      send(200, xml, 'text/xml')
    } catch {
      // Never include a guest's number, message, or credentials in logs or error replies.
      send(500)
    }
  }
}

function createServer({ bot, env = process.env }) {
  return http.createServer(createHandler({ bot, env }))
}

function main() {
  const filename = path.join(__dirname, '.env')
  if (fs.existsSync(filename)) process.loadEnvFile(filename)
  const env = process.env
  const { host, port } = settings(env)
  const { createBot } = require('./index')
  const bot = createBot({ channel: 'whatsapp', sessionSecret: env.TWILIO_AUTH_TOKEN })
  const server = createServer({ bot, env })
  server.once('close', () => bot.close())
  server.on('error', (err) => {
    console.error('Ошибка запуска вебхука. Проверьте HOST и PORT.', err.code)
    process.exitCode = 1
    server.close()
  })
  server.listen(port, host, () => console.log('MK Family · Twilio Sandbox · POST ' + route + ' · порт ' + port))
  process.once('SIGINT', () => server.close())
  process.once('SIGTERM', () => server.close())
}

if (require.main === module) {
  try {
    main()
  } catch (err) {
    console.error(err.message)
    process.exitCode = 1
  }
}

module.exports = { createServer, createHandler }
