import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import { hostname as osHostname } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { WebSocketServer } from 'ws';
import { createSecureHost, toBase64Url } from '@justfeng/hh-secure-transport';
import { resolveRuntimeOptions } from './configuration.mjs';
import { createLoopbackRuntimeClient } from './routes.mjs';
import {
  detectLanHost,
  detectLanOrigins,
  ensureLocalTls,
  readBoundedTlsFile,
  readSavedTls,
  saveImportedTls,
} from './tls.mjs';

const pluginRoot = dirname(fileURLToPath(import.meta.url));
const MAX_BODY_BYTES = 1024 * 1024;

function ok(data) {
  return { status: 200, body: { ok: true, ...data } };
}

function fail(code, message) {
  return { status: 200, body: { ok: false, code, message } };
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) throw new Error('payload_too_large');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

function clientIpFrom(req) {
  return req.socket?.remoteAddress?.replace(/^::ffff:/, '') ?? '';
}

function normalizeOrigin(value, fallbackScheme = 'https') {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `${fallbackScheme}://${raw}`;
  const parsed = new URL(withScheme);
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('invalid_origin');
  return parsed.origin;
}

function normalizeSettings(raw) {
  const mode = raw?.mode === 'http' ? 'http' : 'https';
  const host = typeof raw?.host === 'string' && raw.host.trim() ? raw.host.trim() : '0.0.0.0';
  const port = Number.isInteger(raw?.port) && raw.port >= 0 && raw.port <= 65535 ? raw.port : 0;
  let origin = '';
  if (typeof raw?.origin === 'string' && raw.origin.trim()) {
    try {
      origin = normalizeOrigin(raw.origin, mode);
    } catch {
      origin = '';
    }
  }
  const tlsSource = raw?.tlsSource === 'paths' ? 'paths' : 'imported';
  const certPath = typeof raw?.certPath === 'string' ? raw.certPath.trim() : '';
  const keyPath = typeof raw?.keyPath === 'string' ? raw.keyPath.trim() : '';
  return { mode, host, port, origin, tlsSource, certPath, keyPath };
}

export async function startMobileQrServer({
  stateDir,
  host = '0.0.0.0',
  port = 0,
  tls = true,
  origin: configuredOrigin,
  tlsMaterial: providedTls,
  readRuntimeClient,
}) {
  const parsedConfigured = configuredOrigin ? new URL(configuredOrigin) : null;
  const certHostname = parsedConfigured?.hostname || (host === '0.0.0.0' ? detectLanHost() : host);
  const tlsDir = join(stateDir ?? pluginRoot, 'tls');

  let tlsMaterial = providedTls ?? null;
  if (tls && !tlsMaterial) {
    try {
      const saved = await readSavedTls(tlsDir, certHostname);
      tlsMaterial = saved;
    } catch {
      tlsMaterial = await ensureLocalTls(tlsDir, certHostname);
    }
  }

  const secureHost = await createSecureHost({
    stateDir,
    async dispatchRpc({ method, path, body }) {
      const runtime = await readRuntimeClient();
      return runtime.request(method, path, body);
    },
    openUpstreamSync({ cursor, onEvent, onClose }) {
      let inner = null;
      let stopped = false;
      void readRuntimeClient()
        .then((runtime) => {
          if (stopped) return;
          inner = runtime.openSync({ cursor, onEvent, onClose });
        })
        .catch(() => onClose?.());
      return {
        close() {
          stopped = true;
          inner?.close();
        },
      };
    },
  });

  const handler = async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://localhost');
    if (req.method === 'GET' && reqUrl.pathname === '/health') {
      res.writeHead(200, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
      });
      res.end(JSON.stringify({ ok: true, hostId: secureHost.hostId, online: true }));
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/e2ee/rpc') {
      try {
        const envelope = await readJsonBody(req);
        const result = await secureHost.handleRpcEnvelope(envelope, clientIpFrom(req));
        res.writeHead(result.status, {
          'content-type': 'application/json',
          'cache-control': 'no-store',
        });
        res.end(JSON.stringify(result.body));
      } catch (err) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: err?.message ?? 'bad_request' }));
      }
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/ca.crt' && tlsMaterial?.caCertPem) {
      res.writeHead(200, {
        'content-type': 'application/x-x509-ca-cert',
        'content-disposition': 'attachment; filename="hi-harness-mobile-ca.crt"',
      });
      res.end(tlsMaterial.caCertPem);
      return;
    }

    if (req.method === 'GET' && (reqUrl.pathname === '/' || reqUrl.pathname === '/m')) {
      const html = await readFile(join(pluginRoot, 'mobile', 'index.html'));
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(html);
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/mobile/app.bundle.js') {
      const js = await readFile(join(pluginRoot, 'mobile', 'app.bundle.js'));
      res.writeHead(200, {
        'content-type': 'text/javascript; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(js);
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found' }));
  };

  const server = tlsMaterial
    ? createHttpsServer({ cert: tlsMaterial.certPem, key: tlsMaterial.keyPem }, handler)
    : createHttpServer(handler);

  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url ?? '/', 'http://localhost');
    if (reqUrl.pathname !== '/e2ee/sync') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const stream = secureHost.attachSyncStream({
        clientIp: clientIpFrom(req),
        send(frame) {
          if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(frame));
        },
        close() {
          try {
            ws.close();
          } catch {}
        },
      });
      ws.on('message', (raw) => {
        try {
          void stream.onFrame(JSON.parse(String(raw)));
        } catch {
          stream.close();
        }
      });
      ws.on('close', () => stream.close());
      ws.on('error', () => stream.close());
    });
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, host, () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });

  const address = server.address();
  const scheme = tlsMaterial ? 'https' : 'http';
  // Respect user-configured public origin (e.g. https://my.domain:8443 or https://my.domain) verbatim!
  let publicOrigin;
  if (configuredOrigin) {
    const u = new URL(configuredOrigin);
    if (u.port || port !== 0) {
      publicOrigin = u.origin;
    } else {
      // User gave a bare domain/IP with ephemeral port 0 -> attach bound port
      u.port = String(address.port);
      publicOrigin = u.origin;
    }
  } else {
    const fallbackHost = host === '0.0.0.0' ? detectLanHost() : host;
    publicOrigin = `${scheme}://${fallbackHost}:${address.port}`;
  }

  async function createQrInvite() {
    const invite = secureHost.createPairInvite({
      directUrl: publicOrigin,
      hostName: osHostname().replace(/\.local$/i, '') || 'hi-harness-host',
      ...(tlsMaterial?.certPin ? { certPin: tlsMaterial.certPin } : {}),
    });
    const encoded = toBase64Url(new TextEncoder().encode(JSON.stringify(invite)));
    const qrUrl = `${publicOrigin}/m#pair=${encoded}`;
    const qrDataUrl = await QRCode.toDataURL(qrUrl, { width: 224, margin: 2 });
    const qrTerminal = await QRCode.toString(qrUrl, { type: 'terminal', small: true });
    return { invite, qrUrl, qrDataUrl, qrTerminal };
  }

  return {
    origin: publicOrigin,
    listenAddress: `${scheme}://${host}:${address.port}`,
    mobileUrl: `${publicOrigin}/m`,
    port: address.port,
    tls: Boolean(tlsMaterial),
    certPin: tlsMaterial?.certPin ?? null,
    certInfo: tlsMaterial?.info ?? null,
    hasCa: Boolean(tlsMaterial?.caCertPem),
    host: secureHost,
    createQrInvite,
    async close() {
      secureHost.closeAll();
      wss.close();
      await new Promise((r) => server.close(r));
    },
  };
}

export const mobileQrExtension = {
  manifest: {
    id: 'mobile-qr-bridge',
    name: '移动端扫码连接',
    description: '基于 @justfeng/hh-secure-transport 的独立直连二维码配对与移动端 Web 入口插件。',
    localization: {
      defaultLocale: 'zh-CN',
      translations: {
        en: {
          name: 'Mobile QR Connect',
          description: 'Standalone direct HTTPS/HTTP QR pairing and Mobile Web UI powered by @justfeng/hh-secure-transport.',
        },
      },
    },
    kind: 'extension',
    version: '0.1.6',
    contractVersion: 1,
    implementation: 'implemented',
    capabilities: ['http:register', 'storage:read', 'storage:write'],
  },

  async create(api) {
    const options = await resolveRuntimeOptions(api.request);
    const tlsDir = join(options.stateDir, 'tls');
    const settingsId = 'listener';
    let loaded = false;
    let revision = null;
    let settings = normalizeSettings(null);
    let running = null;

    async function ensureLoaded() {
      if (loaded) return;
      const saved = await api.storage?.get(settingsId).catch(() => null);
      revision = saved?.revision ?? null;
      settings = normalizeSettings(saved?.value);
      loaded = true;
    }

    async function saveSettings(next) {
      if (api.storage?.put) {
        const updated = await api.storage.put({
          id: settingsId,
          expectedRevision: revision,
          value: next,
        });
        revision = updated.revision;
      }
      settings = next;
    }

    async function readRuntimeClient() {
      const raw = JSON.parse(await readFile(options.connectionFile, 'utf8'));
      return createLoopbackRuntimeClient(raw);
    }

    async function inspectCurrentCert() {
      if (running?.certInfo) return running.certInfo;
      if (settings.mode !== 'https') return null;
      const expectedHost = settings.origin ? new URL(settings.origin).hostname : undefined;
      try {
        if (settings.tlsSource === 'paths' && settings.certPath && settings.keyPath) {
          const [c, k] = await Promise.all([
            readBoundedTlsFile(settings.certPath),
            readBoundedTlsFile(settings.keyPath),
          ]);
          return (await import('./tls.mjs')).inspectTlsMaterial(c, k, expectedHost);
        }
        return (await readSavedTls(tlsDir, expectedHost)).info;
      } catch {
        return null;
      }
    }

    async function statusPayload() {
      const certInfo = await inspectCurrentCert();
      return {
        running: Boolean(running),
        url: running?.origin ?? null,
        listenAddress: running?.listenAddress ?? null,
        mobileUrl: running?.mobileUrl ?? null,
        caUrl: running?.hasCa ? `${running.origin}/ca.crt` : null,
        certPin: running?.certPin ?? certInfo?.fingerprint256 ?? null,
        certInfo,
        hostId: running?.host.hostId ?? null,
        lanOrigins: detectLanOrigins(),
        settings,
        devices: running ? running.host.listDevices() : [],
        blocked: running ? running.host.blockedList() : [],
      };
    }

    api.http.register({
      method: 'GET',
      path: '/status',
      async handle() {
        await ensureLoaded();
        return ok({ status: await statusPayload() });
      },
    });

    api.http.register({
      method: 'POST',
      path: '/configure',
      async handle(req) {
        await ensureLoaded();
        const mode = req.body?.mode === 'http' ? 'http' : 'https';
        const host = typeof req.body?.host === 'string' && req.body.host.trim() ? req.body.host.trim() : '0.0.0.0';
        const rawPort = Number(req.body?.port ?? 0);
        if (!Number.isInteger(rawPort) || rawPort < 0 || rawPort > 65535) {
          return fail('invalid_port', 'Port must be an integer between 0 and 65535.');
        }
        let origin = '';
        if (typeof req.body?.origin === 'string' && req.body.origin.trim()) {
          try {
            origin = normalizeOrigin(req.body.origin, mode);
          } catch {
            return fail('invalid_origin', 'External URL must be a valid http:// or https:// address.');
          }
        }
        const tlsSource = req.body?.tlsSource === 'paths' ? 'paths' : 'imported';
        const certPath = typeof req.body?.certPath === 'string' ? req.body.certPath.trim() : settings.certPath;
        const keyPath = typeof req.body?.keyPath === 'string' ? req.body.keyPath.trim() : settings.keyPath;

        const next = { mode, host, port: rawPort, origin, tlsSource, certPath, keyPath };
        await saveSettings(next);

        if (running) {
          const prev = running;
          running = null;
          await prev.close();
          try {
            let tlsMaterial = null;
            if (next.mode === 'https' && next.tlsSource === 'paths' && next.certPath && next.keyPath) {
              const [certPem, keyPem] = await Promise.all([
                readBoundedTlsFile(next.certPath),
                readBoundedTlsFile(next.keyPath),
              ]);
              const expectedHost = next.origin ? new URL(next.origin).hostname : undefined;
              const info = (await import('./tls.mjs')).inspectTlsMaterial(certPem, keyPem, expectedHost);
              tlsMaterial = { certPem, keyPem, certPin: info.fingerprint256, info };
            }
            running = await startMobileQrServer({
              stateDir: options.stateDir,
              host: next.host,
              port: next.port,
              tls: next.mode === 'https',
              origin: next.origin || undefined,
              tlsMaterial,
              readRuntimeClient,
            });
          } catch (err) {
            return fail('restart_failed', err?.message ?? 'Could not restart listener with updated settings.');
          }
        }
        return ok({ status: await statusPayload() });
      },
    });

    api.http.register({
      method: 'POST',
      path: '/tls-generate',
      async handle(req) {
        await ensureLoaded();
        let targetOrigin = settings.origin;
        if (typeof req.body?.origin === 'string' && req.body.origin.trim()) {
          try {
            targetOrigin = normalizeOrigin(req.body.origin, 'https');
          } catch {
            return fail('invalid_origin', 'External URL must be a valid https:// address.');
          }
        }
        const hostname = targetOrigin ? new URL(targetOrigin).hostname : detectLanHost();
        const generated = await ensureLocalTls(tlsDir, hostname, { forceRegenerate: true });
        await saveSettings({ ...settings, mode: 'https', origin: targetOrigin, tlsSource: 'imported' });
        return ok({ certInfo: generated.info, status: await statusPayload() });
      },
    });

    api.http.register({
      method: 'POST',
      path: '/tls',
      async handle(req) {
        await ensureLoaded();
        const certPem = typeof req.body?.certPem === 'string' ? req.body.certPem.trim() : '';
        const keyPem = typeof req.body?.keyPem === 'string' ? req.body.keyPem.trim() : '';
        if (!certPem || !keyPem) {
          return fail('invalid_tls', 'Provide both certificate PEM and private key PEM.');
        }
        const expectedHost = settings.origin ? new URL(settings.origin).hostname : undefined;
        try {
          const info = await saveImportedTls(tlsDir, certPem, keyPem, expectedHost);
          await saveSettings({ ...settings, mode: 'https', tlsSource: 'imported' });
          return ok({ certInfo: info, status: await statusPayload() });
        } catch (err) {
          return fail(err?.code ?? 'invalid_tls', err?.message ?? 'Invalid certificate or key.');
        }
      },
    });

    api.http.register({
      method: 'POST',
      path: '/start',
      async handle() {
        await ensureLoaded();
        if (!running) {
          try {
            let tlsMaterial = null;
            if (settings.mode === 'https' && settings.tlsSource === 'paths' && settings.certPath && settings.keyPath) {
              const [certPem, keyPem] = await Promise.all([
                readBoundedTlsFile(settings.certPath),
                readBoundedTlsFile(settings.keyPath),
              ]);
              const expectedHost = settings.origin ? new URL(settings.origin).hostname : undefined;
              const info = (await import('./tls.mjs')).inspectTlsMaterial(certPem, keyPem, expectedHost);
              tlsMaterial = { certPem, keyPem, certPin: info.fingerprint256, info };
            }
            running = await startMobileQrServer({
              stateDir: options.stateDir,
              host: settings.host,
              port: settings.port,
              tls: settings.mode === 'https',
              origin: settings.origin || undefined,
              tlsMaterial,
              readRuntimeClient,
            });
          } catch (err) {
            return fail(err?.code ?? 'start_failed', err?.message ?? 'Could not start listener.');
          }
        }
        return ok({ status: await statusPayload() });
      },
    });

    api.http.register({
      method: 'POST',
      path: '/stop',
      async handle() {
        await ensureLoaded();
        const current = running;
        running = null;
        await current?.close();
        return ok({ status: await statusPayload() });
      },
    });

    api.http.register({
      method: 'POST',
      path: '/pair-qr',
      async handle() {
        await ensureLoaded();
        if (!running) return fail('not_running', 'Start the service before generating a QR code.');
        const { invite, qrUrl, qrDataUrl } = await running.createQrInvite();
        return ok({ invite, qrUrl, qrDataUrl, status: await statusPayload() });
      },
    });

    api.http.register({
      method: 'POST',
      path: '/pair-clear',
      async handle() {
        await ensureLoaded();
        if (!running) return ok({ cleared: 0, status: await statusPayload() });
        const cleared = running.host.clearPairInvites();
        return ok({ cleared, status: await statusPayload() });
      },
    });

    api.http.register({
      method: 'POST',
      path: '/revoke',
      async handle(req) {
        await ensureLoaded();
        if (!running) return fail('not_running', 'Service is not running.');
        const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : '';
        if (!deviceId) return fail('invalid_request', 'Missing deviceId.');
        return ok({ revoked: running.host.revokeDevice(deviceId), status: await statusPayload() });
      },
    });

    api.http.register({
      method: 'POST',
      path: '/unblock',
      async handle(req) {
        await ensureLoaded();
        if (!running) return fail('not_running', 'Service is not running.');
        const ip = typeof req.body?.ip === 'string' ? req.body.ip : '';
        if (!ip) return fail('invalid_request', 'Missing IP.');
        return ok({ unblocked: running.host.unblockIp(ip), status: await statusPayload() });
      },
    });

    return {
      async stop() {
        const current = running;
        running = null;
        await current?.close();
      },
    };
  },
};
