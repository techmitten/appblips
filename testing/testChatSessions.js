// Chat sessions over a project's version history (src/lib/chatSessions.js).
// Run: node --test testing/testChatSessions.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getChatSessionStartIndex, groupVersionsByChatSession, migrateChatSessions, newChatSessionId } from '../src/lib/chatSessions.js';

const ids = (versions) => versions.map((v) => v.sessionId);

test('older projects: versions before the "new chat" cutoff become their own session', () => {
  const versions = [{ code: 'a' }, { code: 'b' }, { code: 'c' }];
  const { versions: out, currentChatSessionId } = migrateChatSessions(versions, 2);
  assert.deepEqual(out.map((v) => v.code), ['a', 'b', 'c'], 'no version is lost');
  assert.equal(out[0].sessionId, out[1].sessionId);
  assert.notEqual(out[1].sessionId, out[2].sessionId);
  assert.equal(currentChatSessionId, out[2].sessionId);

  // "New chat" was clicked and nothing built since: the new session is empty.
  const atEnd = migrateChatSessions(versions, 3);
  assert.equal(new Set(ids(atEnd.versions)).size, 1);
  assert.ok(!ids(atEnd.versions).includes(atEnd.currentChatSessionId));

  const never = migrateChatSessions(versions, undefined);
  assert.deepEqual(new Set(ids(never.versions)), new Set([never.currentChatSessionId]));
});

test('a migrated project is left alone, and an empty one still gets a session', () => {
  const versions = [{ sessionId: 's1' }, { sessionId: 's2' }];
  assert.deepEqual(migrateChatSessions(versions, 1, 's3'), { versions, currentChatSessionId: 's3' });
  assert.equal(migrateChatSessions(versions, 1).currentChatSessionId, 's2');
  assert.deepEqual(migrateChatSessions(undefined).versions, []);
  assert.ok(migrateChatSessions([]).currentChatSessionId);
  assert.notEqual(newChatSessionId(), newChatSessionId());
});

test('grouping and session starts', () => {
  const versions = ['a', 'a', 'b', 'b', 'b', 'a'].map((sessionId) => ({ sessionId }));
  assert.deepEqual(groupVersionsByChatSession(versions), [
    { id: 'a', start: 0, end: 1 }, { id: 'b', start: 2, end: 4 }, { id: 'a', start: 5, end: 5 },
  ]);
  assert.deepEqual([0, 1, 3, 4, 5, -1, 99].map((i) => getChatSessionStartIndex(versions, i)), [0, 0, 2, 2, 5, 0, 0]);
});
