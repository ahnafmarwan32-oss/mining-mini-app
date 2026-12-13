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
    <div class="logo-pill">💵</div>
    <h1 class="center">${esc(state.settings.appTitle)}</h1>
    <p class="center muted" style="letter-spacing:2px;margin-top:4px">${esc(state.settings.tagline)}</p>
    <p class="center" style="margin:22px 6px 4px;font-size:17px;line-height:1.5">
      <b>${esc(v.welcomeTitle)}</b><br>${esc(v.welcomeText)}</p>
    <div class="steps"><span class="step"><b>1</b> Join</span><span class="step"><b>2</b> Verify</span><span class="step"><b>3</b> Earn</span></div>
    ${cards.map(c => `
      <a class="join-card ${joined.has(c.id) ? 'joined' : ''}" href="${esc(c.link || '#')}" target="_blank" data-join="${c.id}">
        <span class="ic">${joined.has(c.id) ? '✓' : '✈️'}</span>
        <span class="grow"><b>${esc(c.title)}</b><br>
        <span class="muted">${esc(c.handle || '')}${c.handle ? ' — ' : ''}Join is mandatory</span></span>
        <span>${joined.has(c.id) ? '<span class="badge green">Joined</span>' : '›'}</span>
      </a>`).join('')}
    <input id="refCode" placeholder="Referral code (optional)" value="${esc(urlRef)}">
    <button class="btn" id="verifyBtn" style="margin-top:10px">${esc(v.buttonText)}</button>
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
  const tabs = [['mine','⛏️','Mine'],['tasks','📋','Tasks'],['miners','🛒','Miners'],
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
      <div><b>${esc(s.appTitle)}</b><div class="muted">${esc(me.name)}</div></div>
      <div class="row"><span class="badge">🪙 ${fmt(me.balance)} ${esc(s.coinName)}</span>
      ${(me.isAdmin || !s.ownerSet) ? '<button class="iconbtn" id="adminBtn" title="Admin">🛡️</button>' : ''}</div>
    </div>
    ${s.announcement ? `<div class="card">📣 ${esc(s.announcement)}</div>` : ''}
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
  <div class="card center">
    <div class="muted">Mining balance</div>
    <div class="big" id="accrued">🪙 ${fmt(m.accrued)}</div>
    <div class="muted">${esc(s.coinName)} • ${fmt(m.rate)}/hour • ${m.cycleHours}h cycle</div>
    <div class="progress"><div id="mineBar" style="width:${m.started ? Math.min(100, (1 - (m.endsAt - Date.now()) / (m.cycleHours * 3600000)) * 100) : 0}%"></div></div>
    <div class="muted" id="countdown">${m.started ? '' : 'Mining not started'}</div>
    ${m.started
      ? `<button class="btn gold" id="claimBtn" style="margin-top:12px">Claim</button>`
      : `<button class="btn" id="startBtn" style="margin-top:12px">Start Mining</button>`}
  </div>
  <div class="card row"><span class="grow">Total balance</span><b>${fmt(state.me.balance)} ${esc(s.coinName)}</b></div>
  <div class="card row"><span class="grow">Total earned</span><b>${fmt(state.me.totalEarned)} ${esc(s.coinName)}</b></div>`;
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
  return `<h2 style="margin-bottom:6px">Tasks</h2>
  <p class="muted" style="margin-bottom:12px">${p.done}/${p.total} completed. Complete all tasks to unlock mining, withdraw and referral counting.</p>
  ${state.tasks.map(t => `
    <div class="card row">
      <span style="font-size:26px">${t.kind === 'join' ? '✈️' : t.kind === 'ad' ? '📺' : '🌐'}</span>
      <span class="grow"><b>${esc(t.title)}</b> ${t.daily ? '<span class="badge">Daily</span>' : ''}
        <br><span class="muted">${esc(t.description || '')}</span>
        <br><span style="color:#ffc107;font-weight:700">+${fmt(t.reward)} ${esc(s.coinName)}</span></span>
      ${t.done ? '<span class="badge green">Done ✓</span>'
               : `<button class="btn small" data-task="${t.id}" data-url="${esc(t.url || '')}">Start</button>`}
    </div>`).join('') || '<div class="card">No tasks right now.</div>'}`;
}

function viewMiners() {
  const s = state.settings;
  return `<h2 style="margin-bottom:12px">Miners Shop</h2>
  <p class="muted" style="margin-bottom:12px">Buy miners to increase your mining speed. Current speed: <b>${fmt(state.mining.rate)}/hour</b></p>
  ${state.miners.map(m => `
    <div class="card row"><span style="font-size:30px">⚙️</span>
      <span class="grow"><b>${esc(m.name)}</b> ${m.owned ? `<span class="badge green">Owned ×${m.owned}</span>` : ''}
      <br><span class="muted">+${fmt(m.rate)}/hour</span></span>
      <button class="btn small gold" data-miner="${m.id}">${fmt(m.price)} ${esc(s.coinName)}</button>
    </div>`).join('')}`;
}

function inviteLink() {
  const s = state.settings;
  if (s.botLink) return s.botLink.replace(/\/$/, '') + '?start=ref_' + state.me.referralCode;
  return location.origin + '/?ref=' + state.me.referralCode;
}
function viewFriends() {
  const s = state.settings;
  const counted = state.friends.filter(f => f.counted).length;
  return `<h2 style="margin-bottom:12px">Friends</h2>
  <div class="card">
    <p>Invite friends and earn <b>${fmt(s.referralBonus)} ${esc(s.coinName)}</b> + <b>${s.commissionPercent}% commission</b> from their earnings.</p>
    <p class="muted" style="margin-top:6px">A referral counts only after your friend completes ALL tasks. Your friend gets ${fmt(s.joinBonus)} ${esc(s.coinName)} join bonus instantly.</p>
    <label>Your referral code</label>
    <div class="row"><input id="refCodeBox" readonly value="${esc(state.me.referralCode)}">
      <button class="btn small" id="copyCode">Copy</button></div>
    <label>Invite link</label>
    <div class="row"><input id="inviteBox" readonly value="${esc(inviteLink())}">
      <button class="btn small" id="copyLink">Copy</button></div>
    <button class="btn" id="shareBtn" style="margin-top:10px">Send Invite</button>
  </div>
  <div class="card row"><span class="grow">Friends invited</span><b>${state.friends.length}</b></div>
  <div class="card row"><span class="grow">Counted / Pending</span><b>${counted} / ${state.friends.length - counted}</b></div>
  <div class="card row"><span class="grow">Referral earnings</span><b>${fmt(state.me.referralEarnings)} ${esc(s.coinName)}</b></div>
  ${state.friends.map(f => `
    <div class="card row"><span class="grow"><b>${esc(f.name)}</b>
      <br><span class="muted">Tasks ${f.tasks.done}/${f.tasks.total} • Earned for you: ${fmt(f.earnedFromThem)} ${esc(s.coinName)}</span></span>
      ${f.counted ? '<span class="badge green">Counted ✓</span>' : '<span class="badge yellow">Pending</span>'}
    </div>`).join('')}`;
}

function viewRank() {
  const s = state.settings;
  return `<h2 style="margin-bottom:12px">Leaderboard</h2>
  ${state.leaderboard.map((u, i) => `
    <div class="card row" style="${u.isMe ? 'border-color:#7c5cff' : ''}">
      <span style="font-size:20px;width:36px">${['🥇','🥈','🥉'][i] || (i + 1)}</span>
      <span class="grow"><b>${esc(u.name)}</b>${u.isMe ? ' (You)' : ''}</span>
      <b>${fmt(u.totalEarned)} ${esc(s.coinName)}</b>
    </div>`).join('')}`;
}

function viewProfile() {
  const s = state.settings, me = state.me;
  return `<h2 style="margin-bottom:12px">Profile</h2>
  ${tasksGateNote()}
  <div class="card">
    <div class="row"><span class="grow">Name</span><b>${esc(me.name)}</b></div>
    <div class="row" style="margin-top:8px"><span class="grow">Balance</span><b>${fmt(me.balance)} ${esc(s.coinName)}</b></div>
    <div class="row" style="margin-top:8px"><span class="grow">Total earned</span><b>${fmt(me.totalEarned)} ${esc(s.coinName)}</b></div>
  </div>
  <div class="card">
    <label>Wallet address (for withdraw)</label>
    <input id="wallet" placeholder="Your wallet address" value="${esc(me.wallet || '')}">
    <button class="btn ghost" id="saveWallet">Save Wallet</button>
    <label>Withdraw amount (min ${fmt(s.withdrawMin)} ${esc(s.coinName)})</label>
    <input id="wdAmount" type="number" placeholder="Amount">
    <button class="btn gold" id="withdrawBtn" style="margin-top:8px">Request Withdraw</button>
    <p class="muted" style="margin-top:8px">Withdraws are reviewed and paid manually by the admin.</p>
  </div>
  ${state.withdraws.length ? `<h3 style="margin:14px 0 10px">Withdraw history</h3>` +
    state.withdraws.map(w => `<div class="card row"><span class="grow">${fmt(w.amount)} ${esc(s.coinName)}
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
  document.querySelectorAll('[data-task]').forEach(b => b.onclick = async () => {
    if (b.dataset.url) window.open(b.dataset.url, '_blank');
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

function renderAdmin() {
  const d = adminData, s = d.settings, st = d.stats;
  $app.innerHTML = `<div class="admin">
    <div class="topbar"><b>🛡️ অ্যাডমিন প্যানেল</b>
      <button class="btn small ghost" id="backBtn">← অ্যাপ</button></div>
    <p class="muted">${d.demoMode ? '⚠️ ডেমো মোড (BOT_TOKEN নেই)' : '✅ Telegram মোড'} • ডাটাবেস: ${d.storeMode === 'postgres' ? 'PostgreSQL' : 'লোকাল ফাইল (ডেমো)'}</p>
    <div class="grid" style="margin-top:12px">
      <div class="stat"><div class="v">${st.totalUsers}</div><div class="muted">মোট ইউজার</div></div>
      <div class="stat"><div class="v">${st.verifiedUsers}</div><div class="muted">Verify করেছে</div></div>
      <div class="stat"><div class="v">${fmt(st.totalBalances)}</div><div class="muted">মোট ব্যালেন্স (${esc(s.coinName)})</div></div>
      <div class="stat"><div class="v">${st.pendingWithdraws}</div><div class="muted">পেন্ডিং Withdraw</div></div>
      <div class="stat"><div class="v">${st.referralsCounted}</div><div class="muted">রেফারেল Count হয়েছে</div></div>
      <div class="stat"><div class="v">${st.referralsPending}</div><div class="muted">রেফারেল পেন্ডিং</div></div>
    </div>

    <h2>💸 Withdraw অনুরোধ</h2>
    ${d.withdrawRequests.length ? d.withdrawRequests.map(w => `
      <div class="card row"><span class="grow"><b>${esc(w.userName)}</b> — ${fmt(w.amount)} ${esc(s.coinName)}
        <br><span class="muted">${esc(w.wallet)} • ${new Date(w.createdAt).toLocaleString()}</span></span>
        ${w.status === 'pending'
          ? `<button class="btn small" data-wd-approve="${w.id}">অনুমোদন</button>
             <button class="btn small ghost" data-wd-reject="${w.id}">বাতিল</button>`
          : `<span class="badge ${w.status === 'approved' ? 'green' : ''}">${esc(w.status)}</span>`}
      </div>`).join('') : '<div class="card muted">কোনো অনুরোধ নেই</div>'}
    <p class="muted">অনুমোদন মানে শুধু রেকর্ড — আসল ক্রিপ্টো আপনাকেই ওয়ালেটে পাঠাতে হবে।</p>

    <h2>👥 ইউজারসমূহ (${d.users.length})</h2>
    ${d.users.map(u => `
    <details>
      <summary>${esc(u.name)} ${u.banned ? '🚫' : ''} — ${fmt(u.balance)} ${esc(s.coinName)}
        <span class="muted">• টাস্ক ${u.tasks.done}/${u.tasks.total} • রেফার করেছে ${u.referred.length} জন</span></summary>
      <div style="margin-top:10px" class="muted">
        কোড: <b>${esc(u.referralCode)}</b> • Telegram ID: ${esc(u.telegramId || '—')} • @${esc(u.username || '—')}<br>
        রেফার করেছে: ${esc(u.referredByName || 'কেউ না')} ${u.referredByName ? (u.referralCounted ? '(Count হয়েছে ✓)' : '(পেন্ডিং)') : ''}<br>
        মোট আয়: ${fmt(u.totalEarned)} • রেফারেল আয়: ${fmt(u.referralEarnings)} • ওয়ালেট: ${esc(u.wallet || '—')}<br>
        Verify: ${u.verified ? 'হ্যাঁ ✓' : 'না'} • যোগ দিয়েছে: ${new Date(u.createdAt).toLocaleString()}
      </div>
      ${u.referred.length ? `<div style="margin-top:8px"><b>যাদের রেফার করেছে:</b>
        ${u.referred.map(f => `<div class="muted">• ${esc(f.name)} — ${f.counted ? 'Count ✓' : 'পেন্ডিং'} • টাস্ক ${f.tasks.done}/${f.tasks.total} • আয় ${fmt(f.earnedFromThem)}</div>`).join('')}</div>` : ''}
      <label>ব্যালেন্স যোগ/কাটা (+/-)</label>
      <div class="row"><input id="adj-${u.id}" type="number" placeholder="যেমন 1000 বা -500">
        <button class="btn small" data-adj="${u.id}">প্রয়োগ</button></div>
      <label>রেফারার বদল (কোড দিন, খালি রাখলে সরিয়ে দেবে)</label>
      <div class="row"><input id="ref-${u.id}" placeholder="রেফারেল কোড">
        <button class="btn small" data-ref="${u.id}">বদলান</button></div>
      <label>ফ্রি মাইনার দিন</label>
      <div class="row"><select id="miner-${u.id}">${d.miners.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select>
        <button class="btn small" data-grant="${u.id}">দিন</button></div>
      <div class="row" style="margin-top:12px;flex-wrap:wrap">
        <button class="btn small ghost" data-ban="${u.id}" data-val="${u.banned ? 0 : 1}">${u.banned ? 'আনব্যান' : 'ব্যান'}</button>
        ${u.isOwner ? '<span class="badge">👑 Owner</span>' : `<button class="btn small ghost" data-admin="${u.id}" data-val="${u.isAdmin ? 0 : 1}">${u.isAdmin ? 'অ্যাডমিন সরান' : 'অ্যাডমিন দিন'}</button>`}
        <button class="btn small ghost" data-verify="${u.id}" data-val="${u.verified ? 0 : 1}">${u.verified ? 'Verify রিসেট' : 'Verify করে দিন'}</button>
        <button class="btn small ghost" data-resetmine="${u.id}">মাইনিং রিসেট</button>
        <button class="btn small ghost" data-del="${u.id}" style="color:#f87171">ইউজার মুছুন</button>
      </div>
    </details>`).join('') || '<div class="card muted">এখনো কোনো ইউজার নেই</div>'}

    <h2>🔗 রেফারেল ইতিহাস</h2>
    <div class="card"><table><tr><th>কে</th><th>কাকে</th><th>ধরন</th><th>পরিমাণ</th><th>সময়</th></tr>
    ${d.referralEvents.map(e => `<tr><td>${esc(e.referrerName)}</td><td>${esc(e.referredName)}</td>
      <td>${e.type === 'joined' ? 'যোগ দিয়েছে' : e.type === 'counted' ? 'Count ✓' : 'কমিশন'}</td>
      <td>${fmt(e.amount)}</td><td>${new Date(e.createdAt).toLocaleString()}</td></tr>`).join('')}
    </table></div>

    <h2>📋 টাস্কসমূহ</h2>
    ${d.tasks.map(t => `
    <details><summary>${esc(t.title)} — +${fmt(t.reward)} ${t.active ? '' : '(বন্ধ)'} ${t.daily ? '(Daily)' : ''}</summary>
      <label>নাম</label><input id="tt-${t.id}" value="${esc(t.title)}">
      <label>বিবরণ</label><input id="td-${t.id}" value="${esc(t.description || '')}">
      <label>রিওয়ার্ড</label><input id="tr-${t.id}" type="number" value="${t.reward}">
      <label>লিংক (URL)</label><input id="tu-${t.id}" value="${esc(t.url || '')}">
      <label><input type="checkbox" id="tdaily-${t.id}" ${t.daily ? 'checked' : ''} style="width:auto"> Daily টাস্ক</label>
      <label><input type="checkbox" id="tactive-${t.id}" ${t.active ? 'checked' : ''} style="width:auto"> চালু আছে</label>
      <div class="row" style="margin-top:10px">
        <button class="btn small" data-savetask="${t.id}">সেভ</button>
        <button class="btn small ghost" data-deltask="${t.id}" style="color:#f87171">মুছুন</button></div>
    </details>`).join('')}
    <details><summary>➕ নতুন টাস্ক যোগ করুন</summary>
      <label>নাম</label><input id="nt-title">
      <label>বিবরণ</label><input id="nt-desc">
      <label>রিওয়ার্ড</label><input id="nt-reward" type="number" value="200">
      <label>লিংক (URL)</label><input id="nt-url">
      <label><input type="checkbox" id="nt-daily" style="width:auto"> Daily টাস্ক</label>
      <button class="btn small" id="addTask" style="margin-top:10px">যোগ করুন</button>
    </details>

    <h2>⚙️ মাইনারসমূহ</h2>
    ${d.miners.map(m => `
    <details><summary>${esc(m.name)} — দাম ${fmt(m.price)}, +${fmt(m.rate)}/ঘণ্টা ${m.active ? '' : '(বন্ধ)'}</summary>
      <label>নাম</label><input id="mn-${m.id}" value="${esc(m.name)}">
      <label>দাম</label><input id="mp-${m.id}" type="number" value="${m.price}">
      <label>স্পিড (+/ঘণ্টা)</label><input id="mr-${m.id}" type="number" value="${m.rate}">
      <label><input type="checkbox" id="mactive-${m.id}" ${m.active ? 'checked' : ''} style="width:auto"> চালু আছে</label>
      <div class="row" style="margin-top:10px">
        <button class="btn small" data-saveminer="${m.id}">সেভ</button>
        <button class="btn small ghost" data-delminer="${m.id}" style="color:#f87171">মুছুন</button></div>
    </details>`).join('')}
    <details><summary>➕ নতুন মাইনার যোগ করুন</summary>
      <label>নাম</label><input id="nm-name">
      <label>দাম</label><input id="nm-price" type="number" value="1000">
      <label>স্পিড (+/ঘণ্টা)</label><input id="nm-rate" type="number" value="100">
      <button class="btn small" id="addMiner" style="margin-top:10px">যোগ করুন</button>
    </details>

    <h2>✅ Verify স্ক্রিন সেটিংস</h2>
    <div class="card">
      <label><input type="checkbox" id="v-enabled" ${s.verify.enabled ? 'checked' : ''} style="width:auto"> Verify গেট চালু</label>
      <label>Welcome শিরোনাম</label><input id="v-wtitle" value="${esc(s.verify.welcomeTitle)}">
      <label>Welcome লেখা</label><input id="v-wtext" value="${esc(s.verify.welcomeText)}">
      <label>বাটনের লেখা</label><input id="v-btn" value="${esc(s.verify.buttonText)}">
      <label>নিচের লেখা</label><input id="v-footer" value="${esc(s.verify.footerText)}">
      ${s.verify.cards.map((c, i) => `
        <div style="border-top:1px solid #2c2760;margin-top:14px;padding-top:8px">
          <b>কার্ড ${i + 1}</b>
          <label>নাম</label><input id="vc-title-${i}" value="${esc(c.title)}">
          <label>Handle (যেমন @YourChannel)</label><input id="vc-handle-${i}" value="${esc(c.handle || '')}">
          <label>জয়েন লিংক (https://t.me/...)</label><input id="vc-link-${i}" value="${esc(c.link || '')}">
          <label>Chat ID (ঐচ্ছিক, যেমন -1001234567890 — আসল যাচাইয়ের জন্য)</label><input id="vc-chat-${i}" value="${esc(c.chatId || '')}">
          <label><input type="checkbox" id="vc-vis-${i}" ${c.visible ? 'checked' : ''} style="width:auto"> দেখানো হবে</label>
        </div>`).join('')}
      <button class="btn" id="saveVerify" style="margin-top:14px">Verify সেটিংস সেভ করুন</button>
      <p class="muted" style="margin-top:8px">আসল জয়েন-যাচাইয়ের জন্য বটকে ওই চ্যানেল/গ্রুপে অ্যাডমিন করতে হবে।</p>
    </div>

    <h2>⚙️ সাধারণ সেটিংস</h2>
    <div class="card">
      <label>অ্যাপের নাম</label><input id="s-title" value="${esc(s.appTitle)}">
      <label>ট্যাগলাইন</label><input id="s-tagline" value="${esc(s.tagline)}">
      <label>কয়েনের নাম</label><input id="s-coin" value="${esc(s.coinName)}">
      <label>মাইনিং স্পিড (প্রতি ঘণ্টা)</label><input id="s-rate" type="number" value="${s.miningRate}">
      <label>Cycle (ঘণ্টা)</label><input id="s-cycle" type="number" value="${s.cycleHours}">
      <label>জয়েন বোনাস (নতুন ইউজার)</label><input id="s-join" type="number" value="${s.joinBonus}">
      <label>রেফারেল বোনাস (সব টাস্ক শেষ হলে)</label><input id="s-refbonus" type="number" value="${s.referralBonus}">
      <label>কমিশন %</label><input id="s-comm" type="number" value="${s.commissionPercent}">
      <label>সর্বনিম্ন Withdraw</label><input id="s-wdmin" type="number" value="${s.withdrawMin}">
      <label>বট লিংক (https://t.me/YourBot)</label><input id="s-botlink" value="${esc(s.botLink || '')}">
      <label>ঘোষণা (খালি রাখলে দেখাবে না)</label><input id="s-ann" value="${esc(s.announcement || '')}">
      <label><input type="checkbox" id="s-maint" ${s.maintenance ? 'checked' : ''} style="width:auto"> মেইনটেন্যান্স মোড</label>
      <button class="btn" id="saveSettings" style="margin-top:14px">সেটিংস সেভ করুন</button>
    </div>
  </div>`;
  bindAdmin();
}

function bindAdmin() {
  const val = id => document.getElementById(id).value;
  const chk = id => document.getElementById(id).checked;
  document.getElementById('backBtn').onclick = async () => {
    try { state = (await userApi('/api/state')).state; } catch {}
    render();
  };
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
      reward: Number(val('tr-' + id)), url: val('tu-' + id), daily: chk('tdaily-' + id), active: chk('tactive-' + id) } });
  });
  document.querySelectorAll('[data-deltask]').forEach(b => b.onclick = () =>
    adminAction({ action: 'deleteTask', taskId: b.dataset.deltask }));
  document.getElementById('addTask').onclick = () =>
    adminAction({ action: 'saveTask', task: { title: val('nt-title'), description: val('nt-desc'),
      reward: Number(val('nt-reward')), url: val('nt-url'), daily: chk('nt-daily'), active: true } });
  document.querySelectorAll('[data-saveminer]').forEach(b => b.onclick = () => {
    const id = b.dataset.saveminer;
    adminAction({ action: 'saveMiner', miner: { id, name: val('mn-' + id), price: Number(val('mp-' + id)),
      rate: Number(val('mr-' + id)), active: chk('mactive-' + id) } });
  });
  document.querySelectorAll('[data-delminer]').forEach(b => b.onclick = () =>
    adminAction({ action: 'deleteMiner', minerId: b.dataset.delminer }));
  document.getElementById('addMiner').onclick = () =>
    adminAction({ action: 'saveMiner', miner: { name: val('nm-name'), price: Number(val('nm-price')),
      rate: Number(val('nm-rate')), active: true } });
  document.getElementById('saveVerify').onclick = () => {
    const cards = adminData.settings.verify.cards.map((c, i) => ({
      ...c, title: val('vc-title-' + i), handle: val('vc-handle-' + i), link: val('vc-link-' + i),
      chatId: val('vc-chat-' + i), visible: chk('vc-vis-' + i),
    }));
    adminAction({ action: 'saveSettings', settings: { verify: {
      enabled: chk('v-enabled'), welcomeTitle: val('v-wtitle'), welcomeText: val('v-wtext'),
      buttonText: val('v-btn'), footerText: val('v-footer'), cards } } });
  };
  document.getElementById('saveSettings').onclick = () =>
    adminAction({ action: 'saveSettings', settings: {
      appTitle: val('s-title'), tagline: val('s-tagline'), coinName: val('s-coin'),
      miningRate: Number(val('s-rate')), cycleHours: Number(val('s-cycle')),
      joinBonus: Number(val('s-join')), referralBonus: Number(val('s-refbonus')),
      commissionPercent: Number(val('s-comm')), withdrawMin: Number(val('s-wdmin')),
      botLink: val('s-botlink'), announcement: val('s-ann'), maintenance: chk('s-maint') } });
}

boot().catch(e => { $app.innerHTML = `<div class="card" style="margin-top:60px">Error: ${esc(e.message)}</div>`; });
