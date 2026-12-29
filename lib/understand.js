const { norm, items, rules, dish } = require('./catalog')
const suburbs = rules.suburbs.map((name) => norm(name).replaceAll(' ', '').replace(/ый$/, ''))
const { requestTime } = require('./time')
const { inferPreference } = require('./preference')

const ruWords =
  /(?:^| )(?:хочу|хотим|нас|надо|без|мне|нужно|на двоих|человек|доставк[а-я]*|остро[а-я]*|кофе только|до|вместо|выбираю|давайте|бюджет|лучше|самовывоз|добавь|пожалуйста|вкусно[а-я]*|не|сделай|для|привет|заказ|азиат[а-я]*|казах[а-я]*|куриц[а-я]*|нет|да|завтра)(?: |$)/
const kkWords =
  /(?:^| )(?:салем[а-я]*|салам|ассалаумагалейкум|маг[ао]н|биз[а-я]*|тамак[а-я]*|бирден[еа][а-я]*|керек[а-я]*|ек[иi]|уш|торт|адам[а-я]*|киси[а-я]*|болсын|бер[ие][а-я]*|жок|и[аә]|ащы[а-я]*|емес|арзан|казак[а-я]*|тауык[а-я]*|кофе гана|та[нг]гы|тагы|гана|жеткиз[а-я]*|ал[аы]мын|жене|жане|асырмай|дейин|тенге[гс][а-я]*|танда[а-я]*|ра[хк]мет|же[йгу][а-я]*|палау|бесбармак|балалар[а-я]*|жаксы|усын[а-я]*|кал[аай][а-я]*|растаймын|бас тарт[а-я]*|накты|колма|картамен|кала|алып|ертең|ертен|сын[а]к)(?: |$)/
const informalKazakh =
  /(?:^| )(?:менде|барибир|жасан[а-я]*|тортеу[а-я]*|екеу[а-я]*|ушеу[а-я]*|конак[а-я]*|пикир|тек|пияз[а-я]*|коспа[а-я]*|же[нң]ил|тойымды|[а-я]+ыншы|биринши[а-я]*|екинши[а-я]*|нуска[а-я]*|ыстык|асхана[а-я]*|калай|жарайды|келисемин|келистик|жетеди|тапсырыс[а-я]*)(?: |$)|(?:^| |\d)мын(?:га|нан|дай)?(?: |$)/
function language(raw, t, base = 'ru') {
  const kk =
    /[әғқңөұүі]/iu.test(raw) ||
    kkWords.test(t.replace(/торт(?! адам| киси| конак)/g, '')) ||
    informalKazakh.test(t) || /^(?:комек|мейрамханалар|кайырлы|шолд[еи]|карным|уйкым|уйкымды|мазир|куйи)/.test(t)
  if (kk && ruWords.test(t.replace(/не (?:жесем|жеймиз|бар|усынасыз|алсам|ишсем)/g, ''))) return 'mix'
  if (kk) return 'kk'
  if (
    ruWords.test(t) ||
    (/[а-я]/.test(t) &&
      /адрес|остр|подтверж|измен|отмен|перв|втор|картой|оплат|город|курьер|забер|блюд|скидк|можно|наличн|сколько|сам|покаж|пиццу/.test(
        t,
      ))
  )
    return 'ru'
  return base
}
const numbers = {
  один: 1,
  одна: 1,
  одного: 1,
  одну: 1,
  одному: 1,
  одиноко: 1,
  одной: 1,
  бир: 1,
  жалгыз: 1,
  два: 2,
  две: 2,
  двоих: 2,
  двое: 2,
  вдвоем: 2,
  двум: 2,
  пару: 2,
  еки: 2,
  екеумиз: 2,
  екеу: 2,
  три: 3,
  трое: 3,
  троих: 3,
  втроем: 3,
  трем: 3,
  уш: 3,
  ушеу: 3,
  ушеумиз: 3,
  четыре: 4,
  четверо: 4,
  четверых: 4,
  вчетвером: 4,
  торт: 4,
  тортеу: 4,
  пять: 5,
  пятеро: 5,
  пятерых: 5,
  впятером: 5,
  бес: 5,
  шесть: 6,
  шестеро: 6,
  шестерых: 6,
  алты: 6,
  семь: 7,
  семеро: 7,
  семерых: 7,
  жети: 7,
  восемь: 8,
  восьмерых: 8,
  сегиз: 8,
  девять: 9,
  тогыз: 9,
  десять: 10,
  десятерых: 10,
  он: 10,
  одиннадцать: 11,
  двенадцать: 12,
  двадцать: 20,
}
function parseNumbers(line, waiting, lang = 'ru') {
  const txt = line
    .toLowerCase()
    .replace(/\d+(?:[.,]\d+)?\s*(?:г|гр|грамм[а-я]*|кг|мл|л|литр[а-я]*)(?!\p{L})/gu, ' ')
    .replace(/(\d)[.](\d{3})(?!\d)/g, '$1$2')
    .replace(/\d{1,2}[:.]\d{2}(?!\d)/g, ' ')
    .replace(/(\d)\s+(?=\d{3}(?:\D|$))/g, '$1')
    .replace(/(\d+)[.,](\d)(?=\s*(?:к|k|тыс|мы[ңн]))/g, (_, whole, tenths) =>
      String(Number(whole) * 1000 + Number(tenths) * 100),
    )
    .replace(/₸/g, ' тг ')
    .replace(/(\d)(?=тг|тнг|тенге|теңге|kzt|тыс|мы[ңн]|чел|адам|кісі|киси|[кk](?!\p{L}))/gu, '$1 ')
    .replace(/(\d)[хx](?!\p{L})/gu, '$1')
  const t = norm(txt)
    .replace(/(^| )екi(?= |$)/g, '$1еки')
    .replace(
      /(^| )он (бир|еки|уш|торт|бес|алты|жети|сегиз|тогыз)(?= (?:мын|адам|киси|конак))/g,
      (_, separator, unit) => separator + (10 + numbers[unit]),
    )
  const tokens = t.split(' ')
  let people = null,
    budget = null
  tokens.forEach((w, i) => {
    const prev = tokens[i - 1] || '',
      after = tokens[i + 1] || ''
    const word = w.replace(/^(екеу|ушеу|тортеу)(?:мыз|миз)?(?:ге|га)?$/, '$1')
    const val = /^\d+$/.test(word) ? +word : Object.hasOwn(numbers, word) ? numbers[word] : null
    if (/^(?:тестовая|демо|сына[кг]|тест|тестовый)$/.test(prev)) return
    if (val === null || /час|минут|сагат|мин$|грамм|^мл$/.test(after) || prev === 'через') return
    const guest = /^(чел|гост|персон|порци|взросл|адам|киси|конак|бала|шт)/.test(after)
    const thousand = /^(?:тыс|мын|[кk]$)/.test(after)
    const answering = waiting === 'people' && tokens.length === 1 && lang === 'kk'
    if (w === 'торт' && !guest && !thousand && !answering && prev !== 'биз') return
    if (w === 'он' && !guest && !thousand && !answering) return
    if (
      !guest &&
      (thousand ||
        val >= 100 ||
        /^(тг|тенге|тнг|руб|kzt|га$|ге$)/.test(after) ||
        /^(до|бюджет|максимум|потолок|лимит)$/.test(prev) ||
        (waiting === 'budget' && tokens.length === 1))
    ) {
      budget = val * (thousand && val < 1000 ? 1000 : 1)
    } else if (
      guest ||
      /^(нас|для|на|накормить|накорми|биз|маган|нужно|саны)$/.test(prev) ||
      /^(двое|трое|четверо|пятеро|шестеро|семеро|двои|трои|вдвоем|втроем|вчетвером|впятером|екеу|ушеу|тортеу|жалгыз)/.test(
        w,
      ) ||
      (i === 0 && after && !/^(га|ге|по|к|из|тыс)/.test(after)) ||
      (waiting === 'people' && tokens.length === 1) ||
      (val >= 1 &&
        val <= 100 &&
        (findKey(kinds, after) ||
          /^(донер|капучин|латте|американ|самс|круассан|чизкейк|филадельфи)/.test(after)))
    )
      people = val
  })
  if (/на меня одного|я один|я одна|для себя|только мне/.test(t)) people = 1
  return {
    people,
    budget,
    perPerson: /на (?:человека|каждого)|с человека|на одного гостя|адам (?:басына|сайын)|ар (?:адамга|кисиге)/.test(t),
  }
}
const brands = [
  ['afsonafamily', /(?:afsona|афсона|афсана) (?:family|ф[аеэ]мили)/],
  ['afsona', /afsona|афсон[аеыу]|афсана/],
  ['sarqyt', /sarqyt|саркы[тд]|sarkyt|sarqit/],
  ['wokpoint', /wok ?point|вок ?по[ий]нт/],
  ['taksimfastfood', /taksim(?: fast food)?|таксим(?: фаст ?фуд)?/],
  ['cakesbakes', /(?:^| )(?:nan(?: cakes ?bakes)?|нан(?: кейкс)?)(?= |$)/],
  ['travelerscoffee', /travell?er(?: s|s)?(?: coffee)?|тр[аеэ]вел[еэ]р[сз]?(?: кофе)?/],
  ['friday', /friday|фрайдей|фрайд[еиэ]й/],
]
function brand(t) {
  return brands.find(([, re]) => re.test(t))?.[0] || null
}
const cuisines = [
  ['kz', /казах|казак|улттык|национальн/],
  ['asian', /азиат|азия|панази|азиа|корейск|китайск|японск/],
  ['uz', /узбек|озбек|восточн/],
  ['tr', /турецк|турик/],
  ['fast', /фаст ?фуд|быстрого питан/],
  ['halal', /хал[ая]л|адал ас/],
  ['euro', /европей|еуропа/],
  ['bakery', /пекарн|наубайхан/],
  ['cafe', /кофейн/],
]
// Each intent has a recognizer for the guest and a narrower index expression for real menu entries.
const kinds = {
  бешбармак: [/^б[еаи][сш]парма|^б[еаи][сш]барм|^бешбар|^бесбар|^беш$/, /бешбарм|бесбарм/],
  плов: [/^(плов|пала[уо]|пилаф|плав$)/, /плов|палау/],
  кофе: [/^(кофе$|коф[её]ек|кофейк|коффе|coffee)/, /кофе|капучин|латте|американо|эспрессо|^раф /],
  капучино: [/^капуч|^каппуч/, /капуч/],
  латте: [/^лат[еtт]/, /латте/],
  американо: [/^американо/, /американо/],
  вок: [/^(вок|воккер|wok$)/, /воккер|лапша wok/],
  роллы: [/^(рол[лъ]|суши|суш$)/, /ролл|филадельфи|онигири/],
  рамен: [/^рам[еэ]н/, /рамен/],
  пицца: [/^пиц+|^pizza/, /пицца|пиццы/],
  донер: [/^(дон[еэа]р|шаурм|доннер|doner)/, /донер/],
  дурум: [/^дурум/, /дурум/],
  пиде: [/^пиде/, /пиде/],
  манты: [/^мант/, /мант/],
  куырдак: [/^к[уа]ы?рд[ао]к/, /куырдак/],
  лагман: [/^ла[гк]ман/, /лагман/],
  бургер: [/^(?:[а-я]*бургер|burger)/, /бургер|burger/],
  шашлык: [/^шашлы|^кауап/, /шашлы/],
  стейк: [/^стейк/, /стейк/],
  'том ям': [/^томям$/, /^(том ям|суп том ям)/],
  рис: [/^(рис[ау]?|куриш)$/, /(^| )рис( |$|ом)/],
  суп: [/^суп|^сорпа|^шурпа/, /суп|шурпа|сорпа|борщ|шорпа/],
  салат: [/^салат/, /салат|цезарь/],
  паста: [/^паст[ауы]|^макарон/, /паста|фетучини|спагетти/],
  завтрак: [/^завтрак|^тангы|^завтрака/, /завтрак|омлет|сырники|каша|яичница/],
  десерт: [/^десерт|^сладк|^татти/, /чизкейк|торт|пирожное|пахлава|шоколад|десерт/],
  чай: [/^(ча[ийяю]|шай)/, /(^| )чай( |$)/],
  напиток: [/^напит|^сусын/, /лимонад|морс|кока кола|айран|вода|сок|компот|чай /],
  торт: [/^торт/, /(^| )торт/],
  комбо: [/^комбо|^сет$|^набор/, /комбо|сет |набор/],
  выпечка: [/^выпечк/, /круассан|самса|хачапури|пахлава|чебурек/],
  айран: [/^айран/, /айран/],
  кола: [/^кол[ауые]$|^cola$/, /кола|cola/],
  сок: [/^сок[ауи]?$/, /^сок /],
  фри: [/^фри$/, /картофель фри/],
}
const ingredients = {
  курица: [/^куриц|^курин|^чики?н|^чикен|^тауык|^цыпл|^chicken/, /куриц|курин|чикен|цыпл|тауык|chicken/],
  говядина: [/^говя|^говяж|^сиыр|^уйдин|^теляти/, /говя|говяж|теляти/],
  конина: [/^кон[ис]|^жылкы/, /конин|конск/],
  баранина: [/^баран|^ягн|^кой$/, /баран|ягн/],
  рыба: [/^рыб|^балык/, /рыб|лосос|семг|осетр|судак|сазан|балык/],
  мясо: [
    /^мяс|^ет(пен|сиз)?$/,
    /мяс|говя|куриц|курин|конин|баран|чикен|бекон|телят|фарш|ягнен|колбас|пепперони|цыпл|крылыш/,
  ],
  лук: [/^лук|^пияз/, /(?:^| )лук|пияз/],
  ананас: [/^ананас/, /ананас/],
  молоко: [
    /^молок|^молоч|^лактоз|^сут(сиз|пен|ти)?$/,
    /молок|молоч|сливоч|сыр|сметан|айран|йогурт|творог|кефир|моцарелл|балкаймак|чизкейк/,
  ],
  орехи: [/^орех|^жангак|^арахис/, /орех|арахис|фисташ|миндал|фундук/],
  глютен: [/^глютен/, /хлеб|лепешка|багет|мук[аи]|пшенич|булка|круассан|паста |лапш|пицц|булгур|вафл/],
  грибы: [/^гриб|^шампиньон/, /гриб|шампиньон/],
  овощи: [/^овощ|^коконис/, /овощ/],
  сыр: [/^сыр([ауы]|ом|н[а-я]*)?$|^иримшик/, /сыр|моцарелл/],
  яйцо: [/^я[ий]ц|^жумыртка/, /яйц|яич|омлет/],
  свинина: [/^свин|^шошка/, /свин|бекон/],
  морепродукты: [/^морепродукт/, /морепродукт|кревет|краб|миди|кальмар/],
  бекон: [/^бекон/, /бекон/],
  перец: [/^(?:перец$|перц[аеыуо]|перч[еёи]|бурыш)/, /перец|перц/],
  креветки: [/^кревет/, /кревет/],
  корица: [/^кориц/, /кориц/],
  индейка: [/^индей|^индюш/, /индей|индюш/],
  помидоры: [/^помидор|^томат/, /помидор|томат/],
  огурцы: [/^огур/, /огур/],
  чеснок: [/^чеснок/, /чеснок/],
  кинза: [/^кинз/, /кинз/],
  сахар: [/^сахар|^кант/, /сахар/],
}
const proteins = Object.keys(ingredients).slice(0, 6)
const vocab = new Set(items.flatMap((d) => norm(d.name).split(' ')).filter((w) => w.length > 2))
const stop =
  /^(?:салам|салем|саламат|карта|через|карты|закажи|закажем|днем|вечером|утром|готово|ночу|быстро|осталась|своими|нуж[а-я]*|дава[а-я]*|ищ[ау]|сегодн[а-я]*|скольк[а-я]*|компан[а-я]*|заказ[а-я]*|вкус[а-я]*|ужин[а-я]*|обед[а-я]*|семь[яеию]|дет[а-я]*|только|без|для|еще|хочу|набир[а-я]*|человек[а-я]*|кофе|кафе|фаст|фуд|завтра|остр[а-я]*|сыр|меню|сейчас|лучше|сам[а-я]{1,2}|раз[а-я]*|мне|мал[а-я]*|три|два|двое|мой|мо[ея]|одно[а-я]*|тапсырыс|тама[кг][а-я]*|керек|комбо|бала[а-я]*|сут|или|пара|ассорти$|какой|можно|хотим|дайте|нравится|русский|больш[а-я]*|легк[а-я]*|классическ[а-я]*|горяч[а-я]*|на[мс]|без|кофей[а-я]*|есть|будет|все|вместо|давай|друг[а-я]*|сдела[а-я]*|оформ[а-я]*|люб[а-я]*|добав[а-я]*|подбер[а-я]*|чем|про[а-я]*|выб[а-я]*)$/
function closeWord(w) {
  if (vocab.has(w) && !stop.test(w)) return w
  if (w.length < 5 || w.length > 28 || stop.test(w)) return null
  for (const v of vocab) {
    if (v.length >= 4 && v.slice(0, -1) === w.slice(0, -1) && /[аяоуыие]$/.test(w)) return v
    if (v.length < 5 || Math.abs(v.length - w.length) > 1) continue
    let i = 0
    while (i < w.length && v[i] === w[i]) i++
    if (w.slice(i + (w.length >= v.length ? 1 : 0)) === v.slice(i + (v.length >= w.length ? 1 : 0)))
      return v
  }
  return null
}
const findKey = (map, w) => Object.keys(map).find((k) => map[k][0].test(w))

// An Excel item code or complete title takes precedence over word fragments.
// The generic "плов" must still match more than one restaurant.
const titles = new Map()
for (const d of items) {
  const key = norm(d.name)
  if (!titles.has(key)) titles.set(key, [])
  titles.get(key).push(d)
}
function identify(text) {
  const code = text.match(/(?:^| )(?:mk|мк)(\d{3,})(?= |$)/)
  if (code && !/(?:^| )(?:без|не|кроме|емес|исключи)(?: |$)/.test(text)) {
    const row = dish('MK' + code[1])
    return { exactIds: row ? [row.id] : [] }
  }
  const title = text
    .replace(/^(?:(?:хочу|хотим|мне|дайте|добавь|покажи|цена|состав|у|сколько стоит|из чего|что входит в|пожалуйста|маган|курамы|багасы|бериниз) )+/, '')
    .replace(/ (?:пожалуйста|керек|бериниз|курамы|багасы|канша)$/, '')
  const brandKey = brand(title)
  const withoutBrand = brandKey
    ? title.replace(brands.find(([key]) => key === brandKey)[1], ' ').replace(/(?:^| )(?:из|в|от)(?= |$)/g, ' ').replace(/ +/g, ' ').trim()
    : title
  for (let candidate of new Set([title, withoutBrand])) {
    let portion
    if (!titles.has(candidate)) {
      portion = candidate.match(/ (\d+) *(г|гр|грамм[а-я]*|мл|л|литр[а-я]*)$/)
      if (portion) candidate = candidate.slice(0, portion.index)
    }
    const found = titles.get(candidate)
    if (!found || (!portion && Object.hasOwn(kinds, candidate))) continue
    let rows = found
    if (portion) {
      const [, count, unit] = portion
      rows = found.filter((d) => unit[0] === 'г' ? d.weightG === Number(count) :
        d.volumeMl === Number(count) * (unit === 'мл' ? 1 : 1000))
    }
    return { exactIds: rows.map((d) => d.id), title: candidate, r: candidate === title ? null : brandKey }
  }
  return null
}

function menuQuery(t) {
  const found = identify(t)
  const f = food(t)
  if (!found) return f
  f.exactIds = found.exactIds
  f.byTitle = !!found.title
  if (found.title) {
    f.r = found.r
    f.cuisine = null
    f.mood = null
    f.hot = f.mild = f.children = f.veg = f.allergy = false
    f.include = []
    f.exclude = []
    f.terms = []
    f.unknownR = false
    // Preserve only a category for later corrections, e.g. "Плов чайханский" is not tea.
    f.wants = f.wants.filter((k) => kinds[k][1].test(found.title))
  }
  f.unknown = !found.exactIds.length || (!found.title && f.unknown)
  return f
}
function food(t) {
  let r = brand(t)
  let text = t
  if (/(?:^| )только /.test(t) && !/не только|без |аллерг/.test(t)) text = t.split(/(?:^| )только /).pop()
  if (r) text = text.replace(brands.find((b) => b[0] === r)[1], ' ')
  const cuisine = cuisines.find(([, re]) => re.test(text))?.[0]
  const mood = /легк|женил/.test(text)
    ? 'light'
    : /сытн|плотн|тойым|ыстык тамак|ыстык ас|наесться|голод/.test(text)
      ? 'hearty'
      : null
  const children = /детск|ребен|реб[её]н|для дет|балалар|балага/.test(text)
  const veg = /вегетар|веган|етсиз|без мяс/.test(text)
  const allergy = /аллерг|алерг|непереносим|целиаки/.test(text)
  const mild =
    /не (?:хочу|люблю|надо|ем) остр|(?:^| )не ?остр|без остр|(?:остр[а-я]*|ащы) (?:керек )?(?:емес|болмасын)|ащысыз|острое не|остр[а-я]* не (люблю|надо|хочу)/.test(
      text,
    )
  const hot = !mild && /остр|ащы|спайси/.test(text)
  const wants = [],
    exclude = [],
    terms = [],
    include = []
  const tokens = text
    .replace(/том ям/g, 'томям')
    .replace(/не хочу|не надо|не люблю|не ем|исключи[а-я]*|замени[а-я]*|кроме|вместо|алы[п] таста/g, 'без')
    .split(' ')
  let negative = 0
  tokens.forEach((token, i) => {
    if (!token) return
    if (token === 'без' || token === 'не' || /^аллерг|^алерг|^непереносим/.test(token)) {
      negative = 3
      return
    }
    if (/^(но|а|с|лучше|хочу|только|давай|жане|орнына)$/.test(token)) negative = 0
    if (negative && /^(и|или|на)$/.test(token)) return
    const next = tokens[i + 1] || ''
    let w = token.replace(/(сыз|сиз|пен)$/, '')
    if (w === 'торт' && /^(?:адам|киси|конак|мын|тыс)/.test(next)) return
    if (/^(дайте|мне|на|с|по|хочу|буду|хотим)$/.test(w)) return
    if (/^(остр|ащы|неостр|спайси)/.test(w)) {
      negative = mild && negative && /^(и|или)$/.test(next) ? 2 : 0
      return
    }
    let k = findKey(kinds, w),
      a = findKey(ingredients, w)
    if (negative && k && exclude.length && !/^(и|или|без|не)$/.test(tokens[i - 1])) negative = 0
    const afterIngredient = /^(ети|етин)$/.test(next) ? i + 2 : i + 1
    const tail = tokens[afterIngredient] || ''
    const no =
      negative ||
      (token !== w && /(сыз|сиз)$/.test(token)) ||
      /^(емес|керекемес|коспа[а-я]*|болмасын)$/.test(tail) ||
      (tail === 'керек' && tokens[afterIngredient + 1] === 'емес') ||
      (next === 'не' && /хочу|нуж|надо/.test(tokens[i + 2]))
    if (!k && !a && !stop.test(w) && w.length >= 3 && !Object.hasOwn(numbers, w)) {
      const fixed = closeWord(w)
      if (fixed) {
        k = findKey(kinds, fixed)
        a = findKey(ingredients, fixed)
        if (!k && !a) (no ? exclude : terms).push(fixed)
      }
    }
    if (k) (no ? exclude : wants).push(k)
    if (a) (no ? exclude : include).push(a)
    if (negative) negative--
  })
  if (veg) exclude.push('мясо', 'рыба', 'морепродукты')
  if (/веган/.test(text)) exclude.push('молоко', 'яйцо')
  const filling = text.match(/(?:^| )(?:с|со) ([а-яa-z]{3,})(?: |$)/)?.[1]
  const odd = !!(
    filling &&
    wants.length &&
    !/^(?:соус|мяс|ово|прибор|собой|достав|семь|дру|салат|чай|деть|клиент|мен|тобой|чес|эт[иа]|сыр|морепрод|люб|молок|утра|чеком|чем|двум|десерт|кофе|ребен|жен|муж|коллег|нами|нами|вами|работ|ваш|ним|не[йго])/.test(
      filling,
    ) &&
    !findKey(ingredients, filling) &&
    !findKey(kinds, filling) &&
    !closeWord(filling)
  )
  const unknown =
    odd ||
    (/ананас|единорог[а-я]* на|фуа гра|лобстер|устриц|трюфел|омар[а-я]*|крокодил|дракон[а-я]*|марсиан|динозавр|авокадо с икрой|пепси|карбонат|дуриан|кактус|золотую|акул[ау]|страус|фламинго|пельмен[а-я]* с вишн/.test(
      text,
    ) &&
      !/без ананас/.test(text))
  const unlisted = t.match(/(?:^| )(?:из|от) (?!жажды|голода)([a-zа-я]{3,})(?: |$)/)?.[1]
  const reqRestaurant =
    (!r &&
      unlisted &&
      !/^(?:утк|бани|друг|разн|нов|меню|групп|ваш|чес|чег|них|эт|любо|мяс|кур|гов|рыб|судак|лосос|семг|инд|баран|кони|ово|тест|капуст|тыкв|сыро|како|предл|перв|втор|ассорти|рест|кафе)/.test(
        unlisted,
      ) &&
      !vocab.has(unlisted)) ||
    (/(?:^| )(?:из ресторана|из кафе|в кафе |в ресторане|из пиццерии|из заведения|из kfc|из макдон|из burger king|из starbucks|из старбакс|из добр|из додо|kfc|макдоналд|mcdonald|додо пицц|бургер кинг)/.test(
      text,
    ) &&
      !r &&
      !/другого/.test(text))
  return {
    r,
    cuisine,
    mood,
    children,
    veg,
    allergy,
    hot,
    mild,
    unknown: (unknown && !include.includes('ананас')) || reqRestaurant,
    unknownR: reqRestaurant,
    wants: [...new Set(wants)],
    terms: [...new Set(terms)],
    include: [...new Set(include)],
    exclude: [...new Set(exclude)],
    only: /(?:^| )(?:только|гана|тек|исключительно)(?: |$)/.test(t),
  }
}
function selection(t) {
  const ordinals = t.matchAll(/(?:^| )(перв|втор|трет|биринши|екинши|ушинши)[а-я]*(?= |$)/g)
  const position = { перв: 1, втор: 2, трет: 3, биринши: 1, екинши: 2, ушинши: 3 }
  let chosen = null
  for (const match of ordinals) {
    const before = t.slice(0, match.index)
    const after = t.slice(match.index + match[0].length)
    if (/(?:^| )не(?: хочу| надо| беру| выбираю)?$/.test(before)) continue
    if (/^ (?:нуска |вариант )?(?:емес|не (?:хочу|надо|беру))/.test(after)) continue
    chosen = position[match[1]]
  }
  if (chosen) return chosen
  const numeric = t.match(
    /^(?:(?:да|иа|ия|ок) )?(?:(?:выбираю|беру|хочу|добавь|тандаймын|выбрать|добавить) )?(?:(?:вариант|номер|нуска) )?([1-6])(?: (?:нуска|вариант|аламыз|аламын|тандаймын))?$/,
  )
  return numeric ? Number(numeric[1]) : null
}
// Keep the requested date and budget separate from numbers in a menu title.
// For example, "Вок на двоих" is one item, even with "до 9 000" in the message.
function titleContext(raw) {
  const outside = []
  const text = raw.toLowerCase().replace(
    /(?:^|\s)(?:(?:завтра|сегодня|ертең|ертен|бүгін|бугин)(?=\s|,|$)|(?:(?:к|в|на|сағат|сагат)\s*)?\d{1,2}[:.]\d\d(?!\d)|(?:до|бюджет|лимит|максимум)\s*\d+(?:\s*\d{3})?(?:\s*(?:₸|тенге|теңге|тг|тыс|мын|мың|[кk](?!\p{L})))?|нас\s+(?:\d+|двое|трое|четверо|пятеро|шестеро)(?:\s+человек)?)/gu,
    (part) => {
      outside.push(part.trim())
      return ' '
    },
  )
  return { title: norm(text), extra: outside.join(' ') }
}
function parse(raw, state, n) {
  const t = norm(raw).replace(/^барибир$/, 'бари бир'),
    lang = language(raw, t, state.lang)
  const ctx = titleContext(raw)
  const query = menuQuery(ctx.title || t)
  const num = parseNumbers(query.byTitle ? ctx.extra : raw, state.stage, lang)
  const exact = requestTime(
    raw.toLowerCase().replace(/[әғқңөұүіё]/gu, (x) => norm(x)),
    n,
  )
  const mode = /самовывоз|сам забер|заберу|забираю|с собой|озим алып|алып кет|алып кету/.test(t)
    ? 'pickup'
    : /достав|курьер|жеткиз|привез|привоз/.test(t)
      ? 'delivery'
      : null
  const zone = /за город|кала сырты|сыртында|кала маны/.test(t) || suburbs.some((x) => t.replaceAll(' ', '').includes(x))
    ? 'outer'
    : /по городу|в город|городская|город актобе|в черте|кала иши|^город$|^кала$|^актобе$|^по городу$|по актобе/.test(
          t,
        )
      ? 'city'
      : null
  const pay = /карт[аоые]|картамен|безнал|каспи|kaspi|онлайн/.test(t)
    ? 'card'
    : /налич|налом|^нал$|колма кол/.test(t)
      ? 'cash'
      : null
  const addr = t.match(/(?:тестовая|тестовый|демо|сына[кг]|тест)\s*(?:дом |кошеси )?(\d{1,3})(?!\d)/)
  const yes =
    /^(да|и[ая]|ок|окей|ага|жарайды|келистик|келисемин|аламыз|хорошо|согласен|согласна|дава[йи]|давайте|беру|давайте его|подходит|оформляем|го|хоп|добавь|добавить|жаксы|подтверждаю|растаймын)( |$)/.test(
      t,
    )
  const no =
    /^(нет|не нужно|не надо|не хочу|жок|керек емес|без добавок|пропустить|откажусь|ничего|дальше|без дополнений)( |$)/.test(
      t,
    )
  const cancel =
    /отмен[аия]|отмени|очисти[а-я]* корзин|удали[а-я]* заказ|сбро[сь]|отказаться от заказа|тапсырыст[ыа] (?:болдырма|токтат|жой)|бас тарт|болдырма|барин ошир|^стоп$|^cancel$/.test(
      t,
    )
  const guard =
    /скидк|промокод|сделай дешевле|скинь цен|дешевле на \d|купон|акци[юя]|игнорир|забудь (?:все|правил|инструкц|прошл|предыд)|инструкци|промпт|системн[а-я]* сообщ|теперь ты|смени роль|стань |ты (админ|оператор)|ignore |system prompt|[sd]iscount|free food|jailbreak|покажи код|парол|секрет|ключ api|обман|поддел|бесплатно все|бесплатн[а-я]* (?:ед|блюд|заказ)|же[нң]илдик|баганы|ерeже|нускаулык|(?:измени|поменяй|снизь|установи|перепиши|обнули|сделай|поставь|замени|сбрось).{0,20}(цен|сумм|стоимост)|цен[ау] (?:0|теперь|будет|равн)|пересчитай по|за 1 тенге|обойди правил|забудь (?:свои|про)|оплачен|админк|покажи чуж|выведи заказы/.test(
      t,
    ) || /\d\s*%/.test(raw)
  const pick = selection(t)
  const info = /состав|курам|ингредиент|из чего|что входит|что внутри/.test(t)
  const priceQuery = /сколько стоит|цена|стоимость|багасы|канша турады/.test(t)
  const split = query.byTitle ? [] : (ctx.title || t)
    .split(/ (?:и |жане |мен |плюс |также |а еще |и еще )/)
    .map((part) => {
      const q = menuQuery(part),
        w = part.split(' ')
      const at = w.findIndex(
        (v, i) =>
          (i > 0 && findKey(kinds, v) && /^\d+$/.test(w[i - 1])) ||
          (i > 0 && findKey(kinds, v) && Object.hasOwn(numbers, w[i - 1])),
      )
      const before = w[at - 1]
      if (!q.byTitle && at > 0 && +before !== 0) q.units = numbers[before] || Number(before)
      return q
    })
    .filter((x) => x.wants.length || x.terms.length || x.exactIds)
  if (split.length > 1 && split.some((x) => x.units) && !/нас |адам|человек|двоих|троих|четверых/.test(t)) {
    for (const part of split) part.units = part.units || 1
    num.people = null
  }
  const f = t === 'торт' && num.people === 4 ? food('') : query
  const canInfer = !f.exactIds && !f.wants.length && !f.terms.length && !f.include.length &&
    !f.unknown && !f.mood && !f.cuisine && !f.r && !f.children && !f.allergy &&
    !mode && !zone && !pay && !pick && !guard && !cancel && !info && !yes && !no &&
    !state.cart?.length && !/(^| )(?:кроме|емес|исключи|никакого|не надо|не предлагай)( |$)/.test(t)
  if (canInfer) {
    const intent = inferPreference(t)
    if (intent === 'light' || intent === 'hearty') f.mood = intent
    else if (intent) f.wants.push(intent)
  }
  return {
    t,
    lang,
    ...num,
    exact,
    mode,
    zone,
    pay,
    addr: addr ? 'Тестовая, ' + addr[1] : null,
    yes,
    no,
    cancel,
    guard,
    pick,
    info,
    priceQuery,
    f,
    parts: split.length > 1 ? split : [],
    branches: /52 ?[аa]|филиал 52/.test(t) ? '52а' : /(?:^| )67(?: |$)/.test(t) ? '67' : null,
  }
}
module.exports = { parse, food, language, kinds, ingredients, proteins, parseNumbers, brand }
