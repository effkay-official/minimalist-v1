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
      return `[  INFO BOT ]\n|  ≫ OWNER: Minimalist\n|  ≫ VERSION: 1.0.0\n|  ≫ PREFIX: ${prefix}\n|  ≫ MODE: Public\n\n[  MAIN HUB ]\n|  ≫ ${prefix}menu\n|  ≫ ${prefix}ping\n|  ≫ ${prefix}uptime\n|  ≫ ${prefix}status\n|  ≫ ${prefix}time\n\n[  UTILITIES ]\n|  ≫ ${prefix}say <text>\n|  ≫ ${prefix}fortune\n|  ≫ ${prefix}quote\n|  ≫ ${prefix}math [easy|medium|hard]\n|  ≫ ${prefix}calc <expression>\n|  ≫ ${prefix}ttt [1-9|reset]\n|  ≫ ${prefix}qr <text>\n\n[  MEDIA ]\n|  ≫ ${prefix}sticker\n|  ≫ ${prefix}toaudio\n|  ≫ ${prefix}tomp3\n|  ≫ ${prefix}youtube-info <url>\n|  ≫ ${prefix}youtube-download <url>\n|  ≫ ${prefix}mediafire <url>\n|  ≫ ${prefix}mediafire-download <url>\n|  ≫ ${prefix}anime <title>\n\n[  GROUP ]\n|  ≫ ${prefix}groupinfo\n|  ≫ ${prefix}tagall [message]\n|  ≫ ${prefix}requests\n|  ≫ ${prefix}approveall\n|  ≫ ${prefix}rejectall\n|  ≫ ${prefix}setgroupname <name>\n|  ≫ ${prefix}setgroupdesc <text>\n|  ≫ ${prefix}left\n\n[  ACCESS ]\n|  ≫ ${prefix}public\n|  ≫ ${prefix}private\n|  ≫ ${prefix}listsudo\n|  ≫ ${prefix}addsudo <number>\n|  ≫ ${prefix}removesudo <number>`;
    default: return `Unknown command. Send ${prefix}menu for available commands.`;
  }
}

module.exports = { formatUptime, resolveCommand };
