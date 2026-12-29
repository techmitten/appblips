// Files attached to an Agent message (src/lib/agentAttachments.js): the limits,
// and telling text (checked against the Terms) from other files.
// Run: node --test testing/testAgentAttachments.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addAgentAttachments, MAX_AGENT_ATTACHMENTS, MAX_AGENT_FILE_BYTES, MAX_AGENT_TEXT_BYTES, readAgentAttachment } from '../src/lib/agentAttachments.js';

test('text is read as text whatever its type; binary keeps its bytes', async () => {
  assert.deepEqual(await readAgentAttachment(new File(['a,b\né'], 'data.csv', { type: 'application/octet-stream' })), { name: 'data.csv', size: 6, text: 'a,b\né' });
  const svg = await readAgentAttachment(new File(['<svg/>'], 'a.svg', { type: 'image/svg+xml' }));
  assert.equal(svg.text, '<svg/>', 'an SVG is text, so it is checked like text');
  for (const bytes of [[0xff, 0xfe, 0x41], [0x41, 0x00, 0x42]]) {
    const file = await readAgentAttachment(new File([new Uint8Array(bytes)], 'x.bin'));
    assert.deepEqual([...file.bytes], bytes);
    assert.equal('text' in file, false);
  }
});

test('size limits: text has a lower one, because all of it is checked', async () => {
  const text = new File(['x'.repeat(MAX_AGENT_TEXT_BYTES + 1)], 'big.txt');
  await assert.rejects(readAgentAttachment(text), /big\.txt is too large \(text files up to 4\.0 MB\)/);
  const binary = new Uint8Array(MAX_AGENT_TEXT_BYTES + 1).fill(0);
  assert.equal((await readAgentAttachment(new File([binary], 'ok.bin'))).size, binary.length);
  await assert.rejects(readAgentAttachment(new File([new Uint8Array(MAX_AGENT_FILE_BYTES + 1)], 'huge.bin')), /huge\.bin is too large \(limit 10\.0 MB\)/);
});

test('files that cannot be used are reported and the others still attached', async () => {
  const unreadable = { name: 'gone.txt', size: 1, type: '', arrayBuffer: async () => { throw new Error('moved'); } };
  const mixed = await addAgentAttachments([], [unreadable, new File(['ok'], 'ok.txt')]);
  assert.deepEqual(mixed.attachments.map((a) => a.name), ['ok.txt']);
  assert.equal(mixed.error, 'Could not read gone.txt.');

  const current = Array.from({ length: MAX_AGENT_ATTACHMENTS - 1 }, (_, i) => ({ name: `${i}` }));
  const full = await addAgentAttachments(current, [new File(['a'], 'a.txt'), new File(['b'], 'b.txt'), new File(['c'], 'c.txt')]);
  assert.equal(full.attachments.length, MAX_AGENT_ATTACHMENTS);
  assert.equal(full.error, `Up to ${MAX_AGENT_ATTACHMENTS} files can be attached to one message.`);
  assert.equal(current.length, MAX_AGENT_ATTACHMENTS - 1, 'the current list is not changed');
});
