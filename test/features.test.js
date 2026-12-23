'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { generateMath, mediafire, youtubeMetadata, qrText, calculate, ticTacToe, zenChatEndpoint } = require('../src/features');

test('math generator returns a solvable problem', () => {
  const problem = generateMath('easy');
  assert.match(problem.question, /\d/);
  assert.equal(typeof problem.answer, 'number');
});

test('mediafire rejects invalid URL', async () => {
  await assert.rejects(() => mediafire('https://example.com/file'), /valid Mediafire/);
});

test('youtube metadata rejects invalid URL', async () => {
  await assert.rejects(() => youtubeMetadata('https://example.com'), /valid YouTube/);
});

test('qr returns PNG bytes', async () => {
  const buffer = await qrText('Minimalist');
  assert.ok(buffer.length > 100);
  assert.equal(buffer.subarray(1, 4).toString(), 'PNG');
});

test('calculator evaluates a safe expression', () => {
  assert.equal(calculate('(2 + 3) * 4'), 20);
});

test('tic-tac-toe accepts moves and renders a board', () => {
  const response = ticTacToe('test-chat', '5');
  assert.match(response, /Turn: O/);
});

test('Zen chat endpoint is normalized', () => {
  assert.equal(zenChatEndpoint('https://opencode.ai/zen/v1'), 'https://opencode.ai/zen/v1/chat/completions');
  assert.equal(zenChatEndpoint('https://opencode.ai/zen/v1/chat/completions'), 'https://opencode.ai/zen/v1/chat/completions');
});
