
const { REST } = require('discord.js');

const OWNER = 'max@escapetsunamifordevelopers.com';
const APP_ORIGIN = process.env.APP_ORIGIN;

// ==========================================
// LOCK 1: BLOCK DISCORD ROLE MODIFICATIONS
// ==========================================

const originalRequest = REST.prototype.request;

REST.prototype.request = function (options) {
  const route = String(options.fullRoute || '').split('?')[0];
  const method = String(options.method || 'GET').toUpperCase();

  const roleChange = !['GET', 'HEAD'].includes(method) && (
    /^\/guilds\/\d+\/roles(?:\/|$)/i.test(route) ||
    /^\/guilds\/\d+\/members\/\d+\/roles(?:\/|$)/i.test(route) ||
    (
      /^\/guilds\/\d+\/members\/\d+$/i.test(route) &&
      options.body?.roles !== undefined
    )
  );

  if (roleChange) {
    console.warn('[SECURITY] Blocked Discord role modification:', route);
    return Promise.reject(new Error('Role modifications are disabled.'));
  }

  return originalRequest.call(this, options);
};

// ==========================================
// MAIN SECURITY MIDDLEWARE
// ==========================================

module.exports = app => {

  app.disable('x-powered-by');

  // ========================================
  // LOCK 2: BLOCK SUSPICIOUS SCANNER REQUESTS
  // ========================================

  app.use((req, res, next) => {
    const method = req.method.toUpperCase();

    if (['TRACE', 'TRACK', 'CONNECT'].includes(method)) {
      console.warn('[SECURITY] Blocked HTTP method:', method);
      return res.status(405).send('Method Not Allowed');
    }

    let pathname;

    try {
      pathname = decodeURIComponent(req.path).toLowerCase();
    } catch {
      return res.status(400).send('Invalid request');
    }

    const blockedPaths = [
      /^\/\.env(?:\/|$)/,
      /^\/\.git(?:\/|$)/,
      /^\/\.svn(?:\/|$)/,
      /^\/wp-admin(?:\/|$)/,
      /^\/wp-login\.php$/,
      /^\/phpmyadmin(?:\/|$)/,
      /^\/server-status$/,
      /^\/actuator(?:\/|$)/,
      /^\/\.well-known\/.*\.env$/
    ];

    const blockedFiles =
      /\.(?:bak|backup|old|orig|sql|dump|log|ini)$/i;

    if (
      blockedPaths.some(pattern => pattern.test(pathname)) ||
      blockedFiles.test(pathname)
    ) {
      console.warn('[SECURITY] Blocked suspicious path:', pathname);
      return res.status(404).send('Not Found');
    }

    next();
  });

  // ========================================
  // LOCK 3: SECURITY HEADERS
  // ========================================

  app.use((req, res, next) => {

    res.set({
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'self'; " +
        "script-src 'self' 'unsafe-inline'; " +
        "style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' https: data:; " +
        "frame-ancestors 'none'; " +
        "base-uri 'none'; " +
        "object-src 'none'"
    });

    if (req.secure) {
      res.set(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains'
      );
    }

    next();
  });

  // ========================================
  // LOCK 4: ORIGIN PROTECTION
  // ========================================

  app.use((req, res, next) => {

    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {

      const origin = req.get('origin');

      if (!origin || !APP_ORIGIN) {
        return res.status(403).send('Blocked');
      }

      try {
        if (new URL(origin).origin !== new URL(APP_ORIGIN).origin) {
          return res.status(403).send('Blocked');
        }
      } catch {
        return res.status(403).send('Blocked');
      }
    }

    next();
  });

  // ========================================
  // LOCK 5: API RATE LIMITING
  // ========================================

  const rateLimits = new Map();

  app.use('/api', (req, res, next) => {

    const ip = req.ip || 'unknown';
    const now = Date.now();
    const windowMs = 60 * 1000;
    const maxRequests = 120;

    let entry = rateLimits.get(ip);

    if (!entry || now - entry.start >= windowMs) {
      entry = { start: now, count: 0 };
    }

    entry.count++;
    rateLimits.set(ip, entry);

    if (entry.count > maxRequests) {
      res.set('Retry-After', '60');

      return res.status(429).json({
        error: 'Too many requests. Try again later.'
      });
    }

    next();
  });

  // ========================================
  // LOCK 6: DISABLE PASSWORD LOGIN
  // ========================================

  app.all('/api/login', (req, res) => {
    return res.status(403).json({
      error: 'Password login is turned off.'
    });
  });

  // ========================================
  // LOCK 7: OWNER-ONLY API ACCESS
  // ========================================

  app.use('/api', (req, res, next) => {

    if (req.path.toLowerCase().startsWith('/logout')) {
      return next();
    }

    const token = (req.headers.cookie || '')
      .match(/(?:^|;\s*)tb_session=([a-f0-9]+)/i)?.[1];

    const email = app.locals.staffEmails?.get(token);

    if (
      typeof email !== 'string' ||
      email.toLowerCase() !== OWNER.toLowerCase()
    ) {
      console.warn(
        '[SECURITY] Unauthorized API request:',
        req.method,
        req.path
      );

      return res.status(401).json({
        error: 'Unauthorized'
      });
    }

    next();
  });

  console.log('================================');
  console.log('[SECURITY] Security middleware loaded');
  console.log('[SECURITY] Discord role changes blocked');
  console.log('[SECURITY] Scanner paths blocked');
  console.log('[SECURITY] Security headers enabled');
  console.log('[SECURITY] Origin protection enabled');
  console.log('[SECURITY] API rate limiting enabled');
  console.log('[SECURITY] Owner-only API enabled');
  console.log('================================');

};
