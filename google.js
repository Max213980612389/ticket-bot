const crypto = require('crypto');

// =====================================================
//  CONFIG: fill these in
// =====================================================
const CONFIG = {
  // Your website, with no / at the end
  website: 'https://tickets.cappuccinocafe.net',

  // From Google Cloud. Paste it between the quotes.
  clientId: '944594297201-mgrisskulh76knmrb35ukvldagmk3ult.apps.googleusercontent.com',

  // Who can log in. Example: ['you@gmail.com', 'friend@gmail.com']
  allowedEmails: ['max@escapetsunamifordevelopers.com'],

  // Do NOT paste the secret here. Add GOOGLE_CLIENT_SECRET in Render > Environment.
  clientSecret: process.env.GOOGLE_CLIENT_SECRET
};

// Add this same address in Google Cloud under "Authorized redirect URIs"
const REDIRECT_URL = CONFIG.website + '/auth/google/callback';

// =====================================================
//  THE BUTTON on the login screen
// =====================================================
const BUTTON = `
  <a href="/auth/google" style="display:block; margin-top:12px; padding:11px; border-radius:9px;
     background:white; color:#1f1f1f; font-weight:600; text-align:center; text-decoration:none;">
    Continue with Google
  </a>`;

// Saves a cookie in the visitor's browser
function setCookie(res, name, value, seconds) {
  res.setHeader('Set-Cookie', `${name}=${value}; HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=${seconds}`);
}

// Trades Google's one-time code for the person's email
async function getGoogleUser(code) {
  const tokenReply = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      code: code,
      client_id: CONFIG.clientId,
      client_secret: CONFIG.clientSecret,
      redirect_uri: REDIRECT_URL,
      grant_type: 'authorization_code'
    })
  });
  const token = await tokenReply.json();
  if (!token.access_token) throw new Error(token.error_description || 'Google did not accept the login');

  const userReply = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: 'Bearer ' + token.access_token }
  });
  return userReply.json();
}

module.exports = (app, activeSessions) => {
  if (!CONFIG.clientId || !CONFIG.clientSecret) {
    console.log('Google sign-in is off: client ID or secret is missing.');
    return;
  }

  // 1. Add the button under the Sign In button
  app.use((req, res, next) => {
    const originalSend = res.send.bind(res);
    res.send = page => {
      const isLoginPage = typeof page === 'string' && page.includes('handleLogin(');
      if (isLoginPage) page = page.replace('</form>', '</form>' + BUTTON);
      return originalSend(page);
    };
    next();
  });

  // 2. Button clicked: send them to Google
  app.get('/auth/google', (req, res) => {
    const state = crypto.randomBytes(16).toString('hex'); // stops fake logins
    setCookie(res, 'g_state', state, 600);

    const options = new URLSearchParams({
      client_id: CONFIG.clientId,
      redirect_uri: REDIRECT_URL,
      response_type: 'code',
      scope: 'openid email profile',
      prompt: 'select_account',
      state: state
    });
    res.redirect('https://accounts.google.com/o/oauth2/v2/auth?' + options);
  });

  // 3. Google sends them back here
  app.get('/auth/google/callback', async (req, res) => {
    const fail = reason => res.status(403).type('text').send('Sign-in failed: ' + reason);

    const { code, state } = req.query;
    const cookies = (req.headers.cookie || '').split('; ');
    if (!code || !state || !cookies.includes('g_state=' + state)) return fail('please try again.');

    try {
      const user = await getGoogleUser(code);
      const allowed = CONFIG.allowedEmails.map(email => email.toLowerCase());
      if (!user.email_verified || !allowed.includes(user.email.toLowerCase())) {
        return fail('this email is not on the list.');
      }

      // Log them in (lasts 7 days, or until the bot restarts)
      const session = crypto.randomBytes(32).toString('hex');
      activeSessions.add(session);
      (app.locals.staffEmails ||= new Map()).set(session, user.email.toLowerCase());
      (app.locals.staffNames ||= new Map()).set(session, user.name || user.email);
      setCookie(res, 'tb_session', session, 604800);
      res.redirect('/');
    } catch (error) {
      console.error('Google sign-in error:', error.message);
      fail('something went wrong with Google.');
    }
  });
};