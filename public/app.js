'use strict';
const $app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = n => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
let token = localStorage.getItem('token') || '';
let adminToken = sessionStorage.getItem('adminToken') || '';
let state = null, config = null, tab = 'mine', joined = new Set(), timer = null;
const urlRef = new URLSearchParams(location.search).get('ref') || '';

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3200);
}
async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(opts.auth ? { Authorization: 'Bearer ' + opts.auth } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || 'Something went wrong');
  return data;
}
const userApi = (path, body) => api(path, { method: body ? 'POST' : 'GET', body, auth: token });

async function boot() {
  config = await api('/api/config');
  document.title = config.appTitle;
  const tg = window.Telegram && window.Telegram.WebApp;
  if (tg) { tg.ready(); tg.expand(); }
  if (!config.demoMode && tg && tg.initData) {
    try {
      const out = await api('/api/auth/telegram', { method: 'POST', body: { initData: tg.initData, refCode: urlRef } });
      token = out.token; localStorage.setItem('token', token); state = out.state;
      return render();
    } catch (e) { /* fall through */ }
  }
  if (token) {
    try { state = (await userApi('/api/state')).state; return render(); }
    catch { token = ''; localStorage.removeItem('token'); }
  }
  if (config.demoMode) {
    const out = await api('/api/auth/demo', { method: 'POST', body: { name: 'Miner', refCode: urlRef } });
    token = out.token; localStorage.setItem('token', token); state = out.state;
    return render();
  }
  $app.innerHTML = `<div class="card center" style="margin-top:60px"><div class="big">⛏️</div>
    <p style="margin-top:10px">Please open this app from the Telegram bot.</p></div>`;
}

function render() {
  clearInterval(timer);
  if (!state) return;
  if (state.settings.maintenance) {
    $app.innerHTML = `<div class="card center" style="margin-top:60px"><div class="big">🛠️</div>
      <p style="margin-top:10px">Maintenance in progress. Please come back later.</p></div>`;
    return;
  }
  if (state.settings.verify.enabled && !state.me.verified) return renderVerify();
  renderMain();
}

/* ---------- verify gate ---------- */
function renderVerify() {
  const v = state.settings.verify;
  const cards = v.cards.filter(c => c.visible);
  $app.innerHTML = `
    <img class="verify-logo" src="/img/logo.jpg" alt="logo">
    <h1 class="center grad-title">${esc(state.settings.appTitle)}</h1>
    <p class="center muted" style="letter-spacing:2px;margin-top:4px">${esc(state.settings.tagline)}</p>
    <p class="center" style="margin:22px 6px 4px;font-size:17px;line-height:1.5">
      <b>${esc(v.welcomeTitle)}</b><br>${esc(v.welcomeText)}</p>
    <div class="hero-banner"><img src="/img/hero.jpg" alt="banner"></div>
    <div class="steps"><span class="step s1"><b>1</b> Join</span><span class="step s2"><b>2</b> Verify</span><span class="step s3"><b>3</b> Earn</span></div>
    ${cards.map((c, i) => `
      <a class="join-card tier${i % 4} ${joined.has(c.id) ? 'joined' : ''}" href="${esc(c.link || '#')}" target="_blank" data-join="${c.id}">
        <span class="ic">${joined.has(c.id) ? '✓' : '✈️'}</span>
        <span class="grow"><b>${esc(c.title)}</b><br>
        <span class="muted">${esc(c.handle || '')}${c.handle ? ' — ' : ''}Join is mandatory</span></span>
        <span>${joined.has(c.id) ? '<span class="badge green">Joined</span>' : '›'}</span>
      </a>`).join('')}
    <input id="refCode" placeholder="Referral code (optional)" value="${esc(urlRef)}">
    <button class="btn verify-btn" id="verifyBtn" style="margin-top:10px">${esc(v.buttonText)}</button>
    <p class="center muted" style="margin-top:16px">🛡️ ${esc(v.footerText)}</p>
    ${(state.me.isAdmin || !state.settings.ownerSet) ? '<p class="center" style="margin-top:18px"><button class="iconbtn" id="adminBtn" title="Admin">🛡️</button></p>' : ''}`;
  document.querySelectorAll('[data-join]').forEach(el =>
    el.addEventListener('click', () => { joined.add(el.dataset.join); setTimeout(renderVerify, 300); }));
  document.getElementById('verifyBtn').onclick = async () => {
    try {
      const out = await userApi('/api/verify', {
        joined: [...joined],
        refCode: document.getElementById('refCode').value.trim(),
      });
      state = out.state; toast('Verified! Welcome 🎉'); render();
    } catch (e) { toast(e.message); }
  };
  const ab=document.getElementById('adminBtn'); if(ab) ab.onclick = renderAdminLogin;
}

/* ---------- main app ---------- */
function renderMain() {
  const s = state.settings, me = state.me;
  const tabs = [['mine','⛏️','Mine'],['tasks','📋','Tasks'],
                ['friends','👥','Friends'],['rank','🏆','Rank'],['profile','👤','Profile']];
  let body = '';
  if (tab === 'mine') body = viewMine();
  else if (tab === 'tasks') body = viewTasks();
  else if (tab === 'miners') body = viewMiners();
  else if (tab === 'friends') body = viewFriends();
  else if (tab === 'rank') body = viewRank();
  else body = viewProfile();
  $app.innerHTML = `
    <div class="topbar">
      <div class="row brand"><img class="brand-logo" src="/img/logo.jpg" alt="logo"><div><b class="brand-title">${esc(s.appTitle)}</b><div class="muted">${esc(me.name)}</div></div></div>
      <div class="row"><span class="badge gold-pill">🪙 ${fmt(me.balance)} ${esc(s.coinName)}</span>
      ${(me.isAdmin || !s.ownerSet) ? '<button class="iconbtn" id="adminBtn" title="Admin">🛡️</button>' : ''}</div>
    </div>
    ${s.announcement ? `<div class="card announce">📣 ${esc(s.announcement)}</div>` : ''}
    ${body}
    <nav class="tabbar">${tabs.map(([id, e, label]) =>
      `<button data-tab="${id}" class="${tab === id ? 'on' : ''}"><span class="e">${e}</span>${label}</button>`).join('')}
    </nav>`;
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; renderMain(); });
  const ab=document.getElementById('adminBtn'); if(ab) ab.onclick = renderAdminLogin;
  bindView();
  if (tab === 'mine') startMineTicker();
}

function tasksGateNote() {
  const p = state.tasksProgress;
  if (p.allDone) return '';
  return `<div class="card" style="border-color:#713f12">⚠️ Complete all tasks first (${p.done}/${p.total} done) to unlock mining and withdraw.
    <button class="btn small gold" style="margin-top:10px" onclick="goTasks()">Go to Tasks</button></div>`;
}
window.goTasks = () => { tab = 'tasks'; renderMain(); };

function viewMine() {
  const m = state.mining, s = state.settings;
  return `${tasksGateNote()}
  <div class="hero-banner"><img src="/img/hero.jpg" alt="banner"></div>
  <div class="card center mining-card">
    <div class="coin-anim">🪙</div>
    <div class="muted">Mining balance</div>
    <div class="big" id="accrued">🪙 ${fmt(m.accrued)}</div>
    <div class="muted">${esc(s.coinName)} • ${fmt(m.rate)}/hour • ${m.cycleHours}h cycle</div>
    <div class="progress"><div id="mineBar" style="width:${m.started ? Math.min(100, (1 - (m.endsAt - Date.now()) / (m.cycleHours * 3600000)) * 100) : 0}%"></div></div>
    <div class="muted" id="countdown">${m.started ? '' : 'Mining not started'}</div>
    ${m.started
      ? `<button class="btn gold" id="claimBtn" style="margin-top:12px">Claim</button>`
      : `<button class="btn" id="startBtn" style="margin-top:12px">Start Mining</button>`}
  </div>
  <div class="card row stat-row"><span class="chip chip-purple">💰</span><span class="grow">Total balance</span><b class="gold-text">${fmt(state.me.balance)} ${esc(s.coinName)}</b></div>
  <div class="card row stat-row"><span class="chip chip-green">📈</span><span class="grow">Total earned</span><b class="gold-text">${fmt(state.me.totalEarned)} ${esc(s.coinName)}</b></div>
  ${minersShopHtml()}`;
}
function startMineTicker() {
  const m = state.mining;
  if (!m.started) return;
  const startedAt = m.endsAt - m.cycleHours * 3600000;
  timer = setInterval(() => {
    const el = document.getElementById('accrued');
    if (!el) return clearInterval(timer);
    const elapsed = Math.min(Date.now() - startedAt, m.cycleHours * 3600000);
    el.textContent = '🪙 ' + fmt(m.rate * elapsed / 3600000);
    const left = Math.max(0, m.endsAt - Date.now());
    const h = Math.floor(left / 3600000), mi = Math.floor(left % 3600000 / 60000), sec = Math.floor(left % 60000 / 1000);
    document.getElementById('countdown').textContent =
      left > 0 ? `Cycle ends in ${h}h ${mi}m ${sec}s` : 'Cycle complete — claim your coins!';
    document.getElementById('mineBar').style.width = (elapsed / (m.cycleHours * 3600000) * 100) + '%';
  }, 1000);
}

function viewTasks() {
  const s = state.settings, p = state.tasksProgress;
  const pct = p.total ? Math.round(p.done / p.total * 100) : 100;
  return `<div class="page-banner"><img src="/img/banner-tasks.jpg" alt="Tasks"></div>
  <h2 class="sec-title" style="margin-bottom:6px">📋 Tasks</h2>
  <div class="card progress-card">
    <div class="row"><span class="chip chip-pink">🎯</span><span class="grow"><b>${p.done}/${p.total} completed</b>
      <br><span class="muted">Complete all tasks to unlock mining, withdraw and referral counting.</span></span>
      <b class="pct-badge">${pct}%</b></div>
    <div class="progress"><div style="width:${pct}%"></div></div>
  </div>
  ${state.tasks.filter(t => !t.done).map(t => `
    <div class="card row task-card task-${t.kind === 'join' ? 'join' : t.kind === 'ad' ? 'ad' : 'web'}">
      <span class="chip ${t.kind === 'join' ? 'chip-blue' : t.kind === 'ad' ? 'chip-pink' : 'chip-green'}">${t.kind === 'join' ? '✈️' : t.kind === 'ad' ? '📺' : '🌐'}</span>
      <span class="grow"><b>${esc(t.title)}</b> ${t.daily ? '<span class="badge">Daily</span>' : ''}
        <br><span class="muted">${esc(t.description || '')}</span>
        <br><span class="reward-pill">🪙 +${fmt(t.reward)} ${esc(s.coinName)}</span></span>
      <span style="display:flex;flex-direction:column;gap:6px;flex:none">
        ${t.url ? `<button class="btn small ghost" data-joinlink="${esc(t.url)}">Join</button>` : ''}
        <button class="btn small" data-task="${t.id}" data-url="${esc(t.url || '')}">Check ✓</button>
      </span>
    </div>`).join('') || '<div class="card center">🎉 All tasks completed!</div>'}`;
}

function minersShopHtml() {
  const s = state.settings;
  return `<div class="shop-band"><h2 class="sec-title">⛏️ Miners Shop</h2>
  <p class="muted">Buy miners to increase your mining speed. Current speed: <b class="gold-text">${fmt(state.mining.rate)}/hour</b></p></div>
  ${state.miners.map((m, i) => `
    <div class="card row miner-card tier${i % 4}"><span class="chip gear">⚙️</span>
      <span class="grow"><b>${esc(m.name)}</b> ${m.owned ? `<span class="badge green">Owned ×${m.owned}</span>` : ''}
      <br><span class="muted">+${fmt(m.rate)}/hour</span></span>
      <button class="btn small gold" data-miner="${m.id}">${fmt(m.price)} ${esc(s.coinName)}</button>
    </div>`).join('')}`;
}

function viewMiners() { return minersShopHtml(); }

function inviteLink() {
  const s = state.settings;
  if (s.botLink) return s.botLink.replace(/\/$/, '') + '?start=ref_' + state.me.referralCode;
  return location.origin + '/?ref=' + state.me.referralCode;
}
function viewFriends() {
  const s = state.settings;
  const counted = state.friends.filter(f => f.counted).length;
  return `<div class="page-banner"><img src="/img/banner-friends.jpg" alt="Friends"></div>
  <h2 class="sec-title" style="margin-bottom:12px">👥 Friends</h2>
  <div class="stat-grid">
    <div class="stat-card sc-purple"><span class="sc-ic">🎁</span><div class="sc-v">${fmt(s.referralBonus)} ${esc(s.coinName)}</div><div class="sc-l">Referral bonus</div></div>
    <div class="stat-card sc-pink"><span class="sc-ic">💸</span><div class="sc-v">${s.commissionPercent}%</div><div class="sc-l">Commission</div></div>
  </div>
  <div class="card invite-card">
    <p>Invite friends and earn <b class="gold-text">${fmt(s.referralBonus)} ${esc(s.coinName)}</b> + <b class="gold-text">${s.commissionPercent}% commission</b> from their earnings.</p>
    <p class="muted" style="margin-top:6px">A referral counts only after your friend completes ALL tasks. Your friend gets ${fmt(s.joinBonus)} ${esc(s.coinName)} join bonus instantly.</p>
    <label>Your referral code</label>
    <div class="row"><input id="refCodeBox" readonly value="${esc(state.me.referralCode)}">
      <button class="btn small" id="copyCode">Copy</button></div>
    <label>Invite link</label>
    <div class="row"><input id="inviteBox" readonly value="${esc(inviteLink())}">
      <button class="btn small" id="copyLink">Copy</button></div>
    <button class="btn" id="shareBtn" style="margin-top:10px">Send Invite</button>
  </div>
  <div class="card row stat-row"><span class="chip chip-blue">👥</span><span class="grow">Friends invited</span><b>${state.friends.length}</b></div>
  <div class="card row stat-row"><span class="chip chip-purple">🎯</span><span class="grow">Counted / Pending</span><b>${counted} / ${state.friends.length - counted}</b></div>
  <div class="card row stat-row"><span class="chip chip-gold">🪙</span><span class="grow">Referral earnings</span><b>${fmt(state.me.referralEarnings)} ${esc(s.coinName)}</b></div>
  ${state.friends.map((f, i) => `
    <div class="card row friend-row"><span class="avatar av${i % 4}">${esc((f.name || '?').trim().charAt(0).toUpperCase() || '?')}</span><span class="grow"><b>${esc(f.name)}</b>
      <br><span class="muted">Tasks ${f.tasks.done}/${f.tasks.total} • Earned for you: ${fmt(f.earnedFromThem)} ${esc(s.coinName)}</span></span>
      ${f.counted ? '<span class="badge green">Counted ✓</span>' : '<span class="badge yellow">Pending</span>'}
    </div>`).join('')}`;
}

function viewRank() {
  const s = state.settings;
  return `<div class="page-banner"><img src="/img/banner-rank.jpg" alt="Leaderboard"></div>
  <h2 class="sec-title" style="margin-bottom:12px">🏆 Leaderboard</h2>
  ${state.leaderboard.map((u, i) => `
    <div class="card row rank-card ${i < 3 ? 'rank-top rank' + (i + 1) : ''} ${u.isMe ? 'rank-me' : ''}">
      <span class="rank-num ${i >= 3 ? 'rank-chip' : ''}">${['🥇','🥈','🥉'][i] || (i + 1)}</span>
      <span class="avatar av${i % 4}">${esc((u.name || '?').trim().charAt(0).toUpperCase() || '?')}</span>
      <span class="grow"><b>${esc(u.name)}</b>${u.isMe ? ' (You)' : ''}</span>
      <b class="gold-text">${fmt(u.totalEarned)} ${esc(s.coinName)}</b>
    </div>`).join('')}`;
}

function viewProfile() {
  const s = state.settings, me = state.me;
  return `<div class="page-banner"><img src="/img/banner-profile.jpg" alt="Profile"></div>
  <h2 class="sec-title" style="margin-bottom:12px">👤 Profile</h2>
  ${tasksGateNote()}
  <div class="card profile-head">
    <img class="profile-avatar" src="/img/logo.jpg" alt="logo">
    <div class="grow"><div class="muted">Name</div><b class="profile-name">${esc(me.name)}</b></div>
  </div>
  <div class="stat-grid">
    <div class="stat-card sc-gold"><span class="sc-ic">💰</span><div class="sc-v">${fmt(me.balance)} ${esc(s.coinName)}</div><div class="sc-l">Balance</div></div>
    <div class="stat-card sc-green"><span class="sc-ic">📈</span><div class="sc-v">${fmt(me.totalEarned)} ${esc(s.coinName)}</div><div class="sc-l">Total earned</div></div>
  </div>
  <div class="card withdraw-card">
    <label>Wallet address (for withdraw)</label>
    <input id="wallet" placeholder="Your wallet address" value="${esc(me.wallet || '')}">
    <button class="btn ghost" id="saveWallet">Save Wallet</button>
    <label>Withdraw amount (min ${fmt(s.withdrawMin)} ${esc(s.coinName)})</label>
    <input id="wdAmount" type="number" placeholder="Amount">
    <button class="btn gold" id="withdrawBtn" style="margin-top:8px">Request Withdraw</button>
    <p class="muted" style="margin-top:8px">Withdraws are reviewed and paid manually by the admin.</p>
  </div>
  <div class="card support-card">
    <h3 style="margin-bottom:6px">🆘 Support</h3>
    <p style="margin-bottom:12px;opacity:.92">Facing any problem? Message our support team and we will help you.</p>
    <a class="btn support-btn" style="display:block;text-align:center;text-decoration:none" target="_blank" href="${esc(s.supportLink || s.botLink || '#')}">💬 Contact Support</a>
  </div>
  ${state.withdraws.length ? `<h3 style="margin:14px 0 10px">Withdraw history</h3>` +
    state.withdraws.map(w => `<div class="card row wd-row"><span class="chip chip-gold">💸</span><span class="grow">${fmt(w.amount)} ${esc(s.coinName)}
      <br><span class="muted">${new Date(w.createdAt).toLocaleString()}</span></span>
      <span class="badge ${w.status === 'approved' ? 'green' : w.status === 'rejected' ? '' : 'yellow'}">${esc(w.status)}</span></div>`).join('') : ''}`;
}

function bindView() {
  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  on('startBtn', async () => {
    try { state = (await userApi('/api/mining/start', {})).state; renderMain(); }
    catch (e) { toast(e.message); }
  });
  on('claimBtn', async () => {
    try {
      const out = await userApi('/api/mining/claim', {});
      state = out.state; toast(`Claimed ${fmt(out.claimed)} ${state.settings.coinName} 🎉`); renderMain();
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll('[data-joinlink]').forEach(b => b.onclick = () => window.open(b.dataset.joinlink, '_blank'));
  document.querySelectorAll('[data-task]').forEach(b => b.onclick = async () => {
    try {
      const out = await userApi(`/api/tasks/${b.dataset.task}/complete`, {});
      state = out.state; toast(`+${fmt(out.reward)} ${state.settings.coinName} 🎉`); renderMain();
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll('[data-miner]').forEach(b => b.onclick = async () => {
    try { state = (await userApi(`/api/miners/${b.dataset.miner}/buy`, {})).state; toast('Miner purchased ⚙️'); renderMain(); }
    catch (e) { toast(e.message); }
  });
  const copy = (id) => async () => {
    const v = document.getElementById(id).value;
    try { await navigator.clipboard.writeText(v); toast('Copied!'); } catch { toast(v); }
  };
  on('copyCode', copy('refCodeBox'));
  on('copyLink', copy('inviteBox'));
  on('shareBtn', () => {
    const text = `Join me and earn ${state.settings.coinName}! Use my invite link:`;
    const url = inviteLink();
    if (navigator.share) navigator.share({ text, url }).catch(() => {});
    else window.open(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`, '_blank');
  });
  on('saveWallet', async () => {
    try {
      state = (await userApi('/api/profile/wallet', { wallet: document.getElementById('wallet').value })).state;
      toast('Wallet saved ✓');
    } catch (e) { toast(e.message); }
  });
  on('withdrawBtn', async () => {
    try {
      state = (await userApi('/api/withdraw', { amount: Number(document.getElementById('wdAmount').value) })).state;
      toast('Withdraw requested ✓'); renderMain();
    } catch (e) { toast(e.message); }
  });
}

/* ---------- admin panel (Bangla) ---------- */
let adminData = null;
const adminApi = (path, body) => api(path, { method: body ? 'POST' : 'GET', body, auth: adminToken });
async function adminAction(body) {
  const out = await adminApi('/api/admin/action', body);
  adminData = out.data; renderAdmin();
  toast('সেভ হয়েছে ✓');
}

async function renderAdminLogin() {
  clearInterval(timer);
  if (adminToken) {
    try { adminData = (await adminApi('/api/admin/data')).data; return renderAdmin(); }
    catch { adminToken = ''; sessionStorage.removeItem('adminToken'); }
  }
  const status = await api('/api/admin/status');
  $app.innerHTML = `<div class="card" style="margin-top:50px">
    <h2 class="center">🛡️ অ্যাডমিন প্যানেল</h2>
    ${status.pinSet
      ? `<label>PIN দিন</label><input id="pin" type="password" inputmode="numeric">
         <button class="btn" id="loginBtn">লগইন</button>`
      : `<p class="muted" style="margin:10px 0">প্রথমবার — নিজের অ্যাডমিন PIN সেট করুন (কমপক্ষে ৪ অক্ষর)। মনে রাখবেন!</p>
         <label>নতুন PIN</label><input id="pin" type="password" inputmode="numeric">
         <button class="btn" id="setupBtn">PIN সেট করুন</button>`}
    <button class="btn ghost" id="backBtn" style="margin-top:10px">← অ্যাপে ফিরুন</button></div>`;
  document.getElementById('backBtn').onclick = render;
  const login = async () => {
    try {
      const out = await api('/api/admin/login', { method: 'POST', auth: token, body: { pin: document.getElementById('pin').value } });
      adminToken = out.token; sessionStorage.setItem('adminToken', adminToken);
      adminData = (await adminApi('/api/admin/data')).data; renderAdmin();
    } catch (e) { toast(e.message); }
  };
  const lb = document.getElementById('loginBtn'); if (lb) lb.onclick = login;
  const sb = document.getElementById('setupBtn');
  if (sb) sb.onclick = async () => {
    try {
      await api('/api/admin/setup', { method: 'POST', auth: token, body: { pin: document.getElementById('pin').value } });
      await login();
    } catch (e) { toast(e.message); }
  };
}

/* ---------- professional admin dashboard ---------- */
let adminSection = 'dashboard';
let wdFilter = 'pending', wdSearch = '';
let userSearch = '', userFilter = 'all', expandedUser = null;
const ADMIN_MENU = [
  ['dashboard', '📊', 'Dashboard'], ['withdraw', '💸', 'Withdraw'],
  ['users', '👥', 'Users'], ['tasks', '📋', 'Tasks'],
  ['channels', '📣', 'Channels'], ['miners', '⛏️', 'Miners'],
  ['refer', '🎯', 'Refer & Bonus'], ['staff', '🛡️', 'Staff & Admin'],
  ['settings', '⚙️', 'Settings'],
];
const dayKey = ts => { const d = new Date(ts); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); };

function adminStats(d) {
  const today = dayKey(Date.now());
  const pending = d.withdrawRequests.filter(w => w.status === 'pending');
  return {
    newToday: d.users.filter(u => dayKey(u.createdAt) === today).length,
    pendingCount: pending.length,
    pendingAmount: pending.reduce((s, w) => s + w.amount, 0),
    totalPaid: d.withdrawRequests.filter(w => w.status === 'approved').reduce((s, w) => s + w.amount, 0),
    tasksDone: d.stats.tasksDoneTotal ?? d.users.reduce((s, u) => s + u.tasks.done, 0),
  };
}

function wdRow(w, s) {
  return `<div class="acard">
    <div class="row"><b class="grow">${esc(w.userName)}</b>
      <b style="color:#7c3aed;white-space:nowrap">${fmt(w.amount)} ${esc(s.coinName)}</b></div>
    <div class="row" style="margin-top:4px;align-items:flex-start"><span class="amuted grow" style="word-break:break-all">${esc(w.wallet)}</span>
      <button class="abtn" style="flex:none;padding:6px 12px" data-copy-wallet="${esc(w.wallet)}">📋 কপি</button></div>
    <div class="amuted" style="margin-top:2px">${new Date(w.createdAt).toLocaleString()}</div>
    ${w.status === 'pending'
      ? `<div class="row" style="margin-top:10px">
           <button class="abtn green grow" data-wd-approve="${w.id}">✅ অনুমোদন</button>
           <button class="abtn red grow" data-wd-reject="${w.id}">❌ বাতিল</button></div>`
      : `<span class="apill ${w.status === 'approved' ? 'green' : 'red'}">${w.status === 'approved' ? '✅ Paid' : '❌ Rejected'}</span>`}
  </div>`;
}

function adminDashboard(d) {
  const s = d.settings, st = d.stats, x = adminStats(d);
  const cards = [
    ['linear-gradient(135deg,#7c3aed,#5b21b6)', '👥 Total Users', st.totalUsers],
    ['linear-gradient(135deg,#22c55e,#15803d)', '✅ Verified', st.verifiedUsers],
    ['linear-gradient(135deg,#3b82f6,#1d4ed8)', '🆕 আজ নতুন', x.newToday],
    ['linear-gradient(135deg,#f97316,#c2410c)', '⏳ Pending Withdraw', `${x.pendingCount} (${fmt(x.pendingAmount)})`],
    ['linear-gradient(135deg,#ec4899,#be185d)', '💰 User Balance', fmt(st.totalBalances)],
    ['linear-gradient(135deg,#14b8a6,#0f766e)', '💸 Total Paid', fmt(x.totalPaid)],
    ['linear-gradient(135deg,#6366f1,#4338ca)', '🎯 Referral Counted', st.referralsCounted],
    ['linear-gradient(135deg,#64748b,#334155)', '📋 Tasks Done', x.tasksDone],
  ];
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const dt = new Date(Date.now() - i * 86400000);
    days.push({ label: String(dt.getDate()).padStart(2, '0') + '/' + String(dt.getMonth() + 1).padStart(2, '0'),
      n: d.users.filter(u => dayKey(u.createdAt) === dayKey(dt.getTime())).length });
  }
  const max = Math.max(1, ...days.map(v => v.n));
  const pending = d.withdrawRequests.filter(w => w.status === 'pending');
  const channelsSet = s.verify.cards.some(c => c.visible && (c.link || c.handle));
  const checklist = [
    [!d.demoMode, 'Bot কানেক্টেড (Telegram মোড)'],
    [!!s.ownerTelegramId, 'Owner সেট আছে'],
    [channelsSet, 'Required Channel সেট আছে'],
    [d.tasks.some(t => t.active), 'Active Task আছে'],
    [true, 'অ্যাপ লাইভ আছে'],
  ];
  return `
  <div class="astatgrid">${cards.map(c => `
    <div class="astat" style="background:${c[0]}"><div class="alabel">${c[1]}</div>
    <div class="avalue">${c[2]}</div></div>`).join('')}</div>
  <div class="acard"><h3>নতুন ইউজার (শেষ ৭ দিন)</h3>
    <div class="achart">${days.map(v => `
      <div class="abarwrap"><div class="abarval">${v.n}</div>
      <div class="abar" style="height:${Math.max(4, Math.round(v.n / max * 90))}px"></div>
      <div class="abarlabel">${v.label}</div></div>`).join('')}</div></div>
  <div class="acard"><h3>⏳ Pending Withdraw</h3>
    ${pending.length ? pending.map(w => wdRow(w, s)).join('')
      : '<p class="amuted">কোনো পেন্ডিং রিকোয়েস্ট নেই 🎉</p>'}</div>
  <div class="acard"><h3>Setup Checklist</h3>
    ${checklist.map(c => `<div class="acheck"><span class="acheckic ${c[0] ? 'ok' : 'warn'}">${c[0] ? '✓' : '!'}</span>${c[1]}</div>`).join('')}
    <p class="amuted" style="margin-top:8px">${d.demoMode ? '⚠️ ডেমো মোড (BOT_TOKEN নেই)' : '✅ Telegram মোড'} • ডাটাবেস: ${d.storeMode === 'postgres' ? 'PostgreSQL' : 'লোকাল ফাইল (ডেমো)'}</p></div>`;
}

function adminWithdraw(d) {
  const s = d.settings;
  const pills = [['pending', '⏳ Pending'], ['approved', '✅ Paid'], ['rejected', '❌ Rejected'], ['all', 'সব']];
  let list = d.withdrawRequests.filter(w => wdFilter === 'all' || w.status === wdFilter);
  if (wdSearch) list = list.filter(w => (w.userName + ' ' + w.wallet + ' ' + w.id).toLowerCase().includes(wdSearch.toLowerCase()));
  return `<div class="apills">${pills.map(p =>
      `<button class="apillbtn ${wdFilter === p[0] ? 'on' : ''}" data-wdfilter="${p[0]}">${p[1]}</button>`).join('')}</div>
    <input class="ainput" id="wdSearch" placeholder="🔍 ID / নাম খুঁজুন" value="${esc(wdSearch)}">
    ${list.length ? list.map(w => wdRow(w, s)).join('') : '<div class="acard amuted">কোনো রিকোয়েস্ট নেই</div>'}
    <p class="amuted">অনুমোদন মানে শুধু রেকর্ড — আসল ক্রিপ্টো আপনাকেই ওয়ালেটে পাঠাতে হবে।</p>`;
}

function userDetails(u, d) {
  const s = d.settings;
  return `<div class="adetails">
    <div class="amuted">
      কোড: <b>${esc(u.referralCode)}</b> • Telegram ID: ${esc(u.telegramId || '—')} • @${esc(u.username || '—')}<br>
      রেফার করেছে: ${esc(u.referredByName || 'কেউ না')} ${u.referredByName ? (u.referralCounted ? '(Count হয়েছে ✓)' : '(পেন্ডিং)') : ''}<br>
      মোট আয়: ${fmt(u.totalEarned)} • রেফারেল আয়: ${fmt(u.referralEarnings)} • ওয়ালেট: ${esc(u.wallet || '—')}<br>
      Verify: ${u.verified ? 'হ্যাঁ ✓' : 'না'} • যোগ দিয়েছে: ${new Date(u.createdAt).toLocaleString()}
    </div>
    ${u.referred.length ? `<div style="margin-top:8px"><b>যাদের রেফার করেছে:</b>
      ${u.referred.map(f => `<div class="amuted">• ${esc(f.name)} — ${f.counted ? 'Count ✓' : 'পেন্ডিং'} • টাস্ক ${f.tasks.done}/${f.tasks.total} • আয় ${fmt(f.earnedFromThem)}</div>`).join('')}</div>` : ''}
    <label class="alabel2">ব্যালেন্স যোগ/কাটা (+/-)</label>
    <div class="row"><input class="ainput grow" id="adj-${u.id}" type="number" placeholder="যেমন 1000 বা -500">
      <button class="abtn" data-adj="${u.id}">প্রয়োগ</button></div>
    <label class="alabel2">রেফারার বদল (কোড দিন, খালি রাখলে সরিয়ে দেবে)</label>
    <div class="row"><input class="ainput grow" id="ref-${u.id}" placeholder="রেফারেল কোড">
      <button class="abtn" data-ref="${u.id}">বদলান</button></div>
    <label class="alabel2">ফ্রি মাইনার দিন</label>
    <div class="row"><select class="ainput grow" id="miner-${u.id}">${d.miners.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select>
      <button class="abtn" data-grant="${u.id}">দিন</button></div>
    <div class="row" style="margin-top:12px;flex-wrap:wrap">
      <button class="abtn ghost" data-ban="${u.id}" data-val="${u.banned ? 0 : 1}">${u.banned ? 'আনব্যান' : 'ব্যান'}</button>
      ${u.isOwner ? '<span class="apill purple">👑 Owner</span>' : `<button class="abtn ghost" data-admin="${u.id}" data-val="${u.isAdmin ? 0 : 1}">${u.isAdmin ? 'অ্যাডমিন সরান' : 'অ্যাডমিন দিন'}</button>`}
      <button class="abtn ghost" data-verify="${u.id}" data-val="${u.verified ? 0 : 1}">${u.verified ? 'Verify রিসেট' : 'Verify করে দিন'}</button>
      <button class="abtn ghost" data-resetmine="${u.id}">মাইনিং রিসেট</button>
      <button class="abtn ghost" data-del="${u.id}" style="color:#dc2626">ইউজার মুছুন</button>
    </div></div>`;
}

function adminUsers(d) {
  const s = d.settings;
  const pills = [['all', 'সব'], ['verified', '✅ Verified'], ['unverified', '⏳ Unverified'], ['banned', '🚫 Banned'], ['top', '🏆 Top Balance']];
  let list = [...d.users];
  if (userFilter === 'verified') list = list.filter(u => u.verified);
  else if (userFilter === 'unverified') list = list.filter(u => !u.verified);
  else if (userFilter === 'banned') list = list.filter(u => u.banned);
  else if (userFilter === 'top') list = list.sort((a, b) => b.balance - a.balance);
  if (userSearch) {
    const q = userSearch.toLowerCase();
    list = list.filter(u => (u.name + ' ' + (u.username || '') + ' ' + (u.telegramId || '') + ' ' + u.referralCode).toLowerCase().includes(q));
  }
  return `<div class="row"><input class="ainput grow" id="userSearch" placeholder="🔍 ID / username / নাম খুঁজুন" value="${esc(userSearch)}">
      <button class="abtn" id="userSearchBtn">Search</button></div>
    <div class="apills">${pills.map(p =>
      `<button class="apillbtn ${userFilter === p[0] ? 'on' : ''}" data-userfilter="${p[0]}">${p[1]}</button>`).join('')}</div>
    <p class="amuted" style="margin-bottom:10px">মোট ${list.length} জন ইউজার</p>
    ${list.length ? list.map(u => `<div class="acard">
      <div class="row"><span class="grow"><b>${esc(u.name)}</b> ${u.banned ? '🚫' : ''} ${u.isOwner ? '👑' : u.isAdmin ? '🛡️' : ''}
        ${u.verified ? '<span class="apill green">Verified</span>' : '<span class="apill orange">Unverified</span>'}<br>
        <span class="amuted">ID: ${esc(u.telegramId || '—')} • @${esc(u.username || '—')} • রেফার ${u.referred.length} জন • টাস্ক ${u.tasks.done}/${u.tasks.total}</span></span>
        <span style="text-align:right"><b style="color:#7c3aed">${fmt(u.balance)}</b><br><span class="amuted">${esc(s.coinName)}</span></span></div>
      <button class="abtn ghost" style="margin-top:10px;width:100%" data-details="${u.id}">${expandedUser === u.id ? '▲ বন্ধ করুন' : '▼ Details'}</button>
      ${expandedUser === u.id ? userDetails(u, d) : ''}
    </div>`).join('') : '<div class="acard amuted">কোনো ইউজার পাওয়া যায়নি</div>'}`;
}

function adminTasks(d) {
  return `${d.tasks.map(t => `
    <details class="acard"><summary>${esc(t.title)} — +${fmt(t.reward)} ${t.active ? '' : '(বন্ধ)'} ${t.daily ? '(Daily)' : ''}</summary>
      <label class="alabel2">নাম</label><input class="ainput" id="tt-${t.id}" value="${esc(t.title)}">
      <label class="alabel2">বিবরণ</label><input class="ainput" id="td-${t.id}" value="${esc(t.description || '')}">
      <label class="alabel2">রিওয়ার্ড</label><input class="ainput" id="tr-${t.id}" type="number" value="${t.reward}">
      <label class="alabel2">লিংক (URL)</label><input class="ainput" id="tu-${t.id}" value="${esc(t.url || '')}">
      <label class="alabel2">Join Verify চ্যানেল (@username বা -100 ID, খালি রাখলে লিংক থেকে নেবে)</label><input class="ainput" id="tc-${t.id}" value="${esc(t.chatId || '')}">
      <label class="achecklbl"><input type="checkbox" id="tdaily-${t.id}" ${t.daily ? 'checked' : ''}> Daily টাস্ক</label>
      <label class="achecklbl"><input type="checkbox" id="tactive-${t.id}" ${t.active ? 'checked' : ''}> চালু আছে</label>
      <div class="row" style="margin-top:10px">
        <button class="abtn" data-savetask="${t.id}">সেভ</button>
        <button class="abtn ghost" data-deltask="${t.id}" style="color:#dc2626">মুছুন</button></div>
    </details>`).join('')}
    <details class="acard"><summary>➕ নতুন টাস্ক যোগ করুন</summary>
      <label class="alabel2">নাম</label><input class="ainput" id="nt-title">
      <label class="alabel2">বিবরণ</label><input class="ainput" id="nt-desc">
      <label class="alabel2">রিওয়ার্ড</label><input class="ainput" id="nt-reward" type="number" value="200">
      <label class="alabel2">লিংক (URL)</label><input class="ainput" id="nt-url">
      <label class="alabel2">Join Verify চ্যানেল (@username বা -100 ID, খালি রাখলে লিংক থেকে নেবে)</label><input class="ainput" id="nt-chat">
      <label class="achecklbl"><input type="checkbox" id="nt-daily"> Daily টাস্ক</label>
      <button class="abtn" id="addTask" style="margin-top:10px">যোগ করুন</button>
    </details>`;
}

function adminChannels(d) {
  const s = d.settings;
  return `<div class="acard"><h3>📣 Required Channels</h3>
      <label class="achecklbl"><input type="checkbox" id="v-enabled" ${s.verify.enabled ? 'checked' : ''}> Verify গেট চালু</label>
      <label class="alabel2">Welcome শিরোনাম</label><input class="ainput" id="v-wtitle" value="${esc(s.verify.welcomeTitle)}">
      <label class="alabel2">Welcome লেখা</label><input class="ainput" id="v-wtext" value="${esc(s.verify.welcomeText)}">
      <label class="alabel2">বাটনের লেখা</label><input class="ainput" id="v-btn" value="${esc(s.verify.buttonText)}">
      <label class="alabel2">নিচের লেখা</label><input class="ainput" id="v-footer" value="${esc(s.verify.footerText)}">
      ${s.verify.cards.map((c, i) => `
        <div style="border-top:1px solid #e9e4ff;margin-top:14px;padding-top:8px">
          <b>কার্ড ${i + 1}</b>
          <label class="alabel2">নাম</label><input class="ainput" id="vc-title-${i}" value="${esc(c.title)}">
          <label class="alabel2">Handle (যেমন @YourChannel)</label><input class="ainput" id="vc-handle-${i}" value="${esc(c.handle || '')}">
          <label class="alabel2">জয়েন লিংক (https://t.me/...)</label><input class="ainput" id="vc-link-${i}" value="${esc(c.link || '')}">
          <label class="alabel2">Chat ID (ঐচ্ছিক, যেমন -1001234567890 — আসল যাচাইয়ের জন্য)</label><input class="ainput" id="vc-chat-${i}" value="${esc(c.chatId || '')}">
          <label class="achecklbl"><input type="checkbox" id="vc-vis-${i}" ${c.visible ? 'checked' : ''}> দেখানো হবে</label>
        </div>`).join('')}
      <button class="abtn" id="saveVerify" style="margin-top:14px;width:100%">Verify সেটিংস সেভ করুন</button>
      <p class="amuted" style="margin-top:8px">আসল জয়েন-যাচাইয়ের জন্য বটকে ওই চ্যানেল/গ্রুপে অ্যাডমিন করতে হবে।</p>
    </div>`;
}

function adminMiners(d) {
  return `${d.miners.map(m => `
    <details class="acard"><summary>${esc(m.name)} — দাম ${fmt(m.price)}, +${fmt(m.rate)}/ঘণ্টা ${m.active ? '' : '(বন্ধ)'}</summary>
      <label class="alabel2">নাম</label><input class="ainput" id="mn-${m.id}" value="${esc(m.name)}">
      <label class="alabel2">দাম</label><input class="ainput" id="mp-${m.id}" type="number" value="${m.price}">
      <label class="alabel2">স্পিড (+/ঘণ্টা)</label><input class="ainput" id="mr-${m.id}" type="number" value="${m.rate}">
      <label class="achecklbl"><input type="checkbox" id="mactive-${m.id}" ${m.active ? 'checked' : ''}> চালু আছে</label>
      <div class="row" style="margin-top:10px">
        <button class="abtn" data-saveminer="${m.id}">সেভ</button>
        <button class="abtn ghost" data-delminer="${m.id}" style="color:#dc2626">মুছুন</button></div>
    </details>`).join('')}
    <details class="acard"><summary>➕ নতুন মাইনার যোগ করুন</summary>
      <label class="alabel2">নাম</label><input class="ainput" id="nm-name">
      <label class="alabel2">দাম</label><input class="ainput" id="nm-price" type="number" value="1000">
      <label class="alabel2">স্পিড (+/ঘণ্টা)</label><input class="ainput" id="nm-rate" type="number" value="100">
      <button class="abtn" id="addMiner" style="margin-top:10px">যোগ করুন</button>
    </details>`;
}

function adminRefer(d) {
  const s = d.settings;
  return `<div class="acard"><h3>🎯 Refer & Bonus সেটিংস</h3>
      <label class="alabel2">জয়েন বোনাস (নতুন ইউজার)</label><input class="ainput" id="s-join" type="number" value="${s.joinBonus}">
      <label class="alabel2">রেফারেল বোনাস (সব টাস্ক শেষ হলে)</label><input class="ainput" id="s-refbonus" type="number" value="${s.referralBonus}">
      <label class="alabel2">কমিশন %</label><input class="ainput" id="s-comm" type="number" value="${s.commissionPercent}">
      <button class="abtn" id="saveRefer" style="margin-top:14px;width:100%">সেভ করুন</button></div>
    <div class="acard"><h3>🔗 রেফারেল ইতিহাস</h3>
      <div style="overflow-x:auto"><table class="atable"><tr><th>কে</th><th>কাকে</th><th>ধরন</th><th>পরিমাণ</th><th>সময়</th></tr>
      ${d.referralEvents.map(e => `<tr><td>${esc(e.referrerName)}</td><td>${esc(e.referredName)}</td>
        <td>${e.type === 'joined' ? 'যোগ দিয়েছে' : e.type === 'counted' ? 'Count ✓' : 'কমিশন'}</td>
        <td>${fmt(e.amount)}</td><td>${new Date(e.createdAt).toLocaleString()}</td></tr>`).join('')}
      </table></div>
      ${d.referralEvents.length ? '' : '<p class="amuted">এখনো কোনো রেফারেল নেই</p>'}</div>`;
}

function adminStaff(d) {
  const staff = d.users.filter(u => u.isOwner || u.isAdmin);
  return `<div class="acard"><h3>🛡️ Staff & Admin</h3>
    ${staff.length ? staff.map(u => `<div class="row" style="padding:10px 0;border-bottom:1px solid #f0ebff">
        <span class="grow"><b>${esc(u.name)}</b><br><span class="amuted">ID: ${esc(u.telegramId || '—')} • @${esc(u.username || '—')}</span></span>
        <span class="apill ${u.isOwner ? 'purple' : 'green'}">${u.isOwner ? '👑 Owner' : '🛡️ Admin'}</span></div>`).join('')
      : '<p class="amuted">এখনো Owner সেট হয়নি — প্রথম PIN লগইনেই Owner সেট হবে।</p>'}
    <p class="amuted" style="margin-top:12px">কাউকে অ্যাডমিন দিতে: 👥 Users → ওই ইউজারের Details → "অ্যাডমিন দিন"। অ্যাডমিন শুধু শিল্ড আইকন দেখবে এবং PIN দিয়ে প্যানেলে ঢুকতে পারবে।</p></div>`;
}

function adminSettings(d) {
  const s = d.settings;
  return `<div class="acard"><h3>⚙️ সাধারণ সেটিংস</h3>
      <label class="alabel2">অ্যাপের নাম</label><input class="ainput" id="s-title" value="${esc(s.appTitle)}">
      <label class="alabel2">ট্যাগলাইন</label><input class="ainput" id="s-tagline" value="${esc(s.tagline)}">
      <label class="alabel2">কয়েনের নাম</label><input class="ainput" id="s-coin" value="${esc(s.coinName)}">
      <label class="alabel2">মাইনিং স্পিড (প্রতি ঘণ্টা)</label><input class="ainput" id="s-rate" type="number" value="${s.miningRate}">
      <label class="alabel2">Cycle (ঘণ্টা)</label><input class="ainput" id="s-cycle" type="number" value="${s.cycleHours}">
      <label class="alabel2">সর্বনিম্ন Withdraw</label><input class="ainput" id="s-wdmin" type="number" value="${s.withdrawMin}">
      <label class="alabel2">বট লিংক (https://t.me/YourBot)</label><input class="ainput" id="s-botlink" value="${esc(s.botLink || '')}">
      <label class="alabel2">সাপোর্ট লিংক (https://t.me/YourSupport)</label><input class="ainput" id="s-supportlink" value="${esc(s.supportLink || '')}">
      <label class="alabel2">ঘোষণা (খালি রাখলে দেখাবে না)</label><input class="ainput" id="s-ann" value="${esc(s.announcement || '')}">
      <label class="achecklbl"><input type="checkbox" id="s-maint" ${s.maintenance ? 'checked' : ''}> মেইনটেন্যান্স মোড</label>
      <button class="abtn" id="saveSettings" style="margin-top:14px;width:100%">সেটিংস সেভ করুন</button>
    </div>`;
}

function renderAdmin() {
  const d = adminData;
  const me = (state && state.me) || {};
  const role = me.isOwner ? '👑 Owner' : me.isAdmin ? '🛡️ Admin' : '👑 Owner';
  const title = (ADMIN_MENU.find(m => m[0] === adminSection) || ADMIN_MENU[0]);
  const body = adminSection === 'withdraw' ? adminWithdraw(d)
    : adminSection === 'users' ? adminUsers(d)
    : adminSection === 'tasks' ? adminTasks(d)
    : adminSection === 'channels' ? adminChannels(d)
    : adminSection === 'miners' ? adminMiners(d)
    : adminSection === 'refer' ? adminRefer(d)
    : adminSection === 'staff' ? adminStaff(d)
    : adminSection === 'settings' ? adminSettings(d)
    : adminDashboard(d);
  $app.innerHTML = `<div class="adminwrap">
    <div class="atopbar">
      <button class="ahamb" id="hambBtn">☰</button>
      <b class="atitle">${title[1]} ${title[2]}</b>
      <span class="apill purple">${role}</span>
    </div>
    <div class="abody">${body}</div>
    <div class="aoverlay" id="aOverlay"></div>
    <aside class="asidebar" id="aSidebar">
      <div class="asidehead"><div class="asidelogo">⛏️</div>
        <div><b>Mining App</b><div class="asidesub">Control Panel</div></div></div>
      <nav>${ADMIN_MENU.map(m =>
        `<button class="amenu ${adminSection === m[0] ? 'on' : ''}" data-section="${m[0]}"><span>${m[1]}</span>${m[2]}</button>`).join('')}</nav>
      <div class="asidefoot">
        <button class="amenu" id="backBtn"><span>↩</span>অ্যাপে ফিরুন</button>
        <button class="amenu" id="logoutBtn"><span>🚪</span>Logout</button>
      </div>
    </aside>
  </div>`;
  bindAdmin();
}

function bindAdmin() {
  const val = id => document.getElementById(id).value;
  const chk = id => document.getElementById(id).checked;
  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  const sidebar = document.getElementById('aSidebar');
  const overlay = document.getElementById('aOverlay');
  const closeSide = () => { sidebar.classList.remove('open'); overlay.classList.remove('show'); };
  on('hambBtn', () => { sidebar.classList.add('open'); overlay.classList.add('show'); });
  overlay.onclick = closeSide;
  document.querySelectorAll('[data-section]').forEach(b => b.onclick = () => {
    adminSection = b.dataset.section; renderAdmin();
  });
  on('backBtn', async () => {
    try { state = (await userApi('/api/state')).state; } catch {}
    render();
  });
  on('logoutBtn', () => {
    adminToken = ''; sessionStorage.removeItem('adminToken');
    render();
  });
  document.querySelectorAll('[data-wdfilter]').forEach(b => b.onclick = () => { wdFilter = b.dataset.wdfilter; renderAdmin(); });
  const wds = document.getElementById('wdSearch');
  if (wds) wds.oninput = () => {
    wdSearch = wds.value; const pos = wds.selectionStart;
    renderAdmin();
    const el = document.getElementById('wdSearch'); el.focus(); el.setSelectionRange(pos, pos);
  };
  document.querySelectorAll('[data-userfilter]').forEach(b => b.onclick = () => { userFilter = b.dataset.userfilter; renderAdmin(); });
  on('userSearchBtn', () => { userSearch = val('userSearch'); renderAdmin(); });
  const us = document.getElementById('userSearch');
  if (us) us.onkeydown = e => { if (e.key === 'Enter') { userSearch = us.value; renderAdmin(); } };
  document.querySelectorAll('[data-details]').forEach(b => b.onclick = () => {
    expandedUser = expandedUser === b.dataset.details ? null : b.dataset.details;
    renderAdmin();
  });
  document.querySelectorAll('[data-copy-wallet]').forEach(b => b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copyWallet); toast('অ্যাড্রেস কপি হয়েছে ✅'); }
    catch { toast(b.dataset.copyWallet); }
  });
  document.querySelectorAll('[data-wd-approve]').forEach(b => b.onclick = () =>
    adminAction({ action: 'withdrawDecision', requestId: b.dataset.wdApprove, approve: true }));
  document.querySelectorAll('[data-wd-reject]').forEach(b => b.onclick = () =>
    adminAction({ action: 'withdrawDecision', requestId: b.dataset.wdReject, approve: false }));
  document.querySelectorAll('[data-adj]').forEach(b => b.onclick = () =>
    adminAction({ action: 'adjustBalance', userId: b.dataset.adj, amount: Number(val('adj-' + b.dataset.adj)) }));
  document.querySelectorAll('[data-ref]').forEach(b => b.onclick = () =>
    adminAction({ action: 'changeReferrer', userId: b.dataset.ref, referralCode: val('ref-' + b.dataset.ref) }));
  document.querySelectorAll('[data-grant]').forEach(b => b.onclick = () =>
    adminAction({ action: 'grantMiner', userId: b.dataset.grant, minerId: val('miner-' + b.dataset.grant) }));
  document.querySelectorAll('[data-admin]').forEach(b => b.onclick = () =>
    adminAction({ action: 'setAdmin', userId: b.dataset.admin, isAdmin: b.dataset.val === '1' }));
  document.querySelectorAll('[data-ban]').forEach(b => b.onclick = () =>
    adminAction({ action: 'ban', userId: b.dataset.ban, banned: b.dataset.val === '1' }));
  document.querySelectorAll('[data-verify]').forEach(b => b.onclick = () =>
    adminAction({ action: 'setVerified', userId: b.dataset.verify, verified: b.dataset.val === '1' }));
  document.querySelectorAll('[data-resetmine]').forEach(b => b.onclick = () =>
    adminAction({ action: 'resetMining', userId: b.dataset.resetmine }));
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    if (confirm('এই ইউজারকে মুছে ফেলবেন?')) adminAction({ action: 'deleteUser', userId: b.dataset.del });
  });
  document.querySelectorAll('[data-savetask]').forEach(b => b.onclick = () => {
    const id = b.dataset.savetask;
    adminAction({ action: 'saveTask', task: { id, title: val('tt-' + id), description: val('td-' + id),
      reward: Number(val('tr-' + id)), url: val('tu-' + id), chatId: val('tc-' + id), daily: chk('tdaily-' + id), active: chk('tactive-' + id) } });
  });
  document.querySelectorAll('[data-deltask]').forEach(b => b.onclick = () =>
    adminAction({ action: 'deleteTask', taskId: b.dataset.deltask }));
  on('addTask', () =>
    adminAction({ action: 'saveTask', task: { title: val('nt-title'), description: val('nt-desc'),
      reward: Number(val('nt-reward')), url: val('nt-url'), chatId: val('nt-chat'), daily: chk('nt-daily'), active: true } }));
  document.querySelectorAll('[data-saveminer]').forEach(b => b.onclick = () => {
    const id = b.dataset.saveminer;
    adminAction({ action: 'saveMiner', miner: { id, name: val('mn-' + id), price: Number(val('mp-' + id)),
      rate: Number(val('mr-' + id)), active: chk('mactive-' + id) } });
  });
  document.querySelectorAll('[data-delminer]').forEach(b => b.onclick = () =>
    adminAction({ action: 'deleteMiner', minerId: b.dataset.delminer }));
  on('addMiner', () =>
    adminAction({ action: 'saveMiner', miner: { name: val('nm-name'), price: Number(val('nm-price')),
      rate: Number(val('nm-rate')), active: true } }));
  on('saveVerify', () => {
    const cards = adminData.settings.verify.cards.map((c, i) => ({
      ...c, title: val('vc-title-' + i), handle: val('vc-handle-' + i), link: val('vc-link-' + i),
      chatId: val('vc-chat-' + i), visible: chk('vc-vis-' + i),
    }));
    adminAction({ action: 'saveSettings', settings: { verify: {
      enabled: chk('v-enabled'), welcomeTitle: val('v-wtitle'), welcomeText: val('v-wtext'),
      buttonText: val('v-btn'), footerText: val('v-footer'), cards } } });
  });
  on('saveRefer', () =>
    adminAction({ action: 'saveSettings', settings: {
      joinBonus: Number(val('s-join')), referralBonus: Number(val('s-refbonus')),
      commissionPercent: Number(val('s-comm')) } }));
  on('saveSettings', () =>
    adminAction({ action: 'saveSettings', settings: {
      appTitle: val('s-title'), tagline: val('s-tagline'), coinName: val('s-coin'),
      miningRate: Number(val('s-rate')), cycleHours: Number(val('s-cycle')),
      withdrawMin: Number(val('s-wdmin')),
      botLink: val('s-botlink'), supportLink: val('s-supportlink'), announcement: val('s-ann'), maintenance: chk('s-maint') } }));
}

boot().catch(e => { $app.innerHTML = `<div class="card" style="margin-top:60px">Error: ${esc(e.message)}</div>`; });
