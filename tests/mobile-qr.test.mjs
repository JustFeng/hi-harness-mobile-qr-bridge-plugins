import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import WebSocket, { WebSocketServer } from 'ws';
import {
  createDirectChannel,
  createSecureTransport,
  fromBase64Url,
  generateIdentity,
  pairDevice,
} from '@justfeng/hh-secure-transport';
import { mobileQrExtension, startMobileQrServer } from '../extension.mjs';
import { createLoopbackRuntimeClient } from '../routes.mjs';

const HH_REPO = process.env.HH_REPO ?? '';
const { createChatClient, createSyncConnection } = await import(
  pathToFileURL(join(HH_REPO, 'packages/client-sdk/dist/index.js')).href
);
const { createDevPluginCatalog, resolveLocalPluginIds } = await import(
  pathToFileURL(join(HH_REPO, 'scripts/dev/local-plugins.mjs')).href
);

test('Standalone QR plugin mounted on @justfeng/hh-secure-transport pairs via QR URL and serves real @hh/client-sdk Mobile Web UI', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'hh-mqr-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const token = 'mock-runtime-token-0123456789abcdef';
  const messages = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.method === 'GET' && url.pathname === '/v1/chat/conversations/main') {
      res.end(JSON.stringify({ conversationId: 'conv-main' }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/v1/chat/conversations/conv-main/messages') {
      messages.push({ id: `m-${messages.length + 1}`, role: 'user', text: body.text });
      res.end(JSON.stringify({ conversationId: 'conv-main', cursor: String(messages.length), messages, runs: [], approvals: [], events: [] }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/v1/chat/sidechats') {
      res.end(JSON.stringify({ items: [{ id: 'sc-1', conversationId: 'sc-1', title: 'Side A' }] }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/v1/tasks') {
      res.end(JSON.stringify({ items: [{ id: 't-1', title: 'Ship mobile UI', state: 'open', revision: 1 }] }));
      return;
    }
    res.end(JSON.stringify({}));
  });
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.once('message', () => ws.send(JSON.stringify({ type: 'ready', cursor: '0' })));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => { wss.close(); server.close(r); }));
  const rtUrl = `http://127.0.0.1:${server.address().port}`;

  const bridge = await startMobileQrServer({
    stateDir: dir,
    host: '127.0.0.1',
    port: 0,
    tls: false,
    readRuntimeClient: async () => createLoopbackRuntimeClient({ url: rtUrl, token, agentId: 'default' }),
  });
  t.after(() => bridge.close());

  // 1. Mobile HTML & 35KB bundled SDK app served cleanly
  const html = await (await fetch(bridge.mobileUrl)).text();
  assert.ok(html.includes('/mobile/app.bundle.js'));
  const bundle = await (await fetch(`${bridge.origin}/mobile/app.bundle.js`)).text();
  assert.ok(bundle.length > 10_000);

  // 2. Decode QR invite URL just like mobile/app.mjs does
  const { qrUrl, qrDataUrl } = await bridge.createQrInvite();
  assert.ok(qrDataUrl.startsWith('data:image/png;base64,'));
  const fragment = new URL(qrUrl).hash.replace(/^#pair=/, '');
  const decodedInvite = JSON.parse(new TextDecoder().decode(fromBase64Url(fragment)));

  // 3. Pair & run real @hh/client-sdk methods over E2EE
  const phone = await generateIdentity();
  const channel = createDirectChannel({ baseUrl: bridge.origin, WebSocketImpl: WebSocket });
  await pairDevice({
    hostId: decodedInvite.hostId,
    hostSignPublic: decodedInvite.hostSignPublic,
    hostDhPublic: decodedInvite.hostDhPublic,
    pairCode: decodedInvite.pairCode,
    deviceIdentity: phone,
    deviceName: 'Test Phone',
    channel,
  });

  const transport = await createSecureTransport({
    hostId: decodedInvite.hostId,
    hostSignPublic: decodedInvite.hostSignPublic,
    deviceIdentity: phone,
    channel,
    createSyncConnection,
  });
  t.after(() => transport.close());

  const chat = createChatClient(transport.chat);
  assert.equal((await chat.mainConversation()).conversationId, 'conv-main');
  const snap = await chat.send('conv-main', 'Hello from standalone QR Mobile UI', 'cid-1');
  assert.equal(snap.messages[0].text, 'Hello from standalone QR Mobile UI');
  assert.equal((await chat.sidechats()).items[0].title, 'Side A');
  assert.equal((await chat.humanTasks()).items[0].title, 'Ship mobile UI');

  // 4. Verify hi-harness dev local-plugin loader compatibility
  const pluginDir = fileURLToPath(new URL('../', import.meta.url));
  assert.deepEqual(await resolveLocalPluginIds([pluginDir]), ['mobile-qr-bridge']);
  const { catalogPath, cleanup } = await createDevPluginCatalog(
    join(HH_REPO, 'distributions/public/dist/plugin-catalog.json'),
    [pluginDir],
  );
  t.after(cleanup);
  const merged = JSON.parse(await readFile(catalogPath, 'utf8'));
  assert.ok(merged.plugins.some((p) => p.manifest.id === 'mobile-qr-bridge'));

  // 5. Verify custom public domain origin (with port) is preserved in QR URL and TLS cert SAN!
  const prevConn = process.env.HH_DEV_CONNECTION_FILE;
  const prevRoot = process.env.HH_DEV_DATA_ROOT;
  const connFile = join(dir, 'desktop-connection.json');
  const scope = { tenantId: 'local', accountId: 'acct-1', agentId: 'default' };
  await writeFile(connFile, JSON.stringify({ url: rtUrl, token, agentId: 'default', scope }));
  process.env.HH_DEV_CONNECTION_FILE = connFile;
  process.env.HH_DEV_DATA_ROOT = dir;
  t.after(() => {
    if (prevConn === undefined) delete process.env.HH_DEV_CONNECTION_FILE;
    else process.env.HH_DEV_CONNECTION_FILE = prevConn;
    if (prevRoot === undefined) delete process.env.HH_DEV_DATA_ROOT;
    else process.env.HH_DEV_DATA_ROOT = prevRoot;
  });

  const routes = new Map();
  const store = new Map();
  let rev = 0;
  const extLifecycle = await mobileQrExtension.create({
    request: { scope, principalId: 'acct-1' },
    http: { register(r) { routes.set(`${r.method} ${r.path}`, r.handle); } },
    storage: {
      async get(id) { return store.get(id) ?? null; },
      async put({ id, value }) { const rec = { id, value, revision: ++rev }; store.set(id, rec); return rec; },
    },
  });
  t.after(() => extLifecycle.stop());

  const cfgRes = await routes.get('POST /configure')({
    body: { mode: 'https', host: '127.0.0.1', port: 0, origin: 'https://demo.example.com:8443' },
  });
  assert.equal(cfgRes.body.ok, true);
  assert.equal(cfgRes.body.status.settings.origin, 'https://demo.example.com:8443');

  const genRes = await routes.get('POST /tls-generate')({ body: { origin: 'https://demo.example.com:8443' } });
  assert.equal(genRes.body.ok, true);
  assert.ok(genRes.body.certInfo.san.includes('DNS:demo.example.com'));

  const startRes = await routes.get('POST /start')({ body: {} });
  assert.equal(startRes.body.ok, true);
  assert.equal(startRes.body.status.mobileUrl, 'https://demo.example.com:8443/m');

  const qrRes = await routes.get('POST /pair-qr')({ body: {} });
  assert.equal(qrRes.body.ok, true);
  assert.ok(qrRes.body.qrUrl.startsWith('https://demo.example.com:8443/m#pair='));
  assert.equal(qrRes.body.invite.directUrl, 'https://demo.example.com:8443');

  await routes.get('POST /stop')({ body: {} });
});
