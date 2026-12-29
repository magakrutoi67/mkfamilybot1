const { dish, venue, norm, displayDish } = require('./catalog')
const { money, priceOf } = require('./money')

// These steps have a natural numeric input or require explicit confirmation.
const plainSteps = new Set(['people', 'time', 'address', 'branch', 'review', 'done', 'fee', 'extra', 'pending', 'schedule'])
function numbered(message, state) {
  return message.chips.length > 1 && !plainSteps.has(state.stage) && !message.cards.length
}

// Interpret only choices that were actually offered in the preceding message.
function parseChoice(state, text) {
  const key = norm(text)
  if (!key) return text
  const last = state.last
  if (last && !last.cards.length) {
    const choice = last.chips.find((option) => norm(option.label) === key)
    if (choice) return choice.action
    if (numbered(last, state)) {
      const ordinals = [/^(первый|первая|первое|биринши)$/, /^(второй|вторая|второе|екинши)$/,
        /^(третий|третья|третье|ушинши)$/, /^(четвертый|четвертая|четвертое|тортинши)$/]
      const index = /^[1-9]$/.test(key) ? Number(key) - 1 :
        ordinals.findIndex((pattern) => pattern.test(key))
      if (index >= 0) return last.chips[index]?.action || { type: 'repeat' }
    }
  }
  if (state.cart.length) {
    const remove = key.match(/^(?:удали|удалить|убери|алып таста)(?: позицию| номер)? (\d{1,2})$/)
    const quantity = key.match(/^(?:количество|саны|порции|измени количество) (\d{1,2}) (?:на )?(\d{1,3})$/)
    if (remove || quantity) {
      const index = Number((remove || quantity)[1]) - 1
      const item = state.cart[index]
      if (!item || (quantity && Number(quantity[2]) > 100)) return { type: 'badLine' }
      return { type: 'set', value: item.id, qty: remove ? 0 : Number(quantity[2]) }
    }
  }
  if (text.startsWith('/') && state.lang === 'kk') {
    const kkCommands = {
      start: 'сәлем', help: 'көмек', menu: 'мәзір', restaurants: 'мейрамханалар',
      cart: 'себет', status: 'күйі', cancel: 'бас тарту', new: 'жаңа тапсырыс',
    }
    if (Object.hasOwn(kkCommands, key)) return kkCommands[key]
  }
  const shortcuts = {
    start: 'привет', help: 'помощь', menu: 'рестораны', restaurants: 'рестораны',
    cart: 'корзина', status: 'статус', cancel: 'отмени заказ', new: 'новый заказ',
  }
  if (text.startsWith('/') && Object.hasOwn(shortcuts, key)) return shortcuts[key]
  if (/^(?:қазақша|казакша|\/kk|\/kz)$/i.test(text)) return { type: 'lang', value: 'kk' }
  if (/^(?:русский|по-русски|\/ru)$/i.test(text)) return { type: 'lang', value: 'ru' }
  return text
}

function renderText(message, state) {
  const kk = state.lang === 'kk'
  const lines = [message.text]
  if (message.cards.length) {
    for (const [index, card] of message.cards.entries()) {
      const restaurants = [...new Set(card.lines.map((line) => dish(line.id).r))]
      const single = restaurants.length === 1
      const heading = single ? venue(restaurants[0]).name : restaurants.map((r) => venue(r).name).join(' + ')
      lines.push('', (index + 1) + '. ' + heading + ' · ' + money(priceOf(card.lines)))
      if (card.reason && !card.reason.includes(heading)) lines.push(card.reason)
      for (const line of card.lines) {
        const food = dish(line.id)
        const source = single ? '' : venue(food.r).name + ' · '
        lines.push('• ' + source + displayDish(food) + ' — ' + line.qty + ' × ' + money(food.price))
      }
    }
    if (message.cards.length === 1) {
      lines.push('', kk ? 'Себетке қосайын ба? «Иә» немесе «жоқ» деп жазыңыз.' : 'Добавить в корзину? Напишите «да» или «нет».')
    } else {
      lines.push('', kk ? 'Қайсысын таңдайсыз? Нөмірін жазыңыз.' : 'Какой вариант добавить? Напишите номер.')
    }
  } else if (numbered(message, state)) {
    for (const [i, option] of message.chips.entries()) lines.push((i + 1) + '. ' + option.label)
  } else if (message.chips.length && !['extra', 'time', 'people', 'pending', 'address'].includes(state.stage)) {
    lines.push(message.chips.map((c) => c.label).join(' / '))
  }
  return lines.filter((x) => typeof x === 'string').join('\n').trim()
}

module.exports = { parseChoice, renderText }
