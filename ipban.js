const visitorIp = req => String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '').toLowerCase().replace(/^::ffff:/, '');
const list = name => (process.env[name] || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
const matches = (ip, entries) => entries.some(e => e.endsWith('*') ? ip.startsWith(e.slice(0, -1)) : ip === e);
const cache = new Map();

async function usesVpn(ip) {
  const key = process.env.PROXYCHECK_KEY;
  if (!key || ip === '::1' || ip.startsWith('127.')) return false;
  const saved = cache.get(ip);
  if (saved && saved.until > Date.now()) return saved.vpn;
  try {
    const res = await fetch(`https://proxycheck.io/v2/${encodeURIComponent(ip)}?key=${key}&vpn=1`, { signal: AbortSignal.timeout(4000) });
    const data = await res.json();
    if (!data[ip]) throw new Error(data.message || 'no result');
    const vpn = data[ip].proxy === 'yes';
    if (cache.size > 5000) cache.clear();
    cache.set(ip, { vpn, until: Date.now() + 86400000 });
    return vpn;
  } catch (e) {
    console.warn('VPN check failed:', e.message);
    return false; // let them through to the Google login
  }
}

const page = reason => `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Access blocked</title>
<style>
  body { margin:0; min-height:100vh; display:grid; place-items:center; padding:20px; background:#181210; color:#f2e8dd; font:16px/1.6 "Segoe UI", Arial, sans-serif; }
  div { max-width:400px; background:#241b17; border:1px solid #3d2f27; border-top:6px solid #d9534f; border-radius:6px; padding:28px 30px; }
  h1 { font:700 24px/1.3 Georgia, serif; margin:0 0 12px; }
</style></head>
<body><div role="alertdialog"><h1>Your access to this website has been blocked by administration</h1><p>Reason: ${reason}</p></div></body></html>`;

module.exports = app => {
  app.use(async (req, res, next) => {
    if (req.path === '/ping') return next();
    const ip = visitorIp(req);
    const deny = reason => {
      console.warn('BLOCKED', ip, reason);
      res.status(403).set('Cache-Control', 'no-store').send(page(reason));
    };

    if (matches(ip, list('ALLOWED_IPS'))) return next();
    if (matches(ip, list('BANNED_IPS'))) return deny('Attempting to hack website');
    if (await usesVpn(ip)) return deny('VPNs and proxies are not allowed');
    if (req.path === '/' || req.path.startsWith('/auth') || req.path.startsWith('/t/')) console.log('VISITOR', ip, req.path.slice(0, 12));
    next();
  });
};
