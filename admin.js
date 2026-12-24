const el = id => document.getElementById(id);
const flags = ['disabled','ai_enabled','voice_enabled','upload_enabled'];
const users = new Map();
function escapeText(value) {
  const span = document.createElement('span');
  span.textContent = String(value ?? '');
  return span.innerHTML;
}
const actions = new Map(Object.entries({
  toggleAdminTheme, logout, switchTab, filterUsers, setNoteTrendGrain, saveSettings,
  openModal: button => openModal(button.dataset.value),
  closeModal: button => closeModal(button.dataset.value),
  editUser: button => editUser(users.get(button.dataset.id)),
  resetPwd: button => resetPwd(button.dataset.id),
  deleteUser: button => deleteUser(button.dataset.id),
  deleteTag: button => deleteTag(button.dataset.id),
  toggleTemplate: button => toggleTemplate(button.dataset.id,button.dataset.active==='1'?'active':'disabled'),
  deleteTemplate: button => deleteTemplate(button.dataset.id)
}));
document.addEventListener('click', e => {
  const button = e.target.closest('button[data-action]');
  if (button) actions.get(button.dataset.action)?.(button,button.dataset.value);
});
for (const handler of [createTag,createTemplate,updateUser]) {
  document.querySelector('[data-submit="'+handler.name+'"]').addEventListener('submit',handler);
}
function credentials(reset = false) {
  const dialog = el('credentials');
  el('account').disabled = reset;
  el('account').parentElement.hidden = reset;
  el('password').autocomplete = reset ? 'new-password' : 'current-password';
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close',() => {
    const password = el('password').value;
    el('password').value = '';
    resolve(dialog.returnValue === 'ok' ? password : null);
  },{once:true}));
}
const API_BASE = '/api';
const ADMIN_THEME_KEY = 'admin_theme';
let TOKEN = localStorage.getItem('admin_token') || '';

function getAdminTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}
function setAdminTheme(mode) {
  const isDark = mode === 'dark';
  if (isDark) document.documentElement.setAttribute('data-theme', 'dark');
  else document.documentElement.removeAttribute('data-theme');
  try { localStorage.setItem(ADMIN_THEME_KEY, isDark ? 'dark' : 'light'); } catch (e) {}
  const btn = document.getElementById('themeToggle');
  if (btn) btn.setAttribute('title', isDark ? '切换为浅色' : '切换为深色');
}
function toggleAdminTheme() {
  setAdminTheme(getAdminTheme() === 'dark' ? 'light' : 'dark');
}

// ===== 通用 =====
async function apiFetch(url, opt = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (TOKEN) headers['Authorization'] = `Bearer ${TOKEN}`;
  const res = await fetch(API_BASE + url, { ...opt, headers });
  if (res.status === 401) logout();
  return res.json();
}
const apiGet = url => apiFetch(url);
const apiPost = (url, body) => apiFetch(url, { method: 'POST', body: JSON.stringify(body) });
const apiPut = (url, body) => apiFetch(url, { method: 'PUT', body: JSON.stringify(body) });
const apiDelete = url => apiFetch(url, { method: 'DELETE' });

function toast(msg, type = 'success') {
  const d = document.createElement('div');
  d.className = `toast toast-${type}`;
  d.textContent = msg;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 3000);
}

function fmtDate(s) { if (!s) return '-'; return new Date(s).toLocaleString('zh-CN', { year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit' }); }

function openModal(id) { document.getElementById(id).classList.add('active'); }
function closeModal(id) { document.getElementById(id).classList.remove('active'); }
function switchTab(el) {
  document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  el.classList.add('active');
  document.getElementById(el.dataset.section)?.classList.add('active');
}
const roleLabel = r => r === 'admin' ? '管理员' : r === 'premium' ? '高级用户' : '普通用户';
const roleBadge = r => r === 'admin' ? 'danger' : r === 'premium' ? 'warning' : 'primary';

// ===== 登录检查 =====
async function ensureLogin() {
  if (!TOKEN) {
    const p = await credentials();
    if (!p) return false;
    const u = el('account').value;
    const res = await apiPost('/auth/login', { username: u, password: p });
    if (res.code === 200 && res.data.user.role === 'admin') {
      TOKEN = res.data.token;
      localStorage.setItem('admin_token', TOKEN);
      document.getElementById('userName').textContent = res.data.user.nickname || res.data.user.username;
      document.getElementById('userAvatar').textContent = (res.data.user.nickname || 'A')[0];
    } else {
      alert(res.message || '登录失败或非管理员');
      return false;
    }
  }
  return true;
}

function logout() {
  TOKEN = '';
  localStorage.removeItem('admin_token');
  location.reload();
}

// ===== 概览 =====
async function loadStats() {
  const res = await apiGet('/admin/stats');
  if (res?.code === 200) {
    const d = res.data;
    document.getElementById('sUsers').textContent = d.totalUsers;
    document.getElementById('sNotes').textContent = d.totalNotes;
    document.getElementById('sSchedules').textContent = d.totalSchedules;
    document.getElementById('sPremium').textContent = d.premiumUsers;

    // 角色分布
    const total = d.totalUsers || 1;
    document.getElementById('roleChart').innerHTML = `
      <div class="stat-bar"><div class="stat-bar-seg" style="width:${d.normalUsers/total*100}%;background:#6C63FF"></div><div class="stat-bar-seg" style="width:${d.premiumUsers/total*100}%;background:#f59e0b"></div><div class="stat-bar-seg" style="width:${d.adminUsers/total*100}%;background:#ef4444"></div></div>
      <div style="display:flex;gap:16px;font-size:13px;color:var(--text-secondary);margin-top:8px">
        <span>🟣 普通 ${d.normalUsers}</span><span>🟡 高级 ${d.premiumUsers}</span><span>🔴 管理 ${d.adminUsers}</span></div>`;

    // 笔记分类
    const cats = d.categoryStats || [];
    document.getElementById('categoryChart').innerHTML = cats.length > 0 ? cats.map(c =>
      `<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--table-row-border)"><span style="font-size:14px">${escapeText(c.category)}</span><span class="badge badge-primary">${c.count} 条</span></div>`
    ).join('') : '<div style="color:var(--text-muted);padding:20px;text-align:center">暂无数据</div>';
  }
}

// ===== 用户管理 =====
function filterUsers(el, role) {
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
  el.classList.add('active');
  loadUsers(role);
}

async function loadUsers(role) {
  const url = role ? `/admin/users?role=${role}` : '/admin/users';
  const res = await apiGet(url);
  if (res?.code === 200) {
    users.clear();
    res.data.forEach(u => users.set(String(u.id),u));
    document.getElementById('usersBody').innerHTML = res.data.map(u => `<tr>
      <td>${u.id}</td><td>${escapeText(u.username)}</td><td>${escapeText(u.nickname || '-')}</td>
      <td><span class="badge badge-${roleBadge(u.role)}">${roleLabel(u.role)}</span></td>
      <td>${fmtDate(u.created_at)} ${u.disabled?'已禁用':''}</td>
      <td>
        <button class="btn btn-sm btn-secondary" data-action="editUser" data-id="${u.id}">编辑</button>
        <button class="btn btn-sm btn-secondary" data-action="resetPwd" data-id="${u.id}">重置密码</button>
        <button class="btn btn-sm btn-danger" data-action="deleteUser" data-id="${u.id}">删除</button>
      </td></tr>`).join('');
  }
}

function editUser(user) {
  const { id,nickname,role } = user;
  for (const key of flags) el(key).checked = !!user[key];
  document.getElementById('editUserId').value = id;
  document.getElementById('editNickname').value = nickname;
  document.getElementById('editRole').value = role;
  openModal('editUserModal');
}
async function updateUser(e) {
  e.preventDefault();
  const id = document.getElementById('editUserId').value;
  const result = await apiPut(`/admin/users/${id}`, {
    ...Object.fromEntries(flags.map(key => [key,el(key).checked])),
    nickname: document.getElementById('editNickname').value,
    role: document.getElementById('editRole').value
  });
  if (result.code !== 200) return toast(result.message,'error');
  toast('更新成功'); closeModal('editUserModal'); loadUsers(); return false;
}
async function resetPwd(id) {
  const password = await credentials(true);
  if (!password) return;
  const result = await apiPut(`/admin/users/${id}/password`,{password});
  if (result.code === 200) toast('密码已重置');
  else toast(result.message,'error');
}
async function deleteUser(id) { if(confirm('确认删除？')){ const r=await apiDelete(`/admin/users/${id}`); if(r.code===200){toast('删除成功');loadUsers();}else toast(r.message,'error');}}

// ===== 标签管理 =====
async function loadTags() {
  const res = await apiGet('/admin/tags');
  if (res?.code === 200) {
    document.getElementById('tagsBody').innerHTML = res.data.map(t => `<tr>
      <td><span class="color-dot" style="background:${/^#[a-f0-9]{6}$/i.test(t.color)?t.color:'#888888'}"></span></td>
      <td>${escapeText(t.name)}</td><td>${t.usage_count}</td><td>${fmtDate(t.created_at)}</td>
      <td><button class="btn btn-sm btn-danger" data-action="deleteTag" data-id="${t.id}">删除</button></td></tr>`).join('');
  }
}
async function createTag(e) {
  e.preventDefault();
  await apiPost('/admin/tags', { name: document.getElementById('tagName').value, color: document.getElementById('tagColor').value });
  toast('创建成功'); closeModal('tagModal'); loadTags(); return false;
}
async function deleteTag(id) { if(confirm('确认删除？')){ await apiDelete(`/admin/tags/${id}`); toast('删除成功'); loadTags();}}

// ===== 数据统计图表 =====
function adminCssVar(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}
let _noteStatsCache = null;
let _noteTrendGrain = 'daily';
/** 可见区间 [startIdx,endIdx] 对应全量序列下标；null 表示显示全部 */
let _noteTrendWindow = null;
let _noteTrendPan = null;
let _noteTrendBrush = null;
/** 当前趋势图容器，用于 pan 结束后恢复 cursor（禁止在 render 里重绑全局 noteTrendPanUp，否则会无法 removeEventListener） */
let _noteTrendCursorHost = null;

function resetNoteTrendZoom() {
  _noteTrendWindow = null;
}

function noteTrendPanUp() {
  document.removeEventListener('mousemove', noteTrendPanMove);
  document.removeEventListener('mouseup', noteTrendPanUp);
  _noteTrendPan = null;
  if (_noteTrendCursorHost) {
    _noteTrendCursorHost.style.cursor = _noteTrendWindow ? 'grab' : 'default';
    _noteTrendCursorHost = null;
  }
}

function noteTrendBrushCancel() {
  document.removeEventListener('mousemove', noteTrendBrushMove);
  document.removeEventListener('mouseup', noteTrendBrushUp);
  if (_noteTrendBrush && _noteTrendBrush.shadeEl && _noteTrendBrush.shadeEl.parentNode) {
    _noteTrendBrush.shadeEl.remove();
  }
  _noteTrendBrush = null;
}

function noteTrendInteractionClear() {
  noteTrendPanUp();
  noteTrendBrushCancel();
}

function noteTrendBrushMove(e) {
  if (!_noteTrendBrush || !_noteTrendBrush.shadeEl) return;
  const b = _noteTrendBrush;
  const hr = b.host.getBoundingClientRect();
  if (hr.width <= 0) return;
  const l = (Math.min(e.clientX, b.clientX0) - hr.left) / hr.width * 100;
  const w = Math.abs(e.clientX - b.clientX0) / hr.width * 100;
  b.shadeEl.style.left = l + '%';
  b.shadeEl.style.width = Math.max(0, w) + '%';
}

function noteTrendBrushUp(e) {
  document.removeEventListener('mousemove', noteTrendBrushMove);
  document.removeEventListener('mouseup', noteTrendBrushUp);
  if (!_noteTrendBrush) return;
  const b = _noteTrendBrush;
  if (b.shadeEl && b.shadeEl.parentNode) b.shadeEl.remove();
  _noteTrendBrush = null;
  if (!_noteStatsCache) return;
  if (Math.abs(e.clientX - b.clientX0) < 12) return;
  const i1 = b.toAbsIdx(e.clientX, e.clientY);
  let ns = Math.min(b.i0, i1);
  let ne = Math.max(b.i0, i1);
  if (ne - ns < 1) ne = Math.min(b.n - 1, ns + 1);
  ns = Math.max(0, Math.min(ns, b.n - 1));
  ne = Math.max(0, Math.min(ne, b.n - 1));
  if (ns > ne) [ns, ne] = [ne, ns];
  if (ns === 0 && ne === b.n - 1) resetNoteTrendZoom();
  else _noteTrendWindow = { startIdx: ns, endIdx: ne };
  renderNoteTrendChart(_noteStatsCache);
}

function noteTrendGetSeries(d) {
  const xKey = _noteTrendGrain === 'daily' ? 'date' : 'period';
  let series;
  if (_noteTrendGrain === 'daily') series = d.noteTrendDaily || [];
  else if (_noteTrendGrain === 'weekly') series = d.noteTrendWeekly || [];
  else series = d.noteTrendMonthly || [];
  return { series, xKey };
}

function noteTrendPanMove(e) {
  if (!_noteTrendPan || !_noteStatsCache || !_noteTrendWindow) return;
  const { series: fullSeries } = noteTrendGetSeries(_noteStatsCache);
  const n = fullSeries.length;
  let { startIdx, endIdx } = _noteTrendWindow;
  const spanIdx = endIdx - startIdx;
  const svg = document.querySelector('#noteTrendChart .note-trend-host svg');
  if (!svg || spanIdx <= 0) return;
  const W = 520, padL = 38, padR = 10, innerW = W - padL - padR;
  const plotW = innerW * (svg.getBoundingClientRect().width / W);
  if (plotW <= 0) return;
  const dIdx = Math.round(((_noteTrendPan.lastX - e.clientX) * spanIdx) / plotW);
  _noteTrendPan.lastX = e.clientX;
  if (dIdx === 0) return;
  let ns = startIdx + dIdx;
  let ne = endIdx + dIdx;
  if (ns < 0) {
    ne -= ns;
    ns = 0;
  }
  if (ne > n - 1) {
    ns -= ne - (n - 1);
    ne = n - 1;
  }
  ns = Math.max(0, ns);
  ne = Math.min(n - 1, ne);
  if (ne - ns < 1) return;
  _noteTrendWindow = { startIdx: ns, endIdx: ne };
  renderNoteTrendChart(_noteStatsCache);
}

function setNoteTrendGrain(btn) {
  document.querySelectorAll('#sec-stats .grain-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  _noteTrendGrain = btn.getAttribute('data-grain');
  noteTrendInteractionClear();
  resetNoteTrendZoom();
  if (_noteStatsCache) renderNoteTrendChart(_noteStatsCache);
}

function renderNoteTrendChart(d) {
  const wrap = document.getElementById('noteTrendChart');
  if (!wrap) return;
  const { series: fullSeries, xKey } = noteTrendGetSeries(d);
  const n = fullSeries.length;
  if (!n) {
    noteTrendInteractionClear();
    wrap.innerHTML = '<div class="chart-empty">暂无趋势数据</div>';
    return;
  }

  if (_noteTrendWindow) {
    let { startIdx, endIdx } = _noteTrendWindow;
    startIdx = Math.max(0, Math.min(startIdx, n - 1));
    endIdx = Math.max(0, Math.min(endIdx, n - 1));
    if (endIdx < startIdx) [startIdx, endIdx] = [endIdx, startIdx];
    if (endIdx - startIdx < 1) endIdx = Math.min(n - 1, startIdx + 1);
    if (startIdx === 0 && endIdx === n - 1) _noteTrendWindow = null;
    else _noteTrendWindow = { startIdx, endIdx };
  }

  let startIdx = 0;
  let endIdx = n - 1;
  if (_noteTrendWindow) {
    startIdx = _noteTrendWindow.startIdx;
    endIdx = _noteTrendWindow.endIdx;
  }
  const series = fullSeries.slice(startIdx, endIdx + 1);
  const nVis = series.length;

  const W = 520, H = 200, padL = 38, padR = 30, padT = 14, padB = 34;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const counts = series.map(r => r.count);
  const maxY = Math.max(...counts, 1);
  const step = nVis <= 1 ? 0 : innerW / (nVis - 1);

    // 新增：格式化周标签函数
  const formatWeekLabel = (weekStr) => {
    // weekStr 格式："2026-W11"
    if (!weekStr || !weekStr.includes('-W')) return weekStr;
    const [year, week] = weekStr.split('-W');
    const y = parseInt(year, 10);
    const w = parseInt(week, 10);
    if (isNaN(y) || isNaN(w)) return weekStr;

    // 计算该周的周一日期
    const d = new Date(y, 0, 1);
    const dayOffset = d.getDay() === 0 ? -6 : 1 - d.getDay();
    const firstMonday = new Date(d.setDate(d.getDate() + dayOffset));
    const weekStart = new Date(firstMonday.setDate(firstMonday.getDate() + (w - 1) * 7));
    const m = weekStart.getMonth() + 1;
    const day = weekStart.getDate();
    return `${m}/${day}`; // 坐标轴显示格式：3/9
  };

  // 新增：格式化周悬浮提示日期
  const formatWeekTipDate = (weekStr) => {
    if (!weekStr || !weekStr.includes('-W')) return weekStr;
    const [year, week] = weekStr.split('-W');
    const y = parseInt(year, 10);
    const w = parseInt(week, 10);
    if (isNaN(y) || isNaN(w)) return weekStr;

    const d = new Date(y, 0, 1);
    const dayOffset = d.getDay() === 0 ? -6 : 1 - d.getDay();
    const firstMonday = new Date(d.setDate(d.getDate() + dayOffset));
    const weekStart = new Date(firstMonday.setDate(firstMonday.getDate() + (w - 1) * 7));
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 6);

    const format = (date) => `${date.getMonth() + 1}/${date.getDate()}`;
    return `${y}年第${w}周（${format(weekStart)} - ${format(weekEnd)}）`;
  };

  const pts = series.map((r, i) => {
    const x = padL + (nVis <= 1 ? innerW / 2 : i * step);
    const y = padT + innerH - (r.count / maxY) * innerH;
    return { x, y, c: r.count, lab: r[xKey], rawLab: r[xKey] };
  });
  const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaD = lineD + ` L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`;
  const stroke = adminCssVar('--primary', '#6C63FF');
  const fillBase = adminCssVar('--primary', '#6C63FF');
  const grid = adminCssVar('--border-color', '#e2e8f0');
  const textMuted = adminCssVar('--text-muted', '#94a3b8');
  const textSec = adminCssVar('--text-secondary', '#64748b');
  const tickStep = Math.max(1, Math.ceil(nVis / 7));
  let tickLabels = '';

  // 新增：格式化周悬浮提示
  const formatWeekTip = (weekStr) => {
    if (!weekStr || !weekStr.includes('-W')) return weekStr;
    const [year, week] = weekStr.split('-W');
    const y = parseInt(year, 10);
    const w = parseInt(week, 10);
    if (isNaN(y) || isNaN(w)) return weekStr;

    const d = new Date(y, 0, 1);
    const dayOffset = d.getDay() === 0 ? -6 : 1 - d.getDay();
    const firstMonday = new Date(d.setDate(d.getDate() + dayOffset));
    const weekStart = new Date(firstMonday.setDate(firstMonday.getDate() + (w - 1) * 7));
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 6);

    const fmt = date => `${date.getMonth() + 1}/${date.getDate()}`;
    return `${y}年第${w}周（${fmt(weekStart)} - ${fmt(weekEnd)}）`;
  };

  // 处理坐标轴标签
  pts.forEach((p, i) => {
    if (i % tickStep !== 0 && i !== nVis - 1) return;
    let lab = String(p.lab);

    if (_noteTrendGrain === 'weekly') {
      lab = formatWeekLabel(lab);
    } else if (_noteTrendGrain === 'daily' && /^\d{4}-\d{2}-\d{2}$/.test(lab)) {
      lab = lab.slice(5).replace('-', '/');
    }

    let anchor = 'middle';
    if (i === nVis - 1) anchor = 'end';
    if (i === 0) anchor = 'start';
    tickLabels += `<text x="${p.x.toFixed(1)}" y="${H - 4}" text-anchor="${anchor}" fill="${textSec}" font-size="10">${escapeText(lab)}</text>`;
  });

  const svgHtml = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="笔记增长折线图">
    <line x1="${padL}" y1="${padT + innerH}" x2="${W - padR}" y2="${padT + innerH}" stroke="${grid}"/>
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + innerH}" stroke="${grid}"/>
    <text x="2" y="${padT + 12}" fill="${textMuted}" font-size="10">${maxY}</text>
    <text x="2" y="${padT + innerH}" fill="${textMuted}" font-size="10">0</text>
    <path d="${areaD}" fill="${fillBase}" fill-opacity="0.1"/>
    <path d="${lineD}" fill="none" stroke="transparent" stroke-width="16" stroke-linejoin="round" stroke-linecap="round" pointer-events="stroke"/>
    <path d="${lineD}" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" pointer-events="none"/>
    ${pts.map(p => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5" fill="${stroke}" pointer-events="none"/>`).join('')}
    ${tickLabels}
  </svg>`;

  wrap.innerHTML = '';
  const host = document.createElement('div');
  host.className = 'note-trend-host';
  host.innerHTML = svgHtml;
  const svg = host.querySelector('svg');
  const tip = document.createElement('div');
  tip.className = 'note-trend-tip';
  tip.style.display = 'none';
  host.appendChild(tip);
  wrap.appendChild(host);

  function svgXY(clientX, clientY) {
    const r = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    if (r.width <= 0 || r.height <= 0) return { x: 0, y: 0 };
    return {
      x: ((clientX - r.left) / r.width) * vb.width,
      y: ((clientY - r.top) / r.height) * vb.height,
    };
  }

  function dist2(ax, ay, bx, by) {
    const dx = ax - bx, dy = ay - by;
    return dx * dx + dy * dy;
  }

  function nearestVertex(mx, my) {
    let best = pts[0];
    let bestD = dist2(mx, my, best.x, best.y);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const abx = b.x - a.x, aby = b.y - a.y;
      const apx = mx - a.x, apy = my - a.y;
      const ab2 = abx * abx + aby * aby || 1;
      let t = (apx * abx + apy * aby) / ab2;
      t = Math.max(0, Math.min(1, t));
      const qx = a.x + t * abx, qy = a.y + t * aby;
      const d = dist2(mx, my, qx, qy);
      if (d < bestD) {
        bestD = d;
        best = dist2(mx, my, a.x, a.y) <= dist2(mx, my, b.x, b.y) ? a : b;
      }
    }
    for (const p of pts) {
      const d = dist2(mx, my, p.x, p.y);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return { p: best, d2: bestD };
  }

  const hitPx2 = 28 * 28;

  function showTip(clientX, clientY) {
    const { x: mx, y: my } = svgXY(clientX, clientY);
    if (mx < padL - 14 || mx > W - padR + 14 || my < padT - 14 || my > padT + innerH + 14) {
      tip.style.display = 'none';
      return;
    }
    const { p, d2 } = nearestVertex(mx, my);
    if (d2 > hitPx2) {
      tip.style.display = 'none';
      return;
    }
    let labFull = String(p.rawLab || p.lab);
    if (_noteTrendGrain === 'weekly') {
      labFull = formatWeekTip(labFull);
    }
    tip.replaceChildren();
    const elD = document.createElement('div');
    elD.className = 'tip-date';
    elD.textContent = labFull;
    const elC = document.createElement('div');
    elC.className = 'tip-count';
    elC.append('新增笔记：');
    const strong = document.createElement('strong');
    strong.textContent = String(p.c);
    elC.append(strong, ' 条');
    tip.append(elD, elC);
    tip.style.display = 'block';
    const hr = host.getBoundingClientRect();
    let left = clientX - hr.left + 12;
    let top = clientY - hr.top + 12;
    tip.style.left = '0';
    tip.style.top = '0';
    tip.style.transform = `translate(${left}px, ${top}px)`;
    requestAnimationFrame(() => {
      const tr = tip.getBoundingClientRect();
      if (tr.right > hr.right) left -= tr.right - hr.right + 8;
      if (tr.bottom > hr.bottom) top -= tr.bottom - hr.bottom + 8;
      if (left < 4) left = 4;
      if (top < 4) top = 4;
      tip.style.transform = `translate(${left}px, ${top}px)`;
    });
  }

  host.addEventListener('mousemove', (e) => {
    if (_noteTrendPan || _noteTrendBrush) return;
    showTip(e.clientX, e.clientY);
  });
  host.addEventListener('mouseleave', () => {
    tip.style.display = 'none';
  });

  function clientToAbsIdx(clientX, clientY) {
    const { x: mx } = svgXY(clientX, clientY);
    let frac = (mx - padL) / innerW;
    frac = Math.max(0, Math.min(1, frac));
    return Math.round(startIdx + frac * (endIdx - startIdx));
  }

  host.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return; // 仅限左键

      // 如果当前处于放大状态 (_noteTrendWindow 不为空)，则默认执行平移(左右滑动)
      if (_noteTrendWindow) {
          noteTrendBrushCancel(); // 清除可能的框选残留
          _noteTrendCursorHost = host;
          _noteTrendPan = { lastX: e.clientX };
          document.addEventListener('mousemove', noteTrendPanMove);
          document.addEventListener('mouseup', noteTrendPanUp);
          host.style.cursor = 'grabbing'; // 切换抓取手势
          e.preventDefault();
      }
      // 如果是完整视图，则执行框选放大逻辑
      else {
          noteTrendBrushCancel();
          const shade = document.createElement('div');
          shade.className = 'note-trend-brush';
          shade.style.cssText = `position:absolute;left:0;width:0;top:${(padT / H) * 100}%;height:${(innerH / H) * 100}%;background:rgba(108,99,255,0.2);pointer-events:none;border-radius:4px;z-index:2`;
          host.appendChild(shade);

          _noteTrendBrush = {
              clientX0: e.clientX,
              i0: clientToAbsIdx(e.clientX, e.clientY),
              toAbsIdx: clientToAbsIdx,
              host,
              n,
              shadeEl: shade
          };
          document.addEventListener('mousemove', noteTrendBrushMove);
          document.addEventListener('mouseup', noteTrendBrushUp);
          e.preventDefault();
      }
  });

  host.addEventListener('wheel', (e) => {
    if (n < 2) return;
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const anchorIdx = startIdx + frac * (endIdx - startIdx);
    const curLen = endIdx - startIdx + 1;
    const zoomOut = e.deltaY > 0;
    let newLen = zoomOut ? Math.ceil(curLen * 1.12) : Math.max(2, Math.floor(curLen / 1.12));
    newLen = Math.max(2, Math.min(n, newLen));
    if (newLen >= n) {
      resetNoteTrendZoom();
      renderNoteTrendChart(d);
      return;
    }
    let ns = Math.round(anchorIdx - frac * (newLen - 1));
    ns = Math.max(0, Math.min(ns, n - newLen));
    const ne = ns + newLen - 1;
    _noteTrendWindow = { startIdx: ns, endIdx: ne };
    renderNoteTrendChart(d);
  }, { passive: false });

  host.addEventListener('dblclick', (e) => {
    e.preventDefault();
    noteTrendInteractionClear();
    resetNoteTrendZoom();
    renderNoteTrendChart(d);
  });

        // 增加移动端触摸滑动支持
  host.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1 && _noteTrendWindow) {
          _noteTrendCursorHost = host;
          _noteTrendPan = { lastX: e.touches[0].clientX };
          // 阻止默认滚动，以便在图表上平移
          if (e.cancelable) e.preventDefault();
      }
  }, { passive: false });

  host.addEventListener('touchmove', (e) => {
      if (_noteTrendPan && e.touches.length === 1) {
          const fakeEvent = { clientX: e.touches[0].clientX };
          noteTrendPanMove(fakeEvent);
          if (e.cancelable) e.preventDefault();
      }
  }, { passive: false });

  host.addEventListener('touchend', () => {
      noteTrendPanUp();
  });

  // 在初始化渲染时，如果已放大，设置手势为 grab
  if (_noteTrendWindow) {
      host.style.cursor = 'grab';
  }
}
function renderCategoryPie(d) {
  const wrap = document.getElementById('categoryPieChart');
  const leg = document.getElementById('categoryPieLegend');
  if (!wrap || !leg) return;
  const order = ['学习', '工作', '生活', '会议', '其他'];
  const colors = { 学习: '#3b82f6', 工作: '#ef4444', 生活: '#10b981', 会议: '#f59e0b', 其他: '#94a3b8' };
  const map = {};
  (d.categoryPie || []).forEach(row => { map[row.category] = row.count; });
  const data = order.map(name => ({ name, count: map[name] || 0 }));
  const total = data.reduce((s, x) => s + x.count, 0);
  if (total === 0) {
    wrap.innerHTML = '<div class="chart-empty">暂无分类数据</div>';
    leg.innerHTML = '';
    return;
  }
  const cx = 100, cy = 100, r = 78;
  let a0 = -Math.PI / 2;
  const paths = [];
  data.forEach((slice) => {
    if (slice.count <= 0) return;
    const frac = slice.count / total;
    const a1 = a0 + frac * 2 * Math.PI;
    const x1 = cx + r * Math.cos(a0), y1 = cy + r * Math.sin(a0);
    const x2 = cx + r * Math.cos(a1), y2 = cy + r * Math.sin(a1);
    const large = frac > 0.5 ? 1 : 0;
    paths.push(`<path d="M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z" fill="${colors[slice.name]}"><title>${escapeText(slice.name)}: ${slice.count} (${(frac * 100).toFixed(1)}%)</title></path>`);
    a0 = a1;
  });
  wrap.innerHTML = `<svg width="220" height="220" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="分类占比饼图">${paths.join('')}</svg>`;
  leg.innerHTML = data.map((slice) => {
    const pct = total ? ((slice.count / total) * 100).toFixed(1) : '0';
    return `<span><span class="pie-dot" style="background:${colors[slice.name]}"></span>${escapeText(slice.name)} ${slice.count}（${pct}%）</span>`;
  }).join('');
}

// ===== 数据统计 =====
async function loadNoteStats() {
  const res = await apiGet('/admin/notes-stats');
  if (res?.code === 200) {
    const d = res.data;
    _noteStatsCache = d;
    noteTrendInteractionClear();
    resetNoteTrendZoom();
    document.getElementById('statTotal').textContent = d.total;
    document.getElementById('statTodayNotes').textContent = d.todayNewNotes ?? 0;
    document.getElementById('statWeekNewNotes').textContent = d.weekNewNotes ?? 0;
    document.getElementById('statMonthNewNotes').textContent = d.monthNewNotes ?? 0;
    document.getElementById('statDeletedNotes').textContent = d.deletedNotesTotal ?? 0;
    const activeUsers = d.byUser.filter(u => u.note_count > 0);
    document.getElementById('statByUserCount').textContent = activeUsers.length;
    document.getElementById('statTotalUsers').textContent = d.totalUsers ?? 0;
    document.getElementById('statTodayNewUsers').textContent = d.todayNewUsers ?? 0;
    document.getElementById('statChurnedUsers').textContent = d.churnedUsers ?? 0;
    document.getElementById('statWeekActiveUsers').textContent = d.weekActiveUsers ?? 0;
    document.getElementById('statMonthActiveUsers').textContent = d.monthActiveUsers ?? 0;
    document.getElementById('statCategories').textContent = d.byCategory.length;

    document.getElementById('noteRankBody').innerHTML = d.byUser.slice(0, 10).map(u =>
      `<tr><td>${escapeText(u.username)}</td><td>${escapeText(u.nickname || '-')}</td><td><span class="badge badge-primary">${u.note_count}</span></td></tr>`
    ).join('') || '<tr><td colspan="3" style="text-align:center;color:var(--text-muted)">暂无数据</td></tr>';

    const total = d.total || 1;
    document.getElementById('categoryBody').innerHTML = d.byCategory.map(c =>
      `<tr><td>${escapeText(c.category)}</td><td>${c.count}</td><td><div class="stat-bar" style="height:8px;width:120px"><div class="stat-bar-seg" style="width:${c.count/total*100}%;background:#6C63FF"></div></div></td></tr>`
    ).join('') || '<tr><td colspan="3" style="text-align:center;color:var(--text-muted)">暂无数据</td></tr>';

    renderNoteTrendChart(d);
    renderCategoryPie(d);
  }
}

// ===== 模板管理 =====
async function loadTemplates() {
  const res = await apiGet('/admin/templates');
  if (res?.code === 200) {
    document.getElementById('templatesBody').innerHTML = res.data.map(t => `<tr>
      <td>${escapeText(t.name)}</td><td>${escapeText(t.category)}</td><td>${t.usage_count}</td>
      <td><span class="badge badge-${t.status==='active'?'success':'danger'}">${t.status==='active'?'启用':'停用'}</span></td>
      <td>${fmtDate(t.created_at)}</td>
      <td>
        <button class="btn btn-sm btn-secondary" data-action="toggleTemplate" data-id="${t.id}" data-active="${t.status==="active"?1:0}">${t.status==='active'?'停用':'启用'}</button>
        <button class="btn btn-sm btn-danger" data-action="deleteTemplate" data-id="${t.id}">删除</button>
      </td></tr>`).join('');
  }
}
async function createTemplate(e) {
  e.preventDefault();
  await apiPost('/admin/templates', { name: document.getElementById('tplName').value, category: document.getElementById('tplCategory').value || '通用', content: document.getElementById('tplContent').value });
  toast('创建成功'); closeModal('templateModal'); loadTemplates(); return false;
}
async function toggleTemplate(id, status) { await apiPut(`/admin/templates/${id}`, { status: status==='active'?'disabled':'active' }); toast('更新成功'); loadTemplates(); }
async function deleteTemplate(id) { if(confirm('确认删除？')){ await apiDelete(`/admin/templates/${id}`); toast('删除成功'); loadTemplates();}}

// ===== 系统设置 =====
async function loadSettings() {
  const res = await apiGet('/admin/settings');
  if (res.code !== 200) return toast('读取配置失败','error');
  for (const kind of ['ai','voice']) {
    const item = res.data[kind];
    el(kind).checked = item.enabled;
    el(kind+'Status').textContent = `${item.available?'可用':'不可用'} · 密钥${item.configured?'已配置':'未配置'} · 每日 ${item.day} / 每月 ${item.month}`;
  }
  const usage = await apiGet('/admin/usage');
  el('usage').textContent = usage.data?.map(row =>
    `${row.day} ${row.kind} ${row.status} · ${row.requests} 次 · 用量 ${row.units}`).join('\n') || '暂无用量';
}
async function saveSettings() {
  const res = await apiPut('/admin/settings',{ai:el('ai').checked,voice:el('voice').checked});
  if (res.code === 200) { toast('设置已保存'); loadSettings(); }
  else toast('保存失败','error');
}

// ===== 初始化 =====
(async function init() {
  setAdminTheme(localStorage.getItem(ADMIN_THEME_KEY) || 'light');
  if (await ensureLogin()) {
    loadStats(); loadUsers(); loadTags(); loadNoteStats(); loadTemplates(); loadSettings();
  }
})();
