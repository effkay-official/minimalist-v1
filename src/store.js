'use strict';

const fs = require('node:fs');
const path = require('node:path');

const dataDirectory = process.env.DATA_DIRECTORY || path.join(__dirname, '..', 'data');

function ensureFile(fileName, fallback) {
  fs.mkdirSync(dataDirectory, { recursive: true });
  const filePath = path.join(dataDirectory, fileName);
  if (!fs.existsSync(filePath)) fs.writeFileSync(filePath, JSON.stringify(fallback, null, 2));
  return filePath;
}

function readJson(fileName, fallback) {
  const filePath = ensureFile(fileName, fallback);
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    fs.writeFileSync(filePath, JSON.stringify(fallback, null, 2));
    return fallback;
  }
}

function writeJson(fileName, value) {
  const filePath = ensureFile(fileName, Array.isArray(value) ? [] : {});
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2));
}

function groupSettings() {
  return readJson('group-settings.json', {});
}

function saveGroupSettings(settings) {
  writeJson('group-settings.json', settings);
}

function warnings() {
  return readJson('warnings.json', {});
}

function saveWarnings(value) {
  writeJson('warnings.json', value);
}

function logs() {
  return readJson('logs.json', []);
}

function appendLog(entry) {
  const value = logs();
  value.push({ at: new Date().toISOString(), ...entry });
  writeJson('logs.json', value.slice(-500));
}

function runtimeSettings() {
  return readJson('runtime-settings.json', {
    botName: 'Minimalist',
    ownerName: '',
    greeting: 'Hello!!! Minimalist here, how are you doing?',
    mode: '',
    maintenance: false,
    timezone: 'UTC'
  });
}

function saveRuntimeSettings(settings) {
  writeJson('runtime-settings.json', settings);
}

module.exports = {
  groupSettings,
  saveGroupSettings,
  warnings,
  saveWarnings,
  logs,
  appendLog,
  runtimeSettings,
  saveRuntimeSettings
};
