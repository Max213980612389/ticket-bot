const crypto = require('crypto');
const CLIENT_ID = '1580024109054689292';
const SITE = (process.env.RENDER_EXTERNAL_URL || 'https://ticket-bot-k68a.onrender.com').replace(/\/+$/, '');
const REDIRECT = SITE + '/auth/discord/callback';

module.exports = ({ app, getClient, getTicketsDb, isStaffMember, render }) => {
  const sessions = new Map();
  const cookie = (req, name) => ((req.headers.cookie || '').split('; ').find(c => c.startsWith(name + '=')) || '').slice(name.length + 1);
  const setCookie = (res, name, value, age) => res.setHeader('Set-Cookie', `${name}=${value}; HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=${age}`);

  app.all('/t/:token', async (req, res) => {
    const record = getTicketsDb().closed.find(t => t.shareToken === req.params.token);
    if (!record) return res.status(404).send('Transcript not found.');

    const userId = sessions.get(cookie(req, 'd_session'));
    if (!userId) {
      if (!process.env.DISCORD_CLIENT_SECRET) return res.status(500).send('Discord sign-in is not set up.');
      const state = crypto.randomBytes(16).toString('hex');
      setCookie(res, 'd_state', state + '.' + record.shareToken, 600);
      return res.redirect('https://discord.com/oauth2/authorize?' + new URLSearchParams({
        client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: 'code', scope: 'identify', state
      }));
    }

    let allowed = [record.creatorId, record.claimedById, ...(record.addedUserIds || [])].includes(userId);
    if (!allowed) {
      const guild = getClient().guilds.cache.get(process.env.GUILD_ID);
      const member = await guild?.members.fetch(userId).catch(() => null);
      allowed = !!member && isStaffMember(member);
    }
    if (!allowed) return res.status(403).send('Your Discord account cannot view this transcript.');
    res.send(render(record));
  });

  app.get('/auth/discord/callback', async (req, res) => {
    const [state, token] = cookie(req, 'd_state').split('.');
    if (!req.query.code || !state || req.query.state !== state) return res.status(403).send('Sign-in failed. Open the transcript link again.');
    try {
      const reply = await fetch('https://discord.com/api/oauth2/token', {
        method: 'POST',
        body: new URLSearchParams({
          client_id: CLIENT_ID, client_secret: process.env.DISCORD_CLIENT_SECRET,
          grant_type: 'authorization_code', code: req.query.code, redirect_uri: REDIRECT
        })
      });
      const auth = await reply.json();
      if (!auth.access_token) throw new Error(auth.error_description || auth.error);
      const me = await (await fetch('https://discord.com/api/users/@me', { headers: { Authorization: 'Bearer ' + auth.access_token } })).json();
      if (!me.id) throw new Error('No user returned');
      const session = crypto.randomBytes(32).toString('hex');
      sessions.set(session, me.id);
      setCookie(res, 'd_session', session, 86400);
      res.redirect('/t/' + encodeURIComponent(token));
    } catch (e) {
      console.error('Discord sign-in:', e.message);
      res.status(500).send('Discord sign-in failed.');
    }
  });
};
