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

    // block requests sent by other websites
    const origin = req.headers.origin;
    if (origin && !['GET', 'HEAD'].includes(req.method)) {
      let host = '';
      try { host = new URL(origin).host; } catch (e) {}
      if (host !== req.headers.host) return res.status(403).send('Blocked');
    }

    // remove the username and password boxes from the login page
    const send = res.send.bind(res);
    res.send = body => send(typeof body === 'string' && body.includes('handleLogin(')
      ? body.replace(/<form onsubmit="handleLogin[\s\S]*?<\/form>/, '')
      : body);
    next();
  });

  // password login is off, even if someone calls it directly
  app.all('/api/login', (req, res) => res.status(403).json({ error: 'Password login is turned off' }));
};
