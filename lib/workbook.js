const fs = require('node:fs')
const { posix } = require('node:path')
const { inflateRawSync, crc32 } = require('node:zlib')
const sax = require('./vendor/sax/sax')

// Small, read-only XLSX reader for the three plain data tables of the case.
// No archive paths are written, and no links or formulas are evaluated.
const maxPart = 8 * 1024 * 1024
function archive(bytes) {
  const files = new Map()
  const end = bytes.lastIndexOf(Buffer.from('PK\x05\x06'))
  if (end < 0 || end + 22 > bytes.length || end + 22 + bytes.readUInt16LE(end + 20) !== bytes.length)
    throw Error('Некорректный архив XLSX.')
  const count = bytes.readUInt16LE(end + 10)
  let cursor = bytes.readUInt32LE(end + 16)
  if (count > 2048 || cursor + bytes.readUInt32LE(end + 12) !== end)
    throw Error('Не поддерживается структура архива Excel.')
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || bytes.readUInt32LE(cursor) !== 0x02014b50)
      throw Error('Повреждено оглавление XLSX.')
    const nameSize = bytes.readUInt16LE(cursor + 28)
    const name = bytes.toString('utf8', cursor + 46, cursor + 46 + nameSize)
    if (files.has(name)) throw Error('В XLSX повторяется имя файла.')
    files.set(name, cursor)
    cursor += 46 + nameSize + bytes.readUInt16LE(cursor + 30) + bytes.readUInt16LE(cursor + 32)
  }
  return function read(part) {
    const index = files.get(part)
    if (index == null) throw Error('В XLSX отсутствует ' + part)
    const method = bytes.readUInt16LE(index + 10)
    const size = bytes.readUInt32LE(index + 24)
    const packed = bytes.readUInt32LE(index + 20)
    const header = bytes.readUInt32LE(index + 42)
    if (header + 30 > end || bytes.readUInt32LE(header) !== 0x04034b50 ||
        size > maxPart || (bytes.readUInt16LE(index + 8) & 1) || ![0, 8].includes(method))
      throw Error('Проверьте размер и упаковку листов XLSX. Требуется книга без пароля.')
    const start = header + 30 + bytes.readUInt16LE(header + 26) + bytes.readUInt16LE(header + 28)
    if (start + packed > end) throw Error('Неполный файл Excel.')
    const raw = bytes.subarray(start, start + packed)
    const data = method === 8 ? inflateRawSync(raw, { maxOutputLength: maxPart }) : raw
    if (data.length !== size || crc32(data) !== bytes.readUInt32LE(index + 16))
      throw Error('Проверка целостности XLSX не пройдена.')
    return data.toString('utf8')
  }
}

function parseXml(xml, { open, close, text }) {
  const parser = sax.parser(true, { strictEntities: true })
  parser.ondoctype = () => { throw Error('В определениях DTD нет необходимости для таблицы меню.') }
  parser.onopentag = (node) => open(node.name.split(':').pop(), node.attributes)
  if (close) parser.onclosetag = (name) => close(name.split(':').pop())
  if (text) parser.ontext = parser.oncdata = text
  parser.write(xml).close()
}

// Excel can store strings inline or share them by index across sheets.
function stringTable(xml) {
  const strings = []
  let insideText = false
  parseXml(xml, {
    open(tag) {
      if (tag === 'si') strings.push('')
      if (tag === 't') insideText = true
    },
    text(value) {
      if (insideText) strings[strings.length - 1] += value
    },
    close(tag) {
      if (tag === 't') insideText = false
    },
  })
  return strings
}

function table(xml, strings, name) {
  const rows = []
  let headers
  let row
  let cell
  let reading = false
  parseXml(xml, {
    open(tag, attrs) {
      if (tag === 'row') row = new Map()
      if (tag === 'c' && row) {
        const column = /^([A-Z]+)\d+$/.exec(attrs.r)?.[1]
        if (!column || row.has(column)) throw Error('Ошибка адреса ячейки в ' + name)
        cell = { column, address: name + '!' + attrs.r, type: attrs.t || 'n', raw: '' }
      }
      if (!cell) return
      if (tag === 'f' || cell.type === 'e') throw Error(cell.address + ' — требуется готовое значение.')
      if (tag === 'v' || tag === 't') reading = true
    },
    text(value) {
      if (reading) cell.raw += value
    },
    close(tag) {
      if (tag === 'v' || tag === 't') reading = false
      if (tag === 'c' && cell) {
        const { raw, type, column, address } = cell
        let value = raw
        if (type === 's') {
          if (!/^\d+$/.test(raw) || strings[+raw] === undefined) throw Error('Ошибка ссылки в ' + address)
          value = strings[+raw]
        } else if (type === 'n' && raw !== '') {
          value = Number(raw)
          if (!Number.isFinite(value)) throw Error('Некорректное число в ' + address)
        }
        if (value !== '') row.set(column, value)
        cell = undefined
      }
      if (tag !== 'row' || !row) return
      if (row.size && !headers) {
        headers = row
        if (new Set(headers.values()).size !== headers.size) throw Error('Повтор заголовков в ' + name)
      } else if (row.size) {
        const record = Object.create(null)
        for (const [column, key] of headers) record[key] = row.get(column) ?? null
        rows.push(record)
      }
      row = undefined
    },
  })
  if (!rows.length) throw Error('Лист ' + name + ' пуст.')
  return rows
}

function readWorkbook(filename) {
  if (fs.statSync(filename).size > 16 * 1024 * 1024) throw Error('Размер XLSX превышает 16 МБ.')
  const read = archive(fs.readFileSync(filename))
  const parts = new Map()
  let strings = []
  parseXml(read('xl/_rels/workbook.xml.rels'), {
    open(tag, attrs) {
      if (tag !== 'Relationship' || attrs.TargetMode === 'External') return
      const target = posix.resolve('/xl', attrs.Target).slice(1)
      if (attrs.Type.endsWith('/worksheet')) parts.set(attrs.Id, target)
      if (attrs.Type.endsWith('/sharedStrings')) strings = stringTable(read(target))
    },
  })
  const sheets = new Map()
  parseXml(read('xl/workbook.xml'), {
    open(tag, attrs) {
      if (tag === 'sheet') sheets.set(attrs.name, parts.get(attrs['r:id']))
    },
  })
  const result = {}
  for (const key of ['menu', 'restaurants', 'delivery']) {
    const part = sheets.get(key)
    if (!part) throw Error('В Excel отсутствует лист ' + key)
    result[key] = table(read(part), strings, key)
  }
  return result
}

module.exports = { readWorkbook }
