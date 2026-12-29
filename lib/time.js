const { rules, venue } = require('./catalog')
const day = (t) => Math.floor(t / 1440) * 1440
const minutes = (t) => t - day(t)
const clock = (t) =>
  [Math.floor(minutes(t) / 60), minutes(t) % 60].map((n) => String(n).padStart(2, '0')).join(':')
function now(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: rules.zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  )
  const midnight = Date.UTC(+parts.year, parts.month - 1, +parts.day) / 60000
  const demo = process.env.DEMO_TIME
  if (demo && /^([01]\d|2[0-3]):[0-5]\d$/.test(demo))
    return midnight + Number(demo.slice(0, 2)) * 60 + Number(demo.slice(3))
  return (
    midnight +
    parts.hour * 60 +
    Number(parts.minute) +
    (Number(parts.second) > 0 || date.getMilliseconds() > 0 ? 1 : 0)
  )
}
function label(t, n, k = false) {
  const diff = (day(t) - day(n)) / 1440
  return (
    (diff === 0
      ? k
        ? 'бүгін'
        : 'сегодня'
      : diff === 1
        ? k
          ? 'ертең'
          : 'завтра'
        : stamp(t).split(' ')[0]) +
    ' ' +
    clock(t)
  )
}
function stamp(t) {
  return new Date(t * 60000).toISOString().slice(0, 16).replace('T', ' ')
}
function open(b, t) {
  return [day(t), day(t) - 1440].some((d) => t >= d + b.open && t < d + b.close)
}
const hours = (b) => clock(b.open) + '–' + (b.close === 1440 ? '24:00' : clock(b.close))
// Intersect the daily windows of all kitchens. Prep must start after opening.
function branchesAt(ids, at, mode, preferred = {}) {
  if (mode === 'delivery' && (minutes(at) < rules.delivery[0] || minutes(at) >= rules.delivery[1]))
    return null
  const chosen = {}
  for (const r of ids) {
    const branch = venue(r).branches.find(
      (b) => (!preferred[r] || b.code === preferred[r]) && open(b, at) && open(b, at - rules.lead),
    )
    if (!branch) return null
    chosen[r] = branch
  }
  return chosen
}
function plan(ids, n, { mode, at, branches = {} } = {}) {
  ids = [...new Set(ids)]
  const first = n + rules.lead
  if (at != null && at >= first && at < day(n) + 3 * 1440) {
    const locations = branchesAt(ids, at, mode, branches)
    if (locations) return { ok: true, at, locations }
  }
  let start = at != null && at > first && at < day(n) + 3 * 1440 ? at : first
  // Every feasible window starts either now + lead, at a kitchen opening + lead or at dispatch opening.
  const candidates = [start]
  for (let d = day(start); d <= day(start) + 2 * 1440; d += 1440) {
    if (mode === 'delivery') candidates.push(d + rules.delivery[0])
    for (const r of ids) for (const b of venue(r).branches) candidates.push(d + b.open + rules.lead)
  }
  for (const time of candidates.filter((t) => t >= start).sort((a, b) => a - b)) {
    const locations = branchesAt(ids, time, mode, branches)
    if (locations) return { ok: at == null, at: time, locations }
  }
  return { ok: false, at: null, locations: {} }
}
function requestTime(text, n) {
  const tomorrow = /завтра(?![ка-яё])|ертен/iu.test(text)
  const rel = text.match(
    /(?:через|спустя)\s*(\d{1,4})\s*(мин|час|ч\b)|(\d{1,4})\s*(минут|сагат)[а-я]*\s*(?:кейин|сон)/u,
  )
  if (rel)
    return n + Math.min(4320, Number(rel[1] || rel[3]) * (/час|^ч|сагат/.test(rel[2] || rel[4]) ? 60 : 1))
  if (/через час|бир сагаттан/.test(text)) return n + 60
  if (/полчаса|полчасика/.test(text)) return n + 30
  const match =
    text.match(/(?:^|[^\d])(\d{1,2})[:.](\d{2})(?!\d)/) ||
    text.match(/(?:^|\s)(?:к|в|сагат)\s*(\d{1,2})(?!\d)(?:\s*(?:час|утра|вечера|дня)|[,.!?]|$)/)
  if (match) {
    let h = Number(match[1]),
      m = Number(match[2] || 0)
    if (h > 23 || m > 59) return 'invalid'
    if (h < 12 && /вечера|дня|кешки/.test(text)) h += 12
    return day(n) + (tomorrow ? 1440 : 0) + h * 60 + m
  }
  if (
    /ближайш|как можно (скорее|быстрее)|поскорее|прямо сейчас|сейчас же|тезирек|ен жакын|мумкиндигинше|^сейчас$|^тез$|побыстрее/.test(
      text,
    )
  )
    return 'soon'
  return null
}
module.exports = { now, day, clock, minutes, hours, label, stamp, open, plan, branchesAt, requestTime }
