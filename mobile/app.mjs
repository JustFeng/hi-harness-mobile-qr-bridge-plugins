import { createChatClient, createSyncConnection } from '@hh/client-sdk';
import {
  createAutoChannel,
  createDirectChannel,
  createRelayChannel,
  createSecureTransport,
  fromBase64Url,
  generateIdentity,
  pairDevice,
} from '@justfeng/hh-secure-transport/browser';

const KEY_DEVICE = 'hh.mobile.device.v1';
const KEY_HOSTS = 'hh.mobile.hosts.v1';
const KEY_ACTIVE = 'hh.mobile.activeHost.v1';

const isZh = (navigator.language || 'zh').toLowerCase().startsWith('zh');
const I18N = isZh
  ? {
      mainChat: '主聊',
      goals: '目标',
      tasks: '待办与确认',
      sidechats: '旁聊对话',
      rekey: '轮换密钥',
      addPair: '新配对',
      pairTitle: '连接到你的 hi harness',
      pairDesc:
        '扫描桌面端「公网 Hub 接入」或「移动端扫码连接」的二维码即可一键配对；也可以直接粘贴配对链接（含 #pair=...）或一次性配对 JSON。',
      pairPayload: '配对链接或 JSON',
      pairAction: '配对连接',
      jumpBottom: '回到底部',
      unpaired: '未配对',
      pairing: '正在配对…',
      handshaking: '连接主机中…',
      pairFailed: '配对失败',
      rekeying: '轮换中…',
      offline: '主机离线',
      e2eeLive: '主机在线 · 实时',
      e2eeHttp: '主机在线 · HTTPS',
      hostOfflineMsg: '主机当前离线（如电脑休眠或断开 Hub），待主机上线后将自动重连。',
      offlinePlaceholder: '主机离线，上线后自动恢复发送…',
      revokedMsg: '当前设备已被主机撤销授权，请重新扫码配对。',
      loadingChat: '正在加载加密对话…',
      welcomeTitle: '你好，已建立端到端加密连接',
      welcomeSub: '所有消息均在你的设备与本机 Runtime 之间直接加密。',
      quickPrompts: ['总结今天需要我关注的事情', '列出我当前的未完成任务', '帮我检查最近的项目进展'],
      thinking: '正在思考…',
      noSidechats: '暂无旁聊',
      noGoals: '暂无正在跟进的目标。',
      loadingGoals: '正在加载目标…',
      openGoalChat: '进入对话',
      noTasks: '当前没有待办任务或待确认项。',
      loadingTasks: '正在加载任务…',
      approvalTitle: '需要你的审批',
      allowOnce: '允许一次',
      allowAlways: '始终允许',
      deny: '拒绝',
      confirm: '确认',
      markDone: '标记完成',
      done: '已完成',
      copy: '复制',
      copied: '已复制',
      placeholder: '给你的 Agent 发消息…',
      devicePlaceholder: '设备名称',
      invalidQr: '二维码配对链接无效',
      invalidPayload: '请粘贴有效的配对链接或配对 JSON',
      reconnectFailed: '无法重新连接到主机（请确认主机与 Hub 在线）',
      sendFailed: '发送消息失败',
      stopFailed: '中断运行失败',
      loadFailed: '拉取对话失败',
      routeDirect: 'Direct · E2EE',
      routeHub: 'Hub Relay · E2EE',
    }
  : {
      mainChat: 'Main Chat',
      goals: 'Goals',
      tasks: 'Tasks',
      sidechats: 'Sidechats',
      rekey: 'Rekey',
      addPair: 'Pair New',
      pairTitle: 'Connect to hi harness',
      pairDesc:
        'Scan a QR code from Desktop Hub Connector or Mobile QR Connect to auto-pair, or paste either the #pair=... link or pairing JSON below.',
      pairPayload: 'Pairing Link or JSON',
      pairAction: 'Pair',
      jumpBottom: 'Jump to bottom',
      unpaired: 'Unpaired',
      pairing: 'Pairing…',
      handshaking: 'Connecting Host…',
      pairFailed: 'Pair failed',
      rekeying: 'Rekeying…',
      offline: 'Host Offline',
      e2eeLive: 'Host Online · Live',
      e2eeHttp: 'Host Online · HTTPS',
      hostOfflineMsg: 'Host is currently offline. Will reconnect automatically once it comes back online.',
      offlinePlaceholder: 'Host offline — waiting for host to come online…',
      revokedMsg: 'This device was revoked by the host. Please scan a new QR code to pair again.',
      loadingChat: 'Loading encrypted conversation…',
      welcomeTitle: 'End-to-End Encrypted Session Ready',
      welcomeSub: 'Messages are encrypted directly between your device and your Runtime.',
      quickPrompts: ['Summarize what needs my attention today', 'List my open tasks', 'Check recent progress'],
      thinking: 'Thinking…',
      noSidechats: 'No sidechats yet',
      noGoals: 'No active goals yet.',
      loadingGoals: 'Loading goals…',
      openGoalChat: 'Open Chat',
      noTasks: 'No open tasks or confirmations.',
      loadingTasks: 'Loading tasks…',
      approvalTitle: 'Approval Required',
      allowOnce: 'Allow Once',
      allowAlways: 'Allow Always',
      deny: 'Deny',
      confirm: 'Confirm',
      markDone: 'Mark Done',
      done: 'Done',
      copy: 'Copy',
      copied: 'Copied',
      placeholder: 'Message your agent…',
      devicePlaceholder: 'Device name',
      invalidQr: 'Invalid QR pairing link',
      invalidPayload: 'Paste a valid #pair= link or pairing JSON',
      reconnectFailed: 'Could not reconnect to host',
      sendFailed: 'Failed to send message',
      stopFailed: 'Could not interrupt run',
      loadFailed: 'Could not load conversation',
      routeDirect: 'Direct · E2EE',
      routeHub: 'Hub Relay · E2EE',
    };

const $ = (id) => document.getElementById(id);
const sidebar = $('sidebar');
const backdrop = $('drawer-backdrop');
const statusDot = $('status-dot');
const statusText = $('status-text');
const hostRow = $('host-row');
const hostSelect = $('host-select');
const pairView = $('pair-view');
const appView = $('app-view');
const paneChat = $('pane-chat');
const paneGoals = $('pane-goals');
const paneTasks = $('pane-tasks');
const convTitle = $('conv-title');
const viewport = $('messages-viewport');
const messagesEl = $('messages');
const jumpBtn = $('jump-bottom-btn');
const approvalsEl = $('approvals');
const sidechatsNav = $('sidechats-nav');
const goalsEl = $('goals-list');
const tasksEl = $('tasks-list');
const tasksBadge = $('tasks-badge');
const errorBanner = $('error-banner');
const stopBtn = $('stop-btn');
const sendBtn = $('send-btn');
const msgInput = $('msg-input');
const modelChip = $('model-chip');
const routeChip = $('route-chip');
const refreshBtn = $('refresh-btn');
const navMain = $('nav-main');
const navGoals = $('nav-goals');
const navTasks = $('nav-tasks');

document.querySelectorAll('[data-i18n]').forEach((el) => {
  const key = el.getAttribute('data-i18n');
  if (key && I18N[key]) el.textContent = I18N[key];
});
msgInput.placeholder = I18N.placeholder;
$('device-name').placeholder = I18N.devicePlaceholder;
statusText.textContent = I18N.unpaired;
convTitle.textContent = I18N.mainChat;

let transport = null;
let chat = null;
let watchHandle = null;
let pollTimer = null;
let statusPollTimer = null;
let statusPollInFlight = false;
let pollInFlight = false;
let wsConnected = false;
let hostOnline = false;
let activeHostEntry = null;
let reconnectingHost = false;
let mainConvId = null;
let currentConvId = null;
let currentConvLabel = I18N.mainChat;
let currentView = 'chat'; // 'chat' | 'goals' | 'tasks'
let lastRenderDigest = '';

function openDrawer() {
  sidebar.classList.add('open');
  backdrop.classList.add('open');
}
function closeDrawer() {
  sidebar.classList.remove('open');
  backdrop.classList.remove('open');
}
$('open-drawer-btn').addEventListener('click', openDrawer);
$('close-drawer-btn').addEventListener('click', closeDrawer);
backdrop.addEventListener('click', closeDrawer);

function showError(msg) {
  if (!msg) {
    errorBanner.style.display = 'none';
    errorBanner.textContent = '';
    return;
  }
  errorBanner.textContent = msg;
  errorBanner.style.display = 'block';
}

function setStatus(label, state = 'idle') {
  statusText.textContent = label;
  statusDot.className = `dot ${state}`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatTime(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function renderInlineMarkdown(escaped) {
  let out = escaped;
  out = out.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  out = out.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
  );
  return out;
}

function parseTableBlock(lines, startIdx) {
  if (startIdx + 1 >= lines.length) return null;
  const header = lines[startIdx].trim();
  const sep = lines[startIdx + 1].trim();
  if (!header.includes('|') || !/^\|?[\s:-]+\|[\s|:-]*$/.test(sep)) return null;
  const splitRow = (row) =>
    row
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => renderInlineMarkdown(escapeHtml(c.trim())));
  const headers = splitRow(header);
  const rows = [];
  let i = startIdx + 2;
  while (i < lines.length && lines[i].trim().includes('|')) {
    rows.push(splitRow(lines[i].trim()));
    i++;
  }
  const html = `<div class="markdown-table"><table><thead><tr>${headers
    .map((h) => `<th>${h}</th>`)
    .join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div>`;
  return { html, nextIndex: i };
}

function renderMarkdown(rawText) {
  const text = String(rawText ?? '');
  if (!text) return '';
  const blocks = [];
  const fenceRegex = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match;
  while ((match = fenceRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      blocks.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    blocks.push({ type: 'code', lang: match[1] || 'code', value: match[2].replace(/\n$/, '') });
    lastIndex = fenceRegex.lastIndex;
  }
  if (lastIndex < text.length) {
    blocks.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return blocks
    .map((block) => {
      if (block.type === 'code') {
        const escapedCode = escapeHtml(block.value);
        return `<div class="code-block"><div class="code-block-hdr"><span>${escapeHtml(block.lang)}</span><button class="code-copy-btn" type="button">${escapeHtml(I18N.copy)}</button></div><pre><code>${escapedCode}</code></pre></div>`;
      }
      const lines = block.value.split('\n');
      const html = [];
      let inUl = false;
      let inOl = false;
      const closeLists = () => {
        if (inUl) { html.push('</ul>'); inUl = false; }
        if (inOl) { html.push('</ol>'); inOl = false; }
      };
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trimEnd();
        if (!line.trim()) {
          closeLists();
          continue;
        }
        const tbl = parseTableBlock(lines, i);
        if (tbl) {
          closeLists();
          html.push(tbl.html);
          i = tbl.nextIndex - 1;
          continue;
        }
        const hMatch = /^(#{1,3})\s+(.+)$/.exec(line);
        if (hMatch) {
          closeLists();
          const lvl = hMatch[1].length;
          html.push(`<h${lvl}>${renderInlineMarkdown(escapeHtml(hMatch[2]))}</h${lvl}>`);
          continue;
        }
        const ulMatch = /^[-*]\s+(.+)$/.exec(line);
        if (ulMatch) {
          if (inOl) { html.push('</ol>'); inOl = false; }
          if (!inUl) { html.push('<ul>'); inUl = true; }
          html.push(`<li>${renderInlineMarkdown(escapeHtml(ulMatch[1]))}</li>`);
          continue;
        }
        const olMatch = /^\d+\.\s+(.+)$/.exec(line);
        if (olMatch) {
          if (inUl) { html.push('</ul>'); inUl = false; }
          if (!inOl) { html.push('<ol>'); inOl = true; }
          html.push(`<li>${renderInlineMarkdown(escapeHtml(olMatch[1]))}</li>`);
          continue;
        }
        const bqMatch = /^>\s?(.*)$/.exec(line);
        if (bqMatch) {
          closeLists();
          html.push(`<blockquote>${renderInlineMarkdown(escapeHtml(bqMatch[1]))}</blockquote>`);
          continue;
        }
        closeLists();
        html.push(`<p>${renderInlineMarkdown(escapeHtml(line))}</p>`);
      }
      closeLists();
      return html.join('');
    })
    .join('');
}

function parseInviteInput(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) throw new Error(I18N.invalidPayload);
  const hashMatch = /#pair=([A-Za-z0-9_-]+)/.exec(trimmed);
  if (hashMatch) {
    return JSON.parse(new TextDecoder().decode(fromBase64Url(hashMatch[1])));
  }
  return JSON.parse(trimmed);
}

async function getOrCreateDevice() {
  const raw = localStorage.getItem(KEY_DEVICE);
  if (raw) return JSON.parse(raw);
  const created = await generateIdentity();
  localStorage.setItem(KEY_DEVICE, JSON.stringify(created));
  return created;
}

function loadHosts() {
  try {
    return JSON.parse(localStorage.getItem(KEY_HOSTS) || '[]');
  } catch {
    return [];
  }
}

function saveHost(entry) {
  const list = loadHosts().filter((h) => h.hostId !== entry.hostId);
  list.unshift(entry);
  localStorage.setItem(KEY_HOSTS, JSON.stringify(list));
  localStorage.setItem(KEY_ACTIVE, entry.hostId);
  renderHosts();
}

function removeActiveHost() {
  const activeId = localStorage.getItem(KEY_ACTIVE);
  const next = loadHosts().filter((h) => h.hostId !== activeId);
  localStorage.setItem(KEY_HOSTS, JSON.stringify(next));
  if (next[0]) {
    localStorage.setItem(KEY_ACTIVE, next[0].hostId);
    renderHosts();
    void connectHost(next[0]).catch(() => {});
  } else {
    localStorage.removeItem(KEY_ACTIVE);
    renderHosts();
    disconnect();
    pairView.style.display = 'flex';
    appView.style.display = 'none';
    setStatus(I18N.unpaired, 'idle');
  }
}

function renderHosts() {
  const hosts = loadHosts();
  const activeId = localStorage.getItem(KEY_ACTIVE);
  hostSelect.innerHTML = '';
  hostRow.style.display = hosts.length ? 'flex' : 'none';
  for (const h of hosts) {
    const opt = document.createElement('option');
    opt.value = h.hostId;
    opt.textContent = h.label || `Host ${h.hostId.slice(0, 8)}`;
    if (h.hostId === activeId) opt.selected = true;
    hostSelect.appendChild(opt);
  }
}

function createChannelForHost(host, deviceId) {
  const channels = [];
  if (host.directUrl) channels.push(createDirectChannel({ baseUrl: host.directUrl }));
  if (host.relayUrl) {
    channels.push(
      createRelayChannel({
        relayUrl: host.relayUrl,
        hostId: host.hostId,
        deviceId,
        ...(host.relayAuthToken ? { relayAuthToken: host.relayAuthToken } : {}),
      }),
    );
  }
  if (!channels.length) channels.push(createDirectChannel({ baseUrl: location.origin }));
  return channels.length === 1 ? channels[0] : createAutoChannel(channels);
}

function isNearBottom() {
  return viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 90;
}

function scrollToBottom(smooth = false) {
  viewport.scrollTo({
    top: viewport.scrollHeight,
    behavior: smooth ? 'smooth' : 'auto',
  });
  jumpBtn.classList.remove('visible');
}

viewport.addEventListener('scroll', () => {
  jumpBtn.classList.toggle('visible', !isNearBottom());
});
jumpBtn.addEventListener('click', () => scrollToBottom(true));

function extractPendingApprovals(snapshot) {
  const out = [];
  const seen = new Set();
  for (const a of snapshot?.approvals ?? []) {
    if (a?.state === 'pending' && a.id && !seen.has(a.id)) {
      seen.add(a.id);
      out.push({ id: a.id, summary: a.summary ?? a.toolName ?? a.id });
    }
  }
  const resolved = new Set();
  for (const item of snapshot?.events ?? []) {
    const ev = item?.event;
    if (ev?.type === 'approval_resolved' && ev.approvalId) resolved.add(ev.approvalId);
  }
  for (const item of snapshot?.events ?? []) {
    const ev = item?.event;
    if (ev?.type === 'approval_requested' && ev.approvalId && !resolved.has(ev.approvalId) && !seen.has(ev.approvalId)) {
      seen.add(ev.approvalId);
      out.push({
        id: ev.approvalId,
        summary: ev.summary ?? ev.command ?? ev.toolName ?? ev.approvalId,
      });
    }
  }
  return out;
}

function visibleMessages(snapshot) {
  return (snapshot?.messages ?? []).filter((m) => {
    if (!m) return false;
    if (m.origin === 'event' || m.origin === 'session') return false;
    if (m.source?.kind === 'event' || m.source?.kind === 'session') return false;
    const text = (m.displayText ?? m.text ?? '').trim();
    return Boolean(text);
  });
}

function renderSnapshot(snapshot, { forceScroll = false } = {}) {
  if (!snapshot) return;
  const shouldStick = forceScroll || isNearBottom();

  const runtimeLabel = [snapshot.profileId || snapshot.kind, snapshot.model?.id]
    .filter(Boolean)
    .join(' · ');
  modelChip.textContent = runtimeLabel || 'Runtime';
  routeChip.textContent = transport?.channelKind === 'hub_relay' ? I18N.routeHub : I18N.routeDirect;

  const list = visibleMessages(snapshot);
  const running = ['queued', 'starting', 'running', 'awaiting_approval'].includes(snapshot.status);
  const pending = extractPendingApprovals(snapshot);

  const digest = JSON.stringify({
    id: snapshot.conversationId,
    status: snapshot.status,
    count: list.length,
    lastId: list[list.length - 1]?.id,
    lastLen: (list[list.length - 1]?.text ?? '').length,
    approvals: pending.map((a) => a.id),
  });

  stopBtn.style.display = running ? 'inline-flex' : 'none';

  if (digest !== lastRenderDigest) {
    lastRenderDigest = digest;
    messagesEl.innerHTML = '';

    if (!list.length && !running) {
      const empty = document.createElement('div');
      empty.className = 'welcome-empty';
      empty.innerHTML = `
        <div class="brand-logo">hh</div>
        <h3>${escapeHtml(I18N.welcomeTitle)}</h3>
        <p>${escapeHtml(I18N.welcomeSub)}</p>
        <div class="quick-prompts">
          ${I18N.quickPrompts
            .map((p) => `<button class="quick-chip" type="button">${escapeHtml(p)}</button>`)
            .join('')}
        </div>
      `;
      empty.querySelectorAll('.quick-chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          msgInput.value = btn.textContent || '';
          resizeTextarea();
          void sendMessage();
        });
      });
      messagesEl.appendChild(empty);
    } else {
      for (const m of list) {
        const group = document.createElement('div');
        const isUser = m.role === 'user';
        group.className = `msg-group ${isUser ? 'user' : 'assistant'}`;
        const bubble = document.createElement('div');
        bubble.className = `bubble ${isUser ? 'user' : 'assistant'}`;
        const content = m.displayText ?? m.text ?? '';
        if (isUser) {
          bubble.textContent = content;
        } else {
          bubble.innerHTML = renderMarkdown(content);
          bubble.querySelectorAll('.code-copy-btn').forEach((btn) => {
            btn.addEventListener('click', async () => {
              const code = btn.closest('.code-block')?.querySelector('code')?.textContent ?? '';
              if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(code);
                btn.textContent = I18N.copied;
                setTimeout(() => (btn.textContent = I18N.copy), 1500);
              }
            });
          });
        }
        group.appendChild(bubble);

        const timeText = formatTime(m.createdAt);
        if (timeText || !isUser) {
          const meta = document.createElement('div');
          meta.className = 'msg-meta';
          if (timeText) {
            const ts = document.createElement('span');
            ts.textContent = timeText;
            meta.appendChild(ts);
          }
          if (!isUser && navigator.clipboard?.writeText) {
            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.className = 'msg-copy';
            copyBtn.textContent = I18N.copy;
            copyBtn.addEventListener('click', async () => {
              await navigator.clipboard.writeText(content);
              copyBtn.textContent = I18N.copied;
              setTimeout(() => (copyBtn.textContent = I18N.copy), 1500);
            });
            meta.appendChild(copyBtn);
          }
          group.appendChild(meta);
        }
        messagesEl.appendChild(group);
      }

      if (running) {
        const group = document.createElement('div');
        group.className = 'msg-group assistant';
        group.innerHTML = `
          <div class="typing-bubble">
            <span class="typing-dots"><span></span><span></span><span></span></span>
            <span>${escapeHtml(I18N.thinking)}</span>
          </div>
        `;
        messagesEl.appendChild(group);
      }
    }

    approvalsEl.innerHTML = '';
    for (const a of pending) {
      const card = document.createElement('div');
      card.className = 'approval-card';
      card.innerHTML = `
        <div class="approval-title">${escapeHtml(I18N.approvalTitle)}</div>
        <div class="approval-desc">${escapeHtml(a.summary)}</div>
        <div class="approval-actions">
          <button class="btn-primary" style="height:32px;padding:0 14px;font-size:12px;" data-dec="allow">${escapeHtml(I18N.allowOnce)}</button>
          <button class="btn-secondary" data-dec="allow-always">${escapeHtml(I18N.allowAlways)}</button>
          <button class="btn-danger" data-dec="deny">${escapeHtml(I18N.deny)}</button>
        </div>
      `;
      card.querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            btn.disabled = true;
            await chat.respondApproval(currentConvId, a.id, btn.getAttribute('data-dec'));
            void fetchConversationOnce(currentConvId);
          } catch (err) {
            showError(err?.message ?? 'Approval response failed');
          }
        });
      });
      approvalsEl.appendChild(card);
    }

    if (shouldStick) {
      scrollToBottom(false);
    }
  }
}

function setHostAvailability(online) {
  hostOnline = Boolean(online);
  sendBtn.disabled = !hostOnline;
  msgInput.placeholder = hostOnline ? I18N.placeholder : I18N.offlinePlaceholder;
  if (hostOnline) {
    setStatus(wsConnected ? I18N.e2eeLive : I18N.e2eeHttp, 'ok');
  } else {
    setStatus(I18N.offline, 'err');
  }
}

function isOfflineError(err) {
  const code = String(err?.code ?? '').toLowerCase();
  const msg = String(err?.message ?? '').toLowerCase();
  const status = Number(err?.status ?? 0);
  if (status === 403 || code === 'untrusted_device') return false;
  return (
    status === 502 ||
    status === 503 ||
    status === 504 ||
    code === 'host_offline' ||
    code === 'relay_timeout' ||
    msg.includes('host_offline') ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('timeout')
  );
}

async function probeHostOnline(host) {
  if (!host) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    if (host.directUrl) {
      const base = host.directUrl.replace(/\/+$/, '');
      const res = await fetch(`${base}/health`, { cache: 'no-store', signal: controller.signal });
      if (res.ok) return true;
    }
    if (host.relayUrl) {
      const base = host.relayUrl.replace(/\/+$/, '');
      const qs = new URLSearchParams({ hostId: host.hostId });
      const res = await fetch(`${base}/v1/relay/host-status?${qs.toString()}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        return Boolean(data?.online);
      }
      if (res.status === 404) {
        // Fallback for older Hub Relay without /v1/relay/host-status
        const hRes = await fetch(`${base}/health`, { cache: 'no-store', signal: controller.signal });
        if (hRes.ok) {
          const data = await hRes.json().catch(() => null);
          return Number(data?.connectedHosts ?? 0) > 0;
        }
      }
      return false;
    }
    return false;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function enterHostOfflineMode(host) {
  activeHostEntry = host ?? activeHostEntry;
  wsConnected = false;
  try { watchHandle?.close(); } catch {}
  watchHandle = null;
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  pairView.style.display = 'none';
  appView.style.display = 'flex';
  refreshBtn.style.display = 'inline-flex';
  setHostAvailability(false);
  showError('');
  if (!lastRenderDigest && !messagesEl.children.length) {
    messagesEl.innerHTML = `<div class="empty-state">${escapeHtml(I18N.hostOfflineMsg)}</div>`;
  }
  startHostStatusPoll();
}

function startHostStatusPoll() {
  if (statusPollTimer) clearInterval(statusPollTimer);
  statusPollTimer = setInterval(async () => {
    if (!activeHostEntry || statusPollInFlight || reconnectingHost) return;
    if (document.visibilityState === 'hidden') return;
    statusPollInFlight = true;
    try {
      const online = await probeHostOnline(activeHostEntry);
      if (!online && hostOnline) {
        enterHostOfflineMode(activeHostEntry);
      } else if (online && !hostOnline) {
        reconnectingHost = true;
        try {
          await connectHost(activeHostEntry);
        } catch (err) {
          if (!isOfflineError(err)) {
            showError(err?.message ?? I18N.reconnectFailed);
          }
        } finally {
          reconnectingHost = false;
        }
      }
    } finally {
      statusPollInFlight = false;
    }
  }, 4000);
}

async function fetchConversationOnce(convId, { forceScroll = false } = {}) {
  if (!chat || !convId || pollInFlight || !hostOnline) return;
  pollInFlight = true;
  try {
    const snap = await chat.get(convId, 200);
    if (convId !== currentConvId) return;
    showError('');
    if (!hostOnline) setHostAvailability(true);
    else if (!wsConnected) setStatus(I18N.e2eeHttp, 'ok');
    renderSnapshot(snap, { forceScroll });
  } catch (err) {
    if (convId !== currentConvId) return;
    if (isOfflineError(err)) {
      enterHostOfflineMode(activeHostEntry);
    } else if (err?.status === 403 || err?.code === 'untrusted_device') {
      disconnect();
      pairView.style.display = 'flex';
      appView.style.display = 'none';
      setStatus(I18N.unpaired, 'err');
      showError(I18N.revokedMsg);
    } else {
      showError(err?.message ?? I18N.loadFailed);
    }
  } finally {
    pollInFlight = false;
  }
}

function startHttpFallbackPoll() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(() => {
    if (!chat || !currentConvId || currentView !== 'chat' || !hostOnline) return;
    if (document.visibilityState === 'hidden') return;
    if (!wsConnected) void fetchConversationOnce(currentConvId);
  }, 2500);
}

function updateNavActive() {
  navMain.classList.toggle('active', currentView === 'chat' && currentConvId === mainConvId);
  navGoals.classList.toggle('active', currentView === 'goals');
  navTasks.classList.toggle('active', currentView === 'tasks');
  sidechatsNav.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle(
      'active',
      currentView === 'chat' && btn.getAttribute('data-conv-id') === currentConvId,
    );
  });
}

function showView(view) {
  currentView = view;
  paneChat.style.display = view === 'chat' ? 'flex' : 'none';
  paneGoals.style.display = view === 'goals' ? 'block' : 'none';
  paneTasks.style.display = view === 'tasks' ? 'block' : 'none';
  updateNavActive();
  if (view === 'goals') {
    convTitle.textContent = I18N.goals;
    void loadGoals();
  } else if (view === 'tasks') {
    convTitle.textContent = I18N.tasks;
    void loadTasks();
  } else {
    convTitle.textContent = currentConvLabel;
  }
  closeDrawer();
}

function watchConversation(convId, label) {
  try {
    watchHandle?.close();
  } catch {}
  wsConnected = false;
  lastRenderDigest = '';
  currentConvId = convId;
  currentConvLabel = label || I18N.mainChat;
  showView('chat');
  messagesEl.innerHTML = `<div class="empty-state">${escapeHtml(I18N.loadingChat)}</div>`;

  // 1) Immediately load messages over HTTPS E2EE RPC (never blocked by mobile self-signed WSS)
  void fetchConversationOnce(convId, { forceScroll: true });

  // 2) Live E2EE WS sync in parallel; HTTPS polling covers seamlessly if WS is unavailable
  watchHandle = chat.watch(convId, {
    limit: () => 200,
    onSnapshot: (snap) => {
      if (convId !== currentConvId) return;
      showError('');
      renderSnapshot(snap);
    },
    onState: (st) => {
      wsConnected = st === 'connected';
      if (wsConnected) setStatus(I18N.e2eeLive, 'ok');
      else if (lastRenderDigest) setStatus(I18N.e2eeHttp, 'ok');
    },
    onError: () => {
      wsConnected = false;
      if (lastRenderDigest) setStatus(I18N.e2eeHttp, 'ok');
    },
  });

  startHttpFallbackPoll();
}

async function loadSidechats() {
  if (!chat) return;
  try {
    const res = await chat.sidechats({ limit: 30 });
    const items = res?.items ?? res?.sidechats ?? [];
    sidechatsNav.innerHTML = '';
    if (!items.length) {
      sidechatsNav.innerHTML = `<div style="padding:6px 10px;font-size:12px;color:var(--faint);">${escapeHtml(I18N.noSidechats)}</div>`;
      return;
    }
    for (const s of items) {
      const id = s.conversationId ?? s.id;
      if (!id || id === mainConvId) continue;
      const title = s.title || `Sidechat ${String(id).slice(0, 8)}`;
      const btn = document.createElement('button');
      btn.className = 'nav-item';
      btn.type = 'button';
      btn.setAttribute('data-conv-id', id);
      btn.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
        <span class="nav-item-text">${escapeHtml(title)}</span>
      `;
      btn.addEventListener('click', () => watchConversation(id, title));
      sidechatsNav.appendChild(btn);
    }
    updateNavActive();
  } catch {}
}

async function loadGoals() {
  if (!chat) return;
  goalsEl.innerHTML = `<div class="empty-state">${escapeHtml(I18N.loadingGoals)}</div>`;
  try {
    const res = await chat.goals(undefined, 50);
    const items = res?.items ?? [];
    goalsEl.innerHTML = '';
    if (!items.length) {
      goalsEl.innerHTML = `<div class="empty-state">${escapeHtml(I18N.noGoals)}</div>`;
      return;
    }
    for (const g of items) {
      const row = document.createElement('div');
      row.className = 'item-card';
      const title = g.title || g.name || g.id;
      row.innerHTML = `
        <div>
          <div class="item-title">${escapeHtml(title)}</div>
          <div class="item-meta">${escapeHtml(g.state ?? 'active')}${g.summary ? ' · ' + escapeHtml(g.summary) : ''}</div>
        </div>
        <button class="btn-secondary" type="button">${escapeHtml(I18N.openGoalChat)}</button>
      `;
      row.querySelector('button').addEventListener('click', async () => {
        try {
          const info = await chat.goalConversationInfo(g.id);
          if (info?.conversationId) {
            watchConversation(info.conversationId, title);
          }
        } catch (err) {
          showError(err?.message ?? 'Could not open goal conversation');
        }
      });
      goalsEl.appendChild(row);
    }
  } catch (err) {
    goalsEl.innerHTML = `<div class="empty-state">${escapeHtml(err?.message ?? 'Could not load goals')}</div>`;
  }
}

async function loadTasks() {
  if (!chat) return;
  tasksEl.innerHTML = `<div class="empty-state">${escapeHtml(I18N.loadingTasks)}</div>`;
  try {
    const [human, pending] = await Promise.all([
      chat.humanTasks().catch(() => ({ items: [] })),
      chat.pendingConfirmations().catch(() => ({ items: [] })),
    ]);
    const hItems = human?.items ?? [];
    const pItems = pending?.items ?? [];
    const openCount =
      pItems.length + hItems.filter((t) => t.state !== 'done' && t.state !== 'completed').length;
    tasksBadge.textContent = String(openCount);
    tasksBadge.style.display = openCount > 0 ? 'inline-block' : 'none';

    tasksEl.innerHTML = '';
    if (!hItems.length && !pItems.length) {
      tasksEl.innerHTML = `<div class="empty-state">${escapeHtml(I18N.noTasks)}</div>`;
      return;
    }
    for (const t of pItems) {
      const row = document.createElement('div');
      row.className = 'item-card';
      row.innerHTML = `
        <div>
          <div class="item-title">${escapeHtml(t.title ?? t.id)}</div>
          <div class="item-meta">${escapeHtml(t.state ?? 'awaiting_confirmation')}</div>
        </div>
        <button class="btn-primary" style="height:32px;padding:0 14px;font-size:12px;">${escapeHtml(I18N.confirm)}</button>
      `;
      row.querySelector('button').addEventListener('click', async () => {
        await chat.confirmTask(t.id, { decision: 'confirm', expectedRevision: t.revision ?? 1 });
        void loadTasks();
      });
      tasksEl.appendChild(row);
    }
    for (const t of hItems) {
      const row = document.createElement('div');
      row.className = 'item-card';
      const done = t.state === 'done' || t.state === 'completed';
      row.innerHTML = `
        <div>
          <div class="item-title">${escapeHtml(t.title ?? t.id)}</div>
          <div class="item-meta">${escapeHtml(t.state ?? 'open')}</div>
        </div>
        ${done ? `<span class="item-meta">${escapeHtml(I18N.done)}</span>` : `<button class="btn-secondary">${escapeHtml(I18N.markDone)}</button>`}
      `;
      row.querySelector('button')?.addEventListener('click', async () => {
        await chat.setTaskState(t.id, 'done', t.revision ?? 1);
        void loadTasks();
      });
      tasksEl.appendChild(row);
    }
  } catch (err) {
    tasksEl.innerHTML = `<div class="empty-state">${escapeHtml(err?.message ?? 'Could not load tasks')}</div>`;
  }
}

function disconnect({ keepHost = false } = {}) {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (!keepHost && statusPollTimer) {
    clearInterval(statusPollTimer);
    statusPollTimer = null;
  }
  wsConnected = false;
  hostOnline = false;
  if (!keepHost) activeHostEntry = null;
  lastRenderDigest = '';
  try { watchHandle?.close(); } catch {}
  try { chat?.close(); } catch {}
  try { transport?.close(); } catch {}
  watchHandle = null;
  chat = null;
  transport = null;
  mainConvId = null;
  currentConvId = null;
}

async function connectHost(host) {
  disconnect({ keepHost: true });
  activeHostEntry = host;
  showError('');
  setStatus(I18N.handshaking, 'warn');
  const device = await getOrCreateDevice();
  const channel = createChannelForHost(host, device.id);

  try {
    transport = await createSecureTransport({
      hostId: host.hostId,
      hostSignPublic: host.hostSignPublic,
      deviceIdentity: device,
      channel,
      createSyncConnection,
    });

    chat = createChatClient(transport.chat);
    pairView.style.display = 'none';
    appView.style.display = 'flex';
    refreshBtn.style.display = 'inline-flex';
    routeChip.textContent = transport.channelKind === 'hub_relay' ? I18N.routeHub : I18N.routeDirect;
    setHostAvailability(true);
    startHostStatusPoll();

    const main = await chat.mainConversation();
    mainConvId = main.conversationId;
    const title = main.title || I18N.mainChat;
    navMain.querySelector('.nav-item-text').textContent = title;
    watchConversation(mainConvId, title);
    void loadSidechats();
    void loadTasks().catch(() => {});
  } catch (err) {
    if (isOfflineError(err)) {
      enterHostOfflineMode(host);
      return;
    }
    throw err;
  }
}

async function runPairing(invite, deviceName) {
  showError('');
  setStatus(I18N.pairing, 'warn');
  const device = await getOrCreateDevice();
  const channel = createChannelForHost(invite, device.id);
  await pairDevice({
    hostId: invite.hostId,
    hostSignPublic: invite.hostSignPublic,
    hostDhPublic: invite.hostDhPublic,
    pairCode: invite.pairCode,
    deviceIdentity: device,
    deviceName: deviceName || 'Mobile Web',
    channel,
  });
  const entry = {
    hostId: invite.hostId,
    hostName: invite.hostName || undefined,
    hostSignPublic: invite.hostSignPublic,
    hostDhPublic: invite.hostDhPublic,
    directUrl: invite.directUrl || undefined,
    relayUrl: invite.relayUrl || undefined,
    relayAuthToken: invite.relayAuthToken || undefined,
    certPin: invite.certPin || undefined,
    label: invite.hostName
      ? invite.hostName
      : invite.directUrl
        ? new URL(invite.directUrl).host
        : `Host ${invite.hostId.slice(0, 8)}`,
  };
  saveHost(entry);
  await connectHost(entry);
}

function resizeTextarea() {
  msgInput.style.height = 'auto';
  msgInput.style.height = `${Math.min(msgInput.scrollHeight, 160)}px`;
}
msgInput.addEventListener('input', resizeTextarea);

async function sendMessage() {
  const text = msgInput.value.trim();
  if (!text || !hostOnline || !chat || !currentConvId) return;
  msgInput.value = '';
  resizeTextarea();
  sendBtn.disabled = true;
  try {
    const snap = await chat.send(currentConvId, text, crypto.randomUUID());
    if (snap) renderSnapshot(snap, { forceScroll: true });
    if (!wsConnected) {
      setTimeout(() => void fetchConversationOnce(currentConvId, { forceScroll: true }), 900);
    }
  } catch (err) {
    msgInput.value = text;
    resizeTextarea();
    if (isOfflineError(err)) {
      enterHostOfflineMode(activeHostEntry);
    } else {
      showError(err?.message ?? I18N.sendFailed);
    }
  } finally {
    sendBtn.disabled = !hostOnline;
    if (hostOnline) msgInput.focus();
  }
}

$('pair-btn').addEventListener('click', async () => {
  try {
    const invite = parseInviteInput($('invite-input').value);
    await runPairing(invite, $('device-name').value.trim());
  } catch (err) {
    setStatus(I18N.pairFailed, 'err');
    showError(err?.message ?? I18N.invalidPayload);
  }
});

$('toggle-pair-btn').addEventListener('click', () => {
  const showing = pairView.style.display !== 'none';
  pairView.style.display = showing ? 'none' : 'flex';
  appView.style.display = showing ? 'flex' : 'none';
  closeDrawer();
});

$('remove-host-btn').addEventListener('click', removeActiveHost);

$('rekey-btn').addEventListener('click', async () => {
  if (!transport) return;
  try {
    setStatus(I18N.rekeying, 'warn');
    await transport.rekey();
    setStatus(wsConnected ? I18N.e2eeLive : I18N.e2eeHttp, 'ok');
    closeDrawer();
  } catch (err) {
    showError(err?.message ?? 'Rekey failed');
  }
});

hostSelect.addEventListener('change', () => {
  const target = loadHosts().find((h) => h.hostId === hostSelect.value);
  if (target) {
    localStorage.setItem(KEY_ACTIVE, target.hostId);
    closeDrawer();
    void connectHost(target).catch((err) => {
      setStatus(I18N.offline, 'err');
      showError(err?.message ?? I18N.reconnectFailed);
    });
  }
});

navMain.addEventListener('click', () => {
  if (mainConvId) {
    watchConversation(mainConvId, navMain.querySelector('.nav-item-text').textContent || I18N.mainChat);
  }
});
navGoals.addEventListener('click', () => showView('goals'));
navTasks.addEventListener('click', () => showView('tasks'));

refreshBtn.addEventListener('click', () => {
  if (!hostOnline && activeHostEntry) {
    void connectHost(activeHostEntry).catch(() => {});
    return;
  }
  if (currentView === 'goals') void loadGoals();
  else if (currentView === 'tasks') void loadTasks();
  else if (currentConvId) {
    void fetchConversationOnce(currentConvId);
    void loadSidechats();
  }
});

sendBtn.addEventListener('click', () => void sendMessage());
msgInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    void sendMessage();
  }
});

stopBtn.addEventListener('click', async () => {
  if (!chat || !currentConvId) return;
  try {
    await chat.interrupt(currentConvId);
    void fetchConversationOnce(currentConvId);
  } catch (err) {
    showError(err?.message ?? I18N.stopFailed);
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (!hostOnline && activeHostEntry && !reconnectingHost) {
    void probeHostOnline(activeHostEntry).then((online) => {
      if (online && !hostOnline && !reconnectingHost) {
        reconnectingHost = true;
        void connectHost(activeHostEntry).finally(() => (reconnectingHost = false));
      }
    });
  } else if (chat && currentConvId && currentView === 'chat') {
    void fetchConversationOnce(currentConvId);
  }
});

// Boot: auto-pair from QR URL fragment (#pair=...) or reconnect active host.
renderHosts();
const hashMatch = /^#pair=([A-Za-z0-9_-]+)$/.exec(location.hash);
if (hashMatch) {
  try {
    const invite = JSON.parse(new TextDecoder().decode(fromBase64Url(hashMatch[1])));
    history.replaceState(null, '', location.pathname);
    $('invite-input').value = JSON.stringify(invite);
    void runPairing(invite, 'Mobile Web').catch((err) => {
      setStatus(I18N.pairFailed, 'err');
      showError(err?.message ?? I18N.pairFailed);
    });
  } catch {
    showError(I18N.invalidQr);
  }
} else {
  const hosts = loadHosts();
  const active = hosts.find((h) => h.hostId === localStorage.getItem(KEY_ACTIVE)) ?? hosts[0];
  if (active) {
    void connectHost(active).catch((err) => {
      setStatus(I18N.offline, 'err');
      pairView.style.display = 'flex';
      appView.style.display = 'none';
      showError(err?.message ?? I18N.reconnectFailed);
    });
  }
}
