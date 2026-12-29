const readline = require('node:readline')
const { createBot } = require('./index')
const { status } = require('./lib/bot')
const { money } = require('./lib/money')
const { displayDish } = require('./lib/catalog')

function summary(order) {
  return [
    order.id,
    status(order.status),
    order.at,
    order.channel === 'whatsapp' ? 'WhatsApp' : 'Чат',
    order.mode === 'delivery' ? 'доставка' : 'самовывоз',
    (order.fee ? 'от ' : '') + money(order.total),
  ].join(' · ')
}

function details(order) {
  const lines = [summary(order)]
  for (const group of order.groups) {
    lines.push(group.name + ' · ' + group.address + ' · ' + money(group.subtotal))
    for (const item of group.lines) {
      const id = /^MK\d{3,}$/.test(item.id) ? item.id + ' · ' : ''
      lines.push('  ' + id + displayDish(item) + ' — ' + item.qty + ' × ' + money(item.price))
    }
    if (group.fee) lines.push('  Курьер от ' + money(group.fee))
  }
  if (order.mode === 'delivery')
    lines.push((order.zone === 'city' ? 'По городу' : 'За город') + ' · ' + order.addr)
  lines.push('Тестовая оплата · ' + (order.pay === 'cash' ? 'наличные' : 'карта'))
  lines.push(order.note, ...order.checks)
  return lines.join('\n')
}

const actions = { 'принять': 'accepted', 'готов': 'ready', 'отменить': 'cancelled' }
const help = 'Список · Номер заказа для деталей · Принять MK-… · Готов MK-… · Отменить MK-… · Выход'

function execute(bot, line) {
  if (/^(?:список|list|обновить|)$/i.test(line)) {
    return bot.orders().map(summary).join('\n') || 'Пока нет заказов. Нажмите Enter, чтобы обновить список.'
  }
  const match = line.match(/^(?:(принять|готов|отменить)\s+)?(MK-[A-F0-9]{8})$/i)
  if (!match) return help
  const id = match[2].toUpperCase()
  if (match[1] && !bot.updateOrder(id, actions[match[1].toLowerCase()]))
    return 'Проверьте номер и текущий статус заказа.'
  const order = bot.orders().find((entry) => entry.id === id)
  return order ? details(order) : 'Заказ не найден в очереди.'
}

function main() {
  const bot = createBot()
  const terminal = !!(process.stdout.isTTY && process.stdin.isTTY)
  const input = readline.createInterface({ input: process.stdin, output: process.stdout, terminal })
  console.log('MK Family · Оператор · Тестовые заявки\n' + help + '\n')
  console.log(execute(bot, 'список'))
  input.setPrompt('\nОператор › ')
  if (terminal) input.prompt()
  input.on('line', (line) => {
    if (/^(выход|\/exit)$/i.test(line.trim())) return input.close()
    console.log(execute(bot, line.trim()))
    if (terminal) input.prompt()
  })
  input.once('SIGINT', () => input.close())
  input.once('close', () => bot.close())
}

if (require.main === module) main()
module.exports = { execute }
