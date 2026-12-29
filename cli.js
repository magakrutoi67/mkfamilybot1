const readline = require('node:readline')
const { createBot } = require('./index')
const { now, clock } = require('./lib/time')

function main() {
  const bot = createBot()
  const terminal = process.stdin.isTTY && process.stdout.isTTY
  const format = (code, value) =>
    terminal && !process.env.NO_COLOR ? '\x1b[' + code + 'm' + value + '\x1b[0m' : value
  const title = format('1;36', 'MK Family')
  const keyboard = readline.createInterface({
    input: process.stdin, output: process.stdout, terminal: !!terminal, historySize: 0,
  })
  if (terminal) {
    console.log('\n  ' + title + '   ·   Актобе ' + clock(now()) + '   ·   RU / KZ')
    console.log('  Учебный чат. Адрес для проверки — «Тестовая 12».')
    console.log('  /help — команды    /new — новый заказ    /exit — выход\n')
    console.log(title + '  Сәлем! Что хотите заказать?')
    console.log('Например, «Завтра к 14:00, нас двое, хотим азиатское до 7 000 ₸».')
  }
  function prompt() {
    if (terminal) keyboard.prompt()
  }
  keyboard.setPrompt('\n' + format('1;33', 'Вы › '))
  keyboard.on('line', (line) => {
    const input = line.trim()
    if (/^(?:\/exit|выход|шығу)$/iu.test(input)) {
      keyboard.close()
      return
    }
    if (input) {
      try {
        const answer = bot.reply('demo', input)
        console.log((terminal ? '\n' + title + '  ' : '') + answer)
      } catch {
        console.error('Не удалось обработать сообщение. Проверьте статус или повторите запрос.')
        if (!terminal) process.exitCode = 1
      }
    }
    prompt()
  })
  keyboard.once('SIGINT', () => keyboard.close())
  keyboard.once('close', () => bot.close())
  prompt()
}

if (require.main === module) main()
