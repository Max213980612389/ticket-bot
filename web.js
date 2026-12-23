// Run once from your bot folder: node web.js
const fs = require('fs');
if (!fs.existsSync('public/index.html')) throw new Error('Run this in your ticket bot folder.');

const WORDS = [
  ['>🗑</button>', '>Delete</button>'],
  ["t.pinned ? '📌' : ''", "t.pinned ? '(pinned)' : ''"],
  ['Active Support Tickets', 'Open tickets'],
  ['Send Main Ticket Panel to Discord Channel', 'Post the ticket panel'],
  ['Post Ticket Embed Now', 'Post panel'],
  ['Panel Embed, Style &amp; General Settings', 'Panel and settings'],
  ['Category Routing, Logs &amp; Limits', 'Categories, logs and limits'],
  ['Ticket Categories &amp; Modal Questions', 'Ticket types and questions'],
  ['Transcript Archive Stats', 'Archive'],
  ['Closed Ticket Transcripts', 'Closed tickets'],
  ['Recent Ticket Event Logs', 'Activity'],
  ['Remote Moderation', 'Moderation'],
  ['Ticket Control Center', 'Ticket desk'],
  ['Leave blank to use http://localhost:3001', 'Leave blank to use your Render address']
];
const EMOJI = /(?:📂|🎛️|📜|⛔|📋|🛡️|🔄|🔒|🚀|⚙️|🔘|💾|📊|👥|📄|🌐|⬇|🔗|✕|⚠️|👢|🔨|✅|❌|🗑|🎫)[ ]?/gu;

const LOOK = `<style id="plain-look">
  body { background:#10131a; }
  header, .card, .modal { background:#171b25; border-color:#2a3040; }
  .card { border-radius:8px; }
  .brand h1, h2 { color:#e8ebf2; }
  .stat-box .num { color:#e8ebf2; }
  input, select, textarea, .stat-box, .ticket-row, .cat-box { background:#10131a; border-color:#2a3040; }
  button { background:#222839; border-color:#323a50; border-radius:6px; }
  button:hover { color:#e8ebf2; border-color:#8b9cff; }
  button.active, button.primary { background:#8b9cff; color:#10131a; }
</style>\n`;

for (const file of ['public/index.html', 'public/live.js', 'index.js']) {
  if (!fs.existsSync(file)) continue;
  const before = fs.readFileSync(file, 'utf8');
  let s = WORDS.reduce((text, [from, to]) => text.split(from).join(to), before);
  if (file === 'index.js') {
    // only the login page heading; Discord messages are handled by update.js
    s = before.replace('<h1>🎫 Ticket Control Center</h1>', '<h1>Ticket desk</h1>');
  } else {
    // keep lines that set a Discord button emoji
    s = s.split('\n').map(line => line.includes('emoji:') ? line : line.replace(EMOJI, '')).join('\n');
  }
  if (file === 'public/index.html' && !s.includes('id="plain-look"')) s = s.replace('</head>', () => LOOK + '</head>');
  if (s === before) { console.log(`${file}: already up to date`); continue; }
  if (!fs.existsSync(file + '.web.old')) fs.writeFileSync(file + '.web.old', before);
  fs.writeFileSync(file, s);
  console.log(`${file}: updated`);
}