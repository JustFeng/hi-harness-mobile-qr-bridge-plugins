export function mount(container, context) {
  const isZh = String(context?.locale ?? 'zh-CN').toLowerCase().startsWith('zh');
  const t = (zh, en) => (isZh ? zh : en);

  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./style.css', import.meta.url).href;
  container.appendChild(link);

  const root = document.createElement('div');
  root.className = 'mqr-root';
  container.appendChild(root);

  let disposed = false;
  let state = {
    running: false,
    url: null,
    listenAddress: null,
    mobileUrl: null,
    caUrl: null,
    certPin: null,
    certInfo: null,
    hostId: null,
    lanOrigins: [],
    settings: { mode: 'https', host: '0.0.0.0', port: 0, origin: '', tlsSource: 'imported', certPath: '', keyPath: '' },
    devices: [],
    blocked: [],
  };
  let form = { ...state.settings, certPem: '', keyPem: '' };
  let pair = null;
  let qrVisible = false;
  let notice = '';
  let errorMsg = '';
  let showCertImport = false;

  const req = (method, path, body) => context.client.request(method, path, body);

  function syncFormFromState() {
    if (state.settings) {
      form = {
        ...form,
        mode: state.settings.mode ?? 'https',
        host: state.settings.host ?? '0.0.0.0',
        port: state.settings.port ?? 0,
        origin: state.settings.origin ?? '',
        tlsSource: state.settings.tlsSource ?? 'imported',
        certPath: state.settings.certPath ?? '',
        keyPath: state.settings.keyPath ?? '',
      };
    }
  }

  async function refresh() {
    try {
      const res = await req('GET', '/status');
      if (!disposed && res?.ok) {
        state = res.status;
        syncFormFromState();
      }
      errorMsg = '';
    } catch (err) {
      errorMsg = err?.message ?? t('无法读取插件状态', 'Failed to load status');
    }
    if (!disposed) render();
  }

  function render() {
    if (disposed) return;
    const lanChips = (state.lanOrigins ?? [])
      .map((u) => `<button type="button" class="mqr-chip" data-origin="${u}">${u}</button>`)
      .join('');

    root.innerHTML = `
      <div class="mqr-header">
        <div>
          <h2>${t('移动端扫码连接', 'Mobile QR Connect')}</h2>
          <p class="mqr-sub">${t('基于 @justfeng/hh-secure-transport 端到端加密直连', 'Direct HTTPS/HTTP + E2EE via @justfeng/hh-secure-transport')} · Host: <code>${state.hostId ?? '—'}</code></p>
        </div>
        <span class="mqr-badge ${state.running ? 'on' : 'off'}">${state.running ? t('运行中', 'Running') : t('已停止', 'Stopped')}</span>
      </div>

      ${errorMsg ? `<div class="mqr-err">${errorMsg}</div>` : ''}
      ${notice ? `<div class="mqr-ok">${notice}</div>` : ''}

      <div class="mqr-actions">
        <button id="mqr-toggle" class="mqr-btn primary">${state.running ? t('停止服务', 'Stop Service') : t('启动服务', 'Start Service')}</button>
        <button id="mqr-qr" class="mqr-btn" ${state.running ? '' : 'disabled'}>${pair && qrVisible ? t('收起二维码', 'Hide QR') : t('显示配对二维码', 'Show Pairing QR')}</button>
        <button id="mqr-refresh" class="mqr-btn">${t('刷新', 'Refresh')}</button>
      </div>

      ${
        state.running
          ? `<div class="mqr-card">
              <div><strong>${t('对外扫码地址', 'Public Mobile URL')}:</strong> <code>${state.mobileUrl}</code></div>
              <div style="margin-top:4px;"><strong>${t('本机监听地址', 'Local Listen')}:</strong> <code>${state.listenAddress}</code></div>
              ${state.caUrl ? `<div style="margin-top:4px;"><strong>${t('本机根证书', 'Local CA Cert')}:</strong> <code>${state.caUrl}</code></div>` : ''}
              ${state.certPin ? `<div style="margin-top:4px;"><strong>${t('证书指纹 (SHA-256)', 'Cert Pin')}:</strong> <code>${state.certPin}</code></div>` : ''}
            </div>`
          : ''
      }

      ${
        pair && qrVisible
          ? `<div class="mqr-card mqr-qr-box">
              <img src="${pair.qrDataUrl}" width="180" height="180" alt="Pairing QR" />
              <div style="flex:1;min-width:220px;">
                <div class="mqr-label">${t('手机扫码或复制一次性配对链接（换码旧码立即失效，单码 3 分钟内仅限一次）', 'Scan or copy one-time link (rotating immediately invalidates prior QR; 3-min single use)')}</div>
                <input readonly class="mqr-input" value="${pair.qrUrl}" />
                <div class="mqr-actions" style="margin-top:8px;margin-bottom:0;flex-wrap:wrap;">
                  <button id="mqr-copy-link" class="mqr-btn">${t('复制配对链接', 'Copy Link')}</button>
                  <button id="mqr-rotate-qr" class="mqr-btn">${t('更换二维码', 'Rotate QR')}</button>
                  <button id="mqr-hide-qr" class="mqr-btn">${t('收起', 'Hide')}</button>
                  <button id="mqr-revoke-qr" class="mqr-btn danger">${t('作废并收起', 'Invalidate & Hide')}</button>
                </div>
              </div>
            </div>`
          : pair && !qrVisible
            ? `<div class="mqr-card" style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
                <span class="mqr-empty" style="margin:0;">${t('配对二维码已隐藏（防旁观）。点击可重新展开或作废。', 'Pairing QR is hidden. Expand, rotate, or invalidate anytime.')}</span>
                <div style="display:flex;gap:6px;">
                  <button id="mqr-expand-qr" class="mqr-btn">${t('展开二维码', 'Show QR')}</button>
                  <button id="mqr-revoke-qr" class="mqr-btn danger">${t('作废', 'Invalidate')}</button>
                </div>
              </div>`
            : ''
      }

      <div class="mqr-card">
        <h3 style="margin:0 0 10px;font-size:14px;">${t('对外访问地址与监听设置', 'Public Domain & Listener Settings')}</h3>
        <div class="mqr-grid">
          <div>
            <label class="mqr-label">${t('对外访问域名 / URL（用于生成二维码与证书）', 'External Origin / Public Domain (used in QR & cert)')}</label>
            <input id="mqr-origin" class="mqr-input" placeholder="https://your.domain:8443" value="${form.origin}" />
            ${lanChips ? `<div class="mqr-chips"><span class="mqr-empty">${t('局域网快捷填入：', 'LAN quick-fill:')}</span>${lanChips}</div>` : ''}
          </div>
        </div>
        <div class="mqr-grid3" style="margin-top:10px;">
          <div>
            <label class="mqr-label">${t('协议模式', 'Protocol')}</label>
            <select id="mqr-mode" class="mqr-input">
              <option value="https" ${form.mode === 'https' ? 'selected' : ''}>HTTPS</option>
              <option value="http" ${form.mode === 'http' ? 'selected' : ''}>HTTP (${t('前端已有反代/隧道终结 TLS 时可选', 'if reverse proxy terminates TLS')})</option>
            </select>
          </div>
          <div>
            <label class="mqr-label">${t('监听地址', 'Listen Host')}</label>
            <input id="mqr-host" class="mqr-input" value="${form.host}" placeholder="0.0.0.0" />
          </div>
          <div>
            <label class="mqr-label">${t('监听端口（0 为随机）', 'Port (0 = auto)')}</label>
            <input id="mqr-port" type="number" min="0" max="65535" class="mqr-input" value="${form.port}" />
          </div>
        </div>

        <div class="mqr-actions" style="margin-top:12px;margin-bottom:0;flex-wrap:wrap;">
          <button id="mqr-save" class="mqr-btn primary">${t('保存配置', 'Save Settings')}</button>
          ${
            form.mode === 'https'
              ? `<button id="mqr-gen-cert" class="mqr-btn">${t('按当前域名生成本机证书', 'Generate Cert for Origin')}</button>
                 <button id="mqr-toggle-import" class="mqr-btn">${showCertImport ? t('收起导入证书', 'Hide Import PEM') : t('导入自定义 PEM 证书', 'Import Custom PEM')}</button>`
              : ''
          }
        </div>

        ${
          form.mode === 'https' && state.certInfo
            ? `<p class="mqr-empty" style="margin:8px 0 0;">${t('当前证书 SAN', 'Current Cert SAN')}: <code>${state.certInfo.san || state.certInfo.subject}</code> · ${t('有效期至', 'Valid until')} ${new Date(state.certInfo.validTo).toLocaleDateString()}</p>`
            : ''
        }

        ${
          form.mode === 'https' && showCertImport
            ? `<div style="margin-top:12px;padding-top:12px;border-top:1px solid #e2e8f0;">
                <label class="mqr-label">${t('证书 PEM (fullchain.pem)', 'Certificate PEM')}</label>
                <textarea id="mqr-cert-pem" class="mqr-input" rows="3" placeholder="-----BEGIN CERTIFICATE-----">${form.certPem}</textarea>
                <label class="mqr-label" style="margin-top:8px;">${t('私钥 PEM (privkey.pem)', 'Private Key PEM')}</label>
                <textarea id="mqr-key-pem" class="mqr-input" rows="3" placeholder="-----BEGIN PRIVATE KEY-----">${form.keyPem}</textarea>
                <button id="mqr-import-pem" class="mqr-btn" style="margin-top:8px;">${t('验证并导入证书', 'Validate & Import Cert')}</button>
              </div>`
            : ''
        }
      </div>

      <div class="mqr-section">
        <h3>${t('已配对设备', 'Paired Devices')} (${state.devices.length})</h3>
        ${
          state.devices.length === 0
            ? `<p class="mqr-empty">${t('暂无已配对设备。', 'No paired devices.')}</p>`
            : state.devices
                .map(
                  (d) => `<div class="mqr-row">
                    <div><strong>${d.deviceName}</strong> <span class="mqr-empty">${d.deviceId} · ${d.online ? t('在线', 'Online') : t('离线', 'Offline')}</span></div>
                    <button class="mqr-btn danger" data-revoke="${d.deviceId}">${t('撤销', 'Revoke')}</button>
                  </div>`,
                )
                .join('')
        }
      </div>

      <div class="mqr-section">
        <h3>${t('异常拦截 IP', 'Blocked IPs')} (${state.blocked.length})</h3>
        ${
          state.blocked.length === 0
            ? `<p class="mqr-empty">${t('暂无拦截记录。', 'No blocked IPs.')}</p>`
            : state.blocked
                .map(
                  (b) => `<div class="mqr-row">
                    <div><strong>${b.ip}</strong> <span class="mqr-empty">${b.failures} ${t('次失败', 'failures')} · ${b.blockedUntil}</span></div>
                    <button class="mqr-btn" data-unblock="${b.ip}">${t('解封', 'Unblock')}</button>
                  </div>`,
                )
                .join('')
        }
      </div>
    `;

    root.querySelector('#mqr-origin')?.addEventListener('input', (e) => (form.origin = e.target.value));
    root.querySelector('#mqr-mode')?.addEventListener('change', (e) => {
      form.mode = e.target.value;
      render();
    });
    root.querySelector('#mqr-host')?.addEventListener('input', (e) => (form.host = e.target.value));
    root.querySelector('#mqr-port')?.addEventListener('input', (e) => (form.port = Number(e.target.value || 0)));
    root.querySelector('#mqr-cert-pem')?.addEventListener('input', (e) => (form.certPem = e.target.value));
    root.querySelector('#mqr-key-pem')?.addEventListener('input', (e) => (form.keyPem = e.target.value));

    root.querySelectorAll('.mqr-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        form.origin = chip.getAttribute('data-origin') || '';
        render();
      });
    });

    root.querySelector('#mqr-toggle-import')?.addEventListener('click', () => {
      showCertImport = !showCertImport;
      render();
    });

    root.querySelector('#mqr-refresh')?.addEventListener('click', () => void refresh());

    root.querySelector('#mqr-save')?.addEventListener('click', async () => {
      try {
        errorMsg = '';
        notice = '';
        const res = await req('POST', '/configure', {
          mode: form.mode,
          host: form.host,
          port: Number(form.port || 0),
          origin: form.origin.trim(),
          tlsSource: 'imported',
        });
        if (res?.ok) {
          state = res.status;
          syncFormFromState();
          pair = null;
          qrVisible = false;
          notice = t('配置已保存并应用', 'Settings saved and applied');
        } else if (res?.message) {
          errorMsg = res.message;
        }
      } catch (err) {
        errorMsg = err?.message ?? t('保存失败', 'Failed to save settings');
      }
      render();
    });

    root.querySelector('#mqr-gen-cert')?.addEventListener('click', async () => {
      try {
        errorMsg = '';
        notice = '';
        const res = await req('POST', '/tls-generate', { origin: form.origin.trim() || undefined });
        if (res?.ok) {
          state = res.status;
          syncFormFromState();
          notice = t('已按当前域名重新生成本机 HTTPS 证书', 'Generated local HTTPS certificate for origin');
        } else if (res?.message) {
          errorMsg = res.message;
        }
      } catch (err) {
        errorMsg = err?.message ?? t('生成证书失败', 'Failed to generate certificate');
      }
      render();
    });

    root.querySelector('#mqr-import-pem')?.addEventListener('click', async () => {
      try {
        errorMsg = '';
        notice = '';
        const res = await req('POST', '/tls', { certPem: form.certPem, keyPem: form.keyPem });
        if (res?.ok) {
          state = res.status;
          form.certPem = '';
          form.keyPem = '';
          showCertImport = false;
          notice = t('自定义证书已验证并保存', 'Custom certificate validated and saved');
        } else if (res?.message) {
          errorMsg = res.message;
        }
      } catch (err) {
        errorMsg = err?.message ?? t('导入证书失败', 'Failed to import certificate');
      }
      render();
    });

    root.querySelector('#mqr-toggle')?.addEventListener('click', async () => {
      try {
        errorMsg = '';
        notice = '';
        // If user edited origin/port/mode without clicking Save first, save automatically before starting!
        if (!state.running) {
          const saved = await req('POST', '/configure', {
            mode: form.mode,
            host: form.host,
            port: Number(form.port || 0),
            origin: form.origin.trim(),
            tlsSource: 'imported',
          });
          if (!saved?.ok) {
            errorMsg = saved?.message ?? t('配置无效', 'Invalid settings');
            render();
            return;
          }
          state = saved.status;
        }
        const res = await req('POST', state.running ? '/stop' : '/start', {});
        if (res?.ok) state = res.status;
        else if (res?.message) errorMsg = res.message;
        if (!state.running) {
          pair = null;
          qrVisible = false;
        }
      } catch (err) {
        errorMsg = err?.message ?? t('操作失败', 'Action failed');
      }
      render();
    });

    async function issueFreshQr() {
      try {
        errorMsg = '';
        notice = '';
        const res = await req('POST', '/pair-qr', {});
        if (res?.ok) {
          pair = res;
          qrVisible = true;
          state = res.status;
          notice = t('已生成新二维码（上一张二维码已立即失效）', 'New QR generated (previous QR invalidated immediately)');
        } else if (res?.message) {
          errorMsg = res.message;
        }
      } catch (err) {
        errorMsg = err?.message ?? t('生成二维码失败', 'Failed to generate QR');
      }
      render();
    }

    root.querySelector('#mqr-qr')?.addEventListener('click', () => {
      if (pair && qrVisible) {
        qrVisible = false;
        render();
        return;
      }
      if (pair && !qrVisible) {
        qrVisible = true;
        render();
        return;
      }
      void issueFreshQr();
    });

    root.querySelector('#mqr-expand-qr')?.addEventListener('click', () => {
      qrVisible = true;
      render();
    });

    root.querySelector('#mqr-hide-qr')?.addEventListener('click', () => {
      qrVisible = false;
      render();
    });

    root.querySelector('#mqr-rotate-qr')?.addEventListener('click', () => void issueFreshQr());

    root.querySelector('#mqr-revoke-qr')?.addEventListener('click', async () => {
      try {
        errorMsg = '';
        const res = await req('POST', '/pair-clear', {});
        if (res?.ok) state = res.status;
        pair = null;
        qrVisible = false;
        notice = t('当前二维码已立即作废并隐藏', 'Current pairing QR invalidated and hidden');
      } catch (err) {
        errorMsg = err?.message ?? t('作废失败', 'Failed to invalidate QR');
      }
      render();
    });

    root.querySelector('#mqr-copy-link')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(pair.qrUrl);
        notice = t('已复制一次性配对链接', 'Pairing link copied');
      } catch {
        notice = t('请手动复制输入框中的链接', 'Copy the link from the input field');
      }
      render();
    });

    root.querySelectorAll('[data-revoke]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await req('POST', '/revoke', { deviceId: btn.getAttribute('data-revoke') });
        if (res?.ok) state = res.status;
        render();
      });
    });

    root.querySelectorAll('[data-unblock]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await req('POST', '/unblock', { ip: btn.getAttribute('data-unblock') });
        if (res?.ok) state = res.status;
        render();
      });
    });
  }

  render();
  void refresh();

  return {
    unmount() {
      disposed = true;
      root.remove();
      link.remove();
    },
  };
}
