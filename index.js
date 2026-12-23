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
const fs = require('node:fs');
const path = require('node:path');
const {
  imageToSticker,
  mediaToMp3,
  youtubeDownload,
  animeSearch,
  downloadAuthorizedMedia,
  networkPing
} = require('./src/features');

const authDirectory = process.env.AUTH_DIRECTORY || './session';
const prefix = process.env.PREFIX || '.';
const startedAt = Date.now();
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
    return 'Hello!!! Minimalist here, how are you doing? ✨ Keep your aura bright!';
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
  const quoted = message?.extendedTextMessage?.contextInfo?.quotedMessage;
  if (quoted?.imageMessage) return { content: { imageMessage: quoted.imageMessage }, type: 'image' };
  if (quoted?.videoMessage) return { content: { videoMessage: quoted.videoMessage }, type: 'video' };
  if (quoted?.audioMessage) return { content: { audioMessage: quoted.audioMessage }, type: 'audio' };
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
  const adminCommands = ['requests', 'approveall', 'rejectall', 'setgroupname', 'setgroupdesc', 'tagall'];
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
  const mentioned = mentionedJids(event.message).map(normalizeJid).filter(Boolean);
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
  const { state, saveCreds } = await useMultiFileAuthState(authDirectory);
  const { version } = await fetchLatestBaileysVersion();
  const processedMessageIds = new Set();
  const commandRateLimits = new Map();
  const sock = makeWASocket({
    auth: state,
    version,
    logger: pino({ level: process.env.LOG_LEVEL || 'silent' }),
    browser: ['Windows', 'Chrome', '120.0.0']
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('group-participants.update', async (update) => {
    if (!welcomeEnabled || update.action !== 'add' || !update.id?.endsWith('@g.us')) return;
    const names = (update.participants || []).map((jid) => `@${jid.split('@')[0]}`).join(' ');
    if (!names) return;
    await sock.sendMessage(update.id, {
      text: `Welcome ${names}! Hello!!! Minimalist here, how are you doing? ✨`,
      mentions: update.participants
    }).catch((error) => console.error('Welcome message failed:', error?.message || error));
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
        continue;
      }

      const utilityCommands = ['ping', 'uptime', 'menu', 'help', 'status', 'time', 'say', 'fortune', 'math'];
      const featureCommandsList = ['youtube-info', 'mediafire', 'qr', 'calc', 'ttt', 'quote', 'youtube-download', 'anime', 'anime-download', 'mediafire-download'];
      const groupCommands = ['join', 'newgc', 'groupinfo', 'tagall', 'requests', 'approveall', 'rejectall', 'setgroupname', 'setgroupdesc', 'left', 'leave'];
      const knownCommands = new Set([...utilityCommands, ...featureCommandsList, ...groupCommands, ...sudoCommands, 'public', 'private', 'sticker', 'toaudio', 'tomp3']);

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
            caption: `Hello!!! Minimalist here, how are you doing? ✨ Keep your aura bright and let's get things done!\n\n${resolveCommand(normalized, { startedAt, prefix })}`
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
      } else if (command === 'sticker' || command === 'toaudio' || command === 'tomp3') {
        try {
          const media = quotedOrDirectMedia(event.message);
          if (!media) throw new Error(`Reply to or send media, then use !${command}.`);
          const buffer = await downloadEventMedia(sock, event, media);
          if (command === 'sticker') {
            const sticker = await imageToSticker(buffer);
            await sock.sendMessage(event.key.remoteJid, { sticker });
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
      } else if (
        chatbotEnabled &&
        !text.startsWith(prefix) &&
        !knownCommands.has(command) &&
        !event.key.fromMe &&
        !event.key.remoteJid?.endsWith('@g.us')
      ) {
        await sock.sendMessage(event.key.remoteJid, { text: chatbotReply(text) });
      }
    }
  });
}

startBot().catch((error) => {
  console.error('Minimalist failed to start:', error);
  process.exitCode = 1;
});
