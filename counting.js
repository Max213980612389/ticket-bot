const { Events, ChannelType, EmbedBuilder } = require('discord.js');

module.exports = ({ app, client, getConfig, saveConfig }) => {
  let sending = false;
  let stop = false;
  const numberOnly = value => String(value).trim().replace(/(\s|<a?:\w+:\d+>|\p{Extended_Pictographic}|\uFE0F|\u200D)+$/u, '');
  const fresh = () => ({ channelId: '', current: 0, lastUserId: '', lastMessageId: '', best: 0, failed: [], rulesMessageId: '' });
  const load = () => ({ ...fresh(), ...getConfig().counting });
  const store = counting => saveConfig({ ...getConfig(), counting });
  const limit = (job, step) => Promise.race([job, new Promise((_, fail) => setTimeout(() => fail(new Error(step + ' took too long')), 15000))]);
  const slowmode = (id, seconds) => client.channels.cache.get(id)?.setRateLimitPerUser(seconds).catch(e => console.error('Slowmode:', e.message));
  client.once(Events.ClientReady, () => slowmode(load().channelId, 60));
  const block = (channel, userId, value) => channel.permissionOverwrites.edit(userId, {
    SendMessages: value, SendMessagesInThreads: value, CreatePublicThreads: value, CreatePrivateThreads: value
  });

  client.on(Events.MessageCreate, async message => {
    const c = load();
    if (message.author.bot || message.guild?.id !== process.env.GUILD_ID || message.channelId !== c.channelId) return;
    const text = numberOnly(message.content);
    if (!/^\d+$/.test(text)) return;
    if (sending) return;

    try {
      const expected = c.current + 1;
      if (Number(text) === expected) {
        store({ ...c, current: expected, lastUserId: message.author.id, lastMessageId: message.id, best: Math.max(c.best, expected) });
        return await message.react('\u2705');
      }

      const failed = [...c.failed.filter(f => f.id !== message.author.id), { id: message.author.id, tag: message.author.tag }];
      store({ ...c, current: 0, lastUserId: '', lastMessageId: '', failed });
      // block first, so a missing permission elsewhere cannot skip it
      await block(message.channel, message.author.id, false).catch(e => console.error('Block:', e.message));
      await message.react('\u274C').catch(() => {});
      await message.channel.send(`<@${message.author.id}> broke the count. The next number was **${expected}**. Start again at **1**.`);
    } catch (e) {
      console.error('Counting:', e.message);
    }
  });

  // catches deleted or edited numbers, even old ones the bot has not cached
  client.on('raw', async ({ t, d }) => {
    if (!['MESSAGE_DELETE', 'MESSAGE_DELETE_BULK', 'MESSAGE_UPDATE'].includes(t)) return;
    const c = load();
    if (!c.lastMessageId || d.channel_id !== c.channelId) return;

    const deleted = t === 'MESSAGE_DELETE' ? d.id === c.lastMessageId : t === 'MESSAGE_DELETE_BULK' && d.ids.includes(c.lastMessageId);
    const edited = t === 'MESSAGE_UPDATE' && d.id === c.lastMessageId && typeof d.content === 'string' && Number(numberOnly(d.content)) !== c.current;
    if (!deleted && !edited) return;

    store({ ...c, lastMessageId: '' });
    const channel = client.channels.cache.get(c.channelId);
    await channel?.send(`<@${c.lastUserId}> ${deleted ? 'deleted' : 'edited'} their number. It was **${c.current}**, so the next number is **${c.current + 1}**.`).catch(() => {});
  });

  // leaving and rejoining does not remove the block
  client.on(Events.GuildMemberAdd, async member => {
    const c = load();
    const channel = client.channels.cache.get(c.channelId);
    if (channel && member.guild.id === process.env.GUILD_ID && c.failed.some(f => f.id === member.id)) {
      await block(channel, member.id, false).catch(e => console.error('Block:', e.message));
    }
  });

  // no links in the counting channel
  const linkPattern = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|gg|io|co|xyz|me|tv|ly|app|dev|link)\b)/i;
  const checkLink = async (channelId, messageId, userId, content) => {
    if (channelId !== load().channelId || !linkPattern.test(content || '')) return;
    const channel = client.channels.cache.get(channelId);
    if (!channel || channel.guild.id !== process.env.GUILD_ID) return;
    await channel.messages.delete(messageId).catch(e => console.error('Link delete:', e.message));
    const member = await channel.guild.members.fetch(userId).catch(() => null);
    const muted = await member?.timeout(60 * 60 * 1000, 'Link in counting channel').then(() => true).catch(e => console.error('Timeout:', e.message));
    await channel.send(`<@${userId}> no links in here.${muted ? ' You are muted for 1 hour.' : ''}`).catch(() => {});
  };
  client.on(Events.MessageCreate, m => { if (!m.author.bot) checkLink(m.channelId, m.id, m.author.id, m.content); });
  client.on('raw', ({ t, d }) => { if (t === 'MESSAGE_UPDATE' && d.author && !d.author.bot) checkLink(d.channel_id, d.id, d.author.id, d.content); });

  app.get('/api/counting', (req, res) => {
    const guild = client.guilds.cache.get(process.env.GUILD_ID);
    if (!guild) return res.status(503).json({ error: 'Bot not ready' });
    const channels = guild.channels.cache.filter(ch => ch.type === ChannelType.GuildText).map(ch => ({ id: ch.id, name: ch.name }));
    res.json({ ...load(), channels });
  });

  app.post('/api/counting', (req, res) => {
    const channelId = String(req.body.channelId || '');
    const c = load();
    if (channelId !== c.channelId) store({ ...fresh(), channelId, failed: c.failed });
    if (c.channelId && c.channelId !== channelId) slowmode(c.channelId, 0);
    slowmode(channelId, 60);
    res.json({ ok: true });
  });

  app.post('/api/counting/rules', async (req, res) => {
    try {
      const text = String(req.body.text || '').trim().slice(0, 1900);
      const channel = client.channels.cache.get(load().channelId);
      if (!channel) throw new Error('Pick a channel and click Save channel first');
      if (!text) throw new Error('Write the rules first');

      const embed = new EmbedBuilder().setTitle('Counting rules').setDescription(text).setColor(0x8a5a3b);
      // plain text if the bot is not allowed to send embeds
      console.log('Rules: sending');
      const sent = await limit(channel.send({ embeds: [embed] }).catch(() => channel.send(`**Counting rules**\n${text}`)), 'Sending');
      console.log('Rules: sent, now pinning');
      const oldId = load().rulesMessageId;
      store({ ...load(), rulesMessageId: sent.id });
      if (oldId) await limit(channel.messages.unpin(oldId), 'Unpinning').catch(() => {});
      const pinned = await limit(sent.pin(), 'Pinning').then(() => true).catch(e => { console.error('Pin:', e.message); return false; });
      res.json({ pinned });
    } catch (e) {
      console.error('Rules:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.post('/api/counting/set', async (req, res) => {
    const n = Number(req.body.number);
    const channel = client.channels.cache.get(load().channelId);
    if (!channel) return res.status(400).json({ error: 'Save a counting channel first' });
    if (!Number.isSafeInteger(n) || n < 0) return res.status(400).json({ error: 'Enter a whole number' });
    store({ ...load(), current: n, lastUserId: '', lastMessageId: '', best: Math.max(load().best, n) });
    res.json({ ok: true });
    await channel.send(`The count was set to **${n}**. The next number is **${n + 1}**.`).catch(e => console.error('Counting:', e.message));
  });

  app.post('/api/counting/auto', (req, res) => {
    const amount = Number(req.body.amount);
    const channel = client.channels.cache.get(load().channelId);
    if (!channel) return res.status(400).json({ error: 'Save a counting channel first' });
    if (!Number.isInteger(amount) || amount < 1 || amount > 100) return res.status(400).json({ error: 'Enter 1 to 100' });
    if (sending) return res.status(400).json({ error: 'Already counting' });
    sending = true;
    stop = false;
    res.json({ ok: true });
    (async () => {
      await channel.setRateLimitPerUser(0).catch(() => {});
      for (let i = 0; i < amount && !stop && load().channelId === channel.id; i++) {
        const n = load().current + 1;
        const sent = await channel.send(String(n));
        store({ ...load(), current: n, lastUserId: client.user.id, lastMessageId: sent.id, best: Math.max(load().best, n) });
      }
    })().catch(e => console.error('Counting:', e.message)).finally(() => { sending = false; channel.setRateLimitPerUser(60).catch(() => {}); });
  });
  app.post('/api/counting/stop', (req, res) => { stop = true; res.json({ ok: true }); });

  app.post('/api/counting/unlock', async (req, res) => {
    try {
      const channel = client.channels.cache.get(load().channelId);
      if (!channel) throw new Error('Pick a counting channel first');
      await block(channel, String(req.body.userId), null);
      store({ ...load(), failed: load().failed.filter(f => f.id !== req.body.userId) });
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post('/api/counting/burst', async (req, res) => {
    const amount = Number(req.body.amount);
    const c = load();
    const channel = client.channels.cache.get(c.channelId);
    if (!channel) return res.status(400).json({ error: 'Save a counting channel first' });
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1000) {
      return res.status(400).json({ error: 'Enter a whole number between 1 and 1000' });
    }
    res.json({ ok: true, amount });
    let current = c.current;
    let best = c.best;
    for (let i = 0; i < amount; i++) {
      current += 1;
      try {
        const sent = await channel.send(String(current));
        best = Math.max(best, current);
        store({ ...load(), current, lastUserId: client.user.id, lastMessageId: sent.id, best });
      } catch (e) {
        console.error('Counting burst:', e.message);
        break;
      }
    }
  });
};