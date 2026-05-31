(function () {
  var script = document.currentScript
  var botId = script && script.getAttribute('data-bot-id')
  if (!botId) { console.error('[Nexara] widget missing data-bot-id'); return }
  var ORIGIN = new URL(script.src).origin
  var messages = [] // {role, content}
  var lastUserMsg = ''

  // ---- styles ----
  var css = ''
    + '#nx-bubble{position:fixed;bottom:20px;right:20px;width:56px;height:56px;border-radius:50%;background:linear-gradient(135deg,#7C3AED,#4F46E5);box-shadow:0 6px 24px rgba(124,58,237,.5);cursor:pointer;display:flex;align-items:center;justify-content:center;z-index:2147483000}'
    + '#nx-panel{position:fixed;bottom:88px;right:20px;width:360px;max-width:calc(100vw - 40px);height:520px;max-height:calc(100vh - 120px);background:#0b0b18;border:1px solid rgba(255,255,255,.1);border-radius:16px;box-shadow:0 12px 48px rgba(0,0,0,.5);display:none;flex-direction:column;overflow:hidden;z-index:2147483000;font-family:Inter,system-ui,sans-serif}'
    + '#nx-panel.nx-open{display:flex}'
    + '#nx-head{padding:16px;background:linear-gradient(135deg,#7C3AED,#4F46E5);color:#fff;font-weight:700;font-size:15px}'
    + '#nx-msgs{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:10px;background:#0b0b18}'
    + '.nx-msg{max-width:80%;padding:10px 13px;border-radius:12px;font-size:14px;line-height:1.45;white-space:pre-wrap;word-wrap:break-word}'
    + '.nx-bot{align-self:flex-start;background:rgba(255,255,255,.07);color:#E2E8F0}'
    + '.nx-user{align-self:flex-end;background:linear-gradient(135deg,#7C3AED,#4F46E5);color:#fff}'
    + '#nx-foot{border-top:1px solid rgba(255,255,255,.08);padding:10px;background:#0b0b18}'
    + '#nx-row{display:flex;gap:8px}'
    + '#nx-input{flex:1;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:10px 12px;color:#E2E8F0;font-size:14px;outline:none;font-family:inherit}'
    + '#nx-send{background:linear-gradient(135deg,#7C3AED,#4F46E5);border:none;border-radius:10px;color:#fff;font-weight:700;padding:0 16px;cursor:pointer;font-size:14px}'
    + '#nx-email-link{display:block;text-align:center;color:#A78BFA;font-size:12px;margin-top:8px;cursor:pointer;text-decoration:underline}'
    + '#nx-email-box{display:none;margin-top:8px;gap:8px}'
    + '#nx-email-box.nx-show{display:flex}'
    + '#nx-email{flex:1;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:9px 12px;color:#E2E8F0;font-size:13px;outline:none;font-family:inherit}'
    + '#nx-powered{display:block;text-align:center;margin-top:10px;font-size:11px;color:#64748B;text-decoration:none}'
    + '#nx-powered:hover{color:#A78BFA}'
  var style = document.createElement('style')
  style.textContent = css
  document.head.appendChild(style)

  // ---- DOM ----
  var bubble = document.createElement('div')
  bubble.id = 'nx-bubble'
  bubble.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>'

  var panel = document.createElement('div')
  panel.id = 'nx-panel'
  panel.innerHTML = ''
    + '<div id="nx-head">Chat with us</div>'
    + '<div id="nx-msgs"></div>'
    + '<div id="nx-foot">'
    + '  <div id="nx-row"><input id="nx-input" placeholder="Type your question..." /><button id="nx-send">Send</button></div>'
    + '  <span id="nx-email-link">✉ Leave your email for a human</span>'
    + '  <div id="nx-email-box"><input id="nx-email" type="email" placeholder="you@email.com" /><button id="nx-email-send" style="padding:0 14px;background:linear-gradient(135deg,#7C3AED,#4F46E5);border:none;border-radius:10px;color:#fff;font-weight:700;cursor:pointer">OK</button></div>'
    + '  <a id="nx-powered" href="' + ORIGIN + '/demo" target="_blank" rel="noopener">⚡ Powered by Nexara</a>'
    + '</div>'

  document.body.appendChild(bubble)
  document.body.appendChild(panel)

  var msgsEl = panel.querySelector('#nx-msgs')
  var inputEl = panel.querySelector('#nx-input')
  var sendEl = panel.querySelector('#nx-send')
  var emailLink = panel.querySelector('#nx-email-link')
  var emailBox = panel.querySelector('#nx-email-box')
  var emailEl = panel.querySelector('#nx-email')
  var headEl = panel.querySelector('#nx-head')
  var emailSendEl = emailBox.querySelector('button')

  // ---- apply owner's custom styling (accent color + header text) ----
  fetch(ORIGIN + '/api/bot-style?botId=' + encodeURIComponent(botId))
    .then(function (r) { return r.json() })
    .then(function (s) {
      if (!s) return
      if (s.headerText) headEl.textContent = s.headerText
      if (s.showBranding === false) {
        var pb = panel.querySelector('#nx-powered')
        if (pb) pb.style.display = 'none'
      }
      var accent = s.accentColor
      if (accent) {
        bubble.style.background = accent
        headEl.style.background = accent
        sendEl.style.background = accent
        emailSendEl.style.background = accent
        var st = document.createElement('style')
        st.textContent = '.nx-user{background:' + accent + ' !important}'
        document.head.appendChild(st)
      }
    })
    .catch(function () { /* keep default styling */ })

  function addMsg(role, text) {
    var d = document.createElement('div')
    d.className = 'nx-msg ' + (role === 'user' ? 'nx-user' : 'nx-bot')
    d.textContent = text
    msgsEl.appendChild(d)
    msgsEl.scrollTop = msgsEl.scrollHeight
  }

  var greeted = false
  bubble.addEventListener('click', function () {
    panel.classList.toggle('nx-open')
    if (!greeted) { greeted = true; addMsg('bot', 'Hi! How can I help you today?') }
  })

  function send() {
    var text = inputEl.value.trim()
    if (!text) return
    inputEl.value = ''
    lastUserMsg = text
    addMsg('user', text)
    messages.push({ role: 'user', content: text })
    var typing = document.createElement('div')
    typing.className = 'nx-msg nx-bot'; typing.textContent = '…'
    msgsEl.appendChild(typing); msgsEl.scrollTop = msgsEl.scrollHeight

    fetch(ORIGIN + '/api/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botId: botId, messages: messages }),
    }).then(function (r) { return r.json() }).then(function (data) {
      typing.remove()
      var reply = data.reply || (data.error ? 'Sorry, something went wrong.' : 'Sorry, I had trouble answering.')
      addMsg('bot', reply)
      messages.push({ role: 'assistant', content: reply })
    }).catch(function () {
      typing.remove(); addMsg('bot', 'Something went wrong, please try again.')
    })
  }

  sendEl.addEventListener('click', send)
  inputEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') send() })

  emailLink.addEventListener('click', function () { emailBox.classList.toggle('nx-show') })
  emailBox.querySelector('button').addEventListener('click', function () {
    var email = emailEl.value.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { emailEl.style.borderColor = '#F87171'; return }
    fetch(ORIGIN + '/api/lead', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botId: botId, email: email, message: lastUserMsg }),
    }).then(function () {
      emailBox.classList.remove('nx-show')
      addMsg('bot', "Thanks! We'll be in touch at " + email + '.')
    }).catch(function () { addMsg('bot', 'Could not save your email, please try again.') })
  })
})();
