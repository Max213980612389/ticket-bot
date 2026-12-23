// Run once from your bot folder: node setup.js
const fs = require('fs');
const crypto = require('crypto');

function edit(file, change) {
  const before = fs.readFileSync(file, 'utf8');
  const after = change(before);
  if (after === before) return console.log(`${file}: nothing to change`);
  if (!fs.existsSync(file + '.bak')) fs.writeFileSync(file + '.bak', before);
  fs.writeFileSync(file, after);
  console.log(`${file}: updated (backup: ${file}.bak)`);
}

for (const f of ['index.js', 'public/index.html', 'extras.js', 'i18n.js']) {
  if (!fs.existsSync(f)) throw new Error(`Missing ${f}. Put the files in your bot folder and run from there.`);
}
if (fs.existsSync('live.js')) fs.renameSync('live.js', 'public/live.js');
if (!fs.existsSync('public/live.js')) throw new Error('Missing live.js');

edit('index.js', s => {
  if (!s.includes("require('./extras')")) {
    if (!s.includes('app.listen(')) throw new Error('app.listen( not found in index.js');
    s = s.replace('app.listen(', () => "require('./extras')({ app, client, getConfig, saveConfig, getTicketsDb, saveTicketsDb, getLogsDb, buildPanelPayload, refreshTicketControlEmbed, addTicketLog });\n\napp.listen(");
  }
  for (const fn of ['applyClaimPermissions', 'applyUnclaimPermissions']) {
    const re = new RegExp(`([ \\t]*)(await ${fn}\\(interaction[^\\n]*\\n(?:(?![ \\t]*await)[^\\n]*\\n){0,4}?)[ \\t]*await interaction\\.deferUpdate\\(\\);\\r?\\n`);
    s = s.replace(re, '$1await interaction.deferUpdate();\n$1$2');
  }
  return s;
});

edit('public/index.html', s => {
  if (s.includes('src="live.js"')) return s;
  const at = s.lastIndexOf('</body>'); // the first </body> is inside the transcript download code
  return s.slice(0, at) + '<script src="live.js"></script>\n' + s.slice(at);
});

const env = fs.existsSync('.env') ? fs.readFileSync('.env', 'utf8') : '';
if (!/^ADMIN_PASS=./m.test(env)) {
  const pass = crypto.randomBytes(12).toString('base64url');
  fs.appendFileSync('.env', `\nADMIN_PASS=${pass}\n`);
  console.log(`New dashboard password (saved in .env): ${pass}`);
}
console.log('Done. Restart your bot.');