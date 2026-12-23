const { Events, ChannelType } = require('discord.js');

module.exports = ({ app, client, getConfig, saveConfig, getTicketsDb, saveTicketsDb, getLogsDb, buildPanelPayload, refreshTicketControlEmbed, addTicketLog }) => {
  require('./i18n')(client, getConfig);
  const streams = new Set();
  const send = (res, type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  const broadcast = (type, data) => streams.forEach(res => send(res, type, data));
  const openTickets = () => Object.values(getTicketsDb().open);
  const format = m => ({
    id: m.id,
    channelId: m.channelId,
    author: m.author?.tag || 'Unknown',
    bot: !!m.author?.bot,
    text: [m.cleanContent, ...m.embeds.map(e => [e.title, e.description, ...(e.fields || []).map(f => `${f.name}: ${f.value}`)].filter(Boolean).join('\n'))].filter(Boolean).join('\n'),
    files: [...m.attachments.values()].map(a => ({ name: a.name, url: a.url })),
    at: m.createdTimestamp
  });

  app.get('/api/live', (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    streams.add(res);
    send(res, 'tickets', openTickets());
    req.on('close', () => streams.delete(res));
  });

  const relay = type => m => { if (getTicketsDb().open[m.channelId] && m.author) broadcast(type, format(m)); };
  client.on(Events.MessageCreate, relay('message'));
  client.on(Events.MessageUpdate, (_, m) => relay('edit')(m));
  client.on(Events.MessageDelete, m => broadcast('remove', { id: m.id }));

  let last = '';
  setInterval(() => {
    const list = openTickets();
    const next = JSON.stringify(list.map(t => ({ ...t, lastActivityAt: 0 })));
    if (next !== last) { last = next; broadcast('tickets', list); }
    else streams.forEach(res => res.write(': keepalive\n\n'));
  }, 2000);

  const route = fn => async (req, res) => {
    try { await fn(req, res); } catch (e) { res.status(500).json({ error: e.message }); }
  };
  const ticketChannel = req => {
    const ticket = getTicketsDb().open[req.params.id];
    const channel = client.channels.cache.get(req.params.id);
    if (!ticket || !channel) throw new Error('That ticket is no longer open.');
    return channel;
  };

  app.get('/api/tickets/:id/messages', route(async (req, res) => {
    const batch = await ticketChannel(req).messages.fetch({ limit: 100 });
    res.json([...batch.values()].reverse().map(format));
  }));

  app.post('/api/tickets/:id/messages', route(async (req, res) => {
    const text = String(req.body.text || '').trim().slice(0, 1900);
    if (!text) throw new Error('Type a message first.');
    await ticketChannel(req).send({ content: `**Staff (dashboard):** ${text}`, allowedMentions: { parse: [] } });
    const db = getTicketsDb();
    db.open[req.params.id].lastActivityAt = new Date().toISOString();
    saveTicketsDb(db);
    res.json({ ok: true });
  }));

  app.post('/api/tickets/:id/update', route(async (req, res) => {
    const channel = ticketChannel(req);
    const db = getTicketsDb();
    const t = db.open[req.params.id];
    if (['Low', 'Normal', 'High', 'Urgent'].includes(req.body.priority)) t.priority = req.body.priority;
    if (typeof req.body.pinned === 'boolean') t.pinned = req.body.pinned;
    saveTicketsDb(db);
    await refreshTicketControlEmbed(channel, t);
    res.json({ ok: true });
  }));

  app.post('/api/subpanels', route(async (req, res) => {
    const cfg = getConfig();
    const { channelId, title, description, style, categoryIds = [] } = req.body;
    const channel = client.channels.cache.get(channelId);
    const categories = cfg.categories.filter(c => categoryIds.includes(c.id));
    if (!channel || channel.type !== ChannelType.GuildText || !categories.length) throw new Error('Pick a channel and at least one category.');
    const panel = { ...cfg, panelTitle: title || cfg.panelTitle, panelDescription: description || cfg.panelDescription, panelStyle: style, categories };
    const msg = await channel.send(buildPanelPayload(panel));
    const fresh = getConfig();
    fresh.subPanels.push({ channelId, messageId: msg.id, panelTitle: panel.panelTitle, categories });
    saveConfig(fresh);
    addTicketLog('Sub-Panel Posted', `${panel.panelTitle} in <#${channelId}>`, 'Staff Web Dashboard');
    res.json({ ok: true });
  }));

  app.get('/api/stats', (req, res) => {
    const db = getTicketsDb();
    const open = Object.values(db.open);
    const closed = db.closed;
    const all = [...open, ...closed];
    const logs = getLogsDb();
    const now = Date.now();
    const since = (list, key, days) => list.filter(t => now - new Date(t[key]) < days * 864e5).length;
    const hours = closed.map(t => (new Date(t.closedAt) - new Date(t.createdAt)) / 36e5).sort((a, b) => a - b);
    const avg = a => a.length ? (a.reduce((s, n) => s + n, 0) / a.length).toFixed(1) : 0;
    const msgs = closed.flatMap(t => t.messages || []);
    const stats = {
      'Tickets ever': db.counter, 'Open': open.length, 'Archived': closed.length,
      'Claimed now': open.filter(t => t.claimedById).length, 'Unclaimed now': open.filter(t => !t.claimedById).length, 'Pinned': open.filter(t => t.pinned).length,
      'Opened in 24h': since(all, 'createdAt', 1), 'Opened in 7d': since(all, 'createdAt', 7), 'Opened in 30d': since(all, 'createdAt', 30),
      'Closed in 24h': since(closed, 'closedAt', 1), 'Closed in 7d': since(closed, 'closedAt', 7), 'Closed in 30d': since(closed, 'closedAt', 30),
      'Avg hours to close': avg(hours), 'Median hours to close': (hours[Math.floor(hours.length / 2)] || 0).toFixed(1), 'Longest ticket (h)': (hours.at(-1) || 0).toFixed(1),
      'Messages': msgs.length, 'Bot messages': msgs.filter(m => m.bot).length, 'Attachments': msgs.reduce((s, m) => s + (m.attachments?.length || 0), 0),
      'Avg messages per ticket': avg(closed.map(t => t.messageCount || 0)), 'Unique users': new Set(all.map(t => t.creatorId)).size,
      'Staff who claimed': new Set(all.map(t => t.claimedById).filter(Boolean)).size, 'Blacklisted': getConfig().blacklist.length
    };
    for (const p of ['Low', 'Normal', 'High', 'Urgent']) stats[`${p} priority`] = all.filter(t => (t.priority || 'Normal') === p).length;
    for (const t of all) stats[`Type: ${t.categoryLabel}`] = (stats[`Type: ${t.categoryLabel}`] || 0) + 1;
    for (const l of logs) stats[`Recent: ${l.action}`] = (stats[`Recent: ${l.action}`] || 0) + 1;
    res.json(stats);
  });
};