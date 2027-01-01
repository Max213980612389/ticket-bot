
const crypto = require('crypto');

const CONFIG = {
  website: process.env.RUN_LOCAL ? 'http://localhost:3001' : 'https://tickets.cappuccinocafe.net',

  clientId: '944594297201-5l6gjlm34eb44usltcusi5tvqh8dlo8p.apps.googleusercontent.com',

  allowedEmails: [
    'max@escapetsunamifordevelopers.com'
  ],

  clientSecret: process.env.GOOGLE_CLIENT_SECRET
};

const REDIRECT_URL = CONFIG.website + '/auth/google/callback';

const SESSION_DURATION = 60 * 60 * 1000; // 1 hour
const STATE_DURATION = 10 * 60 * 1000; // 10 minutes

const BUTTON = `
<a href="/auth/google" style="display:block;margin-top:12px;padding:11px;border-radius:9px;background:white;color:#1f1f1f;font-weight:600;text-align:center;text-decoration:none;">
  Continue with Google
</a>`;

function setCookie(res, name, value, seconds) {
  res.append('Set-Cookie',
    `${name}=${encodeURIComponent(value)}; HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=${seconds}`
  );
}

function clearCookie(res, name) {
  res.append('Set-Cookie',
    `${name}=; HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=0`
  );
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

function createPKCE() {
  const verifier = randomToken(32);

  const challenge = crypto
    .createHash('sha256')
    .update(verifier)
    .digest('base64url');

  return { verifier, challenge };
}

async function getGoogleUser(code, verifier) {
  const tokenReply = await fetch(
    'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        code,
        client_id: CONFIG.clientId,
        client_secret: CONFIG.clientSecret,
        redirect_uri: REDIRECT_URL,
        grant_type: 'authorization_code',
        code_verifier: verifier
      })
    }
  );

  if (!tokenReply.ok) {
    throw new Error('Google token exchange failed: ' + await tokenReply.text());
  }

  const token = await tokenReply.json();

  if (!token.access_token) {
    throw new Error('Missing Google access token');
  }

  const userReply = await fetch(
    'https://openidconnect.googleapis.com/v1/userinfo',
    {
      headers: {
        Authorization: 'Bearer ' + token.access_token
      }
    }
  );

  if (!userReply.ok) {
    throw new Error('Google user lookup failed');
  }

  return userReply.json();
}

module.exports = (app, activeSessions) => {
  if (!CONFIG.clientId || !CONFIG.clientSecret) {
    console.error('Google sign-in disabled: missing credentials.');
    return;
  }

  if (!(activeSessions instanceof Set)) {
    throw new Error('activeSessions must be a Set');
  }

  app.locals.staffEmails ||= new Map();
  app.locals.staffNames ||= new Map();
  app.locals.staffSessionExpiry ||= new Map();

  // Add Google button to login page.
  app.use((req, res, next) => {
    const originalSend = res.send.bind(res);

    res.send = page => {
      const isLoginPage =
        typeof page === 'string' &&
        page.includes('handleLogin(');

      if (isLoginPage) {
        page = page.replace('</form>', '</form>' + BUTTON);
      }

      return originalSend(page);
    };

    next();
  });

  // Start Google login.
  app.get('/auth/google', (req, res) => {
    const state = randomToken(32);
    const { verifier, challenge } = createPKCE();

    const stateData = {
      state,
      verifier,
      expiresAt: Date.now() + STATE_DURATION
    };

    // Temporary login state stored server-side.
    app.locals.googleStates ||= new Map();

    app.locals.googleStates.set(state, stateData);

    // Clean expired state entries.
    for (const [key, value] of app.locals.googleStates) {
      if (value.expiresAt < Date.now()) {
        app.locals.googleStates.delete(key);
      }
    }

    setCookie(res, 'g_state', state, 600);

    const options = new URLSearchParams({
      client_id: CONFIG.clientId,
      redirect_uri: REDIRECT_URL,
      response_type: 'code',
      scope: 'openid email profile',
      prompt: 'select_account',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256'
    });

    res.redirect(
      'https://accounts.google.com/o/oauth2/v2/auth?' +
      options.toString()
    );
  });

  // Google callback.
  app.get('/auth/google/callback', async (req, res) => {
    const fail = () => {
      console.warn('SIGNIN failed:', 'host', req.get('host'), 'cookie', String(req.headers.cookie||'').includes('g_state='), 'known state', !!app.locals.googleStates?.has(req.query.state), 'google error', req.query.error);
      clearCookie(res, 'g_state');
      return res.status(403).type('text').send(
        'Sign-in failed. Please try again.'
      );
    };

    const { code, state, error } = req.query;

    if (error || typeof code !== 'string' ||
        typeof state !== 'string') {
      return fail();
    }

    const cookies = (req.headers.cookie || '')
      .split(';')
      .map(item => item.trim());

    const stateCookie = cookies.find(item =>
      item.startsWith('g_state=')
    );

    let cookieState;

    try {
      cookieState = decodeURIComponent(
        stateCookie?.slice('g_state='.length) || ''
      );
    } catch {
      return fail();
    }

    if (!cookieState || cookieState !== state) {
      return fail();
    }

    const stateData = app.locals.googleStates?.get(state);

    if (!stateData ||
        stateData.expiresAt < Date.now()) {
      app.locals.googleStates?.delete(state);
      return fail();
    }

    // One-time state: prevent reuse.
    app.locals.googleStates.delete(state);

    clearCookie(res, 'g_state');

    try {
      const user = await getGoogleUser(
        code,
        stateData.verifier
      );

      if (
        typeof user.email !== 'string' ||
        user.email_verified !== true
      ) {
        return res.status(403).send(
          'This Google account is not authorized.'
        );
      }

      const email = user.email.trim().toLowerCase();

      const allowed = CONFIG.allowedEmails.map(
        address => address.trim().toLowerCase()
      );

      if (!allowed.includes(email)) {
        return res.status(403).send(
          'This Google account is not authorized.'
        );
      }

      // Create a new random server-side session.
      const session = randomToken(32);
      const expiresAt = Date.now() + SESSION_DURATION;

      activeSessions.add(session);
      app.locals.staffEmails.set(session, email);
      app.locals.staffNames.set(
        session,
        typeof user.name === 'string' ? user.name : email
      );
      app.locals.staffSessionExpiry.set(
        session,
        expiresAt
      );

      setCookie(
        res,
        'tb_session',
        session,
        SESSION_DURATION / 1000
      );

      res.redirect('/');
    } catch (error) {
      console.error(
        'Google sign-in error:',
        error.message
      );

      return res.status(500).send(
        'Google sign-in failed. Please try again.'
      );
    }
  });

  // Logout: invalidate server-side session too.
  app.get('/auth/logout', (req, res) => {
    const cookies = (req.headers.cookie || '')
      .split(';')
      .map(item => item.trim());

    const sessionCookie = cookies.find(item =>
      item.startsWith('tb_session=')
    );

    let session = '';

    try {
      session = decodeURIComponent(
        sessionCookie?.slice('tb_session='.length) || ''
      );
    } catch {
      session = '';
    }

    if (session) {
      activeSessions.delete(session);
      app.locals.staffEmails.delete(session);
      app.locals.staffNames.delete(session);
      app.locals.staffSessionExpiry.delete(session);
    }

    clearCookie(res, 'tb_session');

    res.redirect('/');
  });
};
