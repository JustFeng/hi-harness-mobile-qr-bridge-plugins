# @justfeng/hh-mobile-qr-bridge

Standalone **hi harness** Runtime extension for direct LAN / public-domain HTTPS/HTTP QR pairing and an embedded Mobile Web UI built on `@hh/client-sdk` and `@justfeng/hh-secure-transport`.

Requires **no modifications to hi harness `main`**.

## Dependencies

- **Runtime Dependency**: [`@justfeng/hh-secure-transport`](https://www.npmjs.com/package/@justfeng/hh-secure-transport) (`^0.1.3`) — provides the underlying `Ed25519 + X25519 + AES-256-GCM` E2EE protocol, one-time pairing codes (immediate invalidation on rotate), client-only `hostName`, device registry, and IP DoS blacklist.
- **Bundled Mobile Client**: Ships a self-contained browser bundle (`mobile/app.bundle.js`) using `@hh/client-sdk` + `@justfeng/hh-secure-transport/browser` with Host online/offline status polling (`GET /health`), automatic recovery when the Host comes back online, and HTTPS polling fallback when mobile browsers block `wss://` on self-signed certificates.

## Installation & Updates (hi harness Desktop App)

1. Open **hi harness Desktop** → **Settings → Plugins → Install** (`设置 → 插件 → 安装`).
2. Enter the npm package name and install:
   ```text
   @justfeng/hh-mobile-qr-bridge
   ```
3. To update later, open **Settings → Plugins** (`设置 → 插件`), find **Mobile QR Connect** (`移动端扫码连接`) in the installed plugins list, and click **Update** (`更新`).

## Usage & Startup

1. Open **Mobile QR Connect** (`移动端扫码连接`) from the left navigation in **Settings**.
2. Configure **External Origin / Public Domain** (e.g. `https://your.domain:8443` or click a detected LAN IP chip), **Protocol** (`HTTPS` or `HTTP`), **Listen Host** (`0.0.0.0`), and **Port**.
3. For HTTPS:
   - Click **Generate Cert for Origin** to auto-generate a local CA + leaf certificate matching your configured domain/IP SAN, **or**
   - Click **Import Custom PEM** to paste your own `fullchain.pem` and `privkey.pem`.
4. Click **Start Service** (`启动服务`).
5. Click **Show Pairing QR** (`显示配对二维码`) and scan with your phone:
   - **Hide (`收起`)**: Collapses the QR from screen view to prevent shoulder surfing.
   - **Rotate QR (`更换二维码`)**: Issues a new QR code and **immediately invalidates** the previous QR code.
   - **Invalidate & Hide (`作废并收起`)**: Immediately invalidates the active QR code and hides the panel.
6. Manage paired devices (**Revoke**) and rate-limited IPs (**Unblock**) directly from the same page.

## Local Development & Testing

```bash
npm install
npm run build
npm test
```

## License

Apache-2.0
