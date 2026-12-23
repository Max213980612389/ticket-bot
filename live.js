(() => {
  const $ = id => document.getElementById(id);
  document.head.insertAdjacentHTML('beforeend', `<style>
    body{background:#10131a} header{background:#171b25;border-color:#2a3040;position:sticky;top:0;z-index:20}
    main{max-width:1400px} .card,.modal{background:#171b25;border-color:#2a3040} h2,.brand h1{color:#e8ebf2}
    button.active,button.primary{background:#8b9cff;color:#10131a} button:focus-visible{outline:2px solid #8b9cff}
    #view-open{padding:0;overflow:hidden} #view-open>h2,#openTicketsList{display:none}
    .inbox{display:grid;grid-template-columns:320px 1fr;height:calc(100vh - 130px);min-height:460px}
    .list{overflow-y:auto;border-right:1px solid #2a3040}
    .item{display:block;width:100%;text-align:left;border:0;border-left:4px solid #586079;border-bottom:1px solid #2a3040;border-radius:0;background:none;padding:14px}
    .item.on{background:#242a3a} .item small{display:block;color:#9aa3b8;margin-top:4px;font-weight:400}
    .item.High{border-left-color:#f0a14a} .item.Urgent{border-left-color:#f26d78} .item.Normal{border-left-color:#8b9cff}
    .chat{display:flex;flex-direction:column;min-width:0;min-height:0}
    .bar,.send{display:flex;gap:8px;padding:12px;align-items:center;border-bottom:1px solid #2a3040;flex-wrap:wrap}
    .bar b{flex:1} .bar select{width:auto}
    .msgs{flex:1;overflow-y:auto;padding:16px} .m{margin-bottom:14px;white-space:pre-wrap;overflow-wrap:anywhere}
    .m small{color:#9aa3b8;margin-left:8px} .m a{display:block;color:#8b9cff}
    .send{border:0;border-top:1px solid #2a3040;flex-wrap:nowrap} .send textarea{resize:none}
    @media(max-width:720px){.inbox{grid-template-columns:1fr;height:auto}.list{max-height:240px}.chat{height:70vh}}
  </style>`);

  $('view-open').insertAdjacentHTML('beforeend', `<div class="inbox">
    <div class="list" id="liveList"></div>
    <div class="chat"><div class="bar" id="bar">Select a ticket to start chatting.</div><div class="msgs" id="msgs"></div>
      <div class="send"><textarea id="reply" rows="2" placeholder="Reply to the ticket (Enter to send)" disabled></textarea><button class="primary" id="sendBtn" disabled>Send</button></div>
    </div></div>`);

  let tickets = [], current = null;
  const api = async (url, body) => {
    const r = await fetch(url, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error);
    return d;
  };
  const html = m => `<div class="m" id="m${esc(m.id)}"><b>${esc(m.author)}</b><small>${new Date(m.at).toLocaleTimeString()}</small><div>${esc(m.text)}</div>${m.files.map(f => `<a href="${esc(f.url)}" target="_blank" rel="noopener">📎 ${esc(f.name)}</a>`).join('')}</div>`;
  function put(m) {
    const box = $('msgs'), old = $('m' + m.id);
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    if (old) old.outerHTML = html(m); else box.insertAdjacentHTML('beforeend', html(m));
    if (atEnd) box.scrollTop = box.scrollHeight;
  }
  function list() {
    $('openCount').textContent = tickets.length;
    $('liveList').innerHTML = tickets.length ? [...tickets].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(t =>
      `<button class="item ${esc(t.priority)} ${t.channelId === current ? 'on' : ''}" data-id="${esc(t.channelId)}">#${esc(t.ticketNumber)} ${esc(t.creatorTag)} ${t.pinned ? '(pinned)' : ''}<small>${esc(t.categoryLabel)}, ${esc(t.claimedByTag || 'unclaimed')}</small></button>`).join('')
      : '<p style="padding:14px">No open tickets.</p>';
  }
  function bar() {
    const t = tickets.find(x => x.channelId === current);
    $('reply').disabled = $('sendBtn').disabled = !t;
    if (!t) { current = null; $('msgs').innerHTML = ''; $('bar').textContent = 'Select a ticket to start chatting.'; return; }
    $('bar').innerHTML = `<b>#${esc(t.ticketNumber)} ${esc(t.creatorTag)}</b><select id="pri">${['Low', 'Normal', 'High', 'Urgent'].map(p => `<option ${p === t.priority ? 'selected' : ''}>${p}</option>`).join('')}</select><button id="pin">${t.pinned ? 'Unpin' : 'Pin'}</button><button class="danger" id="shut">Close ticket</button>`;
    const update = body => api(`/api/tickets/${t.channelId}/update`, body).catch(e => notify(e.message));
    $('pri').onchange = e => update({ priority: e.target.value });
    $('pin').onclick = () => update({ pinned: !t.pinned });
    $('shut').onclick = () => closeTicket(t.channelId, t.ticketNumber);
  }
  async function open(id) {
    current = id; list(); bar(); $('msgs').textContent = 'Loading messages…';
    try {
      const msgs = await api(`/api/tickets/${id}/messages`);
      if (current !== id) return;
      $('msgs').textContent = ''; msgs.forEach(put); $('msgs').scrollTop = $('msgs').scrollHeight;
    } catch (e) { notify(e.message); }
  }
  async function reply() {
    const text = $('reply').value.trim();
    if (!text || !current) return;
    $('reply').value = '';
    try { await api(`/api/tickets/${current}/messages`, { text }); }
    catch (e) { $('reply').value = text; notify(e.message); }
  }
  $('liveList').onclick = e => { const b = e.target.closest('[data-id]'); if (b) open(b.dataset.id); };
  $('sendBtn').onclick = reply;
  $('reply').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); reply(); } };

  const stream = new EventSource('/api/live');
  const on = (type, fn) => stream.addEventListener(type, e => fn(JSON.parse(e.data)));
  on('tickets', d => { tickets = d; list(); if (current) bar(); });
  on('message', m => { if (m.channelId === current) put(m); });
  on('edit', m => { if (m.channelId === current) put(m); });
  on('remove', m => $('m' + m.id)?.remove());
  stream.onopen = () => { if (current) open(current); };

  // Statistics and sub-panels
  $('view-transcripts').insertAdjacentHTML('afterbegin', '<div class="card"><h2>Statistics</h2><div class="grid-3" id="allStats"></div></div>');
  $('tab-transcripts').addEventListener('click', async () => {
    const s = await api('/api/stats');
    $('allStats').innerHTML = Object.entries(s).map(([k, v]) => `<div class="stat-box"><div class="num">${esc(v)}</div><div class="lbl">${esc(k)}</div></div>`).join('');
  });
  $('view-panel').insertAdjacentHTML('beforeend', `<div class="card"><h2>Post a sub-panel</h2>
    <label>Channel</label><select id="spCh"></select><label>Title</label><input id="spTitle"><label>Description</label><input id="spDesc">
    <label>Style</label><select id="spStyle"><option value="buttons">Buttons</option><option value="dropdown">Dropdown</option></select>
    <label>Categories</label><div id="spCats"></div><button class="primary" id="spGo">Post sub-panel</button></div>`);
  $('tab-panel').addEventListener('click', () => {
    if (!STATE) return;
    $('spCh').innerHTML = $('panelTargetChannel').innerHTML;
    $('spCats').innerHTML = STATE.config.categories.map(c => `<label class="toggle-row"><input type="checkbox" value="${esc(c.id)}"> ${esc(c.label)}</label>`).join('');
  });
  $('spGo').onclick = () => api('/api/subpanels', {
    channelId: $('spCh').value, title: $('spTitle').value, description: $('spDesc').value, style: $('spStyle').value,
    categoryIds: [...$('spCats').querySelectorAll(':checked')].map(x => x.value)
  }).then(() => notify('Sub-panel posted')).catch(e => notify(e.message));
})();