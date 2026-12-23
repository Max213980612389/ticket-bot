// Run once from your bot folder: node update.js
const fs = require('fs');
if (!fs.existsSync('index.js')) throw new Error('Run this in the folder that has index.js');

// [old wording, new wording]. Order matters.
const WORDS = [
  ['🎫 Support & Assistance Center', 'Support'],
  ['Need help, want to report an issue, or inquire about an alliance? Open a private ticket below.', 'Need a hand? Open a ticket below.'],
  ['Private Support System • One click to open a ticket', 'Only you and staff can see your ticket'],
  ['Please describe your question or issue in detail so a staff member can assist you.', 'Tell us what is going on and someone will help.'],
  ['Please provide usernames, dates, and screenshots/proof of the incident.', 'Who was it, when did it happen, and do you have screenshots?'],
  ['Share your group/server link, member count, and representative details.', 'Send your server link, member count and who we should talk to.'],
  ['Provide your username, why you were punished, and why your appeal should be accepted.', 'Tell us your username, what happened and why we should undo it.'],
  ['`${catObj.emoji || \'🎫\'} Ticket #${ticketNum} — ${catObj.label}`', '`${catObj.label} #${ticketNum}`'],
  ['Hello <@', 'Hey <@'], ['Hello {0},|', 'Hey {0},|'],
  ['📝 Pre-Ticket Form Responses', 'Your answers'],
  ['unclaimed this ticket', 'dropped this ticket'],
  ['claimed this ticket', 'is on this ticket'],
  ['`✋ <@', '`<@'], ['`↩️ <@', '`<@'],
  ['**Ticket closed.** Transcript saved — deleting this channel in ', 'Closed. This channel will be deleted in '],
  [' second(s)...', ' seconds.'],
  ['`🔒 Closed.', '`Closed.'],
  ['Are you sure you want to close this ticket and archive its transcript?', 'Close this ticket?'],
  ['Confirm Close & Save Transcript', 'Yes, close it'],
  ['Closing ticket and generating transcript...', 'Closing...'],
  ['`📕 Ticket #', '`Ticket #'],
  ['🌐 HTML Transcript Link', 'Transcript'],
  ['🔑 6-Digit Passcode', 'Passcode'],
  ['**Staff (dashboard):**', '**Staff:**']
];

for (const file of ['index.js', 'extras.js', 'i18n.js']) {
  if (!fs.existsSync(file)) continue;
  const before = fs.readFileSync(file, 'utf8');
  let s = WORDS.reduce((text, [from, to]) => text.split(from).join(to), before);
  if (file === 'index.js') {
    if (fs.existsSync('google.js') && !s.includes("require('./google')")) {
      s = s.replace('const activeSessions = new Set();', m => `${m}\nrequire('./google')(app, activeSessions);`);
    }
    if (!s.includes('process.env.RENDER_EXTERNAL_URL')) {
      s = s.replace('(cfg.publicBaseUrl || `', () => '(cfg.publicBaseUrl || process.env.RENDER_EXTERNAL_URL || `');
    }
  }
  if (s === before) { console.log(`${file}: already up to date`); continue; }
  if (!fs.existsSync(file + '.old')) fs.writeFileSync(file + '.old', before);
  fs.writeFileSync(file, s);
  console.log(`${file}: updated (old copy: ${file}.old)`);
}
if (!fs.existsSync('google.js')) console.log('google.js is missing. Add it and run this again for Google sign-in.');