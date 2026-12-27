require('dotenv').config();
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const DB_URL = process.env.UPSTASH_REDIS_REST_URL;
const DB_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const FILES = ['ticket_config.json', 'tickets_db.json', 'ticket_logs.json'];
const saved = {};

async function redis(command) {
  const res = await fetch(DB_URL, { method: 'POST', headers: { Authorization: 'Bearer ' + DB_TOKEN }, body: JSON.stringify(command) });
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  return data.result;
}

async function restore() {
  for (const file of FILES) {
    const value = await redis(['GET', 'ticketbot:' + file]);
    if (!value) continue;
    saved[file] = zlib.gunzipSync(Buffer.from(value, 'base64')).toString('utf8');
    fs.writeFileSync(path.join(__dirname, file), saved[file]);
  }
}

async function save() {
  for (const file of FILES) {
    const full = path.join(__dirname, file);
    if (!fs.existsSync(full)) continue;
    const text = fs.readFileSync(full, 'utf8');
    if (text === saved[file]) continue;
    JSON.parse(text);
    await redis(['SET', 'ticketbot:' + file, zlib.gzipSync(text).toString('base64')]);
    saved[file] = text;
  }
}

let queue = Promise.resolve();
const sync = () => (queue = queue.then(save).catch(e => console.error('Save failed:', e.message)));

(async () => {
  if (!DB_URL || !DB_TOKEN) {
    console.log('WARNING: no database set, data will not be kept.');
    return require('./index.js');
  }
  await restore();
  require('./index.js');
  setInterval(sync, 10000);
  process.on('SIGTERM', () => sync().then(() => process.exit(0)));
  console.log('Database storage is on.');
})().catch(e => { console.error('Could not load saved data:', e.message); process.exit(1); });
