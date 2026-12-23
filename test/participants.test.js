'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

function normalizeParticipants(participants) {
  return (participants || []).map((participant) =>
    typeof participant === 'string' ? participant : (participant?.id || participant?.jid || participant?.phoneNumber)
  ).filter((jid) => typeof jid === 'string' && jid);
}

test('participant strings normalize', () => {
  assert.deepEqual(normalizeParticipants(['123@s.whatsapp.net']), ['123@s.whatsapp.net']);
});

test('participant objects normalize', () => {
  assert.deepEqual(normalizeParticipants([{ id: '123@s.whatsapp.net' }, { jid: '456@s.whatsapp.net' }]), [
    '123@s.whatsapp.net',
    '456@s.whatsapp.net'
  ]);
});

test('mixed and invalid participants are filtered', () => {
  assert.deepEqual(normalizeParticipants(['123@s.whatsapp.net', null, {}, { phoneNumber: '456@s.whatsapp.net' }]), [
    '123@s.whatsapp.net',
    '456@s.whatsapp.net'
  ]);
});
