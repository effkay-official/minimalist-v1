'use strict';

const axios = require('axios');
const cheerio = require('cheerio');
const QRCode = require('qrcode');
const sharp = require('sharp');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegInstaller = require('@ffmpeg-installer/ffmpeg');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { performance } = require('node:perf_hooks');

ffmpeg.setFfmpegPath(ffmpegInstaller.path);

async function networkPing() {
  const latencyStart = performance.now();
  await axios.head('https://speed.cloudflare.com/', { timeout: 8000 });
  const latencyMs = Math.round(performance.now() - latencyStart);

  const downloadStart = performance.now();
  const response = await axios.get('https://speed.cloudflare.com/__down?bytes=2000000', {
    responseType: 'arraybuffer',
    timeout: 15000,
    headers: { 'Cache-Control': 'no-cache' }
  });
  const elapsedSeconds = (performance.now() - downloadStart) / 1000;
  const bytes = Buffer.byteLength(response.data);
  const mbPerSecond = elapsedSeconds > 0 ? bytes / 1_000_000 / elapsedSeconds : 0;
  return { latencyMs, mbPerSecond, bytes };
}

const fortunes = [
  'Small steps still move you forward.',
  'Keep it simple and finish what matters.',
  'A useful answer is better than a fast answer.',
  'Prepare, then act.'
];

const ticTacToeSessions = new Map();

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function calculate(expression) {
  if (!/^[0-9+\-*/().%\s]+$/.test(expression)) throw new Error('Only numbers and + - * / ( ) % are allowed.');
  if (expression.length > 100) throw new Error('Expression is too long.');
  const result = Function(`"use strict"; return (${expression.replace(/%/g, '/100')})`)();
  if (!Number.isFinite(result)) throw new Error('The result is not finite.');
  return result;
}

function generateMath(mode = 'easy') {
  const ranges = { easy: [-10, 10], medium: [-40, 40], hard: [-100, 100] };
  const [min, max] = ranges[mode] || ranges.easy;
  const operators = ['+', '-', '*'];
  const operator = operators[randomInt(0, operators.length - 1)];
  const left = randomInt(min, max);
  const right = randomInt(min, max);
  const answer = operator === '+' ? left + right : operator === '-' ? left - right : left * right;
  return { question: `${left} ${operator === '*' ? '×' : operator} ${right}`, answer };
}

function getWinner(board) {
  const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  for (const [a,b,c] of lines) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a];
  }
  return null;
}

function renderBoard(board) {
  const cells = board.map((value, index) => value || index + 1);
  return `${cells[0]} ${cells[1]} ${cells[2]}\n${cells[3]} ${cells[4]} ${cells[5]}\n${cells[6]} ${cells[7]} ${cells[8]}`;
}

function ticTacToe(chatJid, move) {
  let game = ticTacToeSessions.get(chatJid);
  if (!game) {
    game = { board: Array(9).fill(''), turn: 'X' };
    ticTacToeSessions.set(chatJid, game);
  }
  if (/^(reset|new)$/i.test(move || '')) game = { board: Array(9).fill(''), turn: 'X' };
  else {
    const position = Number(move);
    if (!Number.isInteger(position) || position < 1 || position > 9) return `Usage: !ttt <1-9> or !ttt reset\n${renderBoard(game.board)}\nTurn: ${game.turn}`;
    if (game.board[position - 1]) return `That position is occupied.\n${renderBoard(game.board)}\nTurn: ${game.turn}`;
    game.board[position - 1] = game.turn;
    const winner = getWinner(game.board);
    if (winner) {
      ticTacToeSessions.delete(chatJid);
      return `Winner: ${winner}\n${renderBoard(game.board)}`;
    }
    if (game.board.every(Boolean)) {
      ticTacToeSessions.delete(chatJid);
      return `Draw\n${renderBoard(game.board)}`;
    }
    game.turn = game.turn === 'X' ? 'O' : 'X';
  }
  ticTacToeSessions.set(chatJid, game);
  return `${renderBoard(game.board)}\nTurn: ${game.turn}`;
}

async function mediafire(url) {
  if (!/^https?:\/\/(?:www\.)?mediafire\.com\//i.test(url)) throw new Error('Use a valid Mediafire URL.');
  const { data } = await axios.get(url, { timeout: 15000 });
  const $ = cheerio.load(data);
  const download = $('a#downloadButton').attr('href');
  const filename = $('div.filename').text().trim() || 'Mediafire file';
  if (!download) throw new Error('Download link was not found.');
  return { filename, download };
}

async function youtubeMetadata(url) {
  if (!/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(url)) throw new Error('Use a valid YouTube URL.');
  const { data } = await axios.get(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, { timeout: 15000 });
  return { title: data.title, author: data.author_name, url };
}

async function qrText(text) {
  if (!text) throw new Error('Usage: !qr <text>');
  return QRCode.toBuffer(text, { type: 'png', width: 512 });
}

async function imageToSticker(buffer) {
  return sharp(buffer).rotate().resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).webp({ lossless: false, quality: 82 }).toBuffer();
}

async function stickerToImage(buffer) {
  return sharp(buffer).png().toBuffer();
}

async function mediaToSticker(buffer, mediaType = 'image', extension = 'bin') {
  if (mediaType === 'image') return imageToSticker(buffer);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'minimalist-sticker-'));
  const input = path.join(directory, `input.${extension}`);
  const output = path.join(directory, 'output.webp');
  fs.writeFileSync(input, buffer);
  try {
    await new Promise((resolve, reject) => {
      ffmpeg(input)
        .outputOptions(['-vf', 'fps=12,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000', '-t', '8', '-loop', '0'])
        .format('webp')
        .save(output)
        .on('end', resolve)
        .on('error', reject);
    });
    return fs.readFileSync(output);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

async function mediaToMp3(buffer, extension = 'bin') {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'minimalist-'));
  const input = path.join(directory, `input.${extension}`);
  const output = path.join(directory, 'output.mp3');
  fs.writeFileSync(input, buffer);
  try {
    await new Promise((resolve, reject) => {
      ffmpeg(input).noVideo().audioCodec('libmp3lame').audioBitrate('128k').format('mp3').save(output).on('end', resolve).on('error', reject);
    });
    return fs.readFileSync(output);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

async function youtubeDownload(url) {
  if (!/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(url)) throw new Error('Use a valid YouTube URL.');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'minimalist-youtube-'));
  const outputTemplate = path.join(directory, 'video.%(ext)s');
  const ytDlp = path.join(process.env.APPDATA || '', 'Python', 'Python315', 'Scripts', 'yt-dlp.exe');
  const executable = fs.existsSync(ytDlp) ? ytDlp : 'python';
  const args = fs.existsSync(ytDlp)
    ? ['--no-playlist', '-f', 'b[ext=mp4][height<=720]/bv*[height<=720][ext=mp4]+ba/b[height<=720]', '--merge-output-format', 'mp4', '-o', outputTemplate, url]
    : ['-m', 'yt_dlp', '--no-playlist', '-f', 'b[ext=mp4][height<=720]/bv*[height<=720][ext=mp4]+ba/b[height<=720]', '--merge-output-format', 'mp4', '-o', outputTemplate, url];
  await new Promise((resolve, reject) => {
    const child = spawn(executable, args, { cwd: directory });
    let stderr = '';
    child.stderr.on('data', (chunk) => stderr += chunk.toString());
    child.on('error', reject);
    child.on('exit', (code) => code === 0 ? resolve() : reject(new Error(stderr.slice(-500) || `yt-dlp exited with ${code}`)));
  });
  const file = fs.readdirSync(directory).find((name) => /^video\./.test(name));
  if (!file) throw new Error('yt-dlp did not create a media file.');
  const buffer = fs.readFileSync(path.join(directory, file));
  fs.rmSync(directory, { recursive: true, force: true });
  if (buffer.length > 45 * 1024 * 1024) throw new Error('Downloaded media exceeds the 45 MB WhatsApp send limit.');
  return { title: path.basename(file), buffer };
}

async function animeSearch(query) {
  if (!query) throw new Error('Usage: !anime <title>');
  try {
    const { data } = await axios.get('https://api.jikan.moe/v4/anime', { params: { q: query, limit: 5 }, timeout: 8000 });
    if (data?.data) return data.data.slice(0, 5).map((anime) => ({ title: anime.title, year: anime.year, episodes: anime.episodes, url: anime.url }));
  } catch {}
  const { data } = await axios.get('https://kitsu.io/api/edge/anime', { params: { 'filter[text]': query, 'page[limit]': 5 }, timeout: 10000 });
  if (data?.data?.length) return data.data.slice(0, 5).map((anime) => ({ title: anime.attributes.canonicalTitle || anime.attributes.titles?.en || anime.attributes.titles?.ja_jp, year: anime.attributes.startDate?.slice(0, 4), episodes: anime.attributes.episodeCount, url: `https://kitsu.io/anime/${anime.attributes.slug}` }));
  throw new Error('Anime services returned no usable response.');
}

function zenChatEndpoint(baseUrl) {
  const normalized = (baseUrl || 'https://opencode.ai/zen/v1').replace(/\/+$/, '');
  return normalized.endsWith('/chat/completions')
    ? normalized
    : `${normalized}/chat/completions`;
}

async function postZenChat(endpoint, apiKey, model, message) {
  return axios.post(endpoint, {
    model,
    messages: [
      { role: 'system', content: 'You are Minimalist, a concise and helpful WhatsApp bot companion.' },
      { role: 'user', content: message }
    ]
  }, {
    timeout: 30000,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    validateStatus: (status) => status >= 200 && status < 300
  });
}

async function opencodeZenChat(message) {
  const apiKey = process.env.OPENCODE_ZEN_API_KEY;
  if (!apiKey) throw new Error('OPENCODE_ZEN_API_KEY is not configured.');
  const model = process.env.OPENCODE_ZEN_MODEL || 'big-pickle';
  let data;
  try {
    ({ data } = await postZenChat(zenChatEndpoint(process.env.OPENCODE_ZEN_BASE_URL), apiKey, model, message));
  } catch (error) {
    const status = error.response?.status;
    if (status === 405) throw new Error('Zen endpoint rejected POST (405). OPENCODE_ZEN_BASE_URL is not the OpenAI-compatible chat endpoint; use the provider’s documented chat/completions URL.');
    if (status === 401 || status === 403) throw new Error('Zen authentication failed (401/403). Check/revoke and replace the API key.');
    if (status === 404) throw new Error('Zen endpoint or model was not found (404). Check OPENCODE_ZEN_BASE_URL and OPENCODE_ZEN_MODEL.');
    if (status === 429) throw new Error('Zen rate limit reached (429). Wait and try again.');
    if (status >= 500) throw new Error(`Zen provider error (${status}). Try again later.`);
    if (error.code === 'ECONNABORTED') throw new Error('Zen request timed out.');
    throw new Error(status ? `Zen request failed (${status}).` : `Zen connection failed (${error.code || 'network'}).`);
  }
  const content = data?.choices?.[0]?.message?.content || data?.choices?.[0]?.text;
  if (!content) throw new Error('The AI provider returned no response.');
  return typeof content === 'string' ? content : JSON.stringify(content);
}

async function downloadAuthorizedMedia(url) {
  if (!/^https?:\/\//i.test(url)) throw new Error('Use an http(s) URL.');
  const response = await axios.get(url, { responseType: 'arraybuffer', timeout: 30000, maxRedirects: 5, maxContentLength: 45 * 1024 * 1024 });
  return Buffer.from(response.data);
}

const featureCommands = {
  fortune: () => fortunes[randomInt(0, fortunes.length - 1)],
  math: (args) => {
    const problem = generateMath((args || '').split(/\s+/)[0]);
    return `Solve: ${problem.question}\nAnswer: ${problem.answer}`;
  },
  'youtube-info': async (args) => { const result = await youtubeMetadata(args); return `*${result.title}*\nAuthor: ${result.author}\n${result.url}`; },
  mediafire: async (args) => { const result = await mediafire(args); return `*${result.filename}*\n${result.download}`; },
  calc: (args) => `${calculate(args)}`,
  ttt: (args, context) => ticTacToe(context.chatJid, args),
  quote: () => fortunes[randomInt(0, fortunes.length - 1)],
  qr: async (args) => ({ image: await qrText(args) })
};

module.exports = { featureCommands, networkPing, opencodeZenChat, zenChatEndpoint, generateMath, calculate, ticTacToe, mediafire, youtubeMetadata, qrText, imageToSticker, stickerToImage, mediaToSticker, mediaToMp3, youtubeDownload, animeSearch, downloadAuthorizedMedia };
