const { REST } = require('discord.js');
const OWNER = 'max@escapetsunamifordevelopers.com';

// LOCK 1: this bot can never give out, create or edit roles
const originalRequest = REST.prototype.request;
REST.prototype.request = function (options) {
  const route = String(options.fullRoute);
  const changes = String(options.method).toUpperCase() !== 'GET';
  const roleChange = changes && (
    /^\/guilds\/\d+\/roles/.test(route) ||
    /^\/guilds\/\d+\/members\/\d+\/roles\//.test(route) ||
    (/^\/guilds\/\d+\/members\/\d+$/.test(route) && options.body?.roles)
  );
  if (roleChange) {
    console.warn('SECURITY: blocked a role change', route);
    return Promise.reject(new Error('Role changes are blocked'));
  }
  return originalRequest.call(this, options);
};

module.exports = app => {
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.set({
      'Strict-Transport-Security': 'max-age=31536000',
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'"
    });

    const origin = req.headers.origin;
    if (origin && !['GET', 'HEAD'].includes(req.method)) {
      let host = '';
      try { host = new URL(origin).host; } catch (e) {}
      if (host !== req.headers.host) return res.status(403).send('Blocked');
    }

    const send = res.send.bind(res);
    res.send = body => send(typeof body === 'string' && body.includes('handleLogin(')
      ? body.replace(/<form onsubmit="handleLogin[\s\S]*?<\/form>/, '')
      : body);
    next();
  });

  app.all('/api/login', (req, res) => res.status(403).json({ error: 'Password login is turned off' }));

  // LOCK 2: every API call must come from the owner's Google session
  app.use('/api', (req, res, next) => {
    if (req.path.toLowerCase().startsWith('/logout')) return next();
    const token = (req.headers.cookie || '').match(/(?:^|; )tb_session=([a-f0-9]+)/)?.[1];
    if (app.locals.staffEmails?.get(token) !== OWNER) return res.status(401).json({ error: 'Unauthorized' });
    next();
  });
};
