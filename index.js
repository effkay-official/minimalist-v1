require('dotenv').config();

const {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeWASocket,
  useMultiFileAuthState,
  downloadMediaMessage
} = require('@whiskeysockets/baileys');
const { Boom } = require('@hapi/boom');
const pino = require('pino');
const readline = require('node:readline/promises');
const { resolveCommand } = require('./src/commands');
const { featureCommands } = require('./src/features');
const { startDashboard } = require('./dashboard');
const fs = require('node:fs');
const path = require('node:path');
const {
  imageToSticker,
  mediaToMp3,
  youtubeDownload,
  animeSearch,
  downloadAuthorizedMedia,
  networkPing,
  stickerToImage,
  mediaToSticker,
  opencodeZenChat
} = require('./src/features');
const { groupSettings, saveGroupSettings, warnings, saveWarnings, appendLog, logs, runtimeSettings } = require('./src/store');

const authDirectory = process.env.AUTH_DIRECTORY || './session';
const prefix = process.env.PREFIX || '.';
const startedAt = Date.now();
const runtime = runtimeSettings();
process.env.BOT_NAME = process.env.BOT_NAME || runtime.botName || 'Minimalist';
process.env.MAINTENANCE = process.env.MAINTENANCE || (runtime.maintenance ? 'true' : 'false');
if (!process.env.MODE && runtime.mode) process.env.MODE = runtime.mode;
const toBool = (value, fallback = false) => {
  if (value === undefined || value === null || value === '') return fallback;
  return String(value).toLowerCase() === 'true';
};

const mode = (process.env.MODE || (toBool(process.env.PUBLIC, true) ? 'public' : 'private')).toLowerCase();
const chatbotEnabled = toBool(process.env.CHATBOT, false);
const statusViewEnabled = toBool(process.env.AUTO_STATUS_VIEW, false);
const statusReactEnabled = toBool(process.env.AUTO_STATUS_REACT, false);
const welcomeEnabled = toBool(process.env.WELCOME, false);

function isPrivateMode() {
  return (process.env.MODE || mode).toLowerCase() === 'private';
}

function senderNumber(event) {
  const jid = event.key.participant || event.key.remoteJid || '';
  if (jid.endsWith('@s.whatsapp.net')) return normalizeJid(jid);
  if (jid.endsWith('@lid')) {
    const lid = jid.split('@')[0].split(':')[0];
    const reversePath = path.join(authDirectory, `lid-mapping-${lid}_reverse.json`);
    try {
      if (fs.existsSync(reversePath)) {
        const mapped = JSON.parse(fs.readFileSync(reversePath, 'utf8'));
        if (typeof mapped === 'string') return normalizeJid(mapped);
      }
    } catch {}
  }
  return normalizeJid(jid);
}

function isAuthorized(event, sock) {
  if (!isPrivateMode()) return true;
  const sender = senderNumber(event);
  const owner = normalizeJid(process.env.OWNER_NUMBER);
  return event.key.fromMe === true || (owner && sender === owner) || sudoNumbers().includes(sender);
}

function chatbotReply(text) {
  const normalized = text.toLowerCase();
  if (/^(hi|hello|hey|good (morning|afternoon|evening))/.test(normalized)) {
    return `${runtime.greeting || 'Hello!!! Minimalist here, how are you doing?'} ✨`;
  }
  if (/how are you/.test(normalized)) return 'Doing great and ready to help. How can I assist?';
  if (/thank(s| you)/.test(normalized)) return 'You are welcome — keep shining!';
  if (/\b(help|menu)\b/.test(normalized)) return 'Send .menu to see my commands.';
  return 'I’m listening. Send .menu for commands or ask me something briefly.';
}

async function reactAndReply(sock, event, content) {
  await sock.sendMessage(event.key.remoteJid, { react: { text: '⚡', key: event.key } }).catch(() => {});
  if (typeof content === 'string') {
    await sock.sendMessage(event.key.remoteJid, { text: content }, { quoted: event });
  } else {
    await sock.sendMessage(event.key.remoteJid, content, { quoted: event });
  }
}

function commandSuggestion(command, commands) {
  if (!command) return null;
  const exactPrefix = commands.find((candidate) => candidate.startsWith(command) || command.startsWith(candidate));
  if (exactPrefix) return exactPrefix;
  let closest = null;
  let closestDistance = Infinity;
  for (const candidate of commands) {
    const a = command.toLowerCase();
    const b = candidate.toLowerCase();
    let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i++) {
      const current = [i];
      for (let j = 1; j <= b.length; j++) {
        current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      previous = current;
    }
    const distance = previous[b.length];
    if (distance < closestDistance) {
      closest = candidate;
      closestDistance = distance;
    }
  }
  return closestDistance <= 2 ? closest : null;
}

function messageText(message) {
  return message?.conversation ||
    message?.extendedTextMessage?.text ||
    message?.imageMessage?.caption ||
    message?.videoMessage?.caption ||
    '';
}

function normalizeJid(value) {
  return (value || '').split(':')[0].replace(/[^0-9]/g, '');
}

function mentionedJids(message) {
  return message?.extendedTextMessage?.contextInfo?.mentionedJid ||
    message?.conversationMessage?.contextInfo?.mentionedJid ||
    [];
}

function commandArguments(text, command) {
  return text.trim().slice(command.length).trim();
}

function isOwner(event, sock) {
  const configuredOwner = normalizeJid(process.env.OWNER_NUMBER);
  const sender = senderNumber(event);
  const sudo = sudoNumbers();
  if (configuredOwner || sudo.length) {
    return event.key.fromMe === true || sender === configuredOwner || sudo.includes(sender);
  }
  return event.key.fromMe === true;
}

function streamToBuffer(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', (chunk) => chunks.push(chunk));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
}

function quotedOrDirectMedia(message) {
  if (message?.imageMessage) return { content: message, type: 'image' };
  if (message?.videoMessage) return { content: message, type: 'video' };
  if (message?.audioMessage) return { content: message, type: 'audio' };
  if (message?.stickerMessage) return { content: message, type: 'sticker' };
  const quoted = message?.extendedTextMessage?.contextInfo?.quotedMessage;
  if (quoted?.imageMessage) return { content: { imageMessage: quoted.imageMessage }, type: 'image' };
  if (quoted?.videoMessage) return { content: { videoMessage: quoted.videoMessage }, type: 'video' };
  if (quoted?.audioMessage) return { content: { audioMessage: quoted.audioMessage }, type: 'audio' };
  if (quoted?.stickerMessage) return { content: { stickerMessage: quoted.stickerMessage }, type: 'sticker' };
  if (quoted?.documentMessage) return { content: { documentMessage: quoted.documentMessage }, type: 'document' };
  return null;
}

async function downloadEventMedia(sock, event, media) {
  if (media.type === 'document') {
    return sock.downloadMediaMessage({
      key: event.key,
      message: media.content
    }, 'buffer', {});
  }
  return sock.downloadMediaMessage({
    key: event.key,
    message: media.content
  }, 'buffer', {});
}

async function groupIsAdmin(sock, groupJid, participantJid) {
  const metadata = await sock.groupMetadata(groupJid);
  const normalizedParticipant = normalizeJid(participantJid);
  const participant = metadata.participants?.find((entry) =>
    normalizeJid(entry.id) === normalizedParticipant ||
    normalizeJid(entry.phoneNumber) === normalizedParticipant
  );
  return participant && (participant.admin === 'admin' || participant.admin === 'superadmin');
}

async function handleGroupCommand(sock, event, command, args) {
  if (command === 'join') {
    const invite = args.match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/);
    if (!invite) return 'Usage: !join <WhatsApp group invite link>';
    await sock.groupAcceptInvite(invite[1]);
    return 'Joined the group invite.';
  }

  async function sendTagAllSequentially(sock, event, args) {
    const chat = event.key.remoteJid;
    if (!chat?.endsWith('@g.us')) return 'This command can only be used in a group.';
    const sender = event.key.participant || event.key.remoteJid;
    if (!(await groupIsAdmin(sock, chat, sender))) return 'Only group admins can use this command.';
    if (['on', 'off'].includes((args || '').toLowerCase())) {
      const settings = groupSettings();
      settings[chat] = { ...(settings[chat] || {}), tagallEnabled: args.toLowerCase() === 'on' };
      saveGroupSettings(settings);
      return `Tagall ${args.toLowerCase()}.`;
    }
    const settings = groupSettings();
    if (settings[chat]?.tagallEnabled === false) return 'Tagall is off. Use .tagall on.';
    const metadata = await sock.groupMetadata(chat);
    const participants = metadata.participants?.map((participant) => participant.id).filter(Boolean) || [];
    if (!participants.length) return 'No participants found.';
    if (args) await sock.sendMessage(chat, { text: args });
    for (const participant of participants) {
      await sock.sendMessage(chat, {
        text: `@${participant.split('@')[0]}`,
        mentions: [participant]
      });
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
    return null;
  }
  if (command === 'newgc') {
    if (!isOwner(event, sock)) return 'Only the configured owner can create a group.';
    if (!args) return 'Usage: !newgc <group name>';
    const participants = mentionedJids(event.message);
    const creator = sock.user?.id || event.key.participant || event.key.remoteJid;
    const uniqueParticipants = [...new Set([creator, ...participants].filter(Boolean))];
    const group = await sock.groupCreate(args.slice(0, 60), uniqueParticipants);
    return `Created group ${group.subject || args}.`;
  }

  const chat = event.key.remoteJid;
  if (!chat?.endsWith('@g.us')) {
    return 'This command can only be used in a group.';
  }

  const sender = event.key.participant || event.key.remoteJid;
  const adminCommands = ['requests', 'approveall', 'rejectall', 'setgroupname', 'setgroupdesc', 'tagall', 'promote', 'demote', 'remove', 'kick', 'mute', 'open', 'close', 'rules', 'setrules', 'setwelcome', 'setgoodbye', 'goodbye', 'antilink', 'antitoxic', 'antispam', 'warn', 'warns'];
  if (adminCommands.includes(command) && !(await groupIsAdmin(sock, chat, sender))) {
    return 'Only group admins can use this command.';
  }

  switch (command) {
    case 'groupinfo': {
      const metadata = await sock.groupMetadata(chat);
      return `*${metadata.subject || 'Group'}*\nParticipants: ${metadata.participants?.length || 0}\nDescription: ${metadata.desc || 'No description'}`;
    }
    case 'tagall': {
      const metadata = await sock.groupMetadata(chat);
      const participants = metadata.participants?.map((participant) => participant.id).filter(Boolean) || [];
      return {
        text: `${args ? `*${args}*\n\n` : ''}${participants.map((jid) => `@${jid.split('@')[0]}`).join(' ')}`,
        mentions: participants
      };
    }
    case 'requests': {
      const requests = await sock.groupRequestParticipantsList(chat);
      if (!requests.length) return 'There are no pending join requests.';
      return `Pending requests:\n${requests.map((request) => request.jid).join('\n')}`;
    }
    case 'approveall':
    case 'rejectall': {
      const requests = await sock.groupRequestParticipantsList(chat);
      const participants = requests.map((request) => request.jid).filter(Boolean);
      if (!participants.length) return 'There are no pending join requests.';
      await sock.groupRequestParticipantsUpdate(chat, participants, command === 'approveall' ? 'approve' : 'reject');
      return `${command === 'approveall' ? 'Approved' : 'Rejected'} ${participants.length} request(s).`;
    }
    case 'setgroupname': {
      if (!args) return 'Usage: !setgroupname <name>';
      await sock.groupUpdateSubject(chat, args.slice(0, 25));
      return 'Group name updated.';
    }
    case 'setgroupdesc': {
      if (!args) return 'Usage: !setgroupdesc <description>';
      await sock.groupUpdateDescription(chat, args);
      return 'Group description updated.';
    }
    case 'promote':
    case 'demote':
    case 'remove':
    case 'kick': {
      const targets = [...new Set([
        ...mentionedJids(event.message),
        ...(args ? args.split(/[,;\s]+/) : [])
      ].map((target) => target.includes('@') ? target : target.replace(/\D/g, '') ? `${target.replace(/\D/g, '')}@s.whatsapp.net` : '')
        .filter(Boolean))];
      if (!targets.length) return `Usage: .${command} <number or mention>`;
      const action = command === 'promote' ? 'promote' : command === 'demote' ? 'demote' : 'remove';
      await sock.groupParticipantsUpdate(chat, targets, action);
      appendLog({ type: 'group-action', command, chat, targets });
      return `${command === 'remove' || command === 'kick' ? 'Removed' : command === 'promote' ? 'Promoted' : 'Demoted'} ${targets.length} participant(s).`;
    }
    case 'mute':
    case 'close':
      await sock.groupSettingUpdate(chat, 'announcement');
      appendLog({ type: 'group-setting', setting: 'announcement', chat });
      return 'Group is closed: only admins can send messages.';
    case 'open':
      await sock.groupSettingUpdate(chat, 'not_announcement');
      appendLog({ type: 'group-setting', setting: 'not_announcement', chat });
      return 'Group is open: participants can send messages.';
    case 'setrules': {
      if (!args) return 'Usage: .setrules <rules>';
      const settings = groupSettings();
      settings[chat] = { ...(settings[chat] || {}), rules: args.slice(0, 4000) };
      saveGroupSettings(settings);
      appendLog({ type: 'rules', chat });
      return 'Group rules updated.';
    }
    case 'setwelcome': {
      if (!args) return 'Usage: .setwelcome <template; use {mentions}>';
      const settings = groupSettings();
      settings[chat] = { ...(settings[chat] || {}), welcome: args.slice(0, 4000) };
      saveGroupSettings(settings);
      appendLog({ type: 'welcome', chat });
      return 'Welcome template updated.';
    }
    case 'setgoodbye': {
      if (!args) return 'Usage: .setgoodbye <template; use {mentions}>';
      const settings = groupSettings();
      settings[chat] = { ...(settings[chat] || {}), goodbye: args.slice(0, 4000), goodbyeEnabled: true };
      saveGroupSettings(settings);
      appendLog({ type: 'goodbye', chat });
      return 'Goodbye template enabled and updated.';
    }
    case 'antilink':
    case 'antitoxic':
    case 'antispam': {
      if (!['on', 'off'].includes(args.toLowerCase())) return `Usage: .${command} on|off`;
      const settings = groupSettings();
      settings[chat] = { ...(settings[chat] || {}), [command]: args.toLowerCase() === 'on' };
      saveGroupSettings(settings);
      return `${command} ${args.toLowerCase()}.`;
    }
    case 'warn':
    case 'warns': {
      const targets = [...new Set([
        ...mentionedJids(event.message),
        ...(args ? args.split(/[,;\s]+/) : [])
      ].map((target) => target.includes('@') ? target : target.replace(/\D/g, '') ? `${target.replace(/\D/g, '')}@s.whatsapp.net` : '').filter(Boolean))];
      if (!targets.length) return `Usage: .${command} <number or mention>`;
      const store = warnings();
      if (command === 'warns') return targets.map((target) => `${target}: ${store[chat]?.[target] || 0} warning(s)`).join('\n');
      store[chat] = store[chat] || {};
      store[chat][targets[0]] = (store[chat][targets[0]] || 0) + 1;
      saveWarnings(store);
      appendLog({ type: 'warn', chat, target: targets[0], count: store[chat][targets[0]] });
      return `${targets[0]} has ${store[chat][targets[0]]} warning(s).`;
    }
    case 'rules': {
      const settings = groupSettings();
      return settings[chat]?.rules || 'No group rules have been set. Use .setrules <rules>.';
    }
    case 'left':
    case 'leave': {
      if (!isOwner(event, sock)) return 'Only the configured owner can make the bot leave.';
      await sock.groupLeave(chat);
      return 'Left the group.';
    }
    default:
      return null;
  }
}

async function askForPhoneNumber() {
  if (process.env.PAIR_PHONE_NUMBER) {
    const phoneNumber = process.env.PAIR_PHONE_NUMBER.replace(/\D/g, '');
    if (/^\d{8,15}$/.test(phoneNumber)) return phoneNumber;
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  try {
    while (true) {
      const answer = await rl.question('Enter your WhatsApp phone number with country code (digits only, e.g. 2348012345678): ');
      const phoneNumber = answer.replace(/\D/g, '');
      if (/^\d{8,15}$/.test(phoneNumber)) return phoneNumber;
      console.log('Invalid phone number. Use 8-15 digits including the country code.');
    }
  } finally {
    rl.close();
  }
}

function sudoNumbers() {
  const configured = (process.env.SUDO_USERS || '').split(/[,;\s]+/).map(normalizeJid).filter(Boolean);
  return [...new Set(configured)];
}

function isBotOwner(event, sock) {
  const configuredOwner = normalizeJid(process.env.OWNER_NUMBER);
  const sender = senderNumber(event);
  return event.key.fromMe === true || (configuredOwner && sender === configuredOwner);
}

function updateEnvSetting(name, value) {
  const envPath = path.join(__dirname, '.env');
  const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  const line = `${name}=${value}`;
  const updated = new RegExp(`^${name}=.*$`, 'm').test(existing)
    ? existing.replace(new RegExp(`^${name}=.*$`, 'm'), line)
    : `${existing}${existing && !existing.endsWith('\n') ? '\n' : ''}${line}\n`;
  fs.writeFileSync(envPath, updated);
  process.env[name] = value;
}

function sudoTargets(event, args) {
  const targets = (args || '').split(/[,;\s]+/).map(normalizeJid).filter(Boolean);
  const mentioned = mentionedJids(event.message).map((jid) => {
    if (typeof jid !== 'string') return '';
    if (jid.endsWith('@s.whatsapp.net')) return normalizeJid(jid);
    if (jid.endsWith('@lid')) {
      const lid = jid.split('@')[0].split(':')[0];
      try {
        const reversePath = path.join(authDirectory, `lid-mapping-${lid}_reverse.json`);
        if (fs.existsSync(reversePath)) return normalizeJid(JSON.parse(fs.readFileSync(reversePath, 'utf8')));
      } catch {}
    }
    return normalizeJid(jid);
  }).filter(Boolean);
  return [...new Set([...targets, ...mentioned])];
}

async function waitForValidatedTransport(sock, timeoutMs = 60000) {
  if (!sock.ws.isOpen) {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error('Timed out waiting for the WhatsApp transport.'));
      }, timeoutMs);

      const onOpen = () => {
        cleanup();
        resolve();
      };
      const onClose = () => {
        cleanup();
        reject(new Error('WhatsApp transport closed before opening.'));
      };
      const cleanup = () => {
        clearTimeout(timeout);
        sock.ws.off('open', onOpen);
        sock.ws.off('close', onClose);
      };

      sock.ws.once('open', onOpen);
      sock.ws.once('close', onClose);
    });
  }

  // The transport may open before Baileys finishes its Noise handshake.
  await new Promise((resolve) => setTimeout(resolve, 5000));
}

async function startBot() {
  global.__minimalistConnection = 'starting';
  const { state, saveCreds } = await useMultiFileAuthState(authDirectory);
  const { version } = await fetchLatestBaileysVersion();
  const processedMessageIds = new Set();
  const commandRateLimits = new Map();
  const spamWindows = new Map();
  const sock = makeWASocket({
    auth: state,
    version,
    logger: pino({ level: process.env.LOG_LEVEL || 'silent' }),
    browser: ['Windows', 'Chrome', '120.0.0']
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('group-participants.update', async (update) => {
    if (!update.id?.endsWith('@g.us')) return;
    const settings = groupSettings()[update.id] || {};
    const participantJids = (update.participants || []).map((participant) =>
      typeof participant === 'string' ? participant : (participant?.id || participant?.jid || participant?.phoneNumber)
    ).filter((jid) => typeof jid === 'string' && jid);
    const names = participantJids.map((jid) => `@${jid.split('@')[0]}`).join(' ');
    if (!names) return;
    if (update.action === 'add' && welcomeEnabled) {
      const template = settings.welcome || `Welcome ${names}! Hello!!! Minimalist here, how are you doing? ✨`;
      await sock.sendMessage(update.id, {
        text: template.replaceAll('{mentions}', names).replaceAll('{names}', names),
        mentions: participantJids
      }).catch((error) => console.error('Welcome message failed:', error?.message || error));
    }
    if (update.action === 'remove' && toBool(settings.goodbyeEnabled, false)) {
      const template = settings.goodbye || `Goodbye ${names}.`;
      await sock.sendMessage(update.id, {
        text: template.replaceAll('{mentions}', names).replaceAll('{names}', names),
        mentions: participantJids
      }).catch((error) => console.error('Goodbye message failed:', error?.message || error));
    }
  });

  if (!sock.authState.creds.registered) {
    const phoneNumber = await askForPhoneNumber();
    try {
      await waitForValidatedTransport(sock);
      const pairingCode = await sock.requestPairingCode(phoneNumber);
      console.log(`Pairing code: ${pairingCode}`);
      console.log('On WhatsApp: Linked devices > Link with phone number > enter this code.');
    } catch (error) {
      if (error?.message === 'bad-request') {
        console.error('WhatsApp rejected the pairing request (bad-request).');
        console.error('Check that the number is registered on WhatsApp, uses international digits without + or 0, and has not been rate-limited.');
      } else {
        console.error('Could not request a pairing code:', error?.message || error);
      }
      throw error;
    }
  }

  sock.ev.on('connection.update', async (update) => {
    if (update.connection === 'close') {
      global.__minimalistConnection = 'closed';
      const statusCode = new Boom(update.lastDisconnect?.error)?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      console.error(`Connection closed (${statusCode ?? 'unknown'}).`);
      if (statusCode === DisconnectReason.loggedOut) {
        console.error('WhatsApp revoked or rejected the saved session.');
        console.error('Run "npm run reset-session", then "npm start" to link again.');
        return;
      }
      if (shouldReconnect) {
        console.log('Reconnecting...');
        await startBot();
      } else {
        console.error('Logged out. Remove the session directory and relink.');
      }
    } else if (update.connection === 'open') {
      global.__minimalistConnection = 'open';
      console.log('Minimalist is connected.');
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    console.log(`Received ${messages?.length || 0} message(s); type=${type || 'unknown'}.`);
    if (type !== 'notify') return;

    for (const event of messages) {
      console.log(`Message received: fromMe=${event.key.fromMe === true}, chat=${event.key.remoteJid || 'unknown'}`);
      if (!event.message) continue;

      if (event.key.remoteJid === 'status@broadcast') {
        if (statusViewEnabled) {
          await sock.readMessages([event.key]).catch((error) => console.error('Status view failed:', error?.message || error));
        }
        if (statusReactEnabled && !event.key.fromMe) {
          await sock.sendMessage(event.key.remoteJid, {
            react: { text: '🔥', key: event.key }
          }).catch((error) => console.error('Status reaction failed:', error?.message || error));
        }
        continue;
      }

      if (event.key.id) {
        if (processedMessageIds.has(event.key.id)) continue;
        processedMessageIds.add(event.key.id);
        if (processedMessageIds.size > 1000) {
          const oldest = processedMessageIds.values().next().value;
          processedMessageIds.delete(oldest);
        }
      }

      const text = messageText(event.message).trim();
      console.log(`Message text=${JSON.stringify(text)}`);
      if (event.key.remoteJid?.endsWith('@g.us') && text) {
        const settings = groupSettings()[event.key.remoteJid] || {};
        const linkDetected = /https?:\/\/|chat\.whatsapp\.com\//i.test(text);
        const toxicWords = (settings.toxicWords || 'fuck shit bitch asshole bastard').split(/\s+/).filter(Boolean);
        const toxicDetected = toxicWords.some((word) => new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(text));
        const spamKey = `${event.key.remoteJid}:${senderNumber(event)}`;
        const spamHistory = (spamWindows.get(spamKey) || []).filter((time) => Date.now() - time < 10_000);
        spamHistory.push(Date.now());
        spamWindows.set(spamKey, spamHistory);
        const spamDetected = settings.antispam && spamHistory.length >= 5;
        if ((settings.antilink && linkDetected) || (settings.antitoxic && toxicDetected) || spamDetected) {
          await sock.sendMessage(event.key.remoteJid, { delete: event.key }).catch((error) => console.error('Delete failed:', error?.message || error));
          appendLog({ type: 'moderation-delete', chat: event.key.remoteJid, reason: spamDetected ? 'spam' : settings.antilink && linkDetected ? 'link' : 'toxic' });
          continue;
        }
      }
      const normalized = text.startsWith(prefix)
        ? text.slice(prefix.length).trim()
        : text;
      const [commandToken, ...argumentParts] = normalized.split(/\s+/);
      const command = (commandToken || '').toLowerCase();
      const args = argumentParts.join(' ').trim();

      if (text.startsWith(prefix)) {
        const sender = senderNumber(event) || event.key.remoteJid || 'unknown';
        const now = Date.now();
        const history = (commandRateLimits.get(sender) || []).filter((time) => now - time < 60_000);
        history.push(now);
        commandRateLimits.set(sender, history);
        if (history.length > 12) {
          await sock.sendMessage(event.key.remoteJid, { text: 'Too many commands. Please wait a minute.' }, { quoted: event });
          continue;
        }
      }

      if (['public', 'private'].includes(command)) {
        if (!isBotOwner(event, sock)) {
          await sock.sendMessage(event.key.remoteJid, { text: 'Only the bot owner can change the bot mode.' });
          continue;
        }
        updateEnvSetting('MODE', command);
        updateEnvSetting('PUBLIC', command === 'public' ? 'true' : 'false');
        await sock.sendMessage(event.key.remoteJid, { text: `Minimalist mode changed to ${command}.` });
        continue;
      }

      const chatbotCommands = ['chatbot', 'ask'];
      if (chatbotCommands.includes(command)) {
        if (command === 'chatbot') {
          if (!isAuthorized(event, sock)) {
            await sock.sendMessage(event.key.remoteJid, { text: 'Only the owner or SUDO users can change chatbot settings.' });
            continue;
          }
          const setting = args.toLowerCase();
          if (setting === 'on' || setting === 'off') {
            updateEnvSetting('CHATBOT', setting === 'on' ? 'true' : 'false');
            await sock.sendMessage(event.key.remoteJid, { text: `Chatbot ${setting === 'on' ? 'enabled' : 'disabled'}.` }, { quoted: event });
            continue;
          }
          if (setting === 'status') {
            await sock.sendMessage(event.key.remoteJid, {
              text: `Chatbot is ${toBool(process.env.CHATBOT, false) ? 'enabled' : 'disabled'}${process.env.OPENCODE_ZEN_API_KEY ? ' (AI key configured)' : ' (local fallback)'}.`
            }, { quoted: event });
            continue;
          }
          await sock.sendMessage(event.key.remoteJid, { text: 'Usage: .chatbot on | .chatbot off | .chatbot status' }, { quoted: event });
          continue;
        }

        if (!args) {
          await sock.sendMessage(event.key.remoteJid, { text: 'Usage: .ask <message>' }, { quoted: event });
          continue;
        }
        try {
          const response = process.env.OPENCODE_ZEN_API_KEY
            ? await opencodeZenChat(args)
            : chatbotReply(args);
          await sock.sendMessage(event.key.remoteJid, { text: response }, { quoted: event });
        } catch (error) {
          await sock.sendMessage(event.key.remoteJid, { text: 'The chatbot request failed. Check the AI key/provider settings.' }, { quoted: event });
        }
        continue;
      }

      const ownerCommands = ['maintenance', 'broadcast', 'botlogs', 'dashboard', 'restart'];
      if (ownerCommands.includes(command)) {
        if (!isBotOwner(event, sock)) {
          await sock.sendMessage(event.key.remoteJid, { text: 'Only the bot owner can use this command.' });
          continue;
        }
        if (command === 'maintenance') {
          const enabled = args.toLowerCase() === 'on';
          process.env.MAINTENANCE = enabled ? 'true' : 'false';
          await sock.sendMessage(event.key.remoteJid, { text: `Maintenance mode ${enabled ? 'enabled' : 'disabled'}.` }, { quoted: event });
          continue;
        }
        if (command === 'botlogs') {
          const entries = logs().slice(-20);
          await sock.sendMessage(event.key.remoteJid, { text: entries.length ? entries.map((entry) => `${entry.at || ''} ${entry.type || 'event'}`).join('\n') : 'No log entries.' }, { quoted: event });
          continue;
        }
        if (command === 'dashboard') {
          const uptimeSeconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
          await sock.sendMessage(event.key.remoteJid, { text: `*Minimalist dashboard*\nMode: ${process.env.MODE || mode}\nMaintenance: ${process.env.MAINTENANCE === 'true' ? 'on' : 'off'}\nPrefix: ${prefix}\nUptime: ${uptimeSeconds}s` }, { quoted: event });
          continue;
        }
        if (command === 'broadcast') {
          if (!args) {
            await sock.sendMessage(event.key.remoteJid, { text: 'Usage: .broadcast <message>' }, { quoted: event });
            continue;
          }
          const destinations = (process.env.BROADCAST_JIDS || '').split(/[,;\s]+/).filter(Boolean).map((jid) => jid.includes('@') ? jid : `${jid}@s.whatsapp.net`);
          if (!destinations.length) {
            await sock.sendMessage(event.key.remoteJid, { text: 'Set BROADCAST_JIDS in .env before broadcasting.' }, { quoted: event });
            continue;
          }
          let sent = 0;
          for (const destination of destinations) {
            await sock.sendMessage(destination, { text: args }).catch(() => {});
            sent++;
            await new Promise((resolve) => setTimeout(resolve, 750));
          }
          await sock.sendMessage(event.key.remoteJid, { text: `Broadcast sent to ${sent} destination(s).` }, { quoted: event });
          continue;
        }
        if (command === 'restart') {
          await sock.sendMessage(event.key.remoteJid, { text: 'Restarting Minimalist...' }, { quoted: event });
          setTimeout(() => process.exit(0), 250);
          continue;
        }
      }

      if (process.env.MAINTENANCE === 'true' && !isBotOwner(event, sock)) {
        await sock.sendMessage(event.key.remoteJid, { text: 'Minimalist is in maintenance mode.' }, { quoted: event });
        continue;
      }

      if (isPrivateMode() && !isAuthorized(event, sock)) {
        continue;
      }

      const sudoCommands = ['addsudo', 'removesudo', 'listsudo'];
      if (sudoCommands.includes(command)) {
        if (!isBotOwner(event, sock)) {
          await sock.sendMessage(event.key.remoteJid, { text: 'Only the bot owner can manage SUDO users.' });
          continue;
        }
        if (command === 'listsudo') {
          const numbers = sudoNumbers();
          await sock.sendMessage(event.key.remoteJid, { text: numbers.length ? `SUDO users:\n${numbers.join('\n')}` : 'No SUDO users configured.' });
          continue;
        }

        const targets = sudoTargets(event, args);
        if (!targets.length) {
          await sock.sendMessage(event.key.remoteJid, { text: `Usage: .${command} <number> or mention a number/user` });
          continue;
        }

        const current = sudoNumbers();
        const updated = command === 'addsudo'
          ? [...new Set([...current, ...targets])]
          : current.filter((number) => !targets.includes(number));
        updateEnvSetting('SUDO_USERS', updated.join(','));
        await sock.sendMessage(event.key.remoteJid, {
          text: command === 'addsudo'
            ? `Added SUDO: ${targets.join(', ')}`
            : `Removed SUDO: ${targets.join(', ')}`
        });
        if (command === 'addsudo') {
          for (const target of targets) {
            const jid = target.includes('@') ? target : `${target}@s.whatsapp.net`;
            await sock.sendMessage(jid, {
              text: 'Welcome — you have been added as a Companion to this bot. Your SUDO access is now active.'
            }).catch((error) => console.error('Companion welcome failed:', error?.message || error));
          }
        }
        continue;
      }

      if (command === 'companionwelcome') {
        if (!isAuthorized(event, sock)) continue;
        const targets = sudoTargets(event, args);
        if (!targets.length) {
          await sock.sendMessage(event.key.remoteJid, { text: 'Usage: .companionwelcome <number or mention>' });
          continue;
        }
        for (const target of targets) {
          const jid = target.includes('@') ? target : `${target}@s.whatsapp.net`;
          await sock.sendMessage(jid, {
            text: 'Welcome — you have been added as a Companion to this bot.'
          }).catch((error) => console.error('Companion welcome failed:', error?.message || error));
        }
        await sock.sendMessage(event.key.remoteJid, { text: 'Companion welcome sent.' });
        continue;
      }

      if (command === 'tagall') {
        const response = await sendTagAllSequentially(sock, event, args);
        if (response) await reactAndReply(sock, event, response);
        continue;
      }

      const utilityCommands = ['ping', 'uptime', 'menu', 'help', 'status', 'time', 'say', 'fortune', 'math'];
      const featureCommandsList = ['youtube-info', 'mediafire', 'qr', 'calc', 'ttt', 'quote', 'youtube-download', 'anime', 'anime-download', 'mediafire-download'];
      const groupCommands = ['join', 'newgc', 'groupinfo', 'tagall', 'requests', 'approveall', 'rejectall', 'setgroupname', 'setgroupdesc', 'promote', 'demote', 'remove', 'kick', 'mute', 'open', 'close', 'rules', 'setrules', 'setwelcome', 'setgoodbye', 'antilink', 'antitoxic', 'antispam', 'warn', 'warns', 'left', 'leave'];
      const knownCommands = new Set([...utilityCommands, ...featureCommandsList, ...groupCommands, ...sudoCommands, ...ownerCommands, 'public', 'private', 'chatbot', 'ask', 'companionwelcome', 'sticker', 'toaudio', 'tomp3', 'toimage']);

      if (utilityCommands.includes(command)) {
        let response;
        if (command === 'ping') {
          try {
            const result = await networkPing();
            response = `🏓 Network: ${result.latencyMs} ms\n⬇️ Speed: ${result.mbPerSecond.toFixed(2)} MB/s\n📦 Sample: ${(result.bytes / 1_000_000).toFixed(2)} MB`;
          } catch (error) {
            response = `🏓 Network test failed: ${error?.message || 'unknown error'}`;
          }
        } else if (command === 'say') response = args || `Usage: ${prefix}say <text>`;
        else if (command === 'fortune') response = featureCommands.fortune();
        else if (command === 'math') response = featureCommands.math(args);
        else if (command === 'menu' || command === 'help') {
          const logo = path.join(__dirname, 'assets', 'minimalist-logo.png');
          await sock.sendMessage(event.key.remoteJid, { react: { text: '⚡', key: event.key } }).catch(() => {});
          await sock.sendMessage(event.key.remoteJid, {
            image: fs.existsSync(logo) ? fs.readFileSync(logo) : { url: logo },
            caption: `${runtime.greeting || 'Hello!!! Minimalist here, how are you doing?'} ✨ Keep your aura bright and let's get things done!\n\n${resolveCommand(normalized, { startedAt, prefix })}`
          }, { quoted: event });
          continue;
        }
        else response = resolveCommand(normalized, { startedAt, prefix });
        if (response) await reactAndReply(sock, event, response);
      } else if (featureCommandsList.includes(command)) {
        try {
          if (command === 'youtube-download') {
            const download = await youtubeDownload(args);
            await sock.sendMessage(event.key.remoteJid, {
              video: download.buffer,
              caption: download.title
            });
          } else if (command === 'anime') {
            const results = await animeSearch(args);
            const text = results.length
              ? results.map((anime, index) => `${index + 1}. ${anime.title}${anime.year ? ` (${anime.year})` : ''}${anime.episodes ? ` — ${anime.episodes} eps` : ''}\n${anime.url}`).join('\n\n')
              : 'No anime found.';
            await sock.sendMessage(event.key.remoteJid, { text });
          } else if (command === 'anime-download') {
            const buffer = await downloadAuthorizedMedia(args);
            await sock.sendMessage(event.key.remoteJid, { document: buffer, mimetype: 'video/mp4', fileName: 'anime.mp4' });
          } else if (command === 'mediafire-download') {
            const { mediafire } = require('./src/features');
            const result = await mediafire(args);
            const buffer = await downloadAuthorizedMedia(result.download);
            await sock.sendMessage(event.key.remoteJid, { document: buffer, fileName: result.filename || 'mediafire-download' });
          } else {
            const response = await featureCommands[command](args, { chatJid: event.key.remoteJid });
            if (response?.image) {
              await sock.sendMessage(event.key.remoteJid, { react: { text: '⚡', key: event.key } }).catch(() => {});
              await sock.sendMessage(event.key.remoteJid, { image: response.image, caption: args }, { quoted: event });
            } else if (typeof response === 'string') {
              await reactAndReply(sock, event, response);
            }
          }
        } catch (error) {
          console.error(`Command ${command} failed:`, error?.message || error);
          await sock.sendMessage(event.key.remoteJid, { text: `Could not run ${command}: ${error?.message || 'unknown error'}` });
        }
      } else if (command === 'sticker' || command === 'toaudio' || command === 'tomp3' || command === 'toimage') {
        try {
          const media = quotedOrDirectMedia(event.message);
          if (!media) throw new Error(`Reply to or send media, then use !${command}.`);
          const buffer = await downloadEventMedia(sock, event, media);
          if (command === 'sticker') {
            const sticker = await mediaToSticker(buffer, media.type, media.type === 'video' ? 'mp4' : media.type === 'sticker' ? 'webp' : 'png');
            await sock.sendMessage(event.key.remoteJid, { sticker });
          } else if (command === 'toimage') {
            const image = await stickerToImage(buffer);
            await sock.sendMessage(event.key.remoteJid, { image, mimetype: 'image/png' });
          } else {
            const mp3 = await mediaToMp3(buffer, media.type === 'video' ? 'mp4' : 'bin');
            await sock.sendMessage(event.key.remoteJid, { audio: mp3, mimetype: 'audio/mpeg', ptt: false });
          }
        } catch (error) {
          console.error(`Command ${command} failed:`, error?.message || error);
          await sock.sendMessage(event.key.remoteJid, { text: `Could not run ${command}: ${error?.message || 'unknown error'}` });
        }
      } else if (groupCommands.includes(command)) {
        try {
          const response = await handleGroupCommand(sock, event, command, args);
          if (typeof response === 'string') {
            await sock.sendMessage(event.key.remoteJid, { text: response });
          } else if (response) {
            await sock.sendMessage(event.key.remoteJid, response);
          }
        } catch (error) {
          console.error(`Command ${command} failed:`, error?.message || error);
          await sock.sendMessage(event.key.remoteJid, { text: `Could not run ${command}: ${error?.message || 'unknown error'}` });
        }
      } else if (text.startsWith(prefix)) {
        const suggestion = commandSuggestion(command, [...knownCommands]);
        await reactAndReply(sock, event, suggestion
          ? `Unknown command. Did you mean ${prefix}${suggestion}?`
          : `Unknown command. Send ${prefix}menu for available commands.`);
      } else if (
        toBool(process.env.CHATBOT, false) &&
        !text.startsWith(prefix) &&
        !knownCommands.has(command) &&
        !event.key.fromMe &&
        !event.key.remoteJid?.endsWith('@g.us')
      ) {
        if (process.env.OPENCODE_ZEN_API_KEY) {
          try {
            await sock.sendMessage(event.key.remoteJid, { text: await opencodeZenChat(text) }, { quoted: event });
          } catch (error) {
            console.error('OpenCode Zen chat failed:', error?.message || error);
            await sock.sendMessage(event.key.remoteJid, { text: chatbotReply(text) }, { quoted: event });
          }
        } else {
          await sock.sendMessage(event.key.remoteJid, { text: chatbotReply(text) }, { quoted: event });
        }
      }
    }
  });
}

startDashboard({ startedAt });
startBot().catch((error) => {
  console.error('Minimalist failed to start:', error);
  process.exitCode = 1;
});
