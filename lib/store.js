const { DatabaseSync } = require('node:sqlite')
const { randomBytes } = require('node:crypto')
const { initial, turn } = require('./bot')
const { dish } = require('./catalog')
class Store {
  constructor(path = ':memory:') {
    // Guest and operator can start together. Acquire the write lock before
    // inspecting or creating the schema, including on an empty database.
    this.db = new DatabaseSync(path, { timeout: 5000 })
    this.db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS orders(
        id TEXT PRIMARY KEY, owner TEXT NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL, since INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS metrics(
        label TEXT, miss TEXT, count INTEGER, PRIMARY KEY(label,miss)
      );
      CREATE TABLE IF NOT EXISTS seen(sid TEXT PRIMARY KEY,since INTEGER NOT NULL);
      COMMIT;
    `)
    this.sessions = new Map()
    this.cleanup()
    this.timer = setInterval(() => this.cleanup(), 600000).unref()
  }
  cleanup() {
    const time = Date.now()
    for (const [id, session] of this.sessions)
      if (time - session.touched > 3600000) this.sessions.delete(id)
    this.db.prepare('DELETE FROM seen WHERE since<?').run(time - 86400000 * 3)
    this.db.prepare('DELETE FROM orders WHERE since<?').run(time - 86400000 * 7)
  }
  close() {
    clearInterval(this.timer)
    this.db.close()
  }
  session(id) {
    if (!this.sessions.has(id)) {
      if (this.sessions.size >= 2000) this.sessions.delete(this.sessions.keys().next().value)
      const s = initial('ru', id.startsWith('whatsapp:') ? 'whatsapp' : 'chat')
      const prior = this.db.prepare('SELECT id FROM orders WHERE owner=? ORDER BY rowid DESC LIMIT 1').get(id)
      if (prior) {
        s.lastOrder = prior.id
        s.stage = 'done'
      }
      this.sessions.set(id, { s, touched: Date.now() })
    }
    const entry = this.sessions.get(id)
    entry.touched = Date.now()
    return entry
  }
  list(owner) {
    const where = owner ? ' WHERE owner=?' : ''
    return this.db
      .prepare('SELECT id,status,data FROM orders' + where + ' ORDER BY rowid DESC LIMIT 100')
      .all(...(owner ? [owner] : []))
      .map((row) => ({ ...JSON.parse(row.data), id: row.id, status: row.status }))
  }
  metrics() {
    return this.db.prepare('SELECT label,miss,count FROM metrics ORDER BY count DESC LIMIT 40').all()
  }
  update(id, next, owner) {
    if (typeof id !== 'string' || !['accepted', 'ready', 'cancelled'].includes(next)) return false
    const where = owner ? ' AND owner=?' : ''
    const current =
      next === 'accepted'
        ? ['new', 'new', 'new']
        : next === 'ready'
          ? ['accepted', 'accepted', 'accepted']
          : ['new', 'accepted', 'ready']
    return (
      this.db
        .prepare('UPDATE orders SET status=? WHERE id=? AND status IN (?,?,?)' + where)
        .run(next, id, ...current, ...(owner ? [owner] : [])).changes === 1
    )
  }
  forGuest(owner) {
    return {
      create: (order) => {
        const id = 'MK-' + randomBytes(4).toString('hex').toUpperCase()
        this.db
          .prepare('INSERT INTO orders VALUES(?,?,?,?,?)')
          .run(id, owner, 'new', JSON.stringify(order), Date.now())
        return { id, status: 'new' }
      },
      cancel: (id) => this.update(id, 'cancelled', owner),
      get: (id) =>
        this.db.prepare('SELECT id,status FROM orders WHERE id=? AND owner=?').get(id || '', owner),
    }
  }
  act(id, input, n, sid = null) {
    const entry = this.session(id)
    const draft = structuredClone(entry.s)
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if (sid && !this.db.prepare('INSERT OR IGNORE INTO seen VALUES(?,?)').run(sid, Date.now()).changes) {
        this.db.exec('ROLLBACK')
        return null
      }
      const msg = turn(draft, input, n, this.forGuest(id))
      if (msg.metric)
        this.db
          .prepare('INSERT INTO metrics VALUES(?,?,1) ON CONFLICT(label,miss) DO UPDATE SET count=count+1')
          .run(msg.metric.label, msg.metric.miss)
      this.db.exec('COMMIT')
      entry.s = draft
      return msg
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
}
module.exports = { Store }
