const { createHmac, timingSafeEqual } = require('node:crypto')

// Twilio signs the public URL and every form field in key order.
// https://www.twilio.com/docs/usage/webhooks/webhooks-security
function validate(url, token, form, signature) {
  if (!signature) return false
  const keys = [...form.keys()].sort()
  if (keys.length !== new Set(keys).size) return false
  const payload = url + keys.map((key) => key + form.get(key)).join('')
  const expected = Buffer.from(createHmac('sha1', token).update(payload).digest('base64'))
  const actual = Buffer.from(signature)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

function escapeXML(text) {
  const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }
  return text.replace(/[&<>"']/g, (char) => escapes[char])
}

function twiml(text) {
  if (!text) return '<Response/>'
  const messages = []
  // Preserve every line of a long receipt, including the total and confirmation.
  let rest = text.toWellFormed().replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
  const limit = 1500
  while (rest.length > limit) {
    let end = rest.lastIndexOf('\n', limit - 1) + 1
    if (end < limit / 2) end = limit
    if (/[\uD800-\uDBFF]/.test(rest[end - 1])) end--
    messages.push(rest.slice(0, end))
    rest = rest.slice(end)
  }
  messages.push(rest)
  return '<Response>' + messages.map((part) => '<Message>' + escapeXML(part) + '</Message>').join('') + '</Response>'
}

async function handle(form, bot) {
  const sender = form.get('From') || ''
  const id = form.get('MessageSid') || ''
  if (!/^whatsapp:\+\d{7,15}$/.test(sender) || !/^(SM|MM)[a-f\d]{32}$/i.test(id)) return null

  // A caption like "да" on an attachment must never confirm an order.
  const text = form.get('Body') || ''
  const unsupported =
    (form.get('MessageType') || 'text') !== 'text' ||
    (form.get('NumMedia') || '0') !== '0' ||
    [...form.keys()].some((key) => /^(MediaUrl\d+|MediaContentType\d+|Latitude|Longitude|ButtonPayload)$/.test(key))
  if (unsupported || !text.trim() || text.length > 500) {
    return twiml('Пришлите текст до 500 символов.\n500 таңбаға дейін мәтін жіберіңіз.')
  }
  return twiml(await bot.reply(sender, text, id))
}

module.exports = { validate, handle, twiml }
