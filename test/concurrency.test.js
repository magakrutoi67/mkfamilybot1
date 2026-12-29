const test = require('node:test')
const assert = require('node:assert/strict')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

test('Чат и оператор одновременно открывают новую базу заказов', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'mk-startup-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const code = `
    const { createBot } = require('./index')
    const bot = createBot({ dbPath: process.argv[1] })
    console.log(bot.orders().length)
    bot.close()
  `
  const run = promisify(execFile)
  const start = () => run(process.execPath, ['-e', code, join(root, 'orders.sqlite')],
    { cwd: join(__dirname, '..'), windowsHide: true })
  const processes = await Promise.allSettled([start(), start(), start()])
  for (const p of processes) {
    if (p.status === 'rejected') throw p.reason
    assert.equal(p.value.stdout.trim(), '0')
  }
})
