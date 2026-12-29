const { norm } = require('./catalog')

// A small nearest-neighbour classifier for indirect requests. Each class is
// a search filter. It cannot select an item, change a price or place an order.
const examples = {
  light: [
    'слегка перекусить', 'немного перекусить', 'без тяжести в животе',
    'чуть-чуть поесть', 'скромно перекусить', 'не хочется переедать',
    'аздап тамақтанып алайын', 'кішкене тамақ жейін', 'аздап тіскебасар',
    'аздап жегім келеді', 'ауыр болмасын',
  ],
  hearty: [
    'волчий аппетит', 'огромный аппетит', 'слона бы съел', 'съел бы слона',
    'чтобы хватило до вечера', 'хочу как следует подкрепиться', 'живот сводит от голода',
    'қарным ашып тұр', 'қатты қарным ашты', 'қарным тоқ болсын', 'тойып жегім келеді',
    'ішім ашты', 'кешке дейін тоқ жүрейін',
  ],
  кофе: [
    'надо взбодриться', 'хочется взбодриться с утра', 'надо проснуться',
    'что поможет проснуться', 'слипаются глаза', 'засыпаю на ходу',
    'ұйқым ашылсын', 'ұйқымды ашатын', 'ұйқым келіп тұр', 'сергіп алғым келеді',
  ],
  напиток: [
    'очень хочется пить', 'хочу пить', 'что-то освежающее', 'хочу освежиться',
    'утолить жажду', 'от жажды', 'что попить', 'пересохло в горле', 'попить чего-нибудь',
    'шөлдеп тұрмын', 'шөлімді басқым келеді', 'шөл қандыратын', 'бірдеңе ішкім келеді',
  ],
  десерт: [
    'хочу сладенького', 'побаловать себя сладеньким', 'хотим вкусняшек',
    'праздничное угощение', 'хочется вкусняшку', 'тәттіге бірдеңе', 'дәмді тәттілер',
  ],
  завтрак: [
    'перекусить с утра', 'что поесть с утра', 'утром перед работой', 'поесть перед школой',
    'утром перед учебой', 'таңертең не жесем болады', 'таңертең тамақтану',
    'таңертең жұмысқа дейін', 'таңертең не жейміз',
  ],
}
const filler = /^(?:мне|нам|мен|мы|хочу|хотим|хочется|хочет|бы|для|тут|что|нибудь|то|очень|надо|чего|быть|как|какой|пожалуйста|можно|нужно|подскажи|на|до|нас|бюджет|тенге|тг|человек|двоих|двое|троих|трое|маган|бизге|адамга|адам|керек|катты|бирдене|еки|уш|мын|болсын|келеди)$/
function features(phrase) {
  const grams = new Set()
  for (const word of norm(phrase).split(' ')) {
    if (word.length < 3 || filler.test(word) || /\d/.test(word)) continue
    const padded = '^' + word + '$'
    for (let i = 0; i < word.length; ++i) grams.add(padded.slice(i, i + 3))
  }
  return grams
}

const samples = Object.entries(examples).flatMap(([intent, phrases]) =>
  phrases.map((phrase) => ({ intent, grams: features(phrase) })),
)

function inferPreference(text) {
  const input = features(text)
  if (input.size < 4) return null
  const scores = new Map()
  for (const { intent, grams } of samples) {
    let common = 0
    for (const gram of grams) if (input.has(gram)) common++
    const similarity = common / Math.sqrt(input.size * grams.size)
    scores.set(intent, Math.max(scores.get(intent) || 0, similarity))
  }
  const [best, second] = [...scores].sort((a, b) => b[1] - a[1])
  if (best[1] < 0.67 || best[1] - second[1] < 0.1) return null
  return best[0]
}

module.exports = { inferPreference }
