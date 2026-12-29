const fs = require('node:fs')
const path = require('node:path')
const { source, items, rules } = require('../lib/catalog')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const root = path.resolve(__dirname, '..')
assert.equal(source.rows, 763)
assert.equal(source.restaurants, 8)
assert.equal(source.branches, 9)
assert.deepEqual(fs.readdirSync(path.join(root, 'data')).filter((file) => !file.startsWith('~$')), [
  'MK_Family_menu_database.xlsx',
])
assert.equal(new Set(items.map((d) => d.r)).size, 8)
assert.ok(items.every((d) => Number.isSafeInteger(d.price) && d.price > 0))
assert.ok(
  rules.restaurants.every((r) => r.branches.length > 0 && r.branches.every((b) => b.open < b.close)),
)
const git = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
  cwd: root,
  encoding: 'utf8',
})
const files =
  git.status === 0 && !git.stderr
    ? git.stdout.split('\0').filter((f) => f && fs.existsSync(path.join(root, f)))
    : fs
        .readdirSync(root, { recursive: true })
        .filter(
          (f) =>
            !/^(\.git[\\/]|storage[\\/]|runtime[\\/]|node_modules[\\/]|test-results[\\/]|\.env$)/.test(f) &&
            fs.statSync(path.join(root, f)).isFile(),
        )
for (const f of files) {
  assert.ok(
    !/(?:^|[\\/])(?:\.env(?!\.example)|storage[\\/]|.*\.sqlite|.*\.pem|.*\.key)/.test(f),
    'Приватный файл в поставке: ' + f,
  )
  if (!/\.(js|cjs|md|json|html|example|yaml|yml)$/.test(f)) continue
  const text = fs.readFileSync(path.join(root, f), 'utf8')
  const secret =
    /(?:sk-[A-Za-z0-9_-]{25,}|gh[pousr]_[A-Za-z0-9]{25,}|AKIA[A-Z0-9]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|^\s*(?:TWILIO_AUTH_TOKEN|OPERATOR_TOKEN|META_ACCESS_TOKEN|META_APP_SECRET|META_VERIFY_TOKEN|META_SESSION_SECRET)[ \t]*=[ \t]*\S{1,})/m
  assert.ok(!secret.test(text), 'Проверьте секреты в файле ' + f)
  if (/\.(js|cjs)$/.test(f)) {
    assert.ok(
      !/\beval\s*\(|\bnew Function\s*\(|document\.write\s*\(/.test(text),
      'Проверьте вычисление кода в ' + f,
    )
  }
}
console.log('Проверены файлы:', files.length)
console.log('Каталог:', source)
console.log('Успешно. Это локальная проверка характерных признаков, её охват ограничен.')
