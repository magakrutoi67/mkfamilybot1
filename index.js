const { createHmac, randomBytes } = require('node:crypto')
const { mkdirSync } = require('node:fs')
const path = require('node:path')
const { Store } = require('./lib/store')
const { now } = require('./lib/time')
const { renderText } = require('./lib/text')

const defaultDatabase = path.join(__dirname, 'storage', 'orders.sqlite')

// Keep one instance for all messages. The sender key selects their own conversation.
function createBot({
  dbPath = defaultDatabase,
  time = now,
  sessionSecret = randomBytes(32),
  channel = 'chat',
} = {}) {
  if (!['chat', 'whatsapp'].includes(channel)) throw new TypeError('Неизвестный канал')
  if (dbPath !== ':memory:') mkdirSync(path.dirname(dbPath), { recursive: true })
  const store = new Store(dbPath)
  const digest = (kind, value) =>
    createHmac('sha256', sessionSecret)
      .update(JSON.stringify([channel, kind, value]))
      .digest('hex')
  const key = (value) => typeof value === 'string' && value.trim() && value.length <= 256
  return {
    reply(senderId, text, messageId) {
      if (!key(senderId)) throw new TypeError('Нужен идентификатор диалога')
      if (typeof text !== 'string') throw new TypeError('Ожидается текст сообщения')
      if (messageId != null && !key(messageId)) throw new TypeError('Неверный идентификатор сообщения')
      const id = channel + ':' + digest('sender', senderId)
      const receipt = messageId == null ? null : digest('message', [senderId, messageId])
      const cleaned = text.trim()
      if (!cleaned || cleaned.length > 500)
        return 'Пришлите текст до 500 символов.\n500 таңбаға дейін мәтін жіберіңіз.'
      const message = store.act(id, cleaned, time(), receipt)
      if (!message) return null // The provider retried an already processed message.
      return renderText(message, store.session(id).s)
    },
    orders: () => store.list(),
    updateOrder: (id, status) => store.update(id, status),
    close: () => store.close(),
  }
}

module.exports = { createBot }
