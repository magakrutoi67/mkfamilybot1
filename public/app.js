const form = document.querySelector('#form')
const input = document.querySelector('#input')
const send = document.querySelector('#send')
const messages = document.querySelector('#messages')
const suggestions = document.querySelector('#suggestions')
const sessionId = crypto.randomUUID().replaceAll('-', '')

function addMessage(text, role) {
  const row = document.createElement('article')
  row.className = 'message ' + (role === 'user' ? 'user-message' : 'bot-message')
  const bubble = document.createElement('div')
  bubble.className = 'bubble'
  bubble.textContent = text
  const time = document.createElement('time')
  time.textContent = 'сейчас'
  row.append(bubble, time)
  messages.append(row)
  messages.scrollTop = messages.scrollHeight
}

function showTyping() {
  const row = document.createElement('article')
  row.className = 'message bot-message typing'
  row.id = 'typing'
  const bubble = document.createElement('div')
  bubble.className = 'bubble'
  for (let i = 0; i < 3; i++) bubble.append(document.createElement('i'))
  row.append(bubble)
  messages.append(row)
  messages.scrollTop = messages.scrollHeight
}

async function sendMessage(text) {
  const clean = text.trim()
  if (!clean || send.disabled) return
  addMessage(clean, 'user')
  input.value = ''
  input.style.height = 'auto'
  send.disabled = true
  suggestions.hidden = true
  showTyping()
  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, text: clean }),
    })
    const result = await response.json()
    document.querySelector('#typing')?.remove()
    if (!response.ok) throw new Error(result.reply || 'Сервис временно недоступен. Попробуйте ещё раз.')
    addMessage(result.reply, 'bot')
  } catch (error) {
    document.querySelector('#typing')?.remove()
    addMessage(error.message || 'Не удалось отправить сообщение. Проверьте подключение и попробуйте снова.', 'bot')
  } finally {
    send.disabled = false
    input.focus()
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault()
  sendMessage(input.value)
})

input.addEventListener('input', () => {
  input.style.height = 'auto'
  input.style.height = Math.min(input.scrollHeight, 95) + 'px'
})

suggestions.addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (button) sendMessage(button.textContent)
})

document.querySelector('#reset').addEventListener('click', () => window.location.reload())
