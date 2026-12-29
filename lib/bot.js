const { dish, items, venue, rules, displayDish } = require('./catalog')
const { parse, ingredients } = require('./understand')
const { empty, update, meaningful, search, multi, has, blocked } = require('./recommend')
const { priceOf, money, combine } = require('./money')
const { now, plan, label, day, requestTime, hours, open, clock } = require('./time')
const { choose, btn, say, sequence, put, snapshot, info, notes, due, rs, quote } = require('./checkout')
const { parseChoice } = require('./text')

function initial(lang = 'ru', channel = 'chat') {
  return {
    lang,
    channel,
    q: empty(),
    cart: [],
    cards: [],
    stage: 'idle',
    people: null,
    budget: null,
    mode: rules.pickup ? null : 'delivery',
    zone: null,
    addr: null,
    at: null,
    pay: null,
    note: null,
    branches: {},
    upsell: null,
    manualCheck: false,
    parts: [],
    lastOrder: null,
  }
}
const trFor =
  (s) =>
  (...args) =>
    choose(s, ...args)
function tagged(s, result, code) {
  // Only controlled categories are counted. No raw queries or customer data.
  result.metric = {
    label:
      s.q.wants[0] ||
      { asian: 'Паназиатская кухня', kz: 'Казахская кухня', uz: 'Узбекская кухня', tr: 'Турецкая кухня' }[
        s.q.cuisine
      ] ||
      s.q.terms[0] ||
      'Подбор',
    miss: code || '',
  }
  return result
}
function question(s, at, n, why, stage = 'schedule') {
  const tr = trFor(s),
    k = s.lang === 'kk'
  if (!Number.isFinite(at))
    return say(
      s,
      'idle',
      tr('Нет общего времени. Измените состав корзины.', 'Ортақ уақыт жоқ. Себетті өзгертіңіз.'),
    )
  s.proposed = at
  const noon = day(at) + 13 * 60
  const later = stage === 'schedule' && at < noon ? [btn(label(noon, n, k), 'time', noon)] : []
  return say(
    s,
    stage,
    [
      why,
      tr('Ближайшее время — ', 'Ең ерте уақыт — ') + label(at, n, k) + '. ' + tr('Подойдёт?', 'Жарай ма?'),
    ]
      .filter(Boolean)
      .join('\n'),
    [btn(label(at, n, k), 'time', at), ...later, btn(tr('Другое время', 'Басқа уақыт'), 'otherTime')],
  )
}
function suggest(s, n, pre = '') {
  const tr = trFor(s),
    k = s.lang === 'kk',
    q = s.q
  const remaining = (s.budget ?? Infinity) - priceOf(s.replacing ? [] : s.cart)
  const context = s.replacing ? { ...s, cart: [] } : s
  const warn = tr(
    'Сейчас кухня закрыта или уже не успеет к выбранному времени.',
    'Асхана қазір жабық немесе осы уақытқа үлгермейді.',
  )
  let answer
  if (s.parts.length > 1) {
    const { lines, problem } = multi(s.parts, context, n, s.other)
    if (!problem) {
      const total = priceOf(lines)
      if (total > remaining)
        return tagged(
          s,
          say(
            s,
            'budget',
            tr('Вместе получится ', 'Жалпы сомасы ') +
              money(total) +
              tr('. Это выше бюджета. Изменить лимит?', '. Бюджеттен асады. Бюджетті өзгертесіз бе?'),
          ),
          'Бюджет',
        )
      const p = plan([...rs(context), ...lines.map((x) => dish(x.id).r)], n, s)
      if (!p.ok || (!s.at && p.at !== n + rules.lead)) return question(s, p.at, n, warn)
      const different = new Set(lines.map((l) => dish(l.id).r)).size > 1
      return tagged(
        s,
        say(
          s,
          'offers',
          [
            pre,
            different
              ? tr(
                  'Собрал общую корзину. Курьер для каждого ресторана считается отдельно.',
                  'Ортақ себет дайын. Әр мейрамханаға жеткізу бөлек есептеледі.',
                  'Ортақ себет готова. Доставка для каждого ресторана отдельно.',
                )
              : tr('В одном ресторане нашлись обе позиции.', 'Екі тағам да бір мейрамханада бар.'),
            info(s, lines),
          ]
            .filter(Boolean)
            .join('\n'),
          [btn(tr('Добавить всё', 'Бәрін қосу'), 'pick', 1)],
          [{ lines, total, reason: tr('По вашему запросу', 'Сұранысыңыз бойынша') }],
        ),
      )
    }
    answer = problem
    if (!problem.closed) s.parts = []
  } else answer = search(q, context, n, remaining)
  const { cards, fallback, only, closed, location, expensive } = answer
  const failed = answer.q || q
  const why = []
  if (fallback === 'brand')
    why.push(tr('Такого ресторана в MK Family нет.', 'MK Family тобында ондай мейрамхана жоқ.'))
  else if ((fallback === 'ingredient' && failed.include.includes('ананас')) || fallback === 'missing') {
    why.push(
      (failed.r ? venue(failed.r).name + ' — ' : '') +
        tr('Точного совпадения в меню нет.', 'Мәзірде дәл осындай нұсқа жоқ.'),
    )
  } else if (fallback === 'ingredient') {
    s.manualCheck = true
    why.push(
      tr(
        'Нужный ингредиент не подтверждён. Состав — на сайте не указано. Уточним у оператора.',
        'Қажетті өнім расталмаған. Құрамы сайтта көрсетілмеген. Оператордан нақтылайық.',
      ),
    )
  } else if (fallback)
    why.push(tr('Точного совпадения по ограничениям нет.', 'Шектеулерге дәл келетін нұсқа жоқ.'))
  if (closed)
    return question(
      s,
      closed,
      n,
      [...why, (location ? venue(location).name + ' · ' : '') + warn].join('\n'),
    )
  if (expensive) {
    const d = expensive
    const text =
      tr(
        'В этот бюджет заказ не помещается. Вариант дороже — ',
        'Бюджет жеткіліксіз. Қымбатырақ нұсқа — ',
      ) +
      venue(d.r).name +
      ' · ' +
      displayDish(d) +
      ' · ' +
      d.qty +
      ' × ' +
      money(d.price) +
      ' = ' +
      money(d.total) +
      '. ' +
      tr('Какой лимит поставить?', 'Бюджетті қаншаға өзгертеміз?')
    return tagged(s, say(s, 'budget', [...why, text].join('\n')), 'Бюджет')
  }
  if (!cards.length)
    return tagged(
      s,
      say(
        s,
        'idle',
        [
          ...why,
          tr(
            'Нет подходящих позиций. Какие условия можно изменить?',
            'Сәйкес тағам жоқ. Қай шартты өзгертуге болады?',
          ),
        ].join('\n'),
      ),
      'Ограничения',
    )
  const msg = []
  if (pre) msg.push(pre)
  msg.push(...why)
  if (answer.partial?.length && cards.length) {
    for (const c of cards) {
      c.lines = combine(answer.partial, c.lines)
      c.total = priceOf(c.lines)
      c.reason = tr('С заменой отсутствующей позиции', 'Жоқ тағамға балама')
    }
    const within = cards.filter((c) => c.total <= remaining)
    if (!within.length)
      return tagged(
        s,
        say(
          s,
          'budget',
          tr(
            'С заменой получится дороже бюджета. Изменить лимит?',
            'Ауыстырсақ, бюджеттен асады. Бюджетті өзгертеміз бе?',
          ),
        ),
        'Бюджет',
      )
    cards.splice(0, cards.length, ...within)
  }
  if (fallback) msg.push(tr('Вот альтернативы из меню.', 'Мәзірдегі балама нұсқалар.'))
  else if (only.size === 1 && (q.exactIds || q.wants.length || q.terms.length) && !q.r && !q.cuisine)
    msg.push(
      tr('В этой подборке подходит только ', 'Осы сұранысқа тек ') +
        venue(cards[0].r).name +
        (k ? ' сай келеді.' : '.'),
    )
  else if (s.lang === 'mix')
    msg.push(
      'Міне, варианты на ' +
        (s.people || 1) +
        ' чел.' +
        (s.budget != null ? ' До ' + money(s.budget) + '.' : ''),
    )
  else if (s.people || s.budget != null)
    msg.push(
      tr('Подобрал на ', 'Ұсыныс — ') +
        (s.people || 1) +
        tr(' чел.', ' адамға.') +
        (s.budget != null ? tr(' Бюджет до ', ' Бюджет ') + money(s.budget) + '.' : ''),
    )
  else
    msg.push(
      tr(
        'Вот что есть в меню. Выберите вариант или уточните пожелания.',
        'Мәзірден мына нұсқаларды таптым. Қайсысын таңдайсыз?',
      ),
    )
  if (s.at != null) msg.push(tr('На ', 'Уақыты — ') + label(s.at, n, k) + '.')
  const caution = info(
    s,
    cards.flatMap((c) => c.lines),
  )
  if (caution && fallback !== 'ingredient' && !msg.some((x) => x.includes(caution))) msg.push(caution)
  return tagged(s, say(s, 'offers', msg.join('\n'), [], cards), fallback ? 'Нет точного совпадения' : '')
}
function reset(s, order = s.lastOrder) {
  const fresh = initial(s.lang, s.channel)
  for (const key of Object.keys(s)) delete s[key]
  Object.assign(s, fresh, { lastOrder: order })
}
function reply(s, input, n = now(), orders) {
  const raw = typeof input === 'string' ? input.trim() : ''
  const a = typeof input === 'object' && input ? input : {}
  let type = a.type,
    value = a.value
  const o = parse(raw, s, n),
    t = o.t,
    f = o.f
  s.lang = o.lang
  const tr = trFor(s),
    k = s.lang === 'kk'
  const simple = (text, stage = s.stage, chips = []) => say(s, stage, text, chips)
  const idle = () =>
    simple(
      tr(
        'Что хочется сегодня? Можно написать «нас двое, хотим плов до 8 000 ₸» или «рестораны».',
        'Бүгін не жегіңіз келеді? Мысалы, «екі адамға 8 000 ₸ дейін палау» немесе «мейрамханалар».',
        'Сәлем! Что подберём?',
      ),
      'idle',
    )
  const invalid = () =>
    simple(
      tr(
        'Уточните выбор. Эта команда сейчас недоступна.',
        'Таңдауыңызды нақтылаңыз. Бұл әрекет қазір қолжетімсіз.',
      ),
    )
  if (type === 'repeat' && s.last) {
    return say(s, s.stage, tr('Выберите номер из списка.', 'Тізімнен нөмір таңдаңыз.'), s.last.chips)
  }
  if (type === 'badLine') {
    return simple(tr('Проверьте номер в корзине и количество до 100.', 'Себеттегі нөмір мен санды тексеріңіз. Шегі — 100.'))
  }
  if (type === 'lang' && ['ru', 'kk'].includes(value)) {
    s.lang = value
    if (s.stage === 'offers') return suggest(s, n)
    if (s.cart.length) return sequence(s, n)
    return idle()
  }
  if (o.guard)
    return simple(
      tr(
        'Цены и правила изменить не могу. Подберу по меню в рамках вашего бюджета.',
        'Баға мен ережелерді өзгерте алмаймын. Бюджетіңізге сай тағам ұсынамын.',
      ),
    )
  if (/^(?:помощь|помоги|что (?:ты )?умеешь|команды|help|комек|не истей аласын)$/.test(t)) {
    return simple(tr(
      'Напишите, что хотите, на сколько человек и какой бюджет.\n«Рестораны» — список кухонь.\n«Корзина» — блюда и сумма.\n«Количество 1 2» — две порции первой позиции.\n«Удали 1» — убрать первую позицию.\n«Оформить», «статус» или «отмени заказ».\nДля доставки используйте вымышленный адрес «Тестовая 12».',
      'Тағамды, адам санын және бюджетті жазыңыз.\n«Мейрамханалар» — асханалар тізімі.\n«Себет» — тағамдар мен сома.\n«Саны 1 2» — бірінші тағамнан екі порция.\n«Алып таста 1» — бірінші тағамды алып тастау.\n«Рәсімдеу», «күйі» немесе «бас тарту».\nЖеткізу үшін «Сынақ 12» сияқты ойдан шығарылған мекенжайды қолданыңыз.',
    ))
  }
  if (/^(?:меню|рестораны|какие есть рестораны|список ресторанов|какие рестораны|заведения|мейрамханалар|мазiр|мазир|кандай мейрамханалар бар)$/.test(t)) {
    const lines = rules.restaurants.map((r) => {
      const active = r.branches.some((b) => open(b, n))
      return r.name + ' · ' + r[k ? 'kk' : 'ru'] + (active ? '' : tr(' (закрыто)', ' (жабық)'))
    })
    return simple(lines.join('\n') + '\n' + tr('Что подобрать? Напишите название или кухню.', 'Қайсысын қалайсыз? Атауын немесе асхананы жазыңыз.'))
  }
  if (/^(?:спасибо|спс|благодарю|рахмет|ракмет|большое спасибо|коп ракмет)$/.test(t)) {
    return simple(tr('Пожалуйста!', 'Оқасы жоқ!'), s.stage, s.last?.chips || [])
  }
  const reference = raw.match(/\bMK-[A-F0-9]{8}\b/i)?.[0].toUpperCase()
  if (type === 'cancelOrder' || o.cancel || type === 'cancel') {
    if (/не отменяй|не отменять|отменять не надо|бас тартпа/.test(t))
      return simple(tr('Заказ сохранён.', 'Тапсырыс сақталды.'))
    if (!reference && /(?:^| )mk(?: |$)/.test(t)) return invalid()
    if (
      type === 'cancelOrder' || reference ||
      (!s.cart.length && s.lastOrder && (s.stage === 'done' || /подтвержден|последн/.test(t)))
    ) {
      const id = type === 'cancelOrder' ? value : reference || s.lastOrder
      if (!orders?.cancel(id))
        return simple(tr('Активный заказ не найден.', 'Белсенді тапсырыс табылмады.'))
      if (id === s.lastOrder && !s.cart.length && s.stage === 'done') reset(s, null)
      else if (id === s.lastOrder) s.lastOrder = null
      return simple(tr('Тестовый заказ ', 'Сынақ тапсырысы ') + id + tr(' отменён.', ' тоқтатылды.'))
    }
    reset(s)
    return simple(tr('Корзина очищена. Начнём заново?', 'Себет тазартылды. Қайта бастаймыз ба?'), 'idle')
  }
  if (type === 'new' || /^новый заказ|^сначала|^начать заново|^жана тапсырыс/.test(t)) {
    reset(s)
    return idle()
  }
  if (type === 'status' || /статус|где мой заказ|тапсырыс куйи|^куйи(?: |$)/.test(t)) {
    const order = orders?.get(reference || s.lastOrder)
    return simple(
      order
        ? order.id + ' · ' + status(order.status, k)
        : tr('Подтверждённых заказов пока нет.', 'Расталған тапсырыс жоқ.'),
    )
  }
  if (
    /бесплатн[а-я]* достав|достав[а-я]* бесплатн|условия доставки|стоимость доставки|сколько (?:стоит )?(?:доставка|курьер)|цена доставки|тегин жеткиз|жеткизу канша|жеткизу акысы|до скольки достав/.test(
      t,
    )
  ) {
    const window =
      clock(rules.delivery[0]) + '–' + (rules.delivery[1] === 1440 ? '24:00' : clock(rules.delivery[1]))
    const detail =
      tr('Доставка ', 'Жеткізу ') +
      window +
      tr('. Бесплатно по городу от ', '. Қала ішінде тегін жеткізу ') +
      money(rules.free.city) +
      tr(', за городом от ', ', қала сыртында ') +
      money(rules.free.outer) +
      tr('. Ниже порога курьер от ', '. Одан төмен болса, курьер кемінде ') +
      money(rules.minimum) +
      tr(' за ресторан. Точную сумму уточнит оператор.', ' әр мейрамханаға. Нақты соманы оператор айтады.')
    return simple(detail + (s.cart.length ? '\n' + quote(s) : ''), s.stage, s.last?.chips || [])
  }
  if (
    /часы работы|когда (?:откр|закр)|до скольки|во сколько (?:откр|закр)|адрес ресторана|где находится|жумыс уакыты|кайда орналас/.test(
      t,
    )
  ) {
    const v = venue(f.r || s.q.r || rs(s)[0])
    return simple(
      v
        ? v.name +
            '\n' +
            v.branches
              .map(
                (b) =>
                  b.address +
                  ' · ' +
                  hours(b) +
                  ' · ' +
                  (open(b, n) ? tr('открыто', 'ашық') : tr('закрыто', 'жабық')),
              )
              .join('\n')
        : tr('Какой ресторан вас интересует?', 'Қай мейрамхана туралы білгіңіз келеді?'),
      s.stage,
      s.last?.chips || [],
    )
  }
  if (raw.length > 500 || /(?:\d[ \t()+.-]*){9,}|@/.test(raw))
    return simple(
      tr(
        'Не указывайте личные данные. Используйте только вымышленный адрес «Тестовая 12».',
        'Жеке деректерді жазбаңыз. Тек «Сынақ 12» сияқты мекенжайды қолданыңыз.',
      ),
    )
  if (type === 'inspect' && dish(value)) return simple(info(s, [{ id: value }], true))
  if (type === 'back' || /верн[уи]|к выбору|подобрать еще|назад|тагы танда/.test(t)) {
    s.pending = null
    s.parts = []
    s.replacing = false
    if (s.cards.length && s.stage !== 'offers')
      return say(
        s,
        'offers',
        tr('Последние варианты. Что добавить?', 'Соңғы нұсқалар. Не қосамыз?'),
        [],
        s.cards,
      )
    return idle()
  }
  if (type === 'restaurant' && venue(value)) {
    s.q = { ...empty(), r: value, exclude: s.q.exclude, allergy: s.q.allergy, spice: s.q.spice }
    s.parts = []
    return suggest(s, n)
  }
  if (s.cart.length && /(?:поменя|измен|смен|друго[йе]|ауыстыр|озгерт)/.test(t)) {
    if (/время|времени|уакыт/.test(t) && !o.exact) return reply(s, { type: 'change', value: 'time' }, n, orders)
    if (/оплат|толем/.test(t) && !o.pay) return reply(s, { type: 'change', value: 'pay' }, n, orders)
    if (/адрес|мекенжай/.test(t) && !o.addr && s.mode === 'delivery') {
      s.addr = null
      return sequence(s, n)
    }
  }
  if (type === 'edit' || /^изменить$|^изменить заказ$|^озгерту$/.test(t)) {
    return simple(
      tr(
        'Что изменить? Можно также написать новый бюджет или блюдо.',
        'Нені өзгертеміз? Жаңа бюджет немесе тағам атауын жазыңыз.',
      ),
      'edit',
      [
        btn(tr('Способ получения', 'Алу тәсілі'), 'change', 'mode'),
        btn(tr('Время', 'Уақыт'), 'change', 'time'),
        btn(tr('Оплату', 'Төлем'), 'change', 'pay'),
        btn(tr('Комментарий', 'Пікір'), 'change', 'note'),
        btn(tr('Другие блюда', 'Басқа тағамдар'), 'back'),
      ],
    )
  }
  if (type === 'change' && s.cart.length) {
    if (value === 'mode')
      Object.assign(s, { mode: rules.pickup ? null : 'delivery', zone: null, addr: null, branches: {}, feeOK: null })
    if (value === 'time') s.at = null
    if (value === 'pay') s.pay = null
    if (value === 'note') s.note = null
    return sequence(s, n)
  }
  if (type === 'add' && dish(value)) return put(s, [{ id: value, qty: 1 }], n, { more: true })
  if (
    type === 'set' ||
    (s.cart.length &&
      /^(?:убери|удали|сними|поменяй количество|количество|сделай \d|оставь \d|добавь еще \d|минус |плюс |алып таста)/.test(
        t,
      ))
  ) {
    const index = /втор/.test(t) ? 1 : /трет/.test(t) ? 2 : /перв/.test(t) ? 0 : null
    const item =
      type === 'set'
        ? s.cart.find((l) => l.id === value)
        : index != null
          ? s.cart[index]
          : s.cart.find((l) =>
              f.exactIds ? f.exactIds.includes(l.id) :
                [...f.wants, ...f.terms, ...f.include].some((key) => has(dish(l.id), key)),
            ) || (s.cart.length === 1 && !meaningful(f) ? s.cart[0] : null)
    if (!item) return simple(tr('Уточните, какую позицию изменить.', 'Қай тағамды өзгертеміз?'))
    const count = Number(t.replace(/(?:mk|мк)\d+/g, '').match(/\d+/)?.[0] || o.people || 1)
    const qty =
      type === 'set'
        ? a.qty
        : /^убери|^удали|^сними|алып таста/.test(t)
          ? 0
          : /^добавь|^плюс/.test(t)
            ? item.qty + count
            : /^минус/.test(t)
              ? item.qty - count
              : count
    if (!Number.isInteger(qty) || qty < 0 || qty > 100) return invalid()
    const lines = combine(s.cart, [{ id: item.id, qty: qty - item.qty }])
    if (s.budget != null && priceOf(lines) > s.budget && qty > item.qty)
      return simple(
        tr('Это выше бюджета. Количество оставил прежним.', 'Бюджеттен асады. Саны өзгерген жоқ.'),
      )
    s.cart = lines
    s.feeOK = null
    s.replacing = false
    if (!lines.length) {
      s.upsell = null
      return simple(tr('Корзина пуста. Что подобрать?', 'Себет бос. Не таңдаймыз?'), 'idle')
    }
    return simple(quote(s, true), 'cart', [btn(tr('Оформить', 'Рәсімдеу'), 'checkout')])
  }
  const confirms = /^(?:да|да подтверждаю|да все верно|ок|окей|верно|все верно|подтверди(?:ть)?(?: заказ)?|подтверждаю(?: заказ)?|и[ая]|и[ая] растаймын|растаймын|жарайды|барлыгы дурыс)$/.test(t)
  if (type === 'confirm' || (s.stage === 'review' && confirms)) {
    if (s.stage !== 'review' || !orders) return invalid()
    const validation = sequence(s, n)
    if (s.stage !== 'review') return validation
    const order = orders.create(snapshot(s, n))
    reset(s, order.id)
    return simple(
      tr('Заказ ', 'Тапсырыс ') +
        order.id +
        ' · ' +
        status(order.status, k) +
        '.\n' +
        tr(
          'Передан тестовому оператору. Оплата имитирована.',
          'Сынақ операторына жіберілді. Төлем жасалмады.',
        ),
      'done',
      [
        btn(tr('Статус', 'Күйі'), 'status'),
        btn(tr('Отменить заказ', 'Бас тарту'), 'cancelOrder', order.id),
        btn(tr('Новый заказ', 'Жаңа тапсырыс'), 'new'),
      ],
    )
  }
  if (type === 'extra' || (s.stage === 'extra' && o.yes && !o.mode && !o.exact && !meaningful(f))) {
    const id = s.upsell
    if (s.stage !== 'extra' || !dish(id) || (type === 'extra' && value !== id)) return invalid()
    s.upsell = 'accepted'
    return put(s, [{ id, qty: 1 }], n)
  }
  if (
    type === 'skip' ||
    (s.stage === 'extra' &&
      ((o.no && !meaningful(f)) ||
        /без напитк|не добавляй|ничего не|не хочу (добав|напит)|не буду/.test(t)))
  ) {
    s.upsell = 'declined'
    if (!o.mode) return sequence(s, n)
  }
  if (type === 'fee' || (s.stage === 'fee' && o.yes)) {
    if (s.stage !== 'fee') return invalid()
    s.feeOK = due(s).total
    return sequence(s, n)
  }
  if (type === 'otherTime') {
    s.at = null
    return simple(
      tr('Напишите время, например «завтра к 14:00».', 'Уақытты жазыңыз. Мысалы, «ертең 14:00».'),
      'schedule',
    )
  }
  if (type === 'checkout' && s.cart.length) return sequence(s, n)
  const hasFood = meaningful(f)
  if ((o.info || o.priceQuery) && f.exactIds?.length && !f.unknown && !o.parts.length) {
    const matches = f.exactIds.map(dish).filter((d) => !f.r || d.r === f.r)
    if (matches.length) {
      const lines = matches.slice(0, 2).map((d) => venue(d.r).name + ' · ' +
        (o.info ? info(s, [{ id: d.id }], true) : displayDish(d) + ' · ' + money(d.price)))
      return simple(lines.join('\n'), s.stage, s.last?.chips || [])
    }
  }
  if (o.info && (s.cart.length || s.cards.length) && !f.wants.length && !f.exactIds) {
    const lines = s.cart.length ? s.cart : s.cards[(o.pick || 1) - 1]?.lines
    if (!lines) return invalid()
    return simple(info(s, lines, true), s.stage, [
      btn(tr('Уточнить у оператора', 'Оператордан сұрау'), 'check'),
    ])
  }
  if (type === 'check' || /уточни у оператор|проверь состав/.test(t)) {
    s.manualCheck = true
    return simple(
      tr(
        'Отмечу для оператора проверку состава перед приготовлением.',
        'Операторға құрамын тексеруді тапсырамын.',
      ),
      s.stage,
      s.cart.length ? [btn(tr('Далее', 'Әрі қарай'), 'checkout')] : [],
    )
  }
  if (
    o.parts.some(
      (part) => part.units != null && (!Number.isInteger(part.units) || part.units < 1 || part.units > 100),
    ) ||
    (o.people != null && (o.people < 1 || o.people > 100)) ||
    (o.budget != null && (!Number.isSafeInteger(o.budget) || o.budget > 1e7))
  )
    return simple(
      tr(
        'Уточните количество гостей от 1 до 100 и сумму в тенге.',
        'Қонақ санын 1 мен 100 арасында, соманы теңгемен жазыңыз.',
      ),
    )
  if (o.pick && !s.cards.length && /выбираю|вариант|тандаймын|нуска|екинши|биринши|второй$|первый$/.test(t))
    return simple(
      tr('Пока нет вариантов для выбора. Что подобрать?', 'Таңдайтын нұсқа жоқ. Не ұсына аламын?'),
    )
  const changePick = s.cart.length && s.cards.length && o.pick && !o.info && !hasFood &&
    /выбираю|передумал|лучше|вместо|нуска|тандаймын/.test(t)
  const explicitPick =
    type === 'pick' ||
    changePick ||
    (o.pick != null &&
      s.cards.length && s.stage === 'offers' &&
      !o.info &&
      (!hasFood || /выбираю|беру|нуска/.test(t)))
  if (o.people != null && !explicitPick && s.stage !== 'time') s.people = o.people
  if (o.budget != null && !explicitPick) s.budget = o.budget * (o.perPerson ? s.people || 1 : 1)
  if (/без (?:лимита|бюджета|ограничения по цене)|бюджет не важен|бага манызсыз/.test(t)) s.budget = null
  if (o.exact === 'invalid')
    return simple(tr('Проверьте время. Нужен формат ЧЧ:ММ.', 'Уақытты СС:ММ түрінде жазыңыз.'))
  if (type === 'mode' && ['pickup', 'delivery'].includes(value)) o.mode = value
  if (o.mode === 'pickup' && !rules.pickup)
    return simple(tr('Сейчас доступна только доставка.', 'Қазір тек жеткізуге болады.'))
  if (type === 'zone' && ['city', 'outer'].includes(value)) o.zone = value
  if (type === 'branch' && ['52а', '67'].includes(value)) o.branches = value
  if (type === 'pay' && ['card', 'cash'].includes(value)) o.pay = value
  if (type === 'address' && Number.isInteger(value) && value >= 1 && value <= 999)
    o.addr = 'Тестовая, ' + value
  if (o.mode) {
    if (s.mode !== o.mode) s.feeOK = null
    s.mode = o.mode
    if (s.mode === 'pickup') {
      s.zone = null
      s.addr = null
    }
  }
  if (o.zone) {
    s.zone = o.zone
    s.mode = 'delivery'
    s.feeOK = null
  }
  if (o.pay) s.pay = o.pay
  if (o.addr) {
    s.addr = o.addr
    s.mode = 'delivery'
  }
  if (o.branches) s.branches.travelerscoffee = o.branches
  if (type === 'note' && Object.hasOwn(notes, value)) s.note = value
  if (/без комментар|комментария нет|пикир жок|без пожелани/.test(t) || (s.stage === 'note' && o.no))
    s.note = 'none'
  if (/прибор|курал/.test(t)) s.note = 'forks'
  if (/соус отдельно|туздыкты болек/.test(t)) s.note = 'sauce'
  if (/упак[а-я]* отдельно|болек ора/.test(t)) s.note = 'separate'
  if (/комментарий|пожелание/.test(t) && !s.note) s.note = 'check'
  const schedule = s.stage === 'schedule' || s.stage === 'pending' || s.stage === 'time'
  if (type === 'time' && (value === 'soon' || Number.isSafeInteger(value))) o.exact = value
  if (schedule && (o.yes || o.exact === 'soon') && typeof o.exact !== 'number')
    o.exact = s.proposed || 'soon'
  if (s.stage === 'time' && /^\d{1,2}$/.test(t) && +t < 24) o.exact = requestTime('в ' + t, n)
  if (o.exact != null) {
    const targets = [
      ...rs(s),
      ...(f.r || s.q.r ? [f.r || s.q.r] : []),
      ...(s.pending?.lines || []).map((l) => dish(l.id).r),
    ]
    if (!targets.length && s.cards.length && s.stage === 'offers')
      targets.push(dish(s.cards[0].lines[0].id).r)
    const p = plan(targets, n, { ...s, at: o.exact === 'soon' ? null : o.exact })
    if (!p.ok) {
      if (hasFood) s.q = update(s.q, f, t)
      if (o.parts.length > 1) {
        s.parts = o.parts
        s.other = /другого кафе|другого ресторан/.test(t)
      }
      return question(
        s,
        p.at,
        n,
        tr('К этому времени не успеем. Минимум ', 'Бұл уақытқа үлгермейміз. Кемінде ') +
          rules.lead +
          tr(' минут и только в часы работы.', ' минут қажет, тек жұмыс уақытында.'),
        s.pending ? 'pending' : s.cart.length ? 'time' : 'schedule',
      )
    }
    s.at = p.at
    s.proposed = null
    if (s.pending && s.stage === 'pending') {
      const tmp = s.pending
      s.pending = null
      return put(s, tmp.lines, n, tmp)
    }
    if (schedule && !s.cart.length && !hasFood) return suggest(s, n)
  }
  if (s.stage === 'offers' && o.no && !hasFood && !o.mode && !o.exact && !o.budget && !o.people &&
    /^(?:нет|нет спасибо|не хочу|не надо|не подходит|жок|жок ракмет|керек емес)$/.test(t)) {
    s.cards = []
    return simple(tr('Что поменять в подборке — блюдо, кухню или бюджет?', 'Тағамды, асхананы әлде бюджетті өзгертеміз бе?'), 'idle')
  }
  if (explicitPick || (s.stage === 'offers' && o.yes && !hasFood)) {
    const pos = type === 'pick' ? value : o.pick || 1
    const card = Number.isInteger(pos) && s.cards[pos - 1]
    if (!card)
      return simple(
        tr(
          'Такого варианта среди показанных нет. Выберите номер из списка.',
          'Бұл нөмір жоқ. Көрсетілген нұсқаны таңдаңыз.',
        ),
      )
    if (type === 'pick' && a.ids && a.ids !== card.lines.map((l) => l.id + 'x' + l.qty).join(','))
      return simple(
        tr('Подборка изменилась. Выберите из последних вариантов.', 'Тізім жаңарды. Соңғы нұсқаны таңдаңыз.'),
      )
    const replace = !!s.replacing || (!!changePick && !s.adding && s.stage !== 'offers')
    if (replace && dish(s.upsell)) s.upsell = null
    s.replacing = false
    s.adding = false
    return put(s, card.lines, n, { replace })
  }
  const metaChange =
    o.mode ||
    o.zone ||
    o.addr ||
    o.pay ||
    o.exact != null ||
    o.branches ||
    type === 'note' ||
    (s.stage === 'note' && s.note)
  if (
    s.cart.length &&
    ((metaChange && !hasFood) ||
      type === 'note' ||
      (s.stage === 'note' && s.note) ||
      /^(оформить|оформляем|к оформлению|расчет|расчёт|расимдеу|далее)$/.test(t))
  )
    return sequence(s, n)
  if (/^(?:моя )?корзина|что в корзине|^себет/.test(t))
    return s.cart.length
      ? simple(quote(s, true), 'cart', [btn(tr('Оформить', 'Рәсімдеу'), 'checkout')])
      : simple(tr('В корзине пока пусто. Что подобрать?', 'Себет әзірге бос. Не ұсына аламын?'))
  if (s.stage === 'address' && !hasFood && !o.addr)
    return sequence(
      s,
      n,
      tr('Только учебный адрес, без реальных данных.', 'Тек сынақ мекенжайын қолданыңыз.'),
    )
  if (o.budget != null && s.cart.length && !hasFood && s.stage !== 'offers' && s.stage !== 'budget') {
    if (priceOf(s.cart) > s.budget) {
      s.replacing = true
      return suggest(
        s,
        n,
        tr(
          'Ваша корзина превышает новый лимит. Заменить её подборкой?',
          'Себет жаңа бюджеттен асады. Ауыстырамыз ба?',
        ),
      )
    }
    return sequence(s, n, tr('Новый бюджет — ', 'Жаңа бюджет — ') + money(s.budget) + '.')
  }
  if (s.cart.length && s.stage === 'review' && o.no) return reply(s, { type: 'edit' }, n, orders)
  if (s.cart.length && s.stage === 'note' && !hasFood) return sequence(s, n)
  const other = /друг(?:ой|ого|ом|ие) (ресторан|заведен|кафе)|баска (мейрамхана|кафе)/.test(t)
  const any =
    /все равно|люб[а-я]*|без разниц|неважно|на твой|на ваш|сам выбери|реши сам|кез келген|бари бир|не знаю/.test(
      t,
    )
  const generic =
    /что нибудь|что то|чего нибудь|перекус|предложи|посоветуй|подбери|накорм|на компанию|покушать|поесть|покушат|хочу есть|вкусно|кушать|обед|ужин|голод|поедим|семьей|бюджет|еда|еды|тамак|тама[гк]|бирдене|карным|жеу|усын|жегим|что есть|меню/.test(
      t,
    )
  if (!hasFood && !any && !generic && !other && !metaChange && o.people == null && o.budget == null) {
    if (/привет|здравств|салем|салам|добрый|доброе утро|кайырлы|^старт|^start|ассалау|^хай|^hello$|^hi$/.test(t)) return idle()
    if (s.cart.length && s.stage !== 'offers') return sequence(s, n)
    if (!t || o.no || (o.yes && !s.cards.length)) return idle()
    if (!s.cart.length && !o.info) {
      f.unknown = true
    }
  }
  if (metaChange && !s.cart.length && !s.cards.length && !hasFood && !generic && !s.q.wants.length)
    return simple(
      [
        s.at != null ? label(s.at, n, k) + '.' : '',
        tr('Что подобрать к заказу?', 'Қандай тағам таңдаймыз?'),
      ]
        .join(' ')
        .trim(),
      'idle',
    )
  const conflict = f.exclude.some((x) => f.wants.includes(x) || f.include.includes(x))
  if (conflict)
    return simple(
      tr(
        'В запросе один продукт и нужен, и исключён. Оставить его или убрать?',
        'Бір өнімді әрі қостыңыз, әрі алып тастадыңыз. Қалдырайық па?',
      ),
    )
  if (s.cart.length && /добав|еще|также|тагы/.test(t) && hasFood) {
    s.adding = true
    s.replacing = false
    s.q = { ...empty(), exclude: s.q.exclude, spice: s.q.spice, allergy: s.q.allergy }
  }
  if (f.wants.length || f.only || f.cuisine || f.include.length) s.manualCheck = false
  if (other && o.parts.length < 2) {
    s.q.avoid = s.cards[0]?.r || s.q.r || rs(s)[0]
    s.q.r = null
    if (!f.cuisine) s.q.cuisine = null
  }
  if (type === 'any' || any) s.answered = true
  if (hasFood || f.unknown || other) s.q = update(s.q, f, t)
  if (o.parts.length >= 2) {
    s.parts = o.parts
    s.other = other
  } else if (f.exactIds || f.wants.length || f.r || f.cuisine || f.exclude.length || f.only) s.parts = []
  if (
    s.cart.length &&
    !s.adding &&
    hasFood &&
    (f.only || f.exclude.length || f.include.length || other || /лучше|вместо|замени/.test(t))
  )
    s.replacing = true
  if (
    s.cart.length &&
    (f.mild || f.exclude.length || f.allergy || f.veg) &&
    !f.wants.length &&
    !s.cart.some((l) => blocked(dish(l.id), s.q))
  ) {
    s.manualCheck = true
    return sequence(s, n, info(s, s.cart))
  }
  if (s.cart.length && s.cart.some((l) => blocked(dish(l.id), s.q))) s.replacing = true
  if (s.cart.length && metaChange && !hasFood) return sequence(s, n)
  const defined =
    s.q.exactIds ||
    s.q.wants.length ||
    s.q.r ||
    s.q.terms.length ||
    s.q.cuisine ||
    s.q.include.length ||
    s.q.mood ||
    s.q.children ||
    s.q.unknown ||
    s.q.veg ||
    s.q.spice ||
    s.q.exclude.length
  if (!defined && !s.people && !s.answered && !f.unknown)
    return simple(
      tr('На сколько человек подобрать?', 'Неше адамға таңдайын?', 'Неше адамға? На сколько человек?'),
      'people',
      [1, 2, 3, 4].map((v) => btn(String(v), 'answer', String(v))),
    )
  if (
    !defined &&
    !s.answered &&
    s.people &&
    s.people < 6 &&
    (s.budget == null || s.budget >= s.people * 1000)
  ) {
    return simple(
      tr(
        'Какое блюдо хочется — сытное или лёгкое?',
        'Тойымды ма, әлде жеңіл тағам ба?',
        'Тойымды или что-нибудь лёгкое?',
      ),
      'taste',
      [
        btn(tr('Сытное', 'Тойымды'), 'answer', tr('Сытное', 'Тойымды')),
        btn(tr('Лёгкое', 'Жеңіл'), 'answer', tr('Лёгкое', 'Жеңіл')),
        btn(tr('На ваш вкус', 'Кез келген'), 'answer', tr('На ваш вкус', 'Кез келген')),
      ],
    )
  }
  if (s.stage === 'taste' || s.stage === 'people') s.answered = true
  const pre =
    f.exclude.length && f.exclude.some((x) => !ingredients[x])
      ? tr('Исключил из подбора.', 'Таңдаудан алып тастадым.')
      : s.replacing
        ? tr('Новый выбор заменит текущую корзину.', 'Жаңа таңдау себетті ауыстырады.')
        : ''
  const result = suggest(s, n, pre)
  if (o.info && result.cards?.length && !result.metric?.miss) result.text = info(s, result.cards[0].lines, true)
  return result
}
function status(code, k = false) {
  return (
    {
      new: ['у оператора', 'операторда'],
      accepted: ['принят', 'қабылданды'],
      ready: ['готов', 'дайын'],
      cancelled: ['отменён', 'тоқтатылды'],
    }[code]?.[+k] || ''
  )
}
function turn(s, input, n, orders) {
  if (typeof input === 'string') input = parseChoice(s, input)
  if (input?.type === 'answer') input = String(input.value || '')
  const result = reply(s, input, n, orders)
  if (s.stage !== 'pending') delete s.pending
  s.last = result
  return result
}
module.exports = { turn, initial, status }
