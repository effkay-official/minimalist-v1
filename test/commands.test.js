'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { formatUptime, resolveCommand } = require('../src/commands');

test('ping returns a response', () => {
  assert.equal(resolveCommand('ping'), 'Running network speed test...');
});

test('menu includes configured prefix', () => {
  assert.match(resolveCommand('menu', { prefix: '.' }), /\.ping/);
});

test('uptime is formatted', () => {
  assert.equal(formatUptime(1000, 3662000), '1h 1m 1s');
});

test('unknown commands are handled', () => {
  assert.match(resolveCommand('missing'), /Unknown command/);
  assert.match(resolveCommand('menu'), /\.ping/);
});
