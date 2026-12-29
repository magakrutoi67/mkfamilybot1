const { norm, items, dish, venue, rules } = require('./catalog')
const { kinds, ingredients, proteins } = require('./understand')
const { priceOf, combine } = require('./money')
const { plan, open } = require('./time')

const cuisines = {
  kz: ['sarqyt'],
  asian: ['wokpoint', 'afsonafamily', 'cakesbakes'],
  uz: ['afsona', 'afsonafamily'],
  tr: ['taksimfastfood', 'cakesbakes', 'sarqyt'],
  fast: ['taksimfastfood', 'friday'],
  halal: ['friday'],
  euro: ['cakesbakes', 'travelerscoffee'],
  cafe: ['travelerscoffee'],
  bakery: ['cakesbakes'],
}
const meta = new Map(
  items.map((d) => {
    const name = norm(d.name),
      cat = norm(d.category),
      full = name + ' ' + norm(d.composition || '')
    const drink = /напит/.test(cat) || /^(?:чай |латте|айс ти|лимонад|кофе |капучин|эспрессо)/.test(name)
    const coffee = kinds['кофе'][1].test(name)
    const sweet =
      /десерт|сладкие завтраки/.test(cat) ||
      /торт |чизкейк|пахлав|пирожное|шоколадн|круассан с миндалем/.test(name)
    const light = /салат|суп|боул/.test(cat) || /салат|суп|боул/.test(name)
    const main =
      !drink &&
      !sweet &&
      !/кетчуп|^соус|картофель фри|^хлеб|^рис$|^тост |^чиабатта|^багет|гренки|^онигири|^лепешка|^наггетсы|^соус|^сырные палоч|^вода /.test(
        name,
      ) &&
      !/выпечка|гарнир|компанию|комбо|соусы|холодные закуски|детское|напитки|десерт|салат|спешл|завтрак|супы|закуски/.test(
        cat,
      ) &&
      !/на [2-9]|дурум бокс|ингредиент|дольки|пюре|^брокколи|мангал сет/.test(name) &&
      /горяч|основн|донер|бургер|вок|блюд|паста|ази|пицц|дурум|кебаб|чикен|турец|роллы|япон|пиде/.test(cat)
    return [d.id, { name, cat, full, drink, coffee, sweet, light, main }]
  }),
)
const data = (d) => meta.get(d.id)
const empty = () => ({
  r: null,
  cuisine: null,
  wants: [],
  terms: [],
  include: [],
  exclude: [],
  children: false,
  allergy: false,
  veg: false,
  mood: null,
  spice: null,
  unknown: false,
})
const meaningful = (f) =>
  !!(
    f.exactIds ||
    f.wants.length ||
    f.include.length ||
    f.exclude.length ||
    f.terms.length ||
    f.cuisine ||
    f.r ||
    f.mood ||
    f.allergy ||
    f.veg ||
    f.children ||
    f.mild ||
    f.hot ||
    f.unknown
  )
function update(previous, f, t) {
  let old = previous || empty()
  const newDish = f.wants.length && f.wants.join() !== old.wants.join()
  const switchFocus =
    f.exactIds || f.only || newDish || (f.cuisine && f.cuisine !== old.cuisine) || /вместо|заново подбер/.test(t)
  let a = switchFocus
    ? { ...empty(), exclude: old.exclude, allergy: old.allergy, veg: old.veg, spice: old.spice }
    : structuredClone(old)
  if (f.r) {
    a.r = f.r
    if (!f.cuisine) a.cuisine = null
  }
  if (f.cuisine) a.cuisine = f.cuisine
  if (f.exactIds) a.exactIds = f.exactIds
  else if (f.wants.length || f.terms.length || f.include.length || f.exclude.length || f.r || f.cuisine)
    delete a.exactIds
  if (f.wants.length) a.wants = f.wants.slice()
  if (f.terms.length || f.wants.length) a.terms = f.terms.slice()
  if (f.include.some((k) => proteins.includes(k)))
    a.include = a.include.filter((k) => !proteins.includes(k))
  if (f.only && !f.include.length) a.include = []
  if (f.only && a.spice === 'hot') a.spice = null
  const added = [...f.include, ...f.wants, ...f.terms]
  if (!a.allergy) a.exclude = a.exclude.filter((k) => !added.includes(k))
  a.exclude = [...new Set([...a.exclude, ...f.exclude])]
  a.include = [...new Set([...a.include, ...f.include])].filter((k) => !a.exclude.includes(k))
  a.wants = a.wants.filter((k) => !a.exclude.includes(k))
  a.terms = a.terms.filter((k) => !a.exclude.includes(k))
  if (f.exclude.some((k) => old.wants.includes(k))) {
    a.terms = []
    a.unknown = false
  }
  a.only = !!(f.only || (!switchFocus && old.only))
  if (f.children) a.children = true
  if (f.veg) a.veg = true
  if (f.allergy) a.allergy = true
  if (f.mild || f.hot) a.spice = f.mild ? 'mild' : 'hot'
  if (f.mood) a.mood = f.mood
  if (/неважно|любой|кез келген|все равно|без разницы|без предпочтени/.test(t)) a.mood = null
  a.unknown = !!f.unknown
  a.unknownR = !!f.unknownR
  return a
}
function has(d, k) {
  const m = data(d)
  if (k === 'кофе') return m.coffee && m.drink
  if (k === 'салат') return /салат/.test(m.cat) || m.name.includes('салат')
  if (k === 'суп') return /суп/.test(m.cat) || kinds[k][1].test(m.name)
  if (k === 'десерт') return m.sweet
  if (k === 'вок') return /вок/.test(m.cat) || kinds[k][1].test(m.name)
  if (k === 'роллы')
    return /^(роллы|японская кухня)$/.test(m.cat) || /филадельфи|краб крем ролл/.test(m.name)
  if (k === 'напиток') return m.drink
  if (k === 'завтрак') return /завтрак/.test(m.cat) || kinds[k][1].test(m.name)
  if (k === 'комбо') return !!d.composition || kinds[k][1].test(m.name)
  if (k === 'выпечка') return m.cat.includes('выпечка') || kinds[k][1].test(m.name)
  if (kinds[k]) return kinds[k][1].test(m.name)
  if (ingredients[k]) return ingredients[k][1].test(m.full)
  return m.name.split(' ').includes(k)
}
function blocked(d, q) {
  return (
    q.exclude.some((k) => has(d, k) || norm(d.composition || '').includes(k)) ||
    (q.spice === 'mild' && d.spicy === true)
  )
}
function match(d, q) {
  if ((q.r && d.r !== q.r) || q.avoid === d.r || q.unknown || blocked(d, q)) return false
  if (q.cuisine && !cuisines[q.cuisine].includes(d.r)) return false
  const m = data(d)
  if (q.children && !/детск/.test(m.cat)) return false
  if (q.spice === 'hot' && d.spicy !== true) return false
  if (q.exactIds) return q.exactIds.includes(d.id) && q.include.every((k) => has(d, k))
  if (![...q.wants, ...q.terms, ...q.include].every((k) => has(d, k))) return false
  if (!q.children && /детск/.test(m.cat) && !q.wants.length && !q.terms.length) return false
  if (q.veg && !m.light && !m.drink && !/овощ|тыкв|хумус|гриль овощ/.test(m.name)) return false
  if (q.wants.length || q.terms.length) return true
  if (q.mood === 'light' || q.veg) return m.light
  if (
    q.cuisine === 'asian' &&
    d.r !== 'wokpoint' &&
    !/япон|азия/.test(m.cat) &&
    !/удон|рамен|филадельф|том ям/.test(m.name)
  )
    return false
  if (q.cuisine === 'tr' && d.r !== 'taksimfastfood' && !/турец/.test(m.name + ' ' + m.cat)) return false
  if (q.cuisine === 'cafe') return m.coffee
  if (q.cuisine === 'bakery') return /выпечк|завтрак/.test(m.cat)
  if (q.children) return true
  if (q.include.length) return !m.drink && !m.sweet && !/комбо/.test(m.cat)
  return m.main && !/^рис с овощами|^самса |^кавказское чуду|^лапша wok/.test(m.name)
}
const signature = {
  wokpoint: /^сомян$|^жареный рис с курицей$/,
  sarqyt: /^бешбармак из мясного|^куырдак дархан/,
  taksimfastfood: /^донер из курицы|^сэндвич донер курица/,
  afsona: /^плов чайханский|^манты с мясом/,
  afsonafamily: /^плов$|^бешбармак 1/,
  friday: /кацу бургер|чикен шницель/,
  travelerscoffee: /^капучино s$|^латте s$|сырники|торт морковный/,
  cakesbakes: /сырники классик|омлет классич|^классический омлет|круассан миндальный/,
}
function rank(d, q) {
  const m = data(d)
  let s = (signature[d.r]?.test(m.name) ? 45 : 0) + (m.main ? 7 : 0)
  if (q.spice === 'mild' && d.spicy === false) s += 60
  if (q.exclude.includes('молоко') && m.coffee && /американо|эспрессо/.test(m.name)) s += 120
  if (q.cuisine) s += Math.max(0, 3 - cuisines[q.cuisine].indexOf(d.r)) * 25
  if (q.cuisine === 'asian' && /воккер/.test(m.cat)) s += 40
  if (q.mood === 'light' && m.light) s += 65
  if (q.mood === 'hearty' && m.main) s += 40
  if (q.wants.includes('том ям') && m.name === 'том ям') s += 100
  if (q.veg && /греческ|овощ|ачичук|свекл|томат|баклажан/.test(m.name)) s += 60
  if (q.wants.includes('пицца') && /маргарита/.test(m.name)) s += 85
  if (q.wants.includes('бешбармак') && d.r === 'sarqyt') s += 45
  if (q.wants.includes('плов') && d.r === 'afsona') s += 20
  if (q.wants.includes('кофе') && /^капучино s$/.test(m.name)) s += 45
  if (q.wants.includes('напиток') && /^(?:вода|лимонад|морс|компот|сок )/.test(m.name)) s += 60
  if (q.wants.includes('роллы') && /филадельф/.test(m.name)) s += 60
  if (q.wants.length && m.name === q.wants[0]) s += 12
  if (/на двоих|на [2-9]|сет |на компанию|комбо|^дурум бокс/.test(m.name + ' ' + m.cat)) s -= 55
  if (!q.r && !q.cuisine && !q.wants.length && !q.terms.length)
    s += { afsona: 13, taksimfastfood: 9, wokpoint: 11, friday: 7 }[d.r] || 0
  return s
}
const line = (d, qty = 1) => ({ id: d.id, qty })
function reason(r, q, k) {
  const food = k ? venue(r).kk : venue(r).ru
  if (q.children) return k ? 'Балалар мәзірінен' : 'Из детского меню'
  if (q.mood === 'light') return k ? 'Жеңіл асқа нұсқа' : 'Вариант для лёгкого обеда'
  if (q.mood === 'hearty') return k ? 'Тойымды ыстық ас' : 'Для сытного обеда'
  if (q.cuisine === 'asian' && r !== 'wokpoint')
    return k ? 'Мәзірдегі азиялық тағамдар' : 'Азиатские блюда в меню'
  if (q.cuisine) return food
  if (q.veg || q.exclude.length) return k ? 'Құрамын тексеру қажет' : 'Состав нужно уточнить'
  if (q.wants.includes('кофе')) return k ? 'Кофехана мәзірінен' : 'Из меню кофейни'
  return food
}
// Explore portion counts rather than generating a price or inventing a combo.
function bundles(pool, q, n, limit, k = false) {
  const out = []
  const mixed = n > 1 && !q.exactIds && !q.wants.length && !q.terms.length
  for (const r of new Set(pool.map((d) => d.r))) {
    const options = pool
      .filter((d) => d.r === r)
      .map((d) => ({ d, s: rank(d, q) }))
      .sort((a, b) => b.s - a.s || a.d.price - b.d.price)
    const picks = options.filter((o) => o.d.price * n <= limit)
    const cheapest = options.reduce((a, b) => (a.d.price <= b.d.price ? a : b))
    let group = []
    function propose(lines, score) {
      const total = priceOf(lines)
      if (total <= limit) group.push({ r, lines, total, score, reason: reason(r, q, k) })
    }
    for (const { d, s } of picks) propose([line(d, n)], s)
    if (mixed) {
      const best = options.slice(0, 9)
      if (!best.includes(cheapest)) best.push(cheapest)
      for (const [i, x] of best.entries())
        for (const y of best.slice(i + 1)) {
          if (x.d.name === y.d.name) continue
          for (let a = 1; a < n; a++)
            propose([line(x.d, a), line(y.d, n - a)], (x.s + y.s) / 2 + 20 - (10 * Math.abs(2 * a - n)) / n)
        }
    }
    group.sort((a, b) => b.score - a.score || a.total - b.total)
    if (group[0]) out.push(group[0])
    const alt = group.find((g) => g.lines.every((l) => !group[0].lines.some((x) => {
      const a = dish(x.id), b = dish(l.id)
      return a.id === b.id || (a.name === b.name && a.price === b.price &&
        (a.portion || '').replaceAll(' ', '') === (b.portion || '').replaceAll(' ', ''))
    })))
    if (alt) out.push({ ...alt, secondary: true })
  }
  return out.sort(
    (a, b) => Number(!!a.secondary) - Number(!!b.secondary) || b.score - a.score || a.total - b.total,
  )
}
function search(q, s, n, limit = Infinity) {
  const count = s.people || 1,
    k = s.lang === 'kk'
  let pool = items.filter((d) => match(d, q))
  const only = new Set(pool.map((d) => d.r))
  let fallback = ''
  if (!pool.length) {
    fallback = q.unknownR
      ? 'brand'
      : q.include.length && q.wants.length
        ? 'ingredient'
        : q.children || q.spice === 'hot' || q.veg
          ? 'restriction'
          : 'missing'
    const base = { ...q, exactIds: null, unknown: false, terms: [], include: [], r: null, cuisine: null, avoid: null }
    // Do not silently substitute a conflicting restriction.
    for (const alt of [{ ...base, r: q.r }, base, { ...base, wants: [], r: q.r }, { ...base, wants: [] }]) {
      pool = items.filter((d) => match(d, alt))
      if (pool.length) break
    }
    if (!pool.length) return { cards: [], fallback, only }
  }
  const locations = [...new Set(pool.map((d) => d.r))]
  const times = new Map(locations.map((r) => [r, plan([...s.cart.map((l) => dish(l.id).r), r], n, s)]))
  const active = pool.filter((d) => {
    const p = times.get(d.r)
    return p.ok && p.at != null && (s.at != null || (open(p.locations[d.r], n) && p.at === n + rules.lead))
  })
  const feasible = pool.filter((d) => d.price * count <= limit)
  if (!active.length || (feasible.length && !feasible.some((d) => active.includes(d)))) {
    const possible = feasible.length ? feasible : pool
    const waits = possible.map((d) => times.get(d.r).at).filter((t) => t != null)
    return {
      cards: [],
      fallback,
      only,
      closed: Math.min(...waits),
      location: locations.length === 1 ? locations[0] : null,
    }
  }
  pool = active
  let cards = bundles(pool, q, count, limit, k)
  if (!cards.length) {
    const cheapest =
      pool.filter((d) => !/соус|гарнир/i.test(d.category)).sort((a, b) => a.price - b.price)[0] || pool[0]
    return {
      cards: [],
      fallback,
      only,
      expensive: { ...cheapest, qty: count, total: priceOf([line(cheapest, count)]) },
    }
  }
  return { cards: cards.slice(0, 2), fallback, only }
}
function multi(parts, s, n, other = false) {
  const list = parts.map((p) => update(empty(), { ...p, exclude: [...s.q.exclude, ...p.exclude] }, ''))
  const lines = [],
    rs = new Set()
  let problem = null
  for (const [i, q] of list.entries()) {
    q.spice = q.spice || s.q.spice
    if (i > 0 && other) q.avoid = [...rs][0]
    const a = search(q, { ...s, people: parts[i].units || s.people, cart: combine(s.cart, lines) }, n)
    if (a.fallback || !a.cards.length) {
      problem = { ...a, q, partial: [...lines] }
      break
    }
    const card = a.cards[0]
    lines.push(...card.lines)
    rs.add(card.r)
  }
  return { lines: combine([], lines), problem }
}
function extra(s) {
  if (s.upsell || s.q.allergy || s.q.veg || s.q.only || !s.cart.length) return null
  const ordered = s.cart.map((l) => dish(l.id))
  if (ordered.every((d) => data(d).drink) && s.q.wants.includes('кофе') && s.only) return null
  const available = (s.budget ?? Infinity) - priceOf(s.cart)
  let options = []
  for (const d of ordered) {
    const m = data(d)
    const complement = m.drink ? ['десерт'] : ['напиток', 'салат', 'десерт']
    const pattern = m.name.includes('донер')
      ? /айран|кола/
      : m.name.includes('плов')
        ? /^чай |^компот|^айран/
        : m.drink
          ? /чизкейк|торт|пахлава/
          : /морс|айран|сок|лимонад/
    for (const a of items) {
      if (
        a.r !== d.r ||
        ordered.includes(a) ||
        blocked(a, s.q) ||
        a.price > available ||
        !complement.some((k) => has(a, k))
      )
        continue
      if (ordered.some((o) => data(o).drink) && data(a).drink) continue
      options.push({
        a,
        score: (pattern.test(data(a).name) ? 100 : 0) + (data(a).drink ? 20 : 0) - a.price / 1000,
      })
    }
  }
  return options.sort((a, b) => b.score - a.score)[0]?.a || null
}
module.exports = { empty, update, meaningful, has, blocked, match, search, multi, extra, data }
