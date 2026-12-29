// Which Host names the self-hosted server answers (electron/server/hosts.js).
// testServer.js checks that server.js uses it.
// Run: node --test testing/testHosts.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hostAllowed } from '../electron/server/hosts.js';

test('this computer’s own names only, unless the owner lists more', () => {
  for (const host of ['localhost', 'localhost:3000', '127.0.0.1:80', '[::1]:3000', 'app.localhost', 'LOCALHOST']) assert.equal(hostAllowed(host, {}), true, host);
  for (const host of ['', undefined, 'evil.example', '192.168.1.5:3000', 'localhost.evil.example', 'notlocalhost', 'a b']) assert.equal(hostAllowed(host, {}), false, String(host));
  const env = { APPBLIPS_ALLOWED_HOSTS: ' App.Example.com , 192.168.1.5,' };
  for (const host of ['app.example.com', 'APP.example.com:8443', '192.168.1.5:3000', 'localhost']) assert.equal(hostAllowed(host, env), true, host);
  for (const host of ['example.com', 'x.app.example.com', '192.168.1.50', '']) assert.equal(hostAllowed(host, env), false, host);
  assert.equal(hostAllowed('old.example', { AICODEZERO_ALLOWED_HOSTS: 'old.example' }), true, 'the name before the rename');
});
