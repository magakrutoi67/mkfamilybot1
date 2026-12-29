const fs = require('node:fs')
const path = require('node:path')
const { parseEnv } = require('node:util')
const { readWorkbook } = require('./workbook')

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

// These keys are used by the search rules. Customer-facing names come from Excel.
function venueId(name) {
  const key = norm(name).replaceAll(' ', '')
  return key === 'nancakesbakes' ? 'cakesbakes' : key
}

function displayDish(d) {
  return d.name + (d.portion ? ' (' + d.portion + ')' : '')
}

const translations = new Map([
  ['турецкий фастфуд', 'Түрік фастфуды'],
  ['паназиатская кухня', 'Паназиялық асхана'],
  ['халал-фастфуд', 'Халал фастфуд'],
  ['кафе-пекарня, турецкая и европейская кухня', 'Кафе-наубайхана, түрік және еуропалық тағамдар'],
  ['восточная кухня', 'Шығыс асханасы'],
  ['семейный ресторан, восточная и азиатская кухня', 'Отбасылық мейрамхана, шығыс және азиялық тағамдар'],
  ['казахская национальная кухня', 'Қазақтың ұлттық асханасы'],
  ['кофейня с европейской кухней', 'Еуропалық тағамдар ұсынатын кофехана'],
])

function required(value, key) {
  if (typeof value !== 'string' || !value.trim()) throw Error('Заполните ' + key + ' в Excel.')
  return value.trim()
}

function positive(value, key) {
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) value = Number(value)
  if (!Number.isSafeInteger(value) || value <= 0) throw Error(key + ' — требуется целое число больше нуля.')
  return value
}

function minutes(value) {
  // Excel sometimes stores a formatted time as a fraction of one day.
  if (typeof value === 'number' && value >= 0 && value <= 1) return Math.round(value * 1440)
  if (value === '24:00') return 1440
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value)
  if (!match) throw Error('Проверьте часы работы в Excel. Нужен формат ЧЧ:ММ.')
  return Number(match[1]) * 60 + Number(match[2])
}

function deliveryRules(rows) {
  const values = Object.create(null)
  for (const { parameter, value } of rows) {
    const key = required(parameter, 'delivery.parameter')
    if (Object.hasOwn(values, key)) throw Error('Повтор параметра delivery.' + key)
    values[key] = value
  }
  const delivery = [minutes(values.opens), minutes(values.closes)]
  if (delivery[1] === 0) delivery[1] = 1440
  if (delivery[1] <= delivery[0]) throw Error('Проверьте интервал доставки.')
  const lead = positive(values.min_minutes, 'delivery.min_minutes')
  if (lead < 60 || lead >= 1440) throw Error('Проверьте минимальное время заказа в минутах.')
  const pickup = norm(values.pickup)
  if (!['да', 'нет'].includes(pickup)) throw Error('Проверьте параметр delivery.pickup.')
  const suburbs = required(values.suburb, 'delivery.suburb').split(',').map((name) => name.trim()).filter(Boolean)
  return {
    zone: 'Asia/Aqtobe',
    lead,
    delivery,
    free: {
      city: positive(values.free_from_city_kzt, 'delivery.free_from_city_kzt'),
      outer: positive(values.free_from_suburb_kzt, 'delivery.free_from_suburb_kzt'),
    },
    minimum: positive(values.courier_from_kzt, 'delivery.courier_from_kzt'),
    suburbs,
    pickup: pickup === 'да',
    finalPrice: required(values.final_price, 'delivery.final_price'),
  }
}

function groupBranches(rows) {
  const groups = new Map()
  for (const row of rows) {
    const name = required(row.name, 'restaurants.name')
    const id = venueId(name)
    const cuisine = required(row.cuisine, 'restaurants.cuisine')
    const positions = positive(row.positions, name + ' · positions')
    const address = required(row.address, name + ' · address')
    const open = minutes(row.opens)
    const end = minutes(row.closes)
    const close = end < open ? end + 1440 : end
    if (open === close || open >= 1440 || !id) throw Error('Проверьте заведение ' + name)
    const code = address.match(/,\s*(\d+[а-яa-z]?)(?:,|$)/i)?.[1] || address
    if (!groups.has(id)) {
      groups.set(id, { id, name, ru: cuisine, kk: translations.get(cuisine) || cuisine, positions, branches: [] })
    }
    const group = groups.get(id)
    if (group.name !== name || group.ru !== cuisine || group.positions !== positions ||
        group.branches.some((branch) => branch.address === address))
      throw Error('Проверьте строки филиалов ' + name + ' в restaurants.')
    group.branches.push({ code, address, open, close })
  }
  return groups
}

function spice(value, id) {
  if (value == null || value === '') return null
  const mark = norm(value)
  if (mark === 'да') return true
  if (mark === 'нет') return false
  throw Error(id + ' — проверьте значение spicy.')
}

function available(name) {
  // Exclude age-restricted or ambiguous drinks from this student demo.
  return !/(?:^| )(?:пиво|вино|водка|виски|алкоголь|ликер|коньяк|ром |энергетик|ред булл|red bull|шампанское|beer|wine)|^(?:кумыс|кымыз бал|мохито|шубат)/.test(norm(name))
}

function decode({ menu, restaurants, delivery }) {
  const venues = groupBranches(restaurants)
  const rules = { ...deliveryRules(delivery), restaurants: [...venues.values()] }
  const counts = new Map()
  const ids = new Set()
  const rows = menu.map((row) => {
    const id = required(row.id, 'menu.id')
    if (!/^MK\d{3,}$/.test(id) || ids.has(id)) throw Error('Повтор или некорректный код меню ' + id)
    ids.add(id)
    const r = venueId(row.restaurant)
    if (!venues.has(r) || venues.get(r).name !== row.restaurant)
      throw Error(id + ' — название ресторана расходится с листом restaurants.')
    counts.set(r, (counts.get(r) || 0) + 1)
    const name = required(row.name, id + ' · name')
    return {
      id, r, name,
      category: required(row.category, id + ' · category'),
      price: positive(row.price_kzt, id + ' · price_kzt'),
      portion: row.portion == null ? null : String(row.portion).trim(),
      weightG: row.weight_g == null ? null : positive(row.weight_g, id + ' · weight_g'),
      volumeMl: row.volume_ml == null ? null : positive(row.volume_ml, id + ' · volume_ml'),
      composition: row.composition == null ? null : required(row.composition, id + ' · composition'),
      spicy: spice(row.spicy, id),
      allowed: available(name),
    }
  })
  for (const restaurant of rules.restaurants) {
    if (counts.get(restaurant.id) !== restaurant.positions)
      throw Error('Разное число позиций в menu и restaurants для ' + restaurant.name)
  }
  const items = rows.filter((row) => row.allowed)
  const index = new Map(items.map((entry) => [entry.id, entry]))
  return {
    rules, items, rows,
    venue: (id) => venues.get(id),
    dish: (id) => index.get(id),
  }
}

function loadCatalog(filename) {
  try {
    if (/^[a-z]+:\/\//i.test(filename) || /^[\\/]{2}/.test(filename) || path.extname(filename).toLowerCase() !== '.xlsx')
      throw Error('Укажите локальный файл .xlsx.')
    const catalog = decode(readWorkbook(filename))
    const restaurants = catalog.rules.restaurants
    const source = {
      file: path.basename(filename),
      rows: catalog.rows.length,
      active: catalog.items.length,
      restaurants: restaurants.length,
      branches: restaurants.reduce((sum, r) => sum + r.branches.length, 0),
    }
    return { ...catalog, source }
  } catch (error) {
    const detail = error.code === 'ENOENT' ? 'Файл Excel не найден. Проверьте путь к нему.' : error.message
    throw new Error('Меню не загружено. ' + detail, { cause: error })
  }
}

const root = path.join(__dirname, '..')
const envFile = path.join(root, '.env')
const local = fs.existsSync(envFile) ? parseEnv(fs.readFileSync(envFile, 'utf8')) : {}
const configured = process.env.MK_FAMILY_XLSX || local.MK_FAMILY_XLSX
const bundled = path.join(root, 'data', 'MK_Family_menu_database.xlsx')
const filename = configured && !path.isAbsolute(configured) && !/^[a-z]+:\/\//i.test(configured)
  ? path.join(root, configured) : configured || bundled
const catalog = loadCatalog(filename)
if (require.main === module) console.log(catalog.source)
module.exports = { ...catalog, norm, venueId, loadCatalog, decode, displayDish }
