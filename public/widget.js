(function () {
  var script = document.currentScript
  var botId = script && script.getAttribute('data-bot-id')
  if (!botId) { console.error('[Nexara] widget missing data-bot-id'); return }
  var ORIGIN = new URL(script.src).origin
  var messages = [] // {role, content}
  var lastUserMsg = ''
  var bookingTz = ''
  var bookingWindow = 30
  var greeting = 'Hi! How can I help you today?'
  var opened = false
  var bookingOn = false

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
    + '#nx-book{display:none;width:100%;margin-top:8px;padding:9px;background:rgba(124,58,237,.15);border:1px solid rgba(167,139,250,.4);border-radius:10px;color:#A78BFA;font-weight:600;font-size:13px;cursor:pointer}'
    + '.nx-slot{display:inline-block;margin:3px;padding:7px 10px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);border-radius:8px;color:#E2E8F0;font-size:12px;cursor:pointer}'
    + '.nx-slot:hover{border-color:#A78BFA}'
    + '.nx-bookform input{width:100%;margin:4px 0;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:8px 10px;color:#E2E8F0;font-size:13px;outline:none;font-family:inherit}'
    + '.nx-bookform button{width:100%;margin-top:6px;padding:9px;background:linear-gradient(135deg,#7C3AED,#4F46E5);border:none;border-radius:10px;color:#fff;font-weight:700;cursor:pointer}'
    + '.nx-tz{font-size:11px;color:#64748B;margin:6px 0}'
    + '.nx-date{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);border-radius:8px;padding:8px 10px;color:#E2E8F0;font-size:13px;font-family:inherit;outline:none}'
    + '.nx-date::-webkit-calendar-picker-indicator{filter:invert(1) opacity(.6);cursor:pointer}'
    + '#nx-send:disabled{opacity:.5;cursor:default}'
    + '#nx-nudge{position:fixed;bottom:88px;right:20px;max-width:240px;background:#0b0b18;color:#E2E8F0;border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:12px 32px 12px 14px;box-shadow:0 8px 28px rgba(0,0,0,.45);font-family:Inter,system-ui,sans-serif;font-size:13px;line-height:1.4;z-index:2147482999;cursor:pointer;display:none}'
    + '#nx-nudge.nx-show{display:block;animation:nx-pop .3s ease}'
    + '#nx-nudge:after{content:"";position:absolute;bottom:-7px;right:26px;width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-top:7px solid #0b0b18}'
    + '#nx-nudge-x{position:absolute;top:6px;right:9px;color:#64748B;font-size:15px;line-height:1}'
    + '@keyframes nx-pop{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}'
    + '@keyframes nx-pulse{0%,100%{box-shadow:0 6px 24px rgba(124,58,237,.5)}50%{box-shadow:0 8px 34px rgba(124,58,237,.95)}}'
    + '#nx-bubble.nx-pulse{animation:nx-pulse 1.6s ease-in-out infinite}'
  var style = document.createElement('style')
  style.textContent = css
  document.head.appendChild(style)

  // ---- DOM ----
  var chatIcon = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>'
  var closeIcon = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
  var bubble = document.createElement('div')
  bubble.id = 'nx-bubble'
  bubble.innerHTML = chatIcon

  var panel = document.createElement('div')
  panel.id = 'nx-panel'
  panel.innerHTML = ''
    + '<div id="nx-head">Chat with us</div>'
    + '<div id="nx-msgs"></div>'
    + '<div id="nx-foot">'
    + '  <div id="nx-row"><input id="nx-input" placeholder="Type your question..." /><button id="nx-send">Send</button></div>'
    + '  <span id="nx-email-link">✉ Leave your email for a human</span>'
    + '  <div id="nx-email-box"><input id="nx-email" type="email" placeholder="you@email.com" /><button id="nx-email-send" style="padding:0 14px;background:linear-gradient(135deg,#7C3AED,#4F46E5);border:none;border-radius:10px;color:#fff;font-weight:700;cursor:pointer">OK</button></div>'
    + '  <button id="nx-book">📅 Book appointment</button>'
    + '  <a id="nx-powered" href="' + ORIGIN + '/demo" target="_blank" rel="noopener">⚡ Powered by Nexara</a>'
    + '</div>'

  var nudge = document.createElement('div')
  nudge.id = 'nx-nudge'
  nudge.innerHTML = '<span id="nx-nudge-x">✕</span><span id="nx-nudge-text"></span>'

  document.body.appendChild(bubble)
  document.body.appendChild(panel)
  document.body.appendChild(nudge)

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
      if (s.greeting) greeting = s.greeting
      if (s.showBranding === false) {
        var pb = panel.querySelector('#nx-powered')
        if (pb) pb.style.display = 'none'
      }
      if (s.bookingEnabled) {
        bookingOn = true
        bookingTz = s.bookingTimezone || ''
        bookingWindow = s.bookingWindowDays || 30
        var bookBtn = panel.querySelector('#nx-book')
        bookBtn.style.display = 'block'
        bookBtn.addEventListener('click', openBooking)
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
  function hideNudge() { nudge.classList.remove('nx-show'); bubble.classList.remove('nx-pulse') }

  function setOpen(isOpen) {
    panel.classList.toggle('nx-open', isOpen)
    bubble.innerHTML = isOpen ? closeIcon : chatIcon
    if (isOpen) {
      hideNudge()
      opened = true
      if (!greeted) { greeted = true; addMsg('bot', greeting) }
      setTimeout(function () { inputEl.focus() }, 50)
    }
  }
  function openPanel() { setOpen(true) }
  function closePanel() { setOpen(false) }
  function togglePanel() { setOpen(!panel.classList.contains('nx-open')) }

  // Open the chat and jump straight into the booking flow.
  function openAndBook() {
    openPanel()
    if (bookingOn) openBooking()
    else addMsg('bot', 'Happy to help you book — just tell me what you need!')
  }

  bubble.addEventListener('click', togglePanel)

  // Public API + host-page triggers: any element on the site with
  // data-nexara-book opens the chat into booking; data-nexara-open just opens it.
  window.Nexara = { open: openPanel, close: closePanel, toggle: togglePanel, book: openAndBook }
  document.addEventListener('click', function (e) {
    if (!e.target || !e.target.closest) return
    if (e.target.closest('[data-nexara-book]')) { e.preventDefault(); openAndBook(); return }
    if (e.target.closest('[data-nexara-open]')) { e.preventDefault(); openPanel() }
  })

  // Gentle attention nudge: after a few seconds, surface the greeting if the
  // visitor hasn't opened the chat yet.
  nudge.querySelector('#nx-nudge-x').addEventListener('click', function (e) { e.stopPropagation(); hideNudge() })
  nudge.addEventListener('click', function () { if (!panel.classList.contains('nx-open')) openPanel() })
  setTimeout(function () {
    if (opened) return
    nudge.querySelector('#nx-nudge-text').textContent = bookingOn ? (greeting + ' Tap to book or ask a question.') : greeting
    nudge.classList.add('nx-show')
    bubble.classList.add('nx-pulse')
  }, 6000)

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
    sendEl.disabled = true

    fetch(ORIGIN + '/api/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botId: botId, messages: messages }),
    }).then(function (r) { return r.json() }).then(function (data) {
      typing.remove()
      var reply = data.reply || (data.error ? 'Sorry, something went wrong.' : 'Sorry, I had trouble answering.')
      addMsg('bot', reply)
      messages.push({ role: 'assistant', content: reply })
      sendEl.disabled = false; inputEl.focus()
    }).catch(function () {
      typing.remove(); addMsg('bot', 'Something went wrong, please try again.')
      sendEl.disabled = false
    })
  }

  sendEl.addEventListener('click', send)
  inputEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') send() })

  emailLink.addEventListener('click', function () { emailBox.classList.toggle('nx-show'); if (emailBox.classList.contains('nx-show')) emailEl.focus() })
  emailEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') emailSendEl.click() })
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

  function pad(n) { return n < 10 ? '0' + n : '' + n }
  function ymd(date) { return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) }

  function openBooking() {
    var wrap = document.createElement('div')
    wrap.className = 'nx-msg nx-bot'
    var head = document.createElement('div')
    head.style.marginBottom = '6px'
    head.textContent = 'Pick a date and I’ll show open times:'
    wrap.appendChild(head)

    var input = document.createElement('input')
    input.type = 'date'
    input.className = 'nx-date'
    var today = new Date()
    var max = new Date(today.getTime() + bookingWindow * 86400000)
    input.min = ymd(today)
    input.max = ymd(max)
    wrap.appendChild(input)

    if (bookingTz) {
      var tz = document.createElement('div')
      tz.className = 'nx-tz'
      tz.textContent = 'Times shown in ' + bookingTz
      wrap.appendChild(tz)
    }

    var slotsBox = document.createElement('div')
    slotsBox.style.marginTop = '6px'
    wrap.appendChild(slotsBox)

    input.addEventListener('change', function () {
      if (input.value) loadSlotsForDate(input.value, slotsBox)
    })

    msgsEl.appendChild(wrap)
    msgsEl.scrollTop = msgsEl.scrollHeight
  }

  function loadSlotsForDate(date, box) {
    box.textContent = 'Loading…'
    fetch(ORIGIN + '/api/slots?botId=' + encodeURIComponent(botId) + '&date=' + encodeURIComponent(date))
      .then(function (r) { return r.json() })
      .then(function (data) {
        if (!data.slots || !data.slots.length) {
          box.innerHTML = '<div class="nx-tz">No open times on that date — try another.</div>'
          return
        }
        box.innerHTML = ''
        data.slots.forEach(function (slot) {
          var b = document.createElement('button')
          b.className = 'nx-slot'
          // label is like "Tue, Jun 2 · 9:00 AM" — show just the time here since the date is chosen
          var parts = slot.label.split('·')
          b.textContent = parts.length > 1 ? parts[1].trim() : slot.label
          b.addEventListener('click', function () { showBookForm(slot) })
          box.appendChild(b)
        })
        msgsEl.scrollTop = msgsEl.scrollHeight
      })
      .catch(function () { box.textContent = 'Could not load times, please try again.' })
  }

  function showBookForm(slot) {
    var form = document.createElement('div')
    form.className = 'nx-msg nx-bot nx-bookform'
    form.innerHTML = '<div style="margin-bottom:4px">Booking <strong>' + slot.label + '</strong></div>'
      + '<input id="nx-bk-name" placeholder="Your name" />'
      + '<input id="nx-bk-email" type="email" placeholder="you@email.com" />'
      + '<input id="nx-bk-note" placeholder="Anything we should know? (optional)" />'
      + '<button id="nx-bk-confirm">Confirm booking</button>'
    msgsEl.appendChild(form)
    msgsEl.scrollTop = msgsEl.scrollHeight
    var confirmBtn = form.querySelector('#nx-bk-confirm')
    form.querySelectorAll('input').forEach(function (inp) {
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') confirmBtn.click() })
    })
    confirmBtn.addEventListener('click', function () {
      var name = form.querySelector('#nx-bk-name').value.trim()
      var email = form.querySelector('#nx-bk-email').value.trim()
      var note = form.querySelector('#nx-bk-note').value.trim()
      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { addMsg('bot', 'Please enter your name and a valid email.'); return }
      var btn = form.querySelector('#nx-bk-confirm')
      btn.disabled = true; btn.textContent = 'Booking…'
      fetch(ORIGIN + '/api/book', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: botId, start: slot.start, name: name, email: email, note: note }),
      }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d } }) })
        .then(function (res) {
          if (res.ok && res.d.ok) addMsg('bot', '✅ Booked for ' + slot.label + '! A confirmation was sent to ' + email + '.')
          else { addMsg('bot', res.d.error || 'Could not book that time.'); btn.disabled = false; btn.textContent = 'Confirm booking' }
        })
        .catch(function () { addMsg('bot', 'Something went wrong, please try again.'); btn.disabled = false; btn.textContent = 'Confirm booking' })
    })
  }
})();
