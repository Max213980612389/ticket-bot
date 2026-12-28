const { Events, ChannelType, EmbedBuilder } = require('discord.js');

module.exports = ({ app, client, getConfig, saveConfig }) => {
  const fresh = () => ({ channelId: '', current: 0, lastUserId: '', best: 0, failed: [], rulesMessageId: '' });
  const load = () => ({ ...fresh(), ...getConfig().counting });
  const store = counting => saveConfig({ ...getConfig(), counting });

  client.on(Events.MessageCreate, async message => {
    const c = load();
    if (message.author.bot || message.guild?.id !== process.env.GUILD_ID || message.channelId !== c.channelId) return;
    const text = message.content.trim();
    if (!/^\d+$/.test(text)) return; // normal chat is ignored

    try {
      const expected = c.current + 1;
      if (Number(text) === expected) {
        if (message.author.id === c.lastUserId) {
          await message.react('\u26A0\uFE0F');
          return await message.reply('Let someone else count the next one.');
        }
        store({ ...c, current: expected, lastUserId: message.author.id, best: Math.max(c.best, expected) });
        return await message.react('\u2705');
      }

      const failed = [...c.failed.filter(f => f.id !== message.author.id), { id: message.author.id, tag: message.author.tag }];
      store({ ...c, current: 0, lastUserId: '', failed });
      await message.react('\u274C');
      await message.channel.send(`<@${message.author.id}> broke the count. The next number was **${expected}**. Start again at **1**.`);
      await message.channel.permissionOverwrites.edit(message.author.id, { SendMessages: false });
    } catch (e) {
      console.error('Counting:', e.message);
    }
  });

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
    res.json({ ok: true });
  });

  app.post('/api/counting/rules', async (req, res) => {
    try {
      const text = String(req.body.text || '').trim().slice(0, 4000);
      const channel = client.channels.cache.get(load().channelId);
      if (!channel) throw new Error('Save a counting channel first');
      if (!text) throw new Error('Write the rules first');

      const sent = await channel.send({ embeds: [new EmbedBuilder().setTitle('Counting rules').setDescription(text).setColor(0x8a5a3b)] });
      const oldId = load().rulesMessageId;
      store({ ...load(), rulesMessageId: sent.id });
      if (oldId) await channel.messages.unpin(oldId).catch(() => {});
      const pinned = await sent.pin().then(() => true).catch(() => false);
      res.json({ pinned });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post('/api/counting/unlock', async (req, res) => {
    try {
      const channel = client.channels.cache.get(load().channelId);
      if (!channel) throw new Error('Pick a counting channel first');
      await channel.permissionOverwrites.edit(String(req.body.userId), { SendMessages: null });
      store({ ...load(), failed: load().failed.filter(f => f.id !== req.body.userId) });
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
};
