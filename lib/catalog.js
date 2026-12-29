const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const rules = require('../data/rules.json')

function norm(t = '') {
  return String(t)
    .toLowerCase()
    .normalize('NFKC')
    .replace(
      /[әғқңөұүіё]/gu,
      (x) => ({ ә: 'а', ғ: 'г', қ: 'к', ң: 'н', ө: 'о', ұ: 'у', ү: 'у', і: 'и', ё: 'е' })[x],
    )
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}
const key = (x) => norm(x).replaceAll(' ', '')
const venues = new Map(rules.restaurants.map((r) => [r.id, r]))
const venue = (id) => venues.get(id)
function venueId(value) {
  const k = key(value)
  return (
    rules.restaurants.find((r) => key(r.id) === k || key(r.name) === k)?.id ||
    {
      taksim: 'taksimfastfood',
      wok: 'wokpoint',
      nan: 'cakesbakes',
      nancakesandbakes: 'cakesbakes',
      traveler: 'travelerscoffee',
      travelers: 'travelerscoffee',
    }[k]
  )
}
function get(obj, ...keys) {
  const k = keys.find((k) => obj[k] !== undefined)
  if (k) return obj[k]
  const match = Object.keys(obj).find((o) => keys.some((k) => key(k) === key(o)))
  return match ? obj[match] : null
}
function decode(raw, official = false) {
  const restaurants = get(raw, 'restaurants', 'заведения', 'рестораны') || []
  const refs = new Map()
  for (const r of Object.values(restaurants)) {
    const name = get(r, 'name', 'restaurant', 'название', 'ресторан', 'restaurant_name')
    const id = get(r, 'id', 'restaurant_id', 'код')
    if (id != null) refs.set(String(id), name)
  }
  let rows = Array.isArray(raw)
    ? raw
    : get(raw, 'menu', 'menu_items', 'items', 'dishes', 'меню', 'блюда', 'products')
  if (!rows)
    rows = Object.values(restaurants).flatMap((r) =>
      (get(r, 'items', 'menu', 'dishes', 'меню') || []).map((d) => ({
        ...d,
        restaurant: get(r, 'name', 'restaurant', 'название'),
      })),
    )
  if (rows && !Array.isArray(rows))
    rows = Object.entries(rows).flatMap(([v, a]) => a.map((x) => ({ ...x, restaurant: v })))
  if (!rows?.length) throw new Error('Нет массива menu. Проверьте схему JSON.')
  const menu = rows.map((row, i) => {
    const r = get(row, 'restaurant', 'restaurant_name', 'restaurant_id', 'venue', 'ресторан', 'заведение')
    const id = venueId(refs.get(String(r)) || r?.name || r)
    const name = get(
      row,
      'name',
      'dish',
      'dish_name',
      'item',
      'item_name',
      'блюдо',
      'название блюда',
      'название',
      'наименование',
      'позиция',
      'title',
      'name_ru',
    )
    const category = get(row, 'category', 'категория', 'раздел', 'category_name')
    const p = get(
      row,
      'price',
      'price_kzt',
      'price_tenge',
      'цена',
      'цена тг',
      'цена тенге',
      'цена kzt',
      'price_₸',
    )
    const price = Number(String(p).replace(/\s|₸/g, ''))
    const spice = norm(get(row, 'spicy', 'is_spicy', 'острое', 'острота') ?? '')
    const spicy = ['острое', 'острый', 'да', 'true', '1', 'spicy'].includes(spice)
      ? true
      : ['нет', 'не острое', 'неострое', 'false', '0'].includes(spice)
        ? false
        : null
    if (
      !id ||
      !name ||
      !category ||
      typeof name !== 'string' ||
      (p != null && (!Number.isSafeInteger(price) || price <= 0 || price > 1e6))
    )
      throw new Error('Не распознаны ресторан, блюдо, категория или цена в строке ' + (i + 1))
    const composition = get(row, 'composition', 'состав', 'состав комбо', 'состав если указан') || null
    const portion =
      get(row, 'portion', 'порция', 'вес', 'вес объем', 'размер порции', 'portion_size') || null
    // Ambiguous drinks and products without a verified price stay out of the demo.
    const allowed =
      p != null &&
      !/(?:^| )(?:пиво|вино|водка|виски|алкоголь|ликер|коньяк|ром |энергетик|ред булл|red bull|шампанское|beer|wine)|^(?:кумыс|кымыз бал|мохито|шубат)/i.test(
        norm(name),
      )
    const uid = createHash('sha256')
      .update(JSON.stringify([i, id, name, price, portion, composition, spicy]))
      .digest('hex')
      .slice(0, 14)
    return {
      id: uid,
      r: id,
      name,
      price: p == null ? null : price,
      category,
      portion,
      composition,
      spicy,
      allowed,
    }
  })
  if (official && (menu.length !== 763 || new Set(menu.map((d) => d.r)).size !== 8))
    throw new Error('Ожидается 763 строки из 8 ресторанов. Проверьте версию файла.')
  return menu
}
const dir = path.join(__dirname, '..', 'data')
const officialPath = path.join(dir, 'MK_Family_menu_database.json')
const official = fs.existsSync(officialPath)
const file = official ? officialPath : path.join(dir, 'aktobefood.snapshot.json')
const rows = decode(JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')), official)
const items = rows.filter((d) => d.allowed)
const index = new Map(items.map((d) => [d.id, d]))
const dish = (id) => index.get(id)
const source = { file: path.basename(file), official, rows: rows.length, active: items.length }
if (require.main === module) console.log(source)
module.exports = { norm, venue, venueId, dish, items, rules, source, decode }
