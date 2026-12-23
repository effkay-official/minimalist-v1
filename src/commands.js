'use strict';

function formatUptime(startedAt, now = Date.now()) {
  const totalSeconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${hours}h ${minutes}m ${seconds}s`;
}

function resolveCommand(input, { startedAt = Date.now(), prefix = '.' } = {}) {
  const [command] = input.trim().split(/\s+/);
  switch ((command || '').toLowerCase()) {
    case 'ping': return 'Running network speed test...';
    case 'uptime': return `Uptime: ${formatUptime(startedAt)}`;
    case 'status': return 'Minimalist is online.';
    case 'time': return `Local time: ${new Date().toLocaleString()}`;
    case 'menu':
    case 'help':
      return [
        '[  INFO BOT ]',
        '|  ≫ OWNER: Minimalist',
        '|  ≫ VERSION: 1.0.0',
        `|  ≫ PREFIX: ${prefix}`,
        '',
        '[  MAIN HUB ]',
        `|  ≫ ${prefix}menu`,
        `|  ≫ ${prefix}ping`,
        `|  ≫ ${prefix}uptime`,
        `|  ≫ ${prefix}status`,
        '',
        '[  CHATBOT ]',
        `|  ≫ ${prefix}ask <message>`,
        `|  ≫ ${prefix}chatbot on|off|status`,
        '',
        '[  MEDIA ]',
        `|  ≫ ${prefix}sticker`,
        `|  ≫ ${prefix}toaudio`,
        `|  ≫ ${prefix}tomp3`,
        `|  ≫ ${prefix}toimage`,
        `|  ≫ ${prefix}youtube-download <url>`,
        '',
        '[  GROUP ADMIN ]',
        `|  ≫ ${prefix}promote <number|mention>`,
        `|  ≫ ${prefix}demote <number|mention>`,
        `|  ≫ ${prefix}remove <number|mention>`,
        `|  ≫ ${prefix}mute / ${prefix}open / ${prefix}close`,
        `|  ≫ ${prefix}tagall [message]`,
        `|  ≫ ${prefix}tagall on|off`,
        `|  ≫ ${prefix}companionwelcome <number|mention>`,
        `|  ≫ ${prefix}rules / ${prefix}setrules <text>`,
        `|  ≫ ${prefix}setwelcome <template>`,
        `|  ≫ ${prefix}setgoodbye <template>`,
        `|  ≫ ${prefix}antilink on|off`,
        `|  ≫ ${prefix}antitoxic on|off`,
        `|  ≫ ${prefix}antispam on|off`,
        `|  ≫ ${prefix}warn <number|mention>`,
        `|  ≫ ${prefix}warns <number|mention>`,
        '',
        '[  OWNER ]',
        `|  ≫ ${prefix}maintenance on|off`,
        `|  ≫ ${prefix}dashboard`,
        `|  ≫ ${prefix}botlogs`,
        `|  ≫ ${prefix}broadcast <message>`,
        `|  ≫ ${prefix}restart`,
        `|  ≫ ${prefix}listsudo`,
        `|  ≫ ${prefix}addsudo <number>`,
        `|  ≫ ${prefix}removesudo <number>`
      ].join('\n');
    default: return `Unknown command. Send ${prefix}menu for available commands.`;
  }
}

module.exports = { formatUptime, resolveCommand };
