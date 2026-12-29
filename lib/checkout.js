const { dish, venue, rules, displayDish } = require('./catalog')
const { money, calculate, priceOf, combine } = require('./money')
const { plan, label, stamp } = require('./time')
const { extra, blocked } = require('./recommend')
const { ingredients } = require('./understand')

const choose = (s, ru, kk, mix) => (s.lang === 'kk' ? kk : s.lang === 'mix' && mix ? mix : ru)
const btn = (label, type, value) => ({ label, action: { type, value } })
function say(s, stage, text, chips = [], cards = []) {
  s.stage = stage
  if (stage === 'offers' && cards.length) s.cards = cards
  return { text, chips, cards }
}
const notes = {
  none: ['Без комментария', 'Пікір жоқ'],
  forks: ['Нужны приборы', 'Ас құралдары керек'],
  separate: ['Упаковать отдельно', 'Бөлек ораңыз'],
  sauce: ['Соус отдельно', 'Тұздықты бөлек беріңіз'],
  check: ['Уточнить у оператора', 'Оператордан нақтылау'],
}
function checks(s, k = false) {
  const q = s.q,
    avoid = q.exclude.length ? q.exclude.join(', ') : ''
  return [
    q.allergy && (k ? 'Аллергияны тексеру' : 'Проверить аллергию'),
    q.veg && (k ? 'Вегетариандық мәзір' : 'Проверить вегетарианский состав'),
    q.children && (k ? 'Балаларға' : 'Для детей'),
    q.spice === 'mild' && (k ? 'Ащы емес' : 'Без острого'),
    q.spice === 'hot' && (k ? 'Ащы' : 'Острое'),
    avoid && (k ? 'Қоспау — ' : 'Исключить — ') + avoid,
    q.include.length && (k ? 'Нақтылау — ' : 'Уточнить — ') + q.include.join(', '),
    s.manualCheck && (k ? 'Құрамын тексеру' : 'Сверить состав'),
  ].filter(Boolean)
}
function info(s, lines, full = false) {
  const k = s.lang === 'kk',
    q = s.q
  const missing = k ? 'сайтта көрсетілмеген' : 'на сайте не указано'
  const servings = lines.map((l) => dish(l.id))
  if (!servings.length) return ''
  if (full)
    return (
      servings
        .map(
          (d) =>
            displayDish(d) +
            ' · ' +
            money(d.price) +
            '\n' +
            (k ? 'Құрамы — ' : 'Состав — ') +
            (d.composition || missing) +
            '. ' +
            (k ? 'Ащылығы — ' : 'Острота — ') +
            (d.spicy == null ? missing : d.spicy ? (k ? 'ащы' : 'острое') : k ? 'ащы емес' : 'не острое') +
            '.',
        )
        .join('\n') + (k ? '\nОператордан нақтылай аламын.' : '\nМогу уточнить у оператора.')
    )
  const msgs = []
  if (q.spice === 'mild' && servings.some((d) => d.spicy == null))
    msgs.push(k ? 'Ащылығы сайтта көрсетілмеген.' : 'Острота — на сайте не указано.')
  if (q.allergy || q.veg || q.exclude.some((x) => ingredients[x]) || s.manualCheck) {
    msgs.push(
      k
        ? 'Толық құрамы сайтта көрсетілмеген. Қауіпсіздігіне кепілдік жоқ.'
        : 'Полный состав — на сайте не указано. Безопасность не подтверждена.',
    )
  }
  if (msgs.length) msgs.push(k ? 'Оператордан нақтылайық.' : 'Уточним у оператора.')
  return msgs.join(' ')
}
function due(s) {
  return calculate(s.cart, s.mode, s.zone)
}
const rs = (s) => s.cart.map((l) => dish(l.id).r)
function quote(s, summary = false) {
  const k = s.lang === 'kk',
    calc = due(s)
  const out = []
  for (const g of calc.groups) {
    const b = s.at != null ? plan([g.r], s.at - rules.lead, s).locations[g.r] : null
    out.push(g.name + (b ? ' · ' + b.address : '') + ' — ' + money(g.subtotal))
    if (summary)
      out.push(...g.lines.map((l) => {
        const position = s.cart.findIndex((item) => item.id === l.id) + 1
        return position + '. ' + displayDish(dish(l.id)) + ' · ' + l.qty + ' × ' + money(dish(l.id).price)
      }))
    if (g.fee && s.mode === 'delivery')
      out.push(
        (k ? 'Курьер кемінде ' : 'Курьер от ') +
          money(g.fee) +
          (k ? '. Тегін жеткізуге тағы ' : '. До бесплатной ещё ') +
          money(g.gap) +
          '.',
      )
    if (g.fee === 0 && s.mode === 'delivery') out.push(k ? 'Жеткізу тегін.' : 'Доставка бесплатно.')
  }
  if (calc.fee || calc.groups.length > 1 || summary)
    out.push(
      (k ? 'Барлығы ' : 'Итого ') + (calc.fee ? (k ? 'кемінде ' : 'от ') : '') + money(calc.total) + '.',
    )
  if (calc.fee)
    out.push(k ? 'Жеткізу ақысын оператор нақтылайды.' : 'Точную цену доставки уточнит оператор.')
  return out.join('\n')
}
function sequence(s, n, prefix = '') {
  const tr = (...a) => choose(s, ...a)
  const k = s.lang === 'kk'
  const ask = (stage, msg, buttons = []) => say(s, stage, [prefix, msg].filter(Boolean).join('\n'), buttons)
  if (!s.cart.length) return ask('idle', tr('Корзина пуста. Что подобрать?', 'Себет бос. Не ұсына аламын?'))
  if (!rules.pickup) s.mode = 'delivery'
  const calc = due(s)
  if (calc.subtotal > s.budget && s.budget != null)
    return ask(
      'budgetEdit',
      tr(
        'Корзина дороже бюджета. Уберите позицию или укажите новый лимит.',
        'Сома бюджеттен асты. Тағамды алып тастаңыз немесе бюджетті өзгертіңіз.',
      ),
      [btn(tr('К выбору', 'Таңдауға'), 'back')],
    )
  if (s.cart.some((l) => blocked(dish(l.id), s.q)))
    return ask(
      'edit',
      tr(
        'В корзине есть исключённое блюдо. Уберите его или выберите замену.',
        'Себетте шектеуге сай емес тағам бар. Алып тастаңыз немесе ауыстырыңыз.',
      ),
      [btn(tr('К выбору', 'Таңдауға'), 'back')],
    )
  const p = plan(rs(s), n, s)
  if (s.at != null && !p.ok) {
    s.proposed = p.at
    s.at = null
    return ask(
      'time',
      tr('К этому времени не успеем. Нужно минимум ', 'Осы уақытқа үлгермейміз. Кемінде ') +
        rules.lead +
        tr(' минут. Ближайшее время — ', ' минут қажет. Ең ерте уақыт — ') +
        label(p.at, n, k) +
        '?',
      [btn(label(p.at, n, k), 'time', p.at)],
    )
  }
  if (!s.upsell) {
    const d = extra(s)
    if (d && !s.manualCheck) {
      s.upsell = d.id
      const sum = priceOf(combine(s.cart, [{ id: d.id, qty: 1 }]))
      return ask(
        'extra',
        tr('Добавить к заказу ', 'Тапсырысқа қосайын ба — ') +
          displayDish(d) +
          ' · ' +
          venue(d.r).name +
          (k ? ' · ' : ' за ') +
          money(d.price) +
          '? ' +
          tr('Новая сумма блюд — ', 'Тағамдар сомасы ') +
          money(sum) +
          '.',
        [btn(tr('Добавить', 'Қосу'), 'extra', d.id), btn(tr('Нет, спасибо', 'Жоқ, рақмет'), 'skip')],
      )
    }
    s.upsell = 'none'
  }
  if (!s.mode)
    return ask(
      'mode',
      tr(
        'Доставка или самовывоз?',
        'Жеткізу керек пе, әлде өзіңіз алып кетесіз бе?',
        'Жеткізу немесе самовывоз?',
      ),
      [
        btn(tr('Доставка', 'Жеткізу'), 'mode', 'delivery'),
        btn(tr('Самовывоз', 'Өзім алып кетемін'), 'mode', 'pickup'),
      ],
    )
  if (rs(s).includes('travelerscoffee') && !s.branches.travelerscoffee && s.mode === 'pickup') {
    const available = venue('travelerscoffee').branches.filter(
      (b) => s.at == null || plan(rs(s), n, { ...s, branches: { travelerscoffee: b.code } }).ok,
    )
    if (available.length === 1) s.branches.travelerscoffee = available[0].code
    else
      return ask(
        'branch',
        tr('Из какого филиала заберёте заказ?', 'Қай филиалдан алып кетесіз?'),
        available.map((b) => btn(b.address, 'branch', b.code)),
      )
  }
  if (s.mode === 'delivery' && !s.zone)
    return ask(
      'zone',
      tr(
        'По городу или за город? К загородной зоне относятся ' + rules.suburbs.join(', ') + '.',
        'Қала ішінде ме, қала сыртында ма? Қала сыртындағы аймақтар — ' +
          rules.suburbs.map((name) => name === 'пригород' ? 'қала маңы' : name).join(', ') + '.',
      ),
      [
        btn(tr('По городу', 'Қала іші'), 'zone', 'city'),
        btn(tr('За город', 'Қала сырты'), 'zone', 'outer'),
      ],
    )
  if (calc.fee && s.budget != null && calc.total > s.budget && s.feeOK !== calc.total)
    return ask(
      'fee',
      quote(s) +
        '\n' +
        (rules.pickup ? tr(
          'С курьером выйдет за бюджет. Согласны или заберёте сами?',
          'Жеткізумен бюджеттен асады. Келісесіз бе, әлде өзіңіз алып кетесіз бе?',
        ) : tr('С курьером выйдет за бюджет. Согласны?', 'Жеткізумен бюджеттен асады. Келісесіз бе?')),
      [
        btn(tr('Согласен с доплатой', 'Келісемін'), 'fee'),
        ...(rules.pickup ? [btn(tr('Самовывоз', 'Өзім алып кетемін'), 'mode', 'pickup')] : []),
      ],
    )
  if (s.mode === 'delivery' && !s.addr)
    return ask(
      'address',
      quote(s) +
        '\n' +
        tr(
          'Укажите вымышленный адрес вида «Тестовая 12».',
          'Ойдан шығарылған мекенжайды жазыңыз. Мысалы, «Сынақ 12».',
        ),
      [
        btn(tr('Тестовая, 12', 'Сынақ 12'), 'address', 12),
        btn(tr('Тестовая, 24', 'Сынақ 24'), 'address', 24),
      ],
    )
  if (s.at == null) {
    s.proposed = null
    return ask(
      'time',
      tr('На какое время? Ближайшее — ', 'Қай уақытқа? Ең ерте уақыт — ') + label(p.at, n, k) + '.',
      [btn(tr('На ближайшее', 'Ең жақын уақыт'), 'time', 'soon')],
    )
  }
  if (!s.pay)
    return ask(
      'pay',
      tr(
        'Как оплатите? Это имитация, деньги не спишутся.',
        'Қалай төлейсіз? Сынақ төлемі, ақша алынбайды.',
      ),
      [btn(tr('Картой', 'Картамен'), 'pay', 'card'), btn(tr('Наличными', 'Қолма-қол'), 'pay', 'cash')],
    )
  if (!s.note)
    return ask(
      'note',
      tr('Оставить комментарий к заказу?', 'Тапсырысқа пікір қосасыз ба?'),
      Object.keys(notes)
        .slice(0, 4)
        .map((v) => btn(notes[v][+k], 'note', v)),
    )
  const pickup = s.mode === 'pickup'
  const detail = [
    pickup
      ? tr('Самовывоз', 'Өзім алып кетемін')
      : tr('Доставка', 'Жеткізу') +
        ' · ' +
        (s.zone === 'outer' ? tr('за город', 'қала сырты') : tr('по городу', 'қала іші')) +
        ' · ' +
        s.addr,
    label(s.at, n, k),
    s.pay === 'card' ? tr('карта', 'карта') : tr('наличные', 'қолма-қол'),
    notes[s.note][+k],
    ...checks(s, k),
  ].join(' · ')
  return ask(
    'review',
    quote(s, true) +
      '\n' +
      detail +
      '\n' +
      tr(
        'Подтвердить тестовый заказ? ' + rules.finalPrice[0].toUpperCase() + rules.finalPrice.slice(1) + '.',
        'Сынақ тапсырысын растайсыз ба? Соманы оператор нақтылайды.',
      ),
    [
      btn(tr('Подтверждаю', 'Растаймын'), 'confirm'),
      btn(tr('Изменить', 'Өзгерту'), 'edit'),
      btn(tr('Отменить заказ', 'Бас тарту'), 'cancel'),
    ],
  )
}
function put(s, lines, n, { replace = false, more = false } = {}) {
  const tr = (...a) => choose(s, ...a)
  const basket = combine(replace ? [] : s.cart, lines)
  if (basket.some((l) => l.qty > 100) || basket.length > 20)
    return say(
      s,
      s.stage,
      tr('Лимит демо — 20 строк и 100 порций на строку.', 'Сынақ шегі — 20 жол, әр жолда 100 порция.'),
    )
  if (lines.some((l) => blocked(dish(l.id), s.q)))
    return say(
      s,
      'idle',
      tr(
        'Эта позиция противоречит вашим ограничениям. Изменим выбор?',
        'Бұл тағам шектеулеріңізге сай емес. Басқасын таңдаймыз ба?',
      ),
      [btn(tr('К выбору', 'Таңдауға'), 'back')],
    )
  if (s.budget != null && priceOf(basket) > s.budget)
    return say(
      s,
      'budgetEdit',
      tr(
        'Сумма превысит бюджет. Корзину не меняю. Укажите новый лимит или уберите позицию.',
        'Бюджеттен асады. Себет өзгермеді. Бюджетті өзгертіңіз немесе позицияны алып тастаңыз.',
      ),
    )
  const p = plan(
    basket.map((l) => dish(l.id).r),
    n,
    s,
  )
  if (!p.ok || (s.at == null && p.at !== n + rules.lead)) {
    s.pending = { lines, replace, more }
    s.proposed = p.at
    return say(
      s,
      'pending',
      tr(
        'Сейчас не успеем приготовить. Доступен предзаказ на ',
        'Қазір дайындап үлгермейміз. Алдын ала тапсырыс беруге болады — ',
      ) +
        label(p.at, n, s.lang === 'kk') +
        '?',
      [btn(label(p.at, n, s.lang === 'kk'), 'time', p.at), btn(tr('К выбору', 'Таңдауға'), 'back')],
    )
  }
  s.cart = basket
  s.feeOK = null
  const message = tr('В корзине', 'Себетте') + ' · ' + money(priceOf(basket)) + '.'
  if (more)
    return say(s, 'cart', message, [
      btn(tr('Оформить', 'Рәсімдеу'), 'checkout'),
      btn(tr('Добавить ещё', 'Тағы қосу'), 'back'),
    ])
  return sequence(s, n, message + (s.q.allergy || s.manualCheck ? '\n' + info(s, lines) : ''))
}
function snapshot(s, n) {
  const p = plan(rs(s), n, s)
  if (!p.ok || s.at == null || s.stage !== 'review') throw new Error('Проверьте время')
  const calc = due(s)
  return {
    at: stamp(s.at),
    created: stamp(n),
    channel: s.channel || 'chat',
    mode: s.mode,
    zone: s.mode === 'delivery' ? s.zone : null,
    addr: s.mode === 'delivery' ? s.addr : null,
    pay: s.pay,
    note: notes[s.note][0],
    checks: checks(s),
    people: s.people || 1,
    ...calc,
    groups: calc.groups.map((g) => ({
      ...g,
      address: p.locations[g.r].address,
      lines: g.lines.map((l) => {
        const { name, price, portion } = dish(l.id)
        return { ...l, name, price, portion }
      }),
    })),
  }
}
module.exports = { choose, btn, say, sequence, put, snapshot, info, notes, due, rs, checks, quote }
