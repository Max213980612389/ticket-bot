const visitorIp = req => String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '').toLowerCase().replace(/^::ffff:/, '');

const PAGE = `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Access blocked</title>
<style>
  body { margin:0; min-height:100vh; display:grid; place-items:center; padding:20px; background:#181210; color:#f2e8dd; font:16px/1.6 "Segoe UI", Arial, sans-serif; }
  div { max-width:400px; background:#241b17; border:1px solid #3d2f27; border-top:6px solid #d9534f; border-radius:6px; padding:28px 30px; }
  h1 { font:700 24px/1.3 Georgia, serif; margin:0 0 12px; }
</style></head>
<body><div role="alertdialog"><h1>Your access to this website has been blocked by administration</h1><p>Reason: Attempting to hack website</p></div></body></html>`;

module.exports = app => {
  app.use((req, res, next) => {
    const ip = visitorIp(req);
    const banned = (process.env.BANNED_IPS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
    const blocked = banned.some(b => b.endsWith('*') ? ip.startsWith(b.slice(0, -1)) : ip === b);

    if (blocked) {
      console.warn('BLOCKED', ip, req.method, req.path);
      return res.status(403).set('Cache-Control', 'no-store').send(PAGE);
    }
    if (req.path === '/' || req.path.startsWith('/auth') || req.path.startsWith('/t/')) console.log('VISITOR', ip, req.path.slice(0, 12));
    next();
  });
};
