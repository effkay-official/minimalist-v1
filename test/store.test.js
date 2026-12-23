'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('runtime settings persist and default safely', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'minimalist-store-'));
  process.env.DATA_DIRECTORY = directory;
  delete require.cache[require.resolve('../src/store')];
  const store = require('../src/store');
  const settings = store.runtimeSettings();
  assert.equal(settings.botName, 'Minimalist');
  store.saveRuntimeSettings({ ...settings, botName: 'Aura Bot', maintenance: true });
  delete require.cache[require.resolve('../src/store')];
  const restored = require('../src/store').runtimeSettings();
  assert.equal(restored.botName, 'Aura Bot');
  assert.equal(restored.maintenance, true);
});
