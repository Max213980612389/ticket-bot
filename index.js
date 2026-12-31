require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const {
  Client,
  GatewayIntentBits,
  Events,
  PermissionsBitField,
  ChannelType,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  SlashCommandBuilder,
  REST,
  Routes,
  AttachmentBuilder
} = require('discord.js');

const app = express();
require('./security')(app);
app.use(express.json({ limit: '10mb' }));

// ==================== UptimeRobot Keep-Alive ====================
app.get('/ping', (req, res) => res.status(200).send('OK'));

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ==================== JSON Storage ====================
const CONFIG_FILE = path.join(__dirname, 'ticket_config.json');
const TICKETS_FILE = path.join(__dirname, 'tickets_db.json');
const LOGS_FILE = path.join(__dirname, 'ticket_logs.json');

const DEFAULT_CONFIG = {
  language: 'en',
  prefix: '!',
  panelTitle: '🎫 Support & Assistance Center',
  panelDescription: 'Need help, want to report an issue, or inquire about an alliance? Open a private ticket below.',
  panelColor: '#06b6d4',
  panelFooter: 'Private Support System • One click to open a ticket',
  panelThumbnail: '',
  panelImage: '',
  panelStyle: 'buttons', // 'buttons' | 'dropdown'
  panelChannelId: '',
  panelMessageId: '',
  subPanels: [],
  ticketCategoryId: '',
  claimedCategoryId: '',
  closedCategoryId: '',
  transcriptChannelId: '',
  logChannelId: '',
  adminRoleIds: [],
  staffRoleIds: [],
  closePermission: 'anyone', // 'anyone' | 'staff'
  maxOpenPerUser: 2,
  maxOpenGlobal: 50,
  autocloseHours: 0, // 0 = disabled
  autodeleteSeconds: 5,
  pingStaffOnOpen: true,
  dmHtmlTranscript: true,
  dmTxtTranscript: true,
  publicBaseUrl: '',
  blacklist: [], // [{ userId, reason, addedBy, addedAt }]
  categories: [
    {
      id: 'general',
      label: 'General Support',
      emoji: '💬',
      style: 'Primary',
      welcomeMessage: 'Please describe your question or issue in detail so a staff member can assist you.',
      modalEnabled: false,
      modalQuestions: ['What do you need help with?']
    },
    {
      id: 'report',
      label: 'Staff / Player Report',
      emoji: '🚨',
      style: 'Danger',
      welcomeMessage: 'Please provide usernames, dates, and screenshots/proof of the incident.',
      modalEnabled: true,
      modalQuestions: ['Who are you reporting?', 'What happened? (Include dates/proof)']
    },
    {
      id: 'alliance',
      label: 'Partnership / Alliance',
      emoji: '🤝',
      style: 'Success',
      welcomeMessage: 'Share your group/server link, member count, and representative details.',
      modalEnabled: false,
      modalQuestions: []
    },
    {
      id: 'appeal',
      label: 'Ban / Warn Appeal',
      emoji: '⚖️',
      style: 'Secondary',
      welcomeMessage: 'Provide your username, why you were punished, and why your appeal should be accepted.',
      modalEnabled: true,
      modalQuestions: ['Your username', 'Why were you punished?', 'Why should we accept your appeal?']
    }
  ]
};

function readJson(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (e) {}
  return fallback;
}
function writeJson(filePath, data) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
  } catch (e) {}
}

function getConfig() {
  const saved = readJson(CONFIG_FILE, {});
  return {
    ...DEFAULT_CONFIG,
    ...saved,
    blacklist: Array.isArray(saved.blacklist) ? saved.blacklist : [],
    subPanels: Array.isArray(saved.subPanels) ? saved.subPanels : []
  };
}
function saveConfig(cfg) {
  writeJson(CONFIG_FILE, cfg);
}

function getTicketsDb() {
  return { counter: 0, open: {}, closed: [], ...readJson(TICKETS_FILE, {}) };
}
function saveTicketsDb(db) {
  writeJson(TICKETS_FILE, db);
}

function getLogsDb() {
  const data = readJson(LOGS_FILE, []);
  return Array.isArray(data) ? data : [];
}
function addTicketLog(action, details, actorTag = 'System') {
  const logs = getLogsDb();
  const entry = { id: Date.now(), action, details, actorTag, at: new Date().toISOString() };
  logs.unshift(entry);
  if (logs.length > 500) logs.length = 500;
  writeJson(LOGS_FILE, logs);

  const cfg = getConfig();
  if (cfg.logChannelId && client.isReady()) {
    const guild = client.guilds.cache.get(process.env.GUILD_ID);
    const ch = guild?.channels.cache.get(cfg.logChannelId);
    if (ch && ch.isTextBased()) {
      const embed = new EmbedBuilder()
        .setTitle(`📋 Log: ${action}`)
        .setDescription(details)
        .addFields({ name: 'Actor', value: actorTag, inline: true })
        .setColor('#38bdf8')
        .setTimestamp();
      ch.send({ embeds: [embed] }).catch(() => {});
    }
  }
}

// ==================== Public Protected Transcript Viewer ====================
function renderPublicTranscriptGate(token, errorMsg = '') {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Protected Ticket Transcript</title>
  <style>
    * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
    body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #050a12; color: #f1f5f9; padding: 20px; }
    .card { width: 100%; max-width: 420px; background: #0b1424; border: 1px solid #1b2a44; border-radius: 16px; padding: 28px; box-shadow: 0 20px 50px rgba(0,0,0,0.65); text-align: center; }
    h1 { margin: 0 0 8px; font-size: 1.35rem; color: #06b6d4; }
    p { margin: 0 0 20px; font-size: 0.88rem; color: #94a3b8; }
    input {
      width: 100%; background: #050a12; border: 1px solid #1b2a44; color: #22d3ee;
      padding: 13px; border-radius: 10px; font-size: 1.4rem; letter-spacing: 0.35em;
      text-align: center; outline: none; margin-bottom: 14px; font-weight: 700;
    }
    input:focus { border-color: #06b6d4; box-shadow: 0 0 12px rgba(6, 182, 212, 0.25); }
    button { width: 100%; background: linear-gradient(135deg, #06b6d4, #0284c7); color: #031018; border: none; padding: 12px; border-radius: 10px; font-weight: 700; font-size: 0.95rem; cursor: pointer; }
    .err { color: #fca5a5; font-size: 0.85rem; margin-top: 12px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>🔒 Protected Transcript</h1>
    <p>Enter the <strong>6-digit passcode</strong> sent to your Discord DMs to view this transcript.</p>
    <form method="POST" action="/t/${escHtml(token)}">
      <input type="text" name="passcode" maxlength="6" pattern="\\d{6}" placeholder="000000" required autocomplete="off" />
      <button type="submit">Unlock Transcript</button>
    </form>
    ${errorMsg ? `<div class="err">${escHtml(errorMsg)}</div>` : ''}
  </div>
</body>
</html>`;
}

function renderPublicTranscriptView(record) {
  const clean = tag => String(tag || 'Unknown').replace(/#\d{1,4}$/, '').replace(/\.+$/, '');
  const names = { [record.creatorId]: record.creatorTag };
  (record.messages || []).forEach(m => { names[m.authorId] = m.authorTag; });
  const text = value => escHtml(String(value || '')
    .replace(/<@&\d+>/g, '@staff')
    .replace(/<@!?(\d+)>/g, (_, id) => '@' + clean(names[id] || 'user'))
    .replace(/<#\d+>/g, '#channel'))
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`/g, '');

  const chat = (record.messages || []).map(m => {
    const content = String(m.content || '').trim();
    const files = (m.attachments || []).map(u => `<a href="${escHtml(u)}" target="_blank" rel="noopener">${escHtml(u.split('/').pop().split('?')[0])}</a>`).join('<br>');
    const time = `<time datetime="${escHtml(m.timestamp)}"></time>`;
    if (!m.bot) return `<div class="msg"><b>${escHtml(clean(m.authorTag))}</b> ${time}<p>${text(content)}</p>${files}</div>`;
    // the welcome card and form are already shown at the top
    if (content.includes('Opened By:') || content.includes('Pre-Ticket Form')) return '';
    if (content.startsWith('**Staff')) return `<div class="msg"><b>Staff</b> ${time}<p>${text(content.replace(/^\*\*Staff[^*]*\*\*\s*/, ''))}</p>${files}</div>`;
    const note = content.replace(/\p{Extended_Pictographic}|\uFE0F/gu, '').trim();
    return note ? `<div class="note">${text(note)} ${time}</div>` : '';
  }).join('');

  const answers = (record.modalAnswers || []).map(a => `<dt>${escHtml(a.q)}</dt><dd>${text(a.a)}</dd>`).join('');
  const row = (label, value) => `<span>${label}</span><div>${escHtml(value)}</div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ticket ${escHtml(record.ticketNumber)}</title>
<style>
  body { margin:0; padding:32px 16px; background:#f4f4f2; color:#222; font:16px/1.5 "Segoe UI", Arial, sans-serif; }
  main { max-width:680px; margin:0 auto; background:#fff; border:1px solid #ddd; border-radius:6px; padding:28px; }
  h1 { font-size:22px; margin:0 0 14px; }
  h2 { font-size:15px; margin:26px 0 10px; border-top:1px solid #ddd; padding-top:18px; }
  .info { display:grid; grid-template-columns:110px 1fr; gap:4px; }
  .info span, time { color:#777; }
  time { font-size:12px; }
  dt { font-weight:600; } dd { margin:0 0 10px; white-space:pre-wrap; }
  .msg { margin-bottom:16px; } p { margin:2px 0; white-space:pre-wrap; overflow-wrap:anywhere; }
  .note { color:#777; font-size:13px; margin-bottom:14px; }
</style>
</head>
<body>
<main>
  <h1>Ticket ${escHtml(record.ticketNumber)}</h1>
  <div class="info">
    ${row('Type', record.categoryLabel)}
    ${row('Opened by', clean(record.creatorTag))}
    ${row('Handled by', record.claimedByTag ? clean(record.claimedByTag) : 'Nobody')}
    ${row('Closed by', clean(record.closedByTag))}
  </div>
  ${answers ? '<h2>Their answers</h2><dl>' + answers + '</dl>' : ''}
  <h2>Conversation</h2>
  ${chat || '<p>No messages were sent.</p>'}
</main>
<style>
  #themeBtn { position:fixed; top:12px; right:12px; width:36px; height:36px; border-radius:50%; border:1px solid #ccc; background:#fff; color:#222; font-size:18px; cursor:pointer; }
  body.dark { background:#1e1f22; color:#dbdee1; }
  body.dark main { background:#2b2d31; border-color:#3f4147; }
  body.dark h2 { border-color:#3f4147; }
  body.dark .info span, body.dark time, body.dark .note { color:#949ba4; }
  body.dark a { color:#4ab3ff; }
  body.dark #themeBtn { background:#2b2d31; color:#fff; border-color:#4e5058; }
</style>
<button id="themeBtn" type="button" aria-label="Switch light or dark mode"></button>
<script>
  (function () {
    var btn = document.getElementById('themeBtn');
    function apply(dark) {
      document.body.classList.toggle('dark', dark);
      btn.textContent = String.fromCharCode(dark ? 9728 : 9790);
    }
    var saved = null;
    try { saved = localStorage.getItem('theme'); } catch (e) {}
    apply(saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
    btn.onclick = function () {
      var dark = !document.body.classList.contains('dark');
      apply(dark);
      try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch (e) {}
    };
  })();
</script>
<script>
  document.querySelectorAll('time').forEach(t => t.textContent = new Date(t.dateTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }));
</script>
</body>
</html>`;
}
require('./discord-login')({ app, getClient: () => client, getTicketsDb, isStaffMember, render: renderPublicTranscriptView });
app.use('/t', express.urlencoded({ extended: false }));

app.get('/t/:token', (req, res) => {
  const db = getTicketsDb();
  const record = db.closed.find(t => t.shareToken === req.params.token);
  if (!record) return res.status(404).send('<h2 style="font-family:sans-serif;color:#ef4444;">Transcript not found or expired.</h2>');
  return res.status(200).send(renderPublicTranscriptGate(req.params.token));
});

app.post('/t/:token', (req, res) => {
  const db = getTicketsDb();
  const record = db.closed.find(t => t.shareToken === req.params.token);
  if (!record) return res.status(404).send('<h2 style="font-family:sans-serif;color:#ef4444;">Transcript not found or expired.</h2>');
  const entered = String(req.body?.passcode || '').trim();
  if (entered !== String(record.passcode)) {
    return res.status(403).send(renderPublicTranscriptGate(req.params.token, '❌ Incorrect 6-digit passcode. Please check your Discord DM.'));
  }
  return res.status(200).send(renderPublicTranscriptView(record));
});

// ==================== Staff Login Gate ====================
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASS || 'tickets2026';
const activeSessions = new Set();
require('./google')(app, activeSessions);

function parseCookies(req) {
  const list = {};
  const rc = req.headers.cookie;
  if (!rc) return list;
  rc.split(';').forEach(cookie => {
    const parts = cookie.split('=');
    list[parts.shift().trim()] = decodeURI(parts.join('='));
  });
  return list;
}

function isAuthenticated(req) {
  const cookies = parseCookies(req);
  return cookies.tb_session && activeSessions.has(cookies.tb_session);
}

app.post('/api/login', (req, res) => {
  const { username, password } = req.body || {};
  if (username === ADMIN_USER && password === ADMIN_PASS) {
    const token = crypto.randomBytes(32).toString('hex');
    activeSessions.add(token);
    res.setHeader('Set-Cookie', `tb_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800`);
    return res.json({ success: true });
  }
  return res.status(401).json({ error: 'Invalid username or password' });
});

app.post('/api/logout', (req, res) => {
  const cookies = parseCookies(req);
  if (cookies.tb_session) activeSessions.delete(cookies.tb_session);
  res.setHeader('Set-Cookie', 'tb_session=; HttpOnly; Path=/; Max-Age=0');
  res.json({ success: true });
});

const LOGIN_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Ticket Control Center — Staff Login</title>
  <script>console.log('%cWTF are you doing in here?', 'font-size:42px; font-weight:bold; color:#ff4d4d;');console.log('%cThere are no free admin powers down here. Close this and go drink a cappuccino.', 'font-size:16px;');</script>
  <style>
    * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
    body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #050a12; color: #f1f5f9; padding: 20px; }
    .card { width: 100%; max-width: 390px; background: #0b1424; border: 1px solid #1b2a44; border-radius: 16px; padding: 28px; box-shadow: 0 20px 50px rgba(0,0,0,0.65); }
    h1 { margin: 0 0 6px; font-size: 1.4rem; color: #06b6d4; }
    p { margin: 0 0 20px; font-size: 0.86rem; color: #94a3b8; }
    label { display: block; font-size: 0.8rem; color: #94a3b8; margin-bottom: 6px; font-weight: 600; }
    input { width: 100%; background: #050a12; border: 1px solid #1b2a44; color: #f1f5f9; padding: 11px 13px; border-radius: 9px; margin-bottom: 14px; font-size: 0.95rem; outline: none; }
    input:focus { border-color: #06b6d4; box-shadow: 0 0 10px rgba(6, 182, 212, 0.25); }
    button { width: 100%; background: linear-gradient(135deg, #06b6d4, #0284c7); color: #031018; border: none; padding: 11px; border-radius: 9px; font-weight: 700; font-size: 0.95rem; cursor: pointer; }
    .err { color: #fca5a5; font-size: 0.84rem; margin-top: 12px; display: none; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Ticket desk</h1>
    <p>Sign in to manage support tickets, panels, and transcripts.</p>
    <form onsubmit="handleLogin(event)">
      <label>Username</label>
      <input type="text" id="user" required autocomplete="username" />
      <label>Password</label>
      <input type="password" id="pass" required autocomplete="current-password" />
      <button type="submit" id="btn">Sign In</button>
      <div class="err" id="errBox"></div>
    </form>
  </div>
  <script>
    async function handleLogin(e) {
      e.preventDefault();
      const btn = document.getElementById('btn');
      const errBox = document.getElementById('errBox');
      btn.disabled = true; btn.textContent = 'Signing in...'; errBox.style.display = 'none';
      try {
        const res = await fetch('/api/login', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: document.getElementById('user').value.trim(), password: document.getElementById('pass').value })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Login failed');
        window.location.reload();
      } catch (err) {
        errBox.textContent = err.message; errBox.style.display = 'block';
        btn.disabled = false; btn.textContent = 'Sign In';
      }
    }
  </script>
</body>
</html>`;

app.use((req, res, next) => {
  if (isAuthenticated(req)) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Unauthorized' });
  return res.status(200).send(LOGIN_HTML);
});

app.use(express.static(path.join(__dirname, 'public')));

// ==================== Discord Client ====================
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

function getAllStaffRoleIds(cfg) {
  return Array.from(new Set([...(cfg.adminRoleIds || []), ...(cfg.staffRoleIds || [])]));
}

function isAdminMember(member) {
  const cfg = getConfig();
  if (!member) return false;
  if (member.permissions.has(PermissionsBitField.Flags.Administrator) || member.permissions.has(PermissionsBitField.Flags.ManageGuild)) {
    return true;
  }
  return (cfg.adminRoleIds || []).some(id => member.roles.cache.has(id));
}

function isStaffMember(member) {
  const cfg = getConfig();
  if (!member) return false;
  if (isAdminMember(member)) return true;
  return (cfg.staffRoleIds || []).some(id => member.roles.cache.has(id));
}

function isBlacklisted(userId) {
  const cfg = getConfig();
  return (cfg.blacklist || []).find(b => b.userId === userId) || null;
}

function buildPanelPayload(panelCfg, fallbackCategories = []) {
  const embed = new EmbedBuilder()
    .setTitle(panelCfg.panelTitle || '🎫 Support & Assistance Center')
    .setDescription(panelCfg.panelDescription || 'Open a ticket below.')
    .setColor(panelCfg.panelColor || '#06b6d4')
    .setFooter({ text: panelCfg.panelFooter || 'Private Support System' })
    .setTimestamp();

  if (panelCfg.panelThumbnail) {
    try { embed.setThumbnail(panelCfg.panelThumbnail); } catch (e) {}
  }
  if (panelCfg.panelImage) {
    try { embed.setImage(panelCfg.panelImage); } catch (e) {}
  }

  const cats = (panelCfg.categories && panelCfg.categories.length > 0 ? panelCfg.categories : fallbackCategories).slice(0, 25);

  if (panelCfg.panelStyle === 'dropdown') {
    const menu = new StringSelectMenuBuilder()
      .setCustomId('ticket_open_select')
      .setPlaceholder('Select a ticket category...')
      .addOptions(
        cats.map(cat => {
          const opt = {
            label: (cat.label || 'Open Ticket').slice(0, 100),
            value: cat.id,
            description: (cat.welcomeMessage || 'Open a private ticket').slice(0, 100)
          };
          if (cat.emoji) opt.emoji = cat.emoji;
          return opt;
        })
      );
    return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };
  }

  const styleMap = {
    Primary: ButtonStyle.Primary,
    Secondary: ButtonStyle.Secondary,
    Success: ButtonStyle.Success,
    Danger: ButtonStyle.Danger
  };

  const rows = [];
  for (let i = 0; i < Math.min(cats.length, 20); i += 5) {
    const row = new ActionRowBuilder();
    cats.slice(i, i + 5).forEach(cat => {
      const btn = new ButtonBuilder()
        .setCustomId(`ticket_open:${cat.id}`)
        .setLabel(cat.label || 'Open Ticket')
        .setStyle(styleMap[cat.style] || ButtonStyle.Primary);
      if (cat.emoji) {
        try { btn.setEmoji(cat.emoji); } catch (e) {}
      }
      row.addComponents(btn);
    });
    rows.push(row);
  }

  return { embeds: [embed], components: rows };
}

function buildTicketControlRow(claimedById = null, pinned = false) {
  return new ActionRowBuilder().addComponents(
    claimedById
      ? new ButtonBuilder().setCustomId('ticket_unclaim').setLabel('Unclaim Ticket').setEmoji('↩️').setStyle(ButtonStyle.Secondary)
      : new ButtonBuilder().setCustomId('ticket_claim').setLabel('Claim Ticket').setEmoji('✋').setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('ticket_pin_toggle')
      .setLabel(pinned ? 'Unpin' : 'Pin')
      .setEmoji('📌')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('ticket_close_prompt')
      .setLabel('Close Ticket')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Danger)
  );
}

async function applyClaimPermissions(guild, channel, ticket, claimerId) {
  const cfg = getConfig();
  for (const roleId of getAllStaffRoleIds(cfg)) {
    if (guild.roles.cache.has(roleId)) {
      await channel.permissionOverwrites.edit(roleId, {
        ViewChannel: true, SendMessages: false, ReadMessageHistory: true
      }).catch(() => {});
    }
  }
  await channel.permissionOverwrites.edit(claimerId, {
    ViewChannel: true, SendMessages: true, AttachFiles: true, ReadMessageHistory: true
  }).catch(() => {});
  await channel.permissionOverwrites.edit(ticket.creatorId, {
    ViewChannel: true, SendMessages: true, AttachFiles: true, ReadMessageHistory: true
  }).catch(() => {});
  if (cfg.claimedCategoryId && guild.channels.cache.get(cfg.claimedCategoryId)?.type === ChannelType.GuildCategory) {
    await channel.setParent(cfg.claimedCategoryId, { lockPermissions: false }).catch(() => {});
  }
}

async function applyUnclaimPermissions(guild, channel, ticket) {
  const cfg = getConfig();
  for (const roleId of getAllStaffRoleIds(cfg)) {
    if (guild.roles.cache.has(roleId)) {
      await channel.permissionOverwrites.edit(roleId, {
        ViewChannel: true, SendMessages: true, AttachFiles: true, ReadMessageHistory: true
      }).catch(() => {});
    }
  }
  if (ticket.claimedById && ticket.claimedById !== ticket.creatorId && !(ticket.addedUserIds || []).includes(ticket.claimedById)) {
    await channel.permissionOverwrites.delete(ticket.claimedById).catch(() => {});
  }
  const home = cfg.extra?.categoryParents?.[ticket.categoryId] || cfg.ticketCategoryId;
  if (home && guild.channels.cache.get(home)?.type === ChannelType.GuildCategory) {
    await channel.setParent(home, { lockPermissions: false }).catch(() => {});
  }
}

async function refreshTicketControlEmbed(channel, ticket) {
  try {
    if (!ticket.controlMessageId) return;
    const msg = await channel.messages.fetch(ticket.controlMessageId);
    const oldEmbed = msg.embeds[0];
    if (!oldEmbed) return;
    const updatedEmbed = EmbedBuilder.from(oldEmbed).setFields(
      { name: 'Opened By', value: `<@${ticket.creatorId}> (\`${ticket.creatorTag}\`)`, inline: true },
      { name: 'Category', value: ticket.categoryLabel, inline: true },
      { name: 'Claimed By', value: ticket.claimedById ? `<@${ticket.claimedById}>` : 'Unclaimed', inline: true },
      { name: 'Priority', value: ticket.priority || 'Normal', inline: true },
      { name: 'Pinned', value: ticket.pinned ? 'Yes 📌' : 'No', inline: true }
    );
    await msg.edit({ embeds: [updatedEmbed], components: [buildTicketControlRow(ticket.claimedById, ticket.pinned)] });
  } catch (e) {}
}

function findCategoryById(cfg, categoryId) {
  const main = (cfg.categories || []).find(c => c.id === categoryId);
  if (main) return main;
  for (const sp of (cfg.subPanels || [])) {
    const found = (sp.categories || []).find(c => c.id === categoryId);
    if (found) return found;
  }
  return null;
}

function checkTicketRules(cfg, db, user, categoryId) {
  const x = cfg.extra || {};
  if (x.paused) throw new Error('New tickets are closed right now. Please try again later.');
  const days = Number(x.minAccountDays) || 0;
  if (days && Date.now() - user.createdTimestamp < days * 86400000) {
    throw new Error(`Your Discord account must be at least ${days} day(s) old to open a ticket.`);
  }
  const wait = (Number(x.cooldownMinutes) || 0) * 60000;
  const mine = [...Object.values(db.open), ...db.closed].filter(t => t.creatorId === user.id && (cfg.extra?.limitMode !== 'category' || t.categoryId === categoryId));
  const left = wait - (Date.now() - Math.max(0, ...mine.map(t => Date.parse(t.createdAt))));
  if (wait && left > 0) throw new Error(`Please wait ${Math.ceil(left / 60000)} more minute(s) before opening another ticket.`);
}

async function createTicketChannel(guild, user, categoryId, modalAnswers = []) {
  const cfg = getConfig();
  const db = getTicketsDb();

  const bl = isBlacklisted(user.id);
  if (bl) {
    throw new Error(`You are blacklisted from creating tickets. Reason: ${bl.reason || 'No reason provided'}`);
  }

  checkTicketRules(cfg, db, user, categoryId);
  const openList = Object.values(db.open);
  const globalLimit = Math.max(1, Number(cfg.maxOpenGlobal) || 50);
  if (openList.length >= globalLimit) {
    throw new Error(`The server has reached the global limit of ${globalLimit} open tickets. Please wait for a ticket to close.`);
  }

  const userOpenTickets = openList.filter(t => t.creatorId === user.id);
  const limit = Math.max(1, Number(cfg.maxOpenPerUser) || 2);
  if (userOpenTickets.length >= limit) {
    throw new Error(`You already have ${userOpenTickets.length}/${limit} open ticket(s): ${userOpenTickets.map(t => `<#${t.channelId}>`).join(', ')}`);
  }

  const catObj = findCategoryById(cfg, categoryId) || {
    id: 'general',
    label: 'Support',
    emoji: '🎫',
    welcomeMessage: 'A staff member will be with you shortly.'
  };

  db.counter += 1;
  const ticketNum = String(db.counter).padStart(4, '0');
  const cleanUser = user.username.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'user';
  const channelName = `ticket-${ticketNum}-${cleanUser}`;

  const permissionOverwrites = [
    { id: guild.id, deny: [PermissionsBitField.Flags.ViewChannel] },
    {
      id: user.id,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.ReadMessageHistory
      ]
    },
    {
      id: client.user.id,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ManageChannels,
        PermissionsBitField.Flags.ManageMessages,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.ReadMessageHistory
      ]
    }
  ];

  const allRoleIds = getAllStaffRoleIds(cfg);
  allRoleIds.forEach(roleId => {
    if (guild.roles.cache.has(roleId)) {
      permissionOverwrites.push({
        id: roleId,
        allow: [
          PermissionsBitField.Flags.ViewChannel,
          PermissionsBitField.Flags.SendMessages,
          PermissionsBitField.Flags.AttachFiles,
          PermissionsBitField.Flags.ReadMessageHistory
        ]
      });
    }
  });

  const wanted = cfg.extra?.categoryParents?.[categoryId] || cfg.ticketCategoryId;
  const parentCat = wanted && guild.channels.cache.get(wanted)?.type === ChannelType.GuildCategory ? wanted : null;

  const channel = await guild.channels.create({
    name: channelName,
    type: ChannelType.GuildText,
    parent: parentCat,
    topic: `Ticket #${ticketNum} | Creator: ${user.tag} (${user.id}) | Category: ${catObj.label}`,
    permissionOverwrites
  });

  const welcomeEmbed = new EmbedBuilder()
    .setTitle(`${catObj.emoji || '🎫'} Ticket #${ticketNum} — ${catObj.label}`)
    .setDescription(`Hello <@${user.id}>,\n\n${catObj.welcomeMessage}`)
    .addFields(
      { name: 'Opened By', value: `<@${user.id}> (\`${user.tag}\`)`, inline: true },
      { name: 'Category', value: catObj.label, inline: true },
      { name: 'Claimed By', value: 'Unclaimed', inline: true },
      { name: 'Priority', value: 'Normal', inline: true },
      { name: 'Pinned', value: 'No', inline: true }
    )
    .setColor(cfg.panelColor || '#06b6d4')
    .setTimestamp();

  const staffMentions = cfg.pingStaffOnOpen !== false
    ? allRoleIds.filter(id => guild.roles.cache.has(id)).map(id => `<@&${id}>`).join(' ')
    : '';

  const controlMsg = await channel.send({
    content: `<@${user.id}> ${staffMentions}`.trim(),
    embeds: [welcomeEmbed],
    components: [buildTicketControlRow(null, false)]
  });

  if (modalAnswers.length > 0) {
    const ansEmbed = new EmbedBuilder()
      .setTitle('📝 Pre-Ticket Form Responses')
      .setColor('#38bdf8')
      .addFields(modalAnswers.map(a => ({ name: a.q.slice(0, 256), value: (a.a || 'N/A').slice(0, 1024), inline: false })))
      .setTimestamp();
    await channel.send({ embeds: [ansEmbed] });
  }

  db.open[channel.id] = {
    ticketNumber: ticketNum,
    channelId: channel.id,
    channelName: channel.name,
    creatorId: user.id,
    creatorTag: user.tag,
    categoryId: catObj.id,
    categoryLabel: catObj.label,
    claimedById: null,
    claimedByTag: null,
    priority: 'Normal',
    pinned: false,
    addedUserIds: [],
    notes: [],
    modalAnswers,
    controlMessageId: controlMsg.id,
    lastActivityAt: new Date().toISOString(),
    createdAt: new Date().toISOString()
  };
  saveTicketsDb(db);

  addTicketLog('Ticket Created', `Ticket **#${ticketNum}** (${catObj.label}) opened by ${user.tag} in <#${channel.id}>`, user.tag);
  return { channel, ticketNum };
}

async function fetchTranscriptMessages(channel) {
  let allMsgs = [];
  let lastId;
  while (allMsgs.length < 250) {
    const batch = await channel.messages.fetch({ limit: 100, before: lastId });
    if (!batch.size) break;
    allMsgs.push(...batch.values());
    lastId = batch.last().id;
    if (batch.size < 100) break;
  }
  allMsgs.reverse();

  return allMsgs.map(m => ({
    id: m.id,
    authorTag: m.author?.tag || 'Unknown',
    authorId: m.author?.id || '0',
    bot: Boolean(m.author?.bot),
    content: [m.content, ...m.embeds.map(e => [e.title, e.description, ...(e.fields || []).map(f => f.name + ': ' + f.value)].filter(Boolean).join('\n'))].filter(Boolean).join('\n'),
    attachments: Array.from(m.attachments.values()).map(a => a.url),
    timestamp: m.createdAt.toISOString()
  }));
}

async function closeAndArchiveTicket(guild, channel, closedByTag) {
  const cfg = getConfig();
  const db = getTicketsDb();
  const ticket = db.open[channel.id];
  if (!ticket) throw new Error('This channel is not tracked as an active ticket.');

  if (cfg.closedCategoryId && guild.channels.cache.get(cfg.closedCategoryId)?.type === ChannelType.GuildCategory) {
    await channel.setParent(cfg.closedCategoryId, { lockPermissions: false }).catch(() => {});
  }

  const formattedMessages = await fetchTranscriptMessages(channel);
  const shareToken = crypto.randomBytes(32).toString('hex');
  const passcode = String(crypto.randomInt(100000, 1000000));
  const baseUrl = (cfg.publicBaseUrl && !cfg.publicBaseUrl.includes('localhost') ? cfg.publicBaseUrl : 'https://tickets.cappuccinocafe.net').replace(/\/+$/, '');
  const shareUrl = `${baseUrl}/t/${shareToken}`;

  const textTranscript = [
    `=== TICKET #${ticket.ticketNumber} TRANSCRIPT ===`,
    `Server: ${guild.name}`,
    `Category: ${ticket.categoryLabel}`,
    `Priority: ${ticket.priority || 'Normal'}`,
    `Opened By: ${ticket.creatorTag} (${ticket.creatorId})`,
    `Claimed By: ${ticket.claimedByTag || 'Unclaimed'}`,
    `Closed By: ${closedByTag}`,
    `Opened At: ${ticket.createdAt}`,
    `Closed At: ${new Date().toISOString()}`,
    `==========================================\n`,
    ...formattedMessages.map(m => {
      const att = m.attachments.length ? ` [Attachments: ${m.attachments.join(', ')}]` : '';
      return `[${new Date(m.timestamp).toLocaleString()}] ${m.authorTag}: ${m.content}${att}`;
    })
  ].join('\n');

  const archiveRecord = {
    ...ticket,
    closedByTag,
    closedAt: new Date().toISOString(),
    messageCount: formattedMessages.length,
    messages: formattedMessages,
    shareToken,
    passcode,
    shareUrl
  };

  delete db.open[channel.id];
  db.closed.unshift(archiveRecord);
  if (db.closed.length > 300) db.closed = db.closed.slice(0, 300);
  saveTicketsDb(db);

  const fileAttachment = new AttachmentBuilder(Buffer.from(textTranscript, 'utf8'), {
    name: `transcript-${ticket.ticketNumber}-${ticket.creatorTag.replace(/[^a-z0-9]/gi, '_')}.txt`
  });

  const summaryEmbed = new EmbedBuilder()
    .setTitle(`📕 Ticket #${ticket.ticketNumber} Closed`)
    .setColor(0xef4444)
    .addFields(
      { name: 'Opened By', value: `${ticket.creatorTag} (<@${ticket.creatorId}>)`, inline: true },
      { name: 'Closed By', value: closedByTag, inline: true },
      { name: 'Category', value: ticket.categoryLabel, inline: true },
      { name: 'Claimed By', value: ticket.claimedByTag || 'Unclaimed', inline: true },
      { name: 'Priority', value: ticket.priority || 'Normal', inline: true },
      { name: 'Messages Logged', value: String(formattedMessages.length), inline: true }
    )
    .setTimestamp();

  if (cfg.transcriptChannelId) {
    const logCh = guild.channels.cache.get(cfg.transcriptChannelId);
    if (logCh && logCh.isTextBased()) {
      await logCh.send({ embeds: [summaryEmbed], files: [fileAttachment] }).catch(() => {});
    }
  }

  const creatorUser = await client.users.fetch(ticket.creatorId).catch(() => null);
  if (creatorUser) {
    const dmEmbed = EmbedBuilder.from(summaryEmbed);
    const files = [];
    if (cfg.dmHtmlTranscript !== false) {
      dmEmbed.addFields(
        { name: '🌐 HTML Transcript Link', value: shareUrl, inline: false }
      );
    }
    if (cfg.dmTxtTranscript !== false) {
      files.push(new AttachmentBuilder(Buffer.from(textTranscript, 'utf8'), {
        name: `transcript-${ticket.ticketNumber}.txt`
      }));
    }
    await creatorUser.send({ embeds: [dmEmbed], files }).catch(() => {});
  }

  addTicketLog('Ticket Closed', `Ticket **#${ticket.ticketNumber}** (${ticket.categoryLabel}) closed by ${closedByTag} (${formattedMessages.length} msgs)`, closedByTag);

  const delSec = Math.max(0, Number(cfg.autodeleteSeconds ?? 5));
  await channel.send(`🔒 **Ticket closed.** Transcript saved — deleting this channel in ${delSec} second(s)...`).catch(() => {});
  setTimeout(() => channel.delete('Ticket closed').catch(() => {}), delSec * 1000);
}

// Track ticket activity for Autoclose
client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot || !message.guild || message.guild.id !== process.env.GUILD_ID) return;

  const db = getTicketsDb();
  const ticket = db.open[message.channel.id];
  if (ticket) {
    ticket.lastActivityAt = new Date().toISOString();
    saveTicketsDb(db);
  }

  const cfg = getConfig();
  const prefix = cfg.prefix || '!';
  if (!message.content.startsWith(prefix)) return;
  const args = message.content.slice(prefix.length).trim().split(/\s+/);
  const cmd = (args.shift() || '').toLowerCase();

  if (cmd === 'help') {
    return message.reply('🎫 **Commands:** Use `/help` or slash commands like `/panel`, `/add`, `/remove`, `/claim`, `/unclaim`, `/close`, `/rename`, `/priority`, `/transfer`, `/pin`, `/unpin`, `/blacklist`, `/ban`, `/warn`, `/stats`, `/leaderboard`.');
  }
  if (!ticket) return;

  if (cmd === 'close') {
    if (cfg.closePermission === 'staff' && !isStaffMember(message.member)) return message.reply('❌ Only staff can close tickets.');
    await message.reply('🔒 Closing ticket...');
    return closeAndArchiveTicket(message.guild, message.channel, message.author.tag);
  }
  if (cmd === 'claim' && isStaffMember(message.member) && !ticket.claimedById) {
    ticket.claimedById = message.author.id;
    ticket.claimedByTag = message.author.tag;
    saveTicketsDb(db);
    await applyClaimPermissions(message.guild, message.channel, ticket, message.author.id);
    await refreshTicketControlEmbed(message.channel, ticket);
    return message.channel.send(`✋ <@${message.author.id}> claimed this ticket`);
  }
  if (cmd === 'unclaim' && ticket.claimedById && (ticket.claimedById === message.author.id || isAdminMember(message.member))) {
    await applyUnclaimPermissions(message.guild, message.channel, ticket);
    ticket.claimedById = null;
    ticket.claimedByTag = null;
    saveTicketsDb(db);
    await refreshTicketControlEmbed(message.channel, ticket);
    return message.channel.send(`↩️ <@${message.author.id}> unclaimed this ticket`);
  }
});
// Autoclose: warn the opener first, close later
async function checkAutoclose() {
  const hours = Number(getConfig().autocloseHours) || 0;
  const guild = client.guilds.cache.get(process.env.GUILD_ID);
  if (hours <= 0 || !client.isReady() || !guild) return;
  const wait = hours * 60 * 60 * 1000;

  for (const { channelId } of Object.values(getTicketsDb().open)) {
    const db = getTicketsDb();
    const t = db.open[channelId];
    const channel = guild.channels.cache.get(channelId);
    if (!t || !channel || t.pinned) continue;

    const last = new Date(t.lastActivityAt || t.createdAt).getTime();
    if (t.warnedAt && last > t.warnedAt) { delete t.warnedAt; saveTicketsDb(db); }

    if (t.warnedAt) {
      if (Date.now() - t.warnedAt >= wait) await closeAndArchiveTicket(guild, channel, 'Autoclose (no reply)');
    } else if (Date.now() - last >= wait) {
      const closesAt = Math.floor((Date.now() + wait) / 1000);
      await channel.send({
        content: `<@${t.creatorId}>`,
        embeds: [new EmbedBuilder()
          .setTitle('Still need help?')
          .setDescription(`This ticket has been quiet for ${hours} hour(s). Keep it open or close it.\n\nIf nobody replies, it closes <t:${closesAt}:R>.`)
          .setColor(0xf59e0b)],
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('ticket_keep').setLabel('Keep open').setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId('ticket_autoclose_now').setLabel('Close ticket').setStyle(ButtonStyle.Danger)
        )]
      });
      const fresh = getTicketsDb();
      if (fresh.open[channelId]) { fresh.open[channelId].warnedAt = Date.now(); saveTicketsDb(fresh); }
    }
  }
}
setInterval(() => checkAutoclose().catch(console.error), 5 * 60 * 1000);

client.on(Events.InteractionCreate, async i => {
  if (!i.isButton() || !['ticket_keep', 'ticket_autoclose_now'].includes(i.customId)) return;
  const db = getTicketsDb();
  const t = db.open[i.channel.id];
  if (!t) return i.reply({ content: 'Ticket not found.', ephemeral: true });
  if (i.user.id !== t.creatorId && !isStaffMember(i.member)) {
    return i.reply({ content: 'Only the ticket opener or staff can use this.', ephemeral: true });
  }
  if (i.customId === 'ticket_keep') {
    delete t.warnedAt;
    t.lastActivityAt = new Date().toISOString();
    saveTicketsDb(db);
    return i.update({ content: 'Keeping this ticket open.', embeds: [], components: [] });
  }
  if (getConfig().closePermission === 'staff' && !isStaffMember(i.member)) {
    return i.reply({ content: 'Only staff can close tickets.', ephemeral: true });
  }
  await i.update({ content: 'Closing...', embeds: [], components: [] });
  await closeAndArchiveTicket(i.guild, i.channel, i.user.tag);
});

// ==================== 34 Slash Commands ====================
client.once(Events.ClientReady, async () => {
  console.log(`Ticket Bot logged in as ${client.user.tag}`);
  console.log('GUILD_ID:', JSON.stringify(process.env.GUILD_ID), 'Bot is in:', client.guilds.cache.map(g => g.name + ' ' + g.id));
  const guild = client.guilds.cache.get(process.env.GUILD_ID);
  if (!guild) return;
  await guild.channels.fetch();

  const commands = [
    new SlashCommandBuilder().setName('panel').setDescription('Post the main ticket panel').setDefaultMemberPermissions(PermissionsBitField.Flags.ManageGuild),
    new SlashCommandBuilder().setName('add').setDescription('Add a user to this ticket').addUserOption(o => o.setName('user').setDescription('Member').setRequired(true)),
    new SlashCommandBuilder().setName('remove').setDescription('Remove a user from this ticket').addUserOption(o => o.setName('user').setDescription('Member').setRequired(true)),
    new SlashCommandBuilder().setName('transfer').setDescription('Transfer ticket ownership to another user').addUserOption(o => o.setName('user').setDescription('New owner').setRequired(true)),
    new SlashCommandBuilder().setName('claim').setDescription('Claim this ticket'),
    new SlashCommandBuilder().setName('unclaim').setDescription('Unclaim this ticket'),
    new SlashCommandBuilder().setName('forceunclaim').setDescription('Admin: Force unclaim this ticket'),
    new SlashCommandBuilder().setName('close').setDescription('Close and archive this ticket'),
    new SlashCommandBuilder().setName('forceclose').setDescription('Admin: Force close this ticket'),
    new SlashCommandBuilder().setName('delete').setDescription('Instantly delete this ticket channel without archiving'),
    new SlashCommandBuilder().setName('pin').setDescription('Pin this ticket (protects from autoclose)'),
    new SlashCommandBuilder().setName('unpin').setDescription('Unpin this ticket'),
    new SlashCommandBuilder().setName('rename').setDescription('Rename this ticket channel').addStringOption(o => o.setName('name').setDescription('New name').setRequired(true)),
    new SlashCommandBuilder().setName('topic').setDescription('Change this ticket channel topic').addStringOption(o => o.setName('text').setDescription('New topic').setRequired(true)),
    new SlashCommandBuilder().setName('move').setDescription('Move this ticket to another category').addChannelOption(o => o.setName('category').setDescription('Target category').addChannelTypes(ChannelType.GuildCategory).setRequired(true)),
    new SlashCommandBuilder().setName('changetype').setDescription('Change this ticket category type').addStringOption(o => o.setName('category_id').setDescription('Category ID').setRequired(true)),
    new SlashCommandBuilder().setName('priority').setDescription('Set ticket priority').addStringOption(o => o.setName('level').setDescription('Priority').setRequired(true).addChoices({ name: 'Low', value: 'Low' }, { name: 'Normal', value: 'Normal' }, { name: 'High', value: 'High' }, { name: 'Urgent', value: 'Urgent' })),
    new SlashCommandBuilder().setName('alert').setDescription('Ping the ticket creator with a reminder').addStringOption(o => o.setName('message').setDescription('Custom message')),
    new SlashCommandBuilder().setName('note').setDescription('Add an internal staff note').addStringOption(o => o.setName('text').setDescription('Note').setRequired(true)),
    new SlashCommandBuilder().setName('notes').setDescription('View internal staff notes on this ticket'),
    new SlashCommandBuilder().setName('transcript').setDescription('Generate a live .txt transcript snapshot'),
    new SlashCommandBuilder().setName('ticketinfo').setDescription('Show details for this ticket'),
    new SlashCommandBuilder().setName('userinfo').setDescription('Show ticket stats for a user').addUserOption(o => o.setName('user').setDescription('Member').setRequired(true)),
    new SlashCommandBuilder().setName('blacklist').setDescription('Blacklist a user from creating tickets').addUserOption(o => o.setName('user').setDescription('User').setRequired(true)).addStringOption(o => o.setName('reason').setDescription('Reason')),
    new SlashCommandBuilder().setName('unblacklist').setDescription('Remove a user from the ticket blacklist').addUserOption(o => o.setName('user').setDescription('User').setRequired(true)),
    new SlashCommandBuilder().setName('blacklisted').setDescription('List all blacklisted users'),
    new SlashCommandBuilder().setName('autoclose').setDescription('Set global autoclose inactivity hours (0 to disable)').addIntegerOption(o => o.setName('hours').setDescription('Hours').setRequired(true).setMinValue(0).setMaxValue(720)),
    new SlashCommandBuilder().setName('stats').setDescription('View detailed server ticket statistics'),
    new SlashCommandBuilder().setName('staffstats').setDescription('View your personal staff ticket stats'),
    new SlashCommandBuilder().setName('leaderboard').setDescription('Top staff by claimed/closed tickets'),
    new SlashCommandBuilder().setName('ping').setDescription('Check bot latency'),
    new SlashCommandBuilder().setName('help').setDescription('Show all available ticket commands'),
    new SlashCommandBuilder()
      .setName('realban')
      .setDescription('Ban a user from the server and DM them the reason')
      .setDefaultMemberPermissions(PermissionsBitField.Flags.BanMembers)
      .addUserOption(o => o.setName('user').setDescription('User to ban').setRequired(true))
      .addStringOption(o => o.setName('reason').setDescription('Reason for the ban'))
      .addIntegerOption(o => o.setName('delete_days').setDescription('Delete message history (0-7 days)').setMinValue(0).setMaxValue(7)),
    new SlashCommandBuilder()
      .setName('warn')
      .setDescription('Warn a user and DM them the reason')
      .setDefaultMemberPermissions(PermissionsBitField.Flags.ModerateMembers)
      .addUserOption(o => o.setName('user').setDescription('User to warn').setRequired(true))
      .addStringOption(o => o.setName('reason').setDescription('Reason for the warning').setRequired(true))
  , new SlashCommandBuilder().setName('ban').setDescription('Joke ban, does not actually ban').setDefaultMemberPermissions(PermissionsBitField.Flags.ModerateMembers).addUserOption(o => o.setName('user').setDescription('Victim').setRequired(true))
  ].map(c => c.toJSON());

  const rest = new REST({ version: '10' }).setToken(process.env.BOT_TOKEN);
  await rest.put(Routes.applicationGuildCommands(client.user.id, guild.id), { body: commands })
    .then(() => console.log(`Registered ${commands.length} slash commands!`))
    .catch(err => console.warn('Slash command registration warning:', err.message));
});

async function handleOpenTicketTrigger(interaction, categoryId) {
  const cfg = getConfig();
  const catObj = findCategoryById(cfg, categoryId);

  if (catObj && catObj.modalEnabled && Array.isArray(catObj.modalQuestions) && catObj.modalQuestions.length > 0) {
    const modal = new ModalBuilder()
      .setCustomId(`ticket_modal:${categoryId}`)
      .setTitle(`${catObj.label || 'Open Ticket'}`.slice(0, 45));

    catObj.modalQuestions.slice(0, 5).forEach((q, i) => {
      const input = new TextInputBuilder()
        .setCustomId(`q_${i}`)
        .setLabel(q.slice(0, 45))
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true);
      modal.addComponents(new ActionRowBuilder().addComponents(input));
    });
    return interaction.showModal(modal);
  }

  await interaction.deferReply({ ephemeral: true });
  const { channel, ticketNum } = await createTicketChannel(interaction.guild, interaction.user, categoryId);
  return interaction.editReply(`✅ Ticket **#${ticketNum}** created: <#${channel.id}>`);
}

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (!interaction.guild || interaction.guild.id !== process.env.GUILD_ID) return;

    // Select Menu (Dropdown Panel)
    if (interaction.isStringSelectMenu() && interaction.customId === 'ticket_open_select') {
      return await handleOpenTicketTrigger(interaction, interaction.values[0]);
    }

    // Modal Submit
    if (interaction.isModalSubmit() && interaction.customId.startsWith('ticket_modal:')) {
      const catId = interaction.customId.split(':')[1];
      const cfg = getConfig();
      const catObj = findCategoryById(cfg, catId);
      const questions = (catObj?.modalQuestions || []).slice(0, 5);
      const answers = questions.map((q, i) => ({ q, a: interaction.fields.getTextInputValue(`q_${i}`) }));
      await interaction.deferReply({ ephemeral: true });
      const { channel, ticketNum } = await createTicketChannel(interaction.guild, interaction.user, catId, answers);
      return interaction.editReply(`✅ Ticket **#${ticketNum}** created: <#${channel.id}>`);
    }

    // Slash Commands
    if (interaction.isChatInputCommand()) {
      const cmd = interaction.commandName;
      const cfg = getConfig();
      const db = getTicketsDb();

      if (cmd === 'ban') {
        const u = interaction.options.getUser('user', true);
        const reasons = [
          'Typed "hi" with no follow-up plan. Investigators are still shaken.',
          'CRIMES AGAINST CONVERSATION. The evidence was too boring to review twice.',
          'Caught in possession of zero good jokes with intent to share them.',
          'Their messages were being used to put the other bots to sleep.',
          'Said "wait I have a funny story". They did not.',
          'Excessive yapping in a no-yapping zone. Third offence today.'
        ];
        const reason = reasons[Math.floor(Math.random() * reasons.length)];
        // FAKE BAN DM
        u.send('\u{1F528} **You have been banned from ' + interaction.guild.name + '.**\n**Reason:** ' + reason + '\n-# jk, this is a joke. You were not actually banned.').catch(() => {});
        return interaction.reply({ content: `🔨 **${u.username} has been banned from the server.**\n**Reason:** ${reason}\n-# jk, nobody was actually banned`, allowedMentions: { parse: [] } });
      }

      if (cmd === 'roast') {
        const u = interaction.options.getUser('user');
        const lines = [
          'YOU. Yes, you. Whatever you were about to type, DON\'T. We\'ve all been through enough.',
          'You have the confidence of a main character and the screen time of a background chair.',
          'I checked your vibe and it came back "please try again later".',
          'Your best idea is still loading, and the progress bar is moving backwards.',
          'SCIENTISTS ARE BAFFLED. How can one person say so much and contribute so little?',
          'You\'re like a group chat notification at 3am: unwanted, loud, and somehow still going.',
          'If overthinking burned calories you still wouldn\'t lose any, because there\'s no thinking.',
          'You bring a lot to the table. Mostly crumbs.',
          'Your Wi-Fi has stronger signals of intelligent life.',
          'I\'d roast you harder, but the fire department asked me to leave something for next time.'
        ];
        const line = lines[Math.floor(Math.random() * lines.length)];
        return interaction.reply({ content: u ? `<@${u.id}> ${line}` : line, allowedMentions: { users: u ? [u.id] : [] } });
      }

      if (cmd === 'ping') return interaction.reply({ content: `🏓 Pong! **${client.ws.ping}ms**`, ephemeral: true });
      if (cmd === 'help') return interaction.reply({ content: '🎫 **34 Slash Commands Ready:** `/panel`, `/add`, `/remove`, `/transfer`, `/claim`, `/unclaim`, `/forceunclaim`, `/close`, `/forceclose`, `/delete`, `/pin`, `/unpin`, `/rename`, `/topic`, `/move`, `/changetype`, `/priority`, `/alert`, `/note`, `/notes`, `/transcript`, `/ticketinfo`, `/userinfo`, `/blacklist`, `/unblacklist`, `/blacklisted`, `/autoclose`, `/stats`, `/staffstats`, `/leaderboard`, `/ban`, `/warn`, `/ping`, `/help`', ephemeral: true });

      if (cmd === 'panel') {
        const sent = await interaction.channel.send(buildPanelPayload(cfg));
        cfg.panelChannelId = interaction.channel.id;
        cfg.panelMessageId = sent.id;
        saveConfig(cfg);
        return interaction.reply({ content: '✅ Ticket panel posted! Dashboard edits will update this message automatically.', ephemeral: true });
      }

      if (cmd === 'stats') {
        const openArr = Object.values(db.open);
        const totalMsgs = db.closed.reduce((s, t) => s + (t.messageCount || 0), 0);
        const embed = new EmbedBuilder()
          .setTitle('📊 Ticket System Statistics')
          .setColor('#06b6d4')
          .addFields(
            { name: 'Open Tickets', value: String(openArr.length), inline: true },
            { name: 'Claimed Now', value: String(openArr.filter(t => t.claimedById).length), inline: true },
            { name: 'Pinned Now', value: String(openArr.filter(t => t.pinned).length), inline: true },
            { name: 'Closed Archived', value: String(db.closed.length), inline: true },
            { name: 'Blacklisted Users', value: String((cfg.blacklist || []).length), inline: true },
            { name: 'Messages Logged', value: String(totalMsgs), inline: true }
          )
          .setTimestamp();
        return interaction.reply({ embeds: [embed], ephemeral: true });
      }

      if (cmd === 'leaderboard') {
        const counts = {};
        db.closed.forEach(t => { if (t.claimedByTag) counts[t.claimedByTag] = (counts[t.claimedByTag] || 0) + 1; });
        const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 10);
        return interaction.reply({ content: top.length ? `🏆 **Top Staff (Claimed Tickets)**\n${top.map(([u, c], i) => `${i + 1}. **${u}** — ${c}`).join('\n')}` : 'No leaderboard data yet.', ephemeral: true });
      }

      if (cmd === 'staffstats') {
        const claimed = db.closed.filter(t => t.claimedById === interaction.user.id).length;
        const closed = db.closed.filter(t => t.closedByTag === interaction.user.tag).length;
        return interaction.reply({ content: `📈 **Your Staff Stats:** Claimed **${claimed}** • Closed **${closed}**`, ephemeral: true });
      }

      if (cmd === 'userinfo') {
        const u = interaction.options.getUser('user', true);
        const openC = Object.values(db.open).filter(t => t.creatorId === u.id).length;
        const closedC = db.closed.filter(t => t.creatorId === u.id).length;
        return interaction.reply({ content: `👤 **${u.tag}** — Open: **${openC}** • Closed: **${closedC}** • Blacklisted: **${isBlacklisted(u.id) ? 'Yes' : 'No'}**`, ephemeral: true });
      }

      if (cmd === 'blacklisted') {
        if (!isStaffMember(interaction.member)) return interaction.reply({ content: '❌ Staff only.', ephemeral: true });
        const list = cfg.blacklist || [];
        return interaction.reply({ content: list.length ? list.map(b => `• <@${b.userId}> — ${b.reason || 'No reason'}`).join('\n') : 'No blacklisted users.', ephemeral: true });
      }

      if (cmd === 'blacklist') {
        if (!isAdminMember(interaction.member)) return interaction.reply({ content: '❌ Admins only.', ephemeral: true });
        const u = interaction.options.getUser('user', true);
        const reason = interaction.options.getString('reason') || 'No reason provided';
        cfg.blacklist = (cfg.blacklist || []).filter(b => b.userId !== u.id);
        cfg.blacklist.push({ userId: u.id, tag: u.tag, reason, addedBy: interaction.user.tag, addedAt: new Date().toISOString() });
        saveConfig(cfg);
        addTicketLog('User Blacklisted', `<@${u.id}> (${u.tag}) blacklisted. Reason: ${reason}`, interaction.user.tag);
        return interaction.reply({ content: `⛔ Blacklisted <@${u.id}> from creating tickets.` });
      }

      if (cmd === 'unblacklist') {
        if (!isAdminMember(interaction.member)) return interaction.reply({ content: '❌ Admins only.', ephemeral: true });
        const u = interaction.options.getUser('user', true);
        cfg.blacklist = (cfg.blacklist || []).filter(b => b.userId !== u.id);
        saveConfig(cfg);
        addTicketLog('User Unblacklisted', `<@${u.id}> (${u.tag}) removed from blacklist.`, interaction.user.tag);
        return interaction.reply({ content: `✅ Removed <@${u.id}> from the blacklist.` });
      }

      if (cmd === 'autoclose') {
        if (!isAdminMember(interaction.member)) return interaction.reply({ content: '❌ Admins only.', ephemeral: true });
        cfg.autocloseHours = interaction.options.getInteger('hours', true);
        saveConfig(cfg);
        return interaction.reply({ content: `⏰ Autoclose set to **${cfg.autocloseHours} hour(s)** (0 = disabled).` });
      }

      if (cmd === 'realban') {
        if (!interaction.member.permissions.has(PermissionsBitField.Flags.BanMembers)) {
          return interaction.reply({ content: '❌ You need **Ban Members** permission to use this command.', ephemeral: true });
        }
        const targetUser = interaction.options.getUser('user', true);
        const reason = interaction.options.getString('reason') || 'No reason provided';
        const deleteDays = interaction.options.getInteger('delete_days') || 0;

        if (targetUser.id === interaction.user.id) {
          return interaction.reply({ content: '❌ You cannot ban yourself.', ephemeral: true });
        }
        if (targetUser.id === client.user.id) {
          return interaction.reply({ content: '❌ You cannot ban the bot.', ephemeral: true });
        }

        const targetMember = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
        if (targetMember && !targetMember.bannable) {
          return interaction.reply({ content: '❌ I cannot ban this user (their role is higher than mine or they are the server owner).', ephemeral: true });
        }

        const dmEmbed = new EmbedBuilder()
          .setTitle(`🔨 You were banned from ${interaction.guild.name}`)
          .setColor(0xef4444)
          .addFields(
            { name: 'Reason', value: reason, inline: false },
            { name: 'Banned By', value: interaction.user.tag, inline: true }
          )
          .setTimestamp();
        const dmSent = await targetUser.send({ embeds: [dmEmbed] }).then(() => true).catch(() => false);

        await interaction.guild.members.ban(targetUser.id, {
          reason: `${reason} | By ${interaction.user.tag}`,
          deleteMessageSeconds: deleteDays * 86400
        });

        addTicketLog('User Banned', `${targetUser.tag} (${targetUser.id}) banned. Reason: ${reason}`, interaction.user.tag);
        return interaction.reply({
          content: `🔨 Banned **${targetUser.tag}**.\n**Reason:** ${reason}\n${dmSent ? '📩 DM sent to user.' : '⚠️ Could not DM user (DMs closed).'}`
        });
      }

      if (cmd === 'warn') {
        if (!interaction.member.permissions.has(PermissionsBitField.Flags.ModerateMembers) && !isStaffMember(interaction.member)) {
          return interaction.reply({ content: '❌ You need **Moderate Members** permission (or Staff role) to warn users.', ephemeral: true });
        }
        const targetUser = interaction.options.getUser('user', true);
        const reason = interaction.options.getString('reason', true);

        const dmEmbed = new EmbedBuilder()
          .setTitle(`⚠️ Warning in ${interaction.guild.name}`)
          .setColor(0xf59e0b)
          .addFields(
            { name: 'Reason', value: reason, inline: false },
            { name: 'Warned By', value: interaction.user.tag, inline: true }
          )
          .setTimestamp();
        const dmSent = await targetUser.send({ embeds: [dmEmbed] }).then(() => true).catch(() => false);

        addTicketLog('User Warned', `${targetUser.tag} (${targetUser.id}) warned. Reason: ${reason}`, interaction.user.tag);
        return interaction.reply({
          content: `⚠️ Warned **${targetUser.tag}**.\n**Reason:** ${reason}\n${dmSent ? '📩 DM sent to user.' : '⚠️ Could not DM user (DMs closed).'}`
        });
      }

      const ticket = db.open[interaction.channel.id];
      if (!ticket) return interaction.reply({ content: '❌ This command can only be used inside an active ticket channel.', ephemeral: true });

      if (cmd === 'close') {
        if (cfg.closePermission === 'staff' && !isStaffMember(interaction.member)) {
          return interaction.reply({ content: '❌ Only support staff or admins can close tickets.', ephemeral: true });
        }
        await interaction.reply('🔒 Closing ticket and archiving transcript...');
        return closeAndArchiveTicket(interaction.guild, interaction.channel, interaction.user.tag);
      }

      if (!isStaffMember(interaction.member)) return interaction.reply({ content: '❌ Only support staff or admins can use this command.', ephemeral: true });

      if (cmd === 'forceclose') {
        if (!isAdminMember(interaction.member)) return interaction.reply({ content: '❌ Admins only.', ephemeral: true });
        await interaction.reply('🔒 Force closing ticket...');
        return closeAndArchiveTicket(interaction.guild, interaction.channel, `${interaction.user.tag} (Forced)`);
      }

      if (cmd === 'delete') {
        if (!isAdminMember(interaction.member)) return interaction.reply({ content: '❌ Admins only.', ephemeral: true });
        delete db.open[interaction.channel.id];
        saveTicketsDb(db);
        addTicketLog('Ticket Deleted', `Ticket **#${ticket.ticketNumber}** deleted without archiving.`, interaction.user.tag);
        await interaction.reply('🗑 Deleting ticket channel...');
        return setTimeout(() => interaction.channel.delete('Ticket deleted').catch(() => {}), 2000);
      }

      if (cmd === 'add') {
        const target = interaction.options.getUser('user', true);
        await interaction.channel.permissionOverwrites.edit(target.id, { ViewChannel: true, SendMessages: true, AttachFiles: true, ReadMessageHistory: true });
        ticket.addedUserIds = Array.from(new Set([...(ticket.addedUserIds || []), target.id]));
        saveTicketsDb(db);
        addTicketLog('User Added', `<@${target.id}> added to Ticket #${ticket.ticketNumber}`, interaction.user.tag);
        return interaction.reply(`✅ Added <@${target.id}> to this ticket.`);
      }

      if (cmd === 'remove') {
        const target = interaction.options.getUser('user', true);
        if (target.id === ticket.creatorId) return interaction.reply({ content: '❌ Cannot remove the ticket creator.', ephemeral: true });
        await interaction.channel.permissionOverwrites.delete(target.id);
        ticket.addedUserIds = (ticket.addedUserIds || []).filter(id => id !== target.id);
        saveTicketsDb(db);
        addTicketLog('User Removed', `<@${target.id}> removed from Ticket #${ticket.ticketNumber}`, interaction.user.tag);
        return interaction.reply(`🚫 Removed <@${target.id}> from this ticket.`);
      }

      if (cmd === 'transfer') {
        const target = interaction.options.getUser('user', true);
        ticket.creatorId = target.id;
        ticket.creatorTag = target.tag;
        saveTicketsDb(db);
        await interaction.channel.permissionOverwrites.edit(target.id, { ViewChannel: true, SendMessages: true, AttachFiles: true, ReadMessageHistory: true });
        await refreshTicketControlEmbed(interaction.channel, ticket);
        addTicketLog('Ownership Transferred', `Ticket #${ticket.ticketNumber} transferred to ${target.tag}`, interaction.user.tag);
        return interaction.reply(`🔁 Ticket ownership transferred to <@${target.id}>.`);
      }

      if (cmd === 'claim') {
        if (ticket.claimedById) return interaction.reply({ content: `❌ Already claimed by <@${ticket.claimedById}>.`, ephemeral: true });
        ticket.claimedById = interaction.user.id;
        ticket.claimedByTag = interaction.user.tag;
        saveTicketsDb(db);
        await applyClaimPermissions(interaction.guild, interaction.channel, ticket, interaction.user.id);
        await refreshTicketControlEmbed(interaction.channel, ticket);
        addTicketLog('Ticket Claimed', `Ticket #${ticket.ticketNumber} claimed by ${interaction.user.tag}`, interaction.user.tag);
        return interaction.reply(`✋ <@${interaction.user.id}> claimed this ticket`);
      }

      if (cmd === 'unclaim' || cmd === 'forceunclaim') {
        if (!ticket.claimedById) return interaction.reply({ content: '❌ Not claimed.', ephemeral: true });
        if (cmd === 'unclaim' && ticket.claimedById !== interaction.user.id && !isAdminMember(interaction.member)) {
          return interaction.reply({ content: `❌ Only <@${ticket.claimedById}> or an Admin can unclaim this ticket.`, ephemeral: true });
        }
        if (cmd === 'forceunclaim' && !isAdminMember(interaction.member)) return interaction.reply({ content: '❌ Admins only.', ephemeral: true });
        await applyUnclaimPermissions(interaction.guild, interaction.channel, ticket);
        ticket.claimedById = null;
        ticket.claimedByTag = null;
        saveTicketsDb(db);
        await refreshTicketControlEmbed(interaction.channel, ticket);
        addTicketLog('Ticket Unclaimed', `Ticket #${ticket.ticketNumber} unclaimed by ${interaction.user.tag}`, interaction.user.tag);
        return interaction.reply(`↩️ <@${interaction.user.id}> unclaimed this ticket`);
      }

      if (cmd === 'pin' || cmd === 'unpin') {
        ticket.pinned = cmd === 'pin';
        saveTicketsDb(db);
        await refreshTicketControlEmbed(interaction.channel, ticket);
        return interaction.reply(ticket.pinned ? '📌 Ticket pinned (exempt from autoclose).' : '📌 Ticket unpinned.');
      }

      if (cmd === 'rename') {
        const raw = interaction.options.getString('name', true).toLowerCase().replace(/[^a-z0-9-_]/g, '-').slice(0, 90);
        await interaction.channel.setName(raw || ticket.channelName);
        ticket.channelName = interaction.channel.name;
        saveTicketsDb(db);
        return interaction.reply(`✏️ Renamed to **#${interaction.channel.name}**.`);
      }

      if (cmd === 'topic') {
        const text = interaction.options.getString('text', true).slice(0, 1000);
        await interaction.channel.setTopic(text);
        return interaction.reply('📝 Updated channel topic.');
      }

      if (cmd === 'move') {
        const cat = interaction.options.getChannel('category', true);
        await interaction.channel.setParent(cat.id, { lockPermissions: false });
        return interaction.reply(`📂 Moved ticket to **${cat.name}**.`);
      }

      if (cmd === 'changetype') {
        const newCatId = interaction.options.getString('category_id', true);
        const found = findCategoryById(cfg, newCatId);
        if (!found) return interaction.reply({ content: '❌ Category ID not found.', ephemeral: true });
        ticket.categoryId = found.id;
        ticket.categoryLabel = found.label;
        saveTicketsDb(db);
        await refreshTicketControlEmbed(interaction.channel, ticket);
        return interaction.reply(`🏷 Changed ticket type to **${found.label}**.`);
      }

      if (cmd === 'priority') {
        const level = interaction.options.getString('level', true);
        ticket.priority = level;
        saveTicketsDb(db);
        await refreshTicketControlEmbed(interaction.channel, ticket);
        return interaction.reply(`🚦 Priority set to **${level}**.`);
      }

      if (cmd === 'alert') {
        const msg = interaction.options.getString('message') || 'Friendly reminder — we are waiting on your response!';
        return interaction.reply({ content: `🔔 <@${ticket.creatorId}> — ${msg}` });
      }

      if (cmd === 'note') {
        const text = interaction.options.getString('text', true);
        ticket.notes = ticket.notes || [];
        ticket.notes.push({ authorTag: interaction.user.tag, text, at: new Date().toISOString() });
        saveTicketsDb(db);
        return interaction.reply({ content: `📝 Note saved: *${text}*`, ephemeral: true });
      }

      if (cmd === 'notes') {
        const notes = ticket.notes || [];
        return interaction.reply({ content: notes.length ? notes.map(n => `• **${n.authorTag}:** ${n.text}`).join('\n') : 'No internal notes yet.', ephemeral: true });
      }

      if (cmd === 'ticketinfo') {
        return interaction.reply({
          content: `**Ticket #${ticket.ticketNumber}**\nOwner: <@${ticket.creatorId}>\nCategory: ${ticket.categoryLabel}\nPriority: ${ticket.priority || 'Normal'}\nClaimed By: ${ticket.claimedByTag || 'Unclaimed'}\nPinned: ${ticket.pinned ? 'Yes' : 'No'}`,
          ephemeral: true
        });
      }

      if (cmd === 'transcript') {
        await interaction.deferReply({ ephemeral: true });
        const msgs = await fetchTranscriptMessages(interaction.channel);
        const txt = msgs.map(m => `[${new Date(m.timestamp).toLocaleString()}] ${m.authorTag}: ${m.content}`).join('\n');
        const att = new AttachmentBuilder(Buffer.from(txt || 'No messages', 'utf8'), { name: `snapshot-${ticket.ticketNumber}.txt` });
        return interaction.editReply({ content: `📄 Snapshot of **${msgs.length}** messages:`, files: [att] });
      }
    }

    // Buttons
    if (interaction.isButton()) {
      if (interaction.customId.startsWith('ticket_open:')) {
        return await handleOpenTicketTrigger(interaction, interaction.customId.split(':')[1]);
      }

      if (interaction.customId === 'ticket_pin_toggle') {
        if (!isStaffMember(interaction.member)) return interaction.reply({ content: '❌ Staff only.', ephemeral: true });
        const db = getTicketsDb();
        const ticket = db.open[interaction.channel.id];
        if (!ticket) return interaction.reply({ content: '❌ Ticket not found.', ephemeral: true });
        ticket.pinned = !ticket.pinned;
        saveTicketsDb(db);
        await interaction.deferUpdate();
        await refreshTicketControlEmbed(interaction.channel, ticket);
        return;
      }

      if (interaction.customId === 'ticket_claim') {
        if (!isStaffMember(interaction.member)) return interaction.reply({ content: '❌ Only support staff or admins can claim tickets.', ephemeral: true });
        const db = getTicketsDb();
        const ticket = db.open[interaction.channel.id];
        if (!ticket) return interaction.reply({ content: '❌ Ticket record not found.', ephemeral: true });
        if (ticket.claimedById) return interaction.reply({ content: `❌ Already claimed by <@${ticket.claimedById}>.`, ephemeral: true });

        ticket.claimedById = interaction.user.id;
        ticket.claimedByTag = interaction.user.tag;
        saveTicketsDb(db);
        await interaction.deferUpdate();
        await applyClaimPermissions(interaction.guild, interaction.channel, ticket, interaction.user.id);
        await refreshTicketControlEmbed(interaction.channel, ticket);
        addTicketLog('Ticket Claimed', `Ticket #${ticket.ticketNumber} claimed by ${interaction.user.tag}`, interaction.user.tag);
        await interaction.channel.send(`✋ <@${interaction.user.id}> claimed this ticket`);
        return;
      }

      if (interaction.customId === 'ticket_unclaim') {
        const db = getTicketsDb();
        const ticket = db.open[interaction.channel.id];
        if (!ticket || !ticket.claimedById) return interaction.reply({ content: '❌ This ticket is not claimed.', ephemeral: true });
        if (ticket.claimedById !== interaction.user.id && !isAdminMember(interaction.member)) {
          return interaction.reply({ content: `❌ Only <@${ticket.claimedById}> or an Admin can unclaim it.`, ephemeral: true });
        }
        await interaction.deferUpdate();
        await applyUnclaimPermissions(interaction.guild, interaction.channel, ticket);
        ticket.claimedById = null;
        ticket.claimedByTag = null;
        saveTicketsDb(db);
        await refreshTicketControlEmbed(interaction.channel, ticket);
        addTicketLog('Ticket Unclaimed', `Ticket #${ticket.ticketNumber} unclaimed by ${interaction.user.tag}`, interaction.user.tag);
        await interaction.channel.send(`↩️ <@${interaction.user.id}> unclaimed this ticket`);
        return;
      }

      if (interaction.customId === 'ticket_close_prompt') {
        const cfg = getConfig();
        if (cfg.closePermission === 'staff' && !isStaffMember(interaction.member)) {
          return interaction.reply({ content: '❌ Only support staff or admins can close tickets.', ephemeral: true });
        }
        const confirmRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('ticket_close_confirm').setLabel('Confirm Close & Save Transcript').setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId('ticket_close_cancel').setLabel('Cancel').setStyle(ButtonStyle.Secondary)
        );
        return interaction.reply({ content: 'Are you sure you want to close this ticket and archive its transcript?', components: [confirmRow], ephemeral: true });
      }

      if (interaction.customId === 'ticket_close_cancel') return interaction.update({ content: 'Close cancelled.', components: [] });

      if (interaction.customId === 'ticket_close_confirm') {
        const cfg = getConfig();
        if (cfg.closePermission === 'staff' && !isStaffMember(interaction.member)) {
          return interaction.update({ content: '❌ Only support staff or admins can close tickets.', components: [] });
        }
        await interaction.update({ content: 'Closing ticket and generating transcript...', components: [] });
        await closeAndArchiveTicket(interaction.guild, interaction.channel, interaction.user.tag);
      }
    }
  } catch (err) {
    if (interaction.deferred || interaction.replied) await interaction.editReply(`❌ ${err.message}`).catch(() => {});
    else await interaction.reply({ content: `❌ ${err.message}`, ephemeral: true }).catch(() => {});
  }
});

// ==================== Web Dashboard API ====================
app.get('/api/state', (req, res) => {
  const guild = client.guilds.cache.get(process.env.GUILD_ID);
  if (!guild) return res.status(503).json({ error: 'Guild not ready yet' });

  const cfg = getConfig();
  const db = getTicketsDb();
  const logs = getLogsDb();

  let dirty = false;
  Object.keys(db.open).forEach(chId => {
    if (!guild.channels.cache.has(chId)) {
      delete db.open[chId];
      dirty = true;
    }
  });
  if (dirty) saveTicketsDb(db);

  const categories = guild.channels.cache.filter(c => c.type === ChannelType.GuildCategory).sort((a, b) => a.rawPosition - b.rawPosition).map(c => ({ id: c.id, name: c.name }));
  const textChannels = guild.channels.cache.filter(c => c.type === ChannelType.GuildText).sort((a, b) => a.rawPosition - b.rawPosition).map(c => ({ id: c.id, name: c.name, category: c.parent ? c.parent.name : 'No Category' }));
  const roles = guild.roles.cache.filter(r => r.id !== guild.id && !r.managed).sort((a, b) => b.position - a.position).map(r => ({ id: r.id, name: r.name, color: r.hexColor === '#000000' ? '#38bdf8' : r.hexColor }));

  res.json({
    guildName: guild.name,
    botTag: client.user?.tag || 'Ticket Bot',
    config: cfg,
    openTickets: Object.values(db.open).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    closedTickets: db.closed.map(({ messages, ...meta }) => meta),
    logs: logs.slice(0, 100),
    categories,
    textChannels,
    roles
  });
});

app.post('/api/config', async (req, res) => {
  const current = getConfig();
  const b = req.body || {};
  const updated = {
    ...current,
    language: b.language || current.language || 'en',
    prefix: (b.prefix || current.prefix || '!').slice(0, 3),
    panelTitle: (b.panelTitle || '').trim() || current.panelTitle,
    panelDescription: (b.panelDescription || '').trim() || current.panelDescription,
    panelColor: b.panelColor || '#06b6d4',
    panelFooter: (b.panelFooter ?? current.panelFooter).trim(),
    panelThumbnail: (b.panelThumbnail || '').trim(),
    panelImage: (b.panelImage || '').trim(),
    panelStyle: b.panelStyle === 'dropdown' ? 'dropdown' : 'buttons',
    ticketCategoryId: b.ticketCategoryId || '',
    claimedCategoryId: b.claimedCategoryId || '',
    closedCategoryId: b.closedCategoryId || '',
    transcriptChannelId: b.transcriptChannelId || '',
    logChannelId: b.logChannelId || '',
    adminRoleIds: Array.isArray(b.adminRoleIds) ? b.adminRoleIds : current.adminRoleIds,
    staffRoleIds: Array.isArray(b.staffRoleIds) ? b.staffRoleIds : current.staffRoleIds,
    closePermission: b.closePermission === 'staff' ? 'staff' : 'anyone',
    maxOpenPerUser: Math.max(1, Number(b.maxOpenPerUser) || 2),
    maxOpenGlobal: Math.max(1, Number(b.maxOpenGlobal) || 50),
    autocloseHours: Math.max(0, Number(b.autocloseHours) || 0),
    autodeleteSeconds: Math.max(0, Number(b.autodeleteSeconds ?? 5)),
    pingStaffOnOpen: b.pingStaffOnOpen !== false,
    dmHtmlTranscript: b.dmHtmlTranscript !== false,
    dmTxtTranscript: b.dmTxtTranscript !== false,
    publicBaseUrl: (b.publicBaseUrl || '').trim(),
    blacklist: Array.isArray(b.blacklist) ? b.blacklist : current.blacklist,
    subPanels: Array.isArray(b.subPanels) ? b.subPanels : current.subPanels,
    categories: Array.isArray(b.categories) && b.categories.length > 0
      ? b.categories.map((c, idx) => ({
          id: (c.id || `cat_${idx}_${Date.now()}`).replace(/[^a-z0-9_-]/gi, '_').toLowerCase(),
          label: (c.label || 'Support').trim(),
          emoji: (c.emoji || '🎫').trim(),
          style: ['Primary', 'Secondary', 'Success', 'Danger'].includes(c.style) ? c.style : 'Primary',
          welcomeMessage: (c.welcomeMessage || 'A staff member will assist you shortly.').trim(),
          modalEnabled: Boolean(c.modalEnabled),
          modalQuestions: Array.isArray(c.modalQuestions) ? c.modalQuestions.filter(Boolean).slice(0, 5) : []
        }))
      : current.categories
  };
  saveConfig(updated);

  let panelEdited = false;
  if (updated.panelChannelId && updated.panelMessageId) {
    try {
      const guild = client.guilds.cache.get(process.env.GUILD_ID);
      const ch = guild?.channels.cache.get(updated.panelChannelId);
      if (ch && ch.isTextBased()) {
        const msg = await ch.messages.fetch(updated.panelMessageId);
        if (msg) {
          await msg.edit(buildPanelPayload(updated));
          panelEdited = true;
        }
      }
    } catch (e) {}
  }

  res.json({ success: true, config: updated, panelEdited });
});

app.post('/api/panel/send', async (req, res) => {
  const guild = client.guilds.cache.get(process.env.GUILD_ID);
  if (!guild) return res.status(503).json({ error: 'Guild not ready' });

  const channel = guild.channels.cache.get(req.body.channelId);
  if (!channel || !channel.isTextBased()) return res.status(404).json({ error: 'Target text channel not found.' });

  try {
    const cfg = getConfig();
    const sent = await channel.send(buildPanelPayload(cfg));
    cfg.panelChannelId = channel.id;
    cfg.panelMessageId = sent.id;
    saveConfig(cfg);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/tickets/:channelId/close', async (req, res) => {
  const guild = client.guilds.cache.get(process.env.GUILD_ID);
  if (!guild) return res.status(503).json({ error: 'Guild not ready' });
  const channel = guild.channels.cache.get(req.params.channelId);
  if (!channel) return res.status(404).json({ error: 'Ticket channel not found.' });
  try {
    await closeAndArchiveTicket(guild, channel, 'Staff Web Dashboard');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/tickets/reopen/:ticketNumber', async (req, res) => {
  const guild = client.guilds.cache.get(process.env.GUILD_ID);
  if (!guild) return res.status(503).json({ error: 'Guild not ready' });
  const db = getTicketsDb();
  const idx = db.closed.findIndex(t => t.ticketNumber === req.params.ticketNumber);
  if (idx === -1) return res.status(404).json({ error: 'Closed ticket not found.' });

  const old = db.closed[idx];
  const ageDays = (Date.now() - new Date(old.closedAt).getTime()) / (1000 * 60 * 60 * 24);
  if (ageDays > 20) return res.status(400).json({ error: 'Tickets older than 20 days cannot be reopened.' });

  try {
    const cfg = getConfig();
    const permissionOverwrites = [
      { id: guild.id, deny: [PermissionsBitField.Flags.ViewChannel] },
      { id: old.creatorId, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.AttachFiles, PermissionsBitField.Flags.ReadMessageHistory] },
      { id: client.user.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ManageChannels, PermissionsBitField.Flags.ManageMessages, PermissionsBitField.Flags.AttachFiles, PermissionsBitField.Flags.ReadMessageHistory] }
    ];
    getAllStaffRoleIds(cfg).forEach(roleId => {
      if (guild.roles.cache.has(roleId)) permissionOverwrites.push({ id: roleId, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.AttachFiles, PermissionsBitField.Flags.ReadMessageHistory] });
    });
    const parentCat = cfg.ticketCategoryId && guild.channels.cache.get(cfg.ticketCategoryId)?.type === ChannelType.GuildCategory ? cfg.ticketCategoryId : null;
    const channel = await guild.channels.create({
      name: old.channelName || `ticket-${old.ticketNumber}-reopened`,
      type: ChannelType.GuildText,
      parent: parentCat,
      topic: `Ticket #${old.ticketNumber} (Reopened) | Creator: ${old.creatorTag} (${old.creatorId})`,
      permissionOverwrites
    });
    const embed = new EmbedBuilder()
      .setTitle(`🔄 Ticket #${old.ticketNumber} Reopened`)
      .setDescription(`Welcome back <@${old.creatorId}>! This ticket has been reopened.`)
      .addFields(
        { name: 'Opened By', value: `<@${old.creatorId}> (\`${old.creatorTag}\`)`, inline: true },
        { name: 'Category', value: old.categoryLabel || 'Support', inline: true },
        { name: 'Claimed By', value: 'Unclaimed', inline: true },
        { name: 'Priority', value: old.priority || 'Normal', inline: true },
        { name: 'Pinned', value: 'No', inline: true }
      )
      .setColor(cfg.panelColor || '#06b6d4')
      .setTimestamp();
    const controlMsg = await channel.send({ content: `<@${old.creatorId}>`, embeds: [embed], components: [buildTicketControlRow(null, false)] });
    db.closed.splice(idx, 1);
    db.open[channel.id] = { ...old, channelId: channel.id, channelName: channel.name, claimedById: null, claimedByTag: null, pinned: false, controlMessageId: controlMsg.id, lastActivityAt: new Date().toISOString() };
    saveTicketsDb(db);
    addTicketLog('Ticket Reopened', `Ticket **#${old.ticketNumber}** reopened from dashboard.`, 'Staff Web Dashboard');
    res.json({ success: true, channelId: channel.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/transcripts/:ticketNumber', (req, res) => {
  const db = getTicketsDb();
  const found = db.closed.find(t => t.ticketNumber === req.params.ticketNumber);
  if (!found) return res.status(404).json({ error: 'Transcript not found.' });
  res.json(found);
});

app.delete('/api/transcripts/:ticketNumber', (req, res) => {
  const db = getTicketsDb();
  const before = db.closed.length;
  db.closed = db.closed.filter(t => t.ticketNumber !== req.params.ticketNumber);
  if (db.closed.length === before) return res.status(404).json({ error: 'Transcript not found.' });
  saveTicketsDb(db);
  res.json({ success: true });
});

app.get('/api/members', async (req, res) => {
  const guild = client.guilds.cache.get(process.env.GUILD_ID);
  if (!guild) return res.status(503).json({ error: 'Guild not ready' });

  try {
    let members;
    try {
      members = await guild.members.fetch({ time: 10000 });
    } catch (fetchErr) {
      console.warn('members.fetch() failed, using cache:', fetchErr.message);
      members = guild.members.cache;
    }

    const list = members
      .filter(m => !m.user.bot)
      .map(m => ({
        id: m.user.id,
        tag: m.user.tag,
        displayName: m.displayName,
        avatar: m.user.displayAvatarURL({ size: 64 }),
        roles: m.roles.cache
          .filter(r => r.id !== guild.id)
          .sort((a, b) => b.position - a.position)
          .map(r => r.name),
        joinedAt: m.joinedAt ? m.joinedAt.toISOString() : null
      }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));

    res.json({ members: list });
  } catch (err) {
    console.error('/api/members error:', err);
    res.status(500).json({ error: err.message });
  }
});
app.get('/api/bans', async (req, res) => {
  const guild = client.guilds.cache.get(process.env.GUILD_ID);
  if (!guild) return res.status(503).json({ error: 'Guild not ready' });
  try {
    const bans = await guild.bans.fetch();
    res.json({ bans: bans.map(b => ({ id: b.user.id, tag: b.user.tag, reason: b.reason || 'No reason' })) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/unban', async (req, res) => {
  const guild = client.guilds.cache.get(process.env.GUILD_ID);
  if (!guild) return res.status(503).json({ error: 'Guild not ready' });
  const { userId } = req.body || {};
  if (!/^\d{17,20}$/.test(userId || '')) return res.status(400).json({ error: 'Invalid user ID.' });
  try {
    const user = await guild.bans.remove(userId, 'Unbanned by Staff Web Dashboard');
    const name = user?.tag || userId;
    addTicketLog('User Unbanned', `${name} (${userId}) unbanned from dashboard.`, 'Staff Web Dashboard');
    res.json({ message: `Unbanned ${name}.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
app.post('/api/moderate', async (req, res) => {
  const guild = client.guilds.cache.get(process.env.GUILD_ID);
  if (!guild) return res.status(503).json({ error: 'Guild not ready' });

  const { userId, action, reason } = req.body || {};
  const cleanReason = (reason || 'No reason provided').trim();
  if (!userId || !['warn', 'kick', 'ban'].includes(action)) {
    return res.status(400).json({ error: 'Invalid user ID or action.' });
  }

  try {
    const targetUser = await client.users.fetch(userId);
    const targetMember = await guild.members.fetch(userId).catch(() => null);

    if (action === 'warn') {
      const dmEmbed = new EmbedBuilder()
        .setTitle(`⚠️ Warning in ${guild.name}`)
        .setColor(0xf59e0b)
        .addFields(
          { name: 'Reason', value: cleanReason, inline: false },
          { name: 'Warned By', value: 'Staff Web Dashboard', inline: true }
        )
        .setTimestamp();
      const dmSent = await targetUser.send({ embeds: [dmEmbed] }).then(() => true).catch(() => false);
      addTicketLog('User Warned', `${targetUser.tag} (${targetUser.id}) warned from dashboard. Reason: ${cleanReason}`, 'Staff Web Dashboard');
      return res.json({ success: true, message: `Warned ${targetUser.tag}.${dmSent ? ' DM sent!' : ' (DMs closed)'}` });
    }

    if (action === 'kick') {
      if (!targetMember) return res.status(404).json({ error: 'Member is not in the server.' });
      if (!targetMember.kickable) return res.status(403).json({ error: 'Cannot kick this member (role too high or owner).' });

      const dmEmbed = new EmbedBuilder()
        .setTitle(`👢 You were kicked from ${guild.name}`)
        .setColor(0xf97316)
        .addFields(
          { name: 'Reason', value: cleanReason, inline: false },
          { name: 'Kicked By', value: 'Staff Web Dashboard', inline: true }
        )
        .setTimestamp();
      const dmSent = await targetUser.send({ embeds: [dmEmbed] }).then(() => true).catch(() => false);

      await targetMember.kick(`${cleanReason} | By Staff Web Dashboard`);
      addTicketLog('User Kicked', `${targetUser.tag} (${targetUser.id}) kicked from dashboard. Reason: ${cleanReason}`, 'Staff Web Dashboard');
      return res.json({ success: true, message: `Kicked ${targetUser.tag}.${dmSent ? ' DM sent!' : ' (DMs closed)'}` });
    }

    if (action === 'ban') {
      if (targetMember && !targetMember.bannable) {
        return res.status(403).json({ error: 'Cannot ban this member (role too high or owner).' });
      }

      const dmEmbed = new EmbedBuilder()
        .setTitle(`🔨 You were banned from ${guild.name}`)
        .setColor(0xef4444)
        .addFields(
          { name: 'Reason', value: cleanReason, inline: false },
          { name: 'Banned By', value: 'Staff Web Dashboard', inline: true }
        )
        .setTimestamp();
      const dmSent = await targetUser.send({ embeds: [dmEmbed] }).then(() => true).catch(() => false);

      await guild.members.ban(userId, { reason: `${cleanReason} | By Staff Web Dashboard` });
      addTicketLog('User Banned', `${targetUser.tag} (${targetUser.id}) banned from dashboard. Reason: ${cleanReason}`, 'Staff Web Dashboard');
      return res.json({ success: true, message: `Banned ${targetUser.tag}.${dmSent ? ' DM sent!' : ' (DMs closed)'}` });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

require('./extras')({ app, client, getConfig, saveConfig, getTicketsDb, saveTicketsDb, getLogsDb, buildPanelPayload, refreshTicketControlEmbed, addTicketLog });

require('./counting')({ app, client, getConfig, saveConfig });

app.get('/api/extra-settings', (req, res) => res.json(getConfig().extra || {}));
app.post('/api/extra-settings', (req, res) => {
  const b = req.body || {};
  saveConfig({ ...getConfig(), extra: {
    categoryParents: b.categoryParents || {},
    limitMode: b.limitMode === 'category' ? 'category' : 'total',
    paused: !!b.paused,
    cooldownMinutes: Math.max(0, Number(b.cooldownMinutes) || 0),
    minAccountDays: Math.max(0, Number(b.minAccountDays) || 0)
  } });
  res.json({ ok: true });
});

setTimeout(async () => {
  try {
    const r = await fetch('https://discord.com/api/v10/users/@me', { headers: { Authorization: 'Bot ' + process.env.BOT_TOKEN }, signal: AbortSignal.timeout(10000) });
    console.log('CHECK status', r.status, 'retry-after', r.headers.get('retry-after'), 'ready', client.isReady(), 'server found', client.guilds.cache.has(process.env.GUILD_ID));
  } catch (e) { console.log('CHECK failed', e.message); }
}, 30000);

app.listen(process.env.PORT || 3001, () => {
  console.log(`Ticket Dashboard live at http://localhost:${process.env.PORT || 3001}`);
});

client.on('error', (err) => console.error('Discord client error:', err));
process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err));

if (process.env.RENDER || process.env.RUN_LOCAL) client.login(process.env.BOT_TOKEN);
else console.log('Not logging in to Discord here, the bot runs on Render.');





