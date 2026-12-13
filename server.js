'use strict';
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { Store } = require('./src/store');
const tg = require('./src/telegram');

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const store = new Store();
const S = () => store.state;
const now = () => Date.now();
const uid = () => crypto.randomBytes(8).toString('hex');
const today = () => new Date().toISOString().slice(0, 10);
const round2 = n => Math.round(n * 100) / 100;

/* ---------------- domain helpers ---------------- */

function makeReferralCode(state, name) {
  const base = (name || 'USER').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'USER';
  let code;
  do { code = base + Math.floor(1000 + Math.random() * 9000); }
  while (state.users.some(u => u.referralCode === code));
  return code;
}

/** Referrer lookup: referral code OR Telegram user ID (links end with the Telegram ID). */
function findReferrer(state, code) {
  const c = String(code || '').trim();
  if (!c) return null;
  return state.users.find(u => u.referralCode === c.toUpperCase() || (u.telegramId && String(u.telegramId) === c)) || null;
}

function ownerId(state){ return String(state.settings.ownerTelegramId || process.env.OWNER_TELEGRAM_ID || ''); }
function isOwner(state,user){ return !!(user && user.telegramId && ownerId(state) && String(user.telegramId)===ownerId(state)); }
function isAdminUser(state,user){ return isOwner(state,user) || !!(user && user.isAdmin); }

function activeTasks(state) {
  return state.tasks.filter(t => t.active).sort((a, b) => a.sort - b.sort);
}
function taskDone(state, userId, task) {
  return state.taskCompletions.some(c =>
    c.userId === userId && c.taskId === task.id && (!task.daily || c.day === today()));
}
function tasksProgress(state, userId) {
  const tasks = activeTasks(state);
  const done = tasks.filter(t => taskDone(state, userId, t)).length;
  return { done, total: tasks.length, allDone: done === tasks.length };
}

function minerRate(state, userId) {
  return state.userMiners
    .filter(um => um.userId === userId)
    .reduce((sum, um) => {
      const m = state.miners.find(x => x.id === um.minerId);
      return sum + (m ? m.rate : 0);
    }, 0);
}
function miningInfo(state, user) {
  const rate = state.settings.miningRate + minerRate(state, user.id);
  const cycleMs = state.settings.cycleHours * 3600 * 1000;
  let accrued = 0, endsAt = null, running = false;
  if (user.miningStartedAt) {
    const elapsed = Math.min(now() - user.miningStartedAt, cycleMs);
    accrued = round2(rate * (elapsed / 3600000));
    endsAt = user.miningStartedAt + cycleMs;
    running = now() < endsAt;
  }
  return { rate, cycleHours: state.settings.cycleHours, accrued, endsAt, running, started: !!user.miningStartedAt };
}

/** Credit coins; pays referral commission to referrer if the referral has counted. */
function credit(state, user, amount, type, note) {
  amount = round2(amount);
  user.balance = round2(user.balance + amount);
  if (amount > 0) user.totalEarned = round2(user.totalEarned + amount);
  state.transactions.push({ id: uid(), userId: user.id, type, amount, note: note || '', createdAt: now() });
  if (amount > 0 && user.referredBy && user.referralCounted &&
      ['task', 'mining'].includes(type)) {
    const referrer = state.users.find(u => u.id === user.referredBy);
    if (referrer && !referrer.banned) {
      const commission = round2(amount * state.settings.commissionPercent / 100);
      if (commission > 0) {
        referrer.balance = round2(referrer.balance + commission);
        referrer.referralEarnings = round2(referrer.referralEarnings + commission);
        state.transactions.push({ id: uid(), userId: referrer.id, type: 'commission', amount: commission, note: `From ${user.name}`, createdAt: now() });
        state.referralEvents.push({ id: uid(), referrerId: referrer.id, referredId: user.id, type: 'commission', amount: commission, createdAt: now() });
      }
    }
  }
}

/** After a task completion: if friend finished ALL tasks, count the referral + pay bonus once. */
function maybeCountReferral(state, user) {
  if (!user.referredBy || user.referralCounted) return false;
  if (!tasksProgress(state, user.id).allDone) return false;
  user.referralCounted = true;
  const referrer = state.users.find(u => u.id === user.referredBy);
  if (referrer) {
    const bonus = state.settings.referralBonus;
    referrer.balance = round2(referrer.balance + bonus);
    referrer.referralEarnings = round2(referrer.referralEarnings + bonus);
    state.transactions.push({ id: uid(), userId: referrer.id, type: 'referral_bonus', amount: bonus, note: `Referral counted: ${user.name}`, createdAt: now() });
    state.referralEvents.push({ id: uid(), referrerId: referrer.id, referredId: user.id, type: 'counted', amount: bonus, createdAt: now() });
  }
  return true;
}

function createUser(state, { name, username, telegramId, refCode }) {
  const user = {
    id: uid(), telegramId: telegramId || null,
    name: name || 'Miner', username: username || '',
    referralCode: telegramId ? String(telegramId) : makeReferralCode(state, name),
    referredBy: null, referralCounted: false,
    balance: 0, totalEarned: 0, referralEarnings: 0,
    wallet: '', banned: false, verified: false,
    miningStartedAt: null, sessionTokenHash: null, createdAt: now(),
  };
  state.users.push(user);
  let referralApplied = false;
  if (refCode) {
    const referrer = findReferrer(state, refCode);
    if (referrer && referrer.id !== user.id) {
      user.referredBy = referrer.id;
      referralApplied = true;
      state.referralEvents.push({ id: uid(), referrerId: referrer.id, referredId: user.id, type: 'joined', amount: 0, createdAt: now() });
    }
  }
  credit(state, user, state.settings.joinBonus, 'join_bonus', 'Welcome bonus');
  return { user, referralApplied };
}

function issueSession(state, user) {
  const token = crypto.randomBytes(24).toString('hex');
  user.sessionTokenHash = crypto.createHash('sha256').update(token).digest('hex');
  return token;
}
function authUser(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  return S().users.find(u => u.sessionTokenHash === hash) || null;
}

function publicState(state, user) {
  const friends = state.users.filter(u => u.referredBy === user.id).map(f => ({
    name: f.name, counted: f.referralCounted,
    tasks: tasksProgress(state, f.id),
    earnedFromThem: round2(state.referralEvents
      .filter(e => e.referrerId === user.id && e.referredId === f.id)
      .reduce((s, e) => s + e.amount, 0)),
    joinedAt: f.createdAt,
  }));
  return {
    settings: {
      coinName: state.settings.coinName, appTitle: state.settings.appTitle,
      tagline: state.settings.tagline, announcement: state.settings.announcement,
      maintenance: state.settings.maintenance, withdrawMin: state.settings.withdrawMin,
      joinBonus: state.settings.joinBonus, referralBonus: state.settings.referralBonus,
      commissionPercent: state.settings.commissionPercent,
      botLink: state.settings.botLink || (tg.getBotUsername() ? 'https://t.me/' + tg.getBotUsername() : ''),
      supportLink: state.settings.supportLink || '',
      verify: state.settings.verify, ownerSet: !!ownerId(state),
    },
    me: {
      id: user.id, name: user.name, username: user.username, balance: user.balance,
      totalEarned: user.totalEarned, referralEarnings: user.referralEarnings,
      referralCode: user.referralCode, wallet: user.wallet, verified: user.verified,
      banned: user.banned, isAdmin: isAdminUser(state,user), isOwner: isOwner(state,user),
    },
    mining: miningInfo(state, user),
    tasks: activeTasks(state).map(t => ({ ...t, done: taskDone(state, user.id, t) })),
    tasksProgress: tasksProgress(state, user.id),
    miners: state.miners.filter(m => m.active).sort((a, b) => a.sort - b.sort)
      .map(m => ({ ...m, owned: state.userMiners.filter(um => um.userId === user.id && um.minerId === m.id).length })),
    friends,
    leaderboard: [...state.users].filter(u => !u.banned)
      .sort((a, b) => b.totalEarned - a.totalEarned).slice(0, 50)
      .map(u => ({ name: u.name, totalEarned: u.totalEarned, isMe: u.id === user.id })),
    withdraws: state.withdrawRequests.filter(w => w.userId === user.id)
      .sort((a, b) => b.createdAt - a.createdAt),
    demoMode: !tg.BOT_TOKEN,
  };
}

const fail = (res, code, message) => res.status(code).json({ ok: false, error: message });
function requireUser(req, res) {
  const user = authUser(req);
  if (!user) { fail(res, 401, 'Please open the app again.'); return null; }
  if (user.banned) { fail(res, 403, 'Your account has been banned.'); return null; }
  if (S().settings.maintenance) { fail(res, 503, 'Maintenance in progress. Please try again later.'); return null; }
  return user;
}
const TASKS_GATE_MSG = p =>
  `Complete all tasks first (${p.done}/${p.total} done). Finish every task to unlock this.`;

/* ---------------- public / auth API ---------------- */

app.get('/api/config', (req, res) => {
  const s = S().settings;
  res.json({ ok: true, demoMode: !tg.BOT_TOKEN, appTitle: s.appTitle, tagline: s.tagline,
             coinName: s.coinName, verify: s.verify, maintenance: s.maintenance });
});

// Demo-mode account creation (browser, no BOT_TOKEN). Also used for extra test accounts.
app.post('/api/auth/demo', async (req, res) => {
  if (tg.BOT_TOKEN) return fail(res, 400, 'Demo accounts are disabled. Open the app from Telegram.');
  const { name, refCode } = req.body || {};
  const out = await store.mutate(state => {
    const { user, referralApplied } = createUser(state, { name: (name || 'Miner').slice(0, 40), refCode });
    return { token: issueSession(state, user), referralApplied, state: publicState(state, user) };
  });
  res.json({ ok: true, ...out });
});

// Telegram auth: verify initData HMAC, find or create the user.
app.post('/api/auth/telegram', async (req, res) => {
  const { initData, refCode } = req.body || {};
  const parsed = tg.verifyInitData(initData);
  if (!parsed || !parsed.user || !parsed.user.id) return fail(res, 401, 'Telegram verification failed. Please reopen the app from the bot.');
  const out = await store.mutate(state => {
    let user = state.users.find(u => u.telegramId === String(parsed.user.id));
    let referralApplied = false;
    const startRef = parsed.startParam.startsWith('ref_') ? parsed.startParam.slice(4) : '';
    if (!user) {
      ({ user, referralApplied } = createUser(state, {
        name: [parsed.user.first_name, parsed.user.last_name].filter(Boolean).join(' ') || 'Miner',
        username: parsed.user.username || '',
        telegramId: String(parsed.user.id),
        refCode: refCode || startRef,
      }));
    } else {
      // Existing user opening via a referral link: attach referrer if not set yet.
      if (user.referralCode !== String(parsed.user.id)) user.referralCode = String(parsed.user.id);
      const code = refCode || startRef;
      if (code && !user.referredBy) {
        const referrer = findReferrer(state, code);
        if (referrer && referrer.id !== user.id) {
          user.referredBy = referrer.id;
          referralApplied = true;
          state.referralEvents.push({ id: uid(), referrerId: referrer.id, referredId: user.id, type: 'joined', amount: 0, createdAt: now() });
        }
      }
      maybeCountReferral(state, user);
    }
    return { token: issueSession(state, user), referralApplied, state: publicState(state, user) };
  });
  res.json({ ok: true, ...out });
});

app.get('/api/state', (req, res) => {
  const user = requireUser(req, res); if (!user) return;
  res.json({ ok: true, state: publicState(S(), user) });
});

// Channel-verify gate.
app.post('/api/verify', async (req, res) => {
  const user = requireUser(req, res); if (!user) return;
  const { joined, refCode } = req.body || {};
  const cards = S().settings.verify.cards.filter(c => c.visible);
  if (S().settings.verify.enabled) {
    if (tg.BOT_TOKEN && user.telegramId) {
      for (const card of cards) {
        const chatRef = card.chatId || card.handle;
        if (!chatRef) continue; // not configured by admin yet
        try {
          if (!(await tg.isMember(chatRef, user.telegramId))) {
            return fail(res, 400, `Please join "${card.title}" first, then tap Verify again.`);
          }
        } catch (e) { return fail(res, 502, e.message); }
      }
    } else {
      const joinedIds = Array.isArray(joined) ? joined : [];
      if (cards.some(c => !joinedIds.includes(c.id))) {
        return fail(res, 400, 'Please join all channels first, then tap Verify.');
      }
    }
  }
  const out = await store.mutate(state => {
    const me = state.users.find(u => u.id === user.id);
    // Late referral-code entry (only if not already referred, and not self).
    if (refCode && !me.referredBy) {
      const referrer = findReferrer(state, refCode);
      if (referrer && referrer.id !== me.id) {
        me.referredBy = referrer.id;
        state.referralEvents.push({ id: uid(), referrerId: referrer.id, referredId: me.id, type: 'joined', amount: 0, createdAt: now() });
      }
    }
    me.verified = true;
    maybeCountReferral(state, me);
    return { state: publicState(state, me) };
  });
  res.json({ ok: true, ...out });
});

/* ---------------- user actions ---------------- */

function taskChatRef(task) {
  if (task.chatId) return task.chatId;
  const m = String(task.url || '').match(/t\.me\/([A-Za-z][A-Za-z0-9_]{3,})/);
  if (m && !/bot$/i.test(m[1])) return '@' + m[1];
  return '';
}

app.post('/api/tasks/:id/complete', async (req, res) => {
  const user = requireUser(req, res); if (!user) return;
  // Join tasks: reward only after real Telegram membership is verified.
  const task0 = S().tasks.find(t => t.id === req.params.id && t.active);
  if (task0 && tg.BOT_TOKEN && user.telegramId) {
    const chatRef = taskChatRef(task0);
    if (chatRef) {
      try {
        if (!(await tg.isMember(chatRef, user.telegramId))) {
          return fail(res, 400, `Please join "${task0.title}" first, then tap Check again.`);
        }
      } catch (e) { return fail(res, 502, e.message); }
    } else if (task0.kind === 'join') {
      return fail(res, 400, 'This join task is not configured for verification yet. Please contact support.');
    }
  }
  const out = await store.mutate(state => {
    const me = state.users.find(u => u.id === user.id);
    const task = state.tasks.find(t => t.id === req.params.id && t.active);
    if (!task) return { error: 'Task not found.' };
    if (taskDone(state, me.id, task)) return { error: 'Task already completed.' };
    state.taskCompletions.push({ id: uid(), userId: me.id, taskId: task.id, day: today(), createdAt: now() });
    // Count the referral first so commission also applies to this final task's reward.
    const referralCountedNow = maybeCountReferral(state, me);
    credit(state, me, task.reward, 'task', task.title);
    return { reward: task.reward, referralCountedNow, state: publicState(state, me) };
  });
  if (out.error) return fail(res, 400, out.error);
  res.json({ ok: true, ...out });
});

app.post('/api/mining/start', async (req, res) => {
  const user = requireUser(req, res); if (!user) return;
  const p = tasksProgress(S(), user.id);
  if (!p.allDone) return fail(res, 400, TASKS_GATE_MSG(p));
  const out = await store.mutate(state => {
    const me = state.users.find(u => u.id === user.id);
    if (!me.miningStartedAt || now() >= me.miningStartedAt + state.settings.cycleHours * 3600000) {
      me.miningStartedAt = now();
    }
    return { state: publicState(state, me) };
  });
  res.json({ ok: true, ...out });
});

app.post('/api/mining/claim', async (req, res) => {
  const user = requireUser(req, res); if (!user) return;
  const out = await store.mutate(state => {
    const me = state.users.find(u => u.id === user.id);
    const info = miningInfo(state, me);
    if (!info.started || info.accrued <= 0) return { error: 'Nothing to claim yet.' };
    credit(state, me, info.accrued, 'mining', 'Mining claim');
    // Auto-restart next cycle if tasks are complete; otherwise stop.
    me.miningStartedAt = tasksProgress(state, me.id).allDone ? now() : null;
    return { claimed: info.accrued, state: publicState(state, me) };
  });
  if (out.error) return fail(res, 400, out.error);
  res.json({ ok: true, ...out });
});

app.post('/api/miners/:id/buy', async (req, res) => {
  const user = requireUser(req, res); if (!user) return;
  const out = await store.mutate(state => {
    const me = state.users.find(u => u.id === user.id);
    const miner = state.miners.find(m => m.id === req.params.id && m.active);
    if (!miner) return { error: 'Miner not found.' };
    if (me.balance < miner.price) return { error: `Not enough balance. You need ${miner.price} ${state.settings.coinName}.` };
    me.balance = round2(me.balance - miner.price);
    state.transactions.push({ id: uid(), userId: me.id, type: 'miner_buy', amount: -miner.price, note: miner.name, createdAt: now() });
    state.userMiners.push({ id: uid(), userId: me.id, minerId: miner.id, createdAt: now() });
    return { state: publicState(state, me) };
  });
  if (out.error) return fail(res, 400, out.error);
  res.json({ ok: true, ...out });
});

app.post('/api/profile/wallet', async (req, res) => {
  const user = requireUser(req, res); if (!user) return;
  const wallet = String((req.body || {}).wallet || '').trim().slice(0, 120);
  const out = await store.mutate(state => {
    const me = state.users.find(u => u.id === user.id);
    me.wallet = wallet;
    return { state: publicState(state, me) };
  });
  res.json({ ok: true, ...out });
});

app.post('/api/withdraw', async (req, res) => {
  const user = requireUser(req, res); if (!user) return;
  const p = tasksProgress(S(), user.id);
  if (!p.allDone) return fail(res, 400, TASKS_GATE_MSG(p));
  const amount = Number((req.body || {}).amount);
  const walletIn = String((req.body || {}).wallet || '').trim().slice(0, 120);
  const out = await store.mutate(state => {
    const me = state.users.find(u => u.id === user.id);
    if (walletIn) me.wallet = walletIn;
    if (!me.wallet) return { error: 'Enter your wallet address first.' };
    if (!amount || amount < state.settings.withdrawMin) {
      return { error: `Minimum withdraw is ${state.settings.withdrawMin} ${state.settings.coinName}.` };
    }
    if (amount > me.balance) return { error: 'Amount is more than your balance.' };
    me.balance = round2(me.balance - amount); // hold the funds
    const reqRow = { id: uid(), userId: me.id, amount, wallet: me.wallet, status: 'pending', createdAt: now(), decidedAt: null };
    state.withdrawRequests.push(reqRow);
    state.transactions.push({ id: uid(), userId: me.id, type: 'withdraw_hold', amount: -amount, note: 'Withdraw request', createdAt: now() });
    return { state: publicState(state, me) };
  });
  if (out.error) return fail(res, 400, out.error);
  res.json({ ok: true, ...out });
});

/* ---------------- admin API (PIN protected) ---------------- */

const adminTokens = new Map(); // token -> expiry
const hashPin = pin => crypto.createHash('sha256').update('pin:' + pin).digest('hex');
function pinOk(pin) {
  if (!pin) return false;
  const expected = process.env.ADMIN_PIN ? hashPin(process.env.ADMIN_PIN) : S().adminPinHash;
  if (!expected) return false;
  const a = Buffer.from(hashPin(String(pin)));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function requireAdmin(req, res) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token || !adminTokens.has(token) || adminTokens.get(token) < now()) {
    fail(res, 401, 'Admin login required.');
    return false;
  }
  return true;
}

app.get('/api/admin/status', (req, res) => {
  res.json({ ok: true, pinSet: !!(process.env.ADMIN_PIN || S().adminPinHash) });
});
app.post('/api/admin/setup', async (req, res) => {
  if (process.env.ADMIN_PIN || S().adminPinHash) return fail(res, 400, 'PIN already set.');
  const pin = String((req.body || {}).pin || '');
  if (pin.length < 4) return fail(res, 400, 'PIN must be at least 4 characters.');
  const me = authUser(req);
  await store.mutate(state => {
    state.adminPinHash = hashPin(pin);
    if (me && me.telegramId && !ownerId(state)) state.settings.ownerTelegramId = String(me.telegramId);
  });
  res.json({ ok: true });
});
app.post('/api/admin/login', async (req, res) => {
  if (!pinOk((req.body || {}).pin)) return fail(res, 401, 'Wrong PIN.');
  if (tg.BOT_TOKEN) {
    const me = authUser(req);
    if (!me || !me.telegramId) return fail(res, 403, 'Admin access only.');
    if (!ownerId(S())) {
      // First PIN login claims ownership for this Telegram account.
      await store.mutate(state => { if (!ownerId(state)) state.settings.ownerTelegramId = String(me.telegramId); });
    } else if (!isAdminUser(S(), me)) {
      return fail(res, 403, 'Admin access only.');
    }
  }
  const token = crypto.randomBytes(24).toString('hex');
  adminTokens.set(token, now() + 12 * 3600 * 1000);
  res.json({ ok: true, token });
});

function adminData(state) {
  const users = state.users.map(u => {
    const referrer = state.users.find(x => x.id === u.referredBy);
    return {
      id: u.id, name: u.name, username: u.username, telegramId: u.telegramId,
      referralCode: u.referralCode, balance: u.balance, totalEarned: u.totalEarned,
      referralEarnings: u.referralEarnings, wallet: u.wallet, banned: u.banned,
      verified: u.verified, createdAt: u.createdAt, isAdmin: !!u.isAdmin, isOwner: isOwner(state,u),
      referredByName: referrer ? referrer.name : null, referralCounted: u.referralCounted,
      tasks: tasksProgress(state, u.id),
      mining: miningInfo(state, u),
      referred: state.users.filter(f => f.referredBy === u.id).map(f => ({
        id: f.id, name: f.name, counted: f.referralCounted, tasks: tasksProgress(state, f.id),
        earnedFromThem: round2(state.referralEvents
          .filter(e => e.referrerId === u.id && e.referredId === f.id)
          .reduce((s, e) => s + e.amount, 0)),
      })),
    };
  });
  return {
    stats: {
      totalUsers: state.users.length,
      verifiedUsers: state.users.filter(u => u.verified).length,
      totalBalances: round2(state.users.reduce((s, u) => s + u.balance, 0)),
      pendingWithdraws: state.withdrawRequests.filter(w => w.status === 'pending').length,
      referralsCounted: state.users.filter(u => u.referralCounted).length,
      referralsPending: state.users.filter(u => u.referredBy && !u.referralCounted).length,
      tasksDoneTotal: state.taskCompletions.length,
    },
    users,
    referralEvents: [...state.referralEvents].sort((a, b) => b.createdAt - a.createdAt).slice(0, 200)
      .map(e => ({
        ...e,
        referrerName: (state.users.find(u => u.id === e.referrerId) || {}).name || '?',
        referredName: (state.users.find(u => u.id === e.referredId) || {}).name || '?',
      })),
    withdrawRequests: [...state.withdrawRequests].sort((a, b) => b.createdAt - a.createdAt)
      .map(w => ({ ...w, userName: (state.users.find(u => u.id === w.userId) || {}).name || '?' })),
    tasks: state.tasks, miners: state.miners, settings: state.settings,
    demoMode: !tg.BOT_TOKEN, storeMode: store.mode,
  };
}

app.get('/api/admin/data', (req, res) => {
  if (!requireAdmin(req, res)) return;
  res.json({ ok: true, data: adminData(S()) });
});

// Generic admin mutation endpoint: {action, ...params}
app.post('/api/admin/action', async (req, res) => {
  if (!requireAdmin(req, res)) return;
  const b = req.body || {};
  const out = await store.mutate(state => {
    const user = state.users.find(u => u.id === b.userId);
    switch (b.action) {
      case 'adjustBalance': {
        if (!user) return { error: 'User not found.' };
        const amt = Number(b.amount) || 0;
        user.balance = round2(user.balance + amt);
        state.transactions.push({ id: uid(), userId: user.id, type: 'admin_adjust', amount: amt, note: b.note || 'Admin adjustment', createdAt: now() });
        break;
      }
      case 'ban': if (user) user.banned = !!b.banned; break;
      case 'setVerified': if (user) user.verified = !!b.verified; break;
      case 'resetMining': if (user) user.miningStartedAt = null; break;
      case 'grantMiner': {
        if (!user || !state.miners.some(m => m.id === b.minerId)) return { error: 'User/miner not found.' };
        state.userMiners.push({ id: uid(), userId: user.id, minerId: b.minerId, createdAt: now() });
        break;
      }
      case 'changeReferrer': {
        if (!user) return { error: 'User not found.' };
        const ref = b.referralCode
          ? findReferrer(state, b.referralCode)
          : null;
        if (b.referralCode && (!ref || ref.id === user.id)) return { error: 'Invalid referral code.' };
        user.referredBy = ref ? ref.id : null;
        user.referralCounted = false;
        maybeCountReferral(state, user);
        break;
      }
      case 'deleteUser': {
        state.users = state.users.filter(u => u.id !== b.userId);
        state.taskCompletions = state.taskCompletions.filter(c => c.userId !== b.userId);
        state.userMiners = state.userMiners.filter(c => c.userId !== b.userId);
        break;
      }
      case 'withdrawDecision': {
        const w = state.withdrawRequests.find(x => x.id === b.requestId && x.status === 'pending');
        if (!w) return { error: 'Request not found or already decided.' };
        w.status = b.approve ? 'approved' : 'rejected';
        w.decidedAt = now();
        if (!b.approve) { // refund the hold
          const owner = state.users.find(u => u.id === w.userId);
          if (owner) {
            owner.balance = round2(owner.balance + w.amount);
            state.transactions.push({ id: uid(), userId: owner.id, type: 'withdraw_refund', amount: w.amount, note: 'Withdraw rejected', createdAt: now() });
          }
        }
        break;
      }
      case 'saveTask': {
        const t = b.task || {};
        if (!t.title) return { error: 'Task title required.' };
        if (t.id && state.tasks.some(x => x.id === t.id)) {
          Object.assign(state.tasks.find(x => x.id === t.id), t);
        } else {
          state.tasks.push({ id: uid(), kind: 'custom', url: '', daily: false, active: true,
                             sort: state.tasks.length + 1, ...t });
        }
        break;
      }
      case 'deleteTask': state.tasks = state.tasks.filter(t => t.id !== b.taskId); break;
      case 'saveMiner': {
        const m = b.miner || {};
        if (!m.name) return { error: 'Miner name required.' };
        if (m.id && state.miners.some(x => x.id === m.id)) {
          Object.assign(state.miners.find(x => x.id === m.id), m);
        } else {
          state.miners.push({ id: uid(), active: true, sort: state.miners.length + 1, ...m });
        }
        break;
      }
      case 'deleteMiner': state.miners = state.miners.filter(m => m.id !== b.minerId); break;
      case 'saveSettings': {
        const s = b.settings || {};
        for (const k of ['coinName', 'appTitle', 'tagline', 'botLink', 'supportLink', 'announcement']) {
          if (typeof s[k] === 'string') state.settings[k] = s[k];
        }
        for (const k of ['miningRate', 'cycleHours', 'joinBonus', 'referralBonus', 'commissionPercent', 'withdrawMin']) {
          if (s[k] !== undefined && !isNaN(Number(s[k]))) state.settings[k] = Number(s[k]);
        }
        if (typeof s.maintenance === 'boolean') state.settings.maintenance = s.maintenance;
        if (s.verify) state.settings.verify = { ...state.settings.verify, ...s.verify };
        break;
      }
      case 'setAdmin': {
        const u = state.users.find(x => x.id === b.userId);
        if (!u) return { error: 'User not found.' };
        if (isOwner(state, u)) return { error: 'Owner cannot be changed.' };
        u.isAdmin = !!b.isAdmin;
        break;
      }
      default: return { error: 'Unknown action.' };
    }
    return { data: adminData(state) };
  });
  if (out.error) return fail(res, 400, out.error);
  res.json({ ok: true, data: out.data });
});

app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

/* ---------------- boot ---------------- */
(async () => {
  await store.init();
  // Migration: referral code = Telegram user ID; count any stuck referrals.
  await store.mutate(state => {
    for (const u of state.users) if (u.telegramId) u.referralCode = String(u.telegramId);
    for (const u of state.users) maybeCountReferral(state, u);
  });
  tg.startBot();
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`[app] Mining Mini App running on port ${port} (${tg.BOT_TOKEN ? 'Telegram mode' : 'DEMO mode'})`));
})().catch(e => { console.error('Boot failed:', e); process.exit(1); });
