'use strict';
/**
 * Persistence layer.
 * - If DATABASE_URL is set: PostgreSQL (Neon/Supabase free tier). The whole app
 *   state is kept in one JSONB row of the `app_state` table (created automatically
 *   on boot). This keeps the schema migration-free and is plenty for a free-tier
 *   single-instance deployment.
 * - Otherwise: a local data.json file (demo mode; note free hosts wipe the disk
 *   on restart, so use DATABASE_URL for real users).
 * Writes are serialized through a queue so concurrent requests cannot corrupt state.
 */
const fs = require('fs');
const path = require('path');

function defaultState() {
  return {
    settings: {
      coinName: 'MINE',
      appTitle: 'USDT Earn',
      tagline: 'TASK • EARN • WITHDRAW',
      miningRate: 300,          // coins per hour (base)
      cycleHours: 8,
      joinBonus: 250,           // to the new user, immediately
      referralBonus: 500,       // to referrer, only after friend completes ALL tasks
      commissionPercent: 10,    // of friend's earnings, after referral counts
      withdrawMin: 10000,
      botLink: '',              // e.g. https://t.me/YourBot
      announcement: '',
      maintenance: false,
      verify: {
        enabled: true,
        welcomeTitle: 'Welcome!',
        welcomeText: 'Join our official channel, support group & sponsor channel to continue.',
        buttonText: 'Verify Now',
        footerText: 'Your data is fully secure — only join status is verified',
        cards: [
          { id: 'channel', title: 'Join Our Channel', handle: '', link: '', chatId: '', visible: true },
          { id: 'group', title: 'Join Support Group', handle: '', link: '', chatId: '', visible: true },
          { id: 'sponsor', title: 'Sponsor Channel', handle: '', link: '', chatId: '', visible: true },
        ],
      },
    },
    users: [],            // {id, telegramId, name, username, referralCode, referredBy, referralCounted,
                          //  balance, totalEarned, referralEarnings, wallet, banned, verified,
                          //  miningStartedAt, sessionTokenHash, createdAt}
    tasks: [
      { id: 't1', title: 'Join Telegram Channel', description: 'Join our official Telegram channel', reward: 500, kind: 'join', url: '', daily: false, active: true, sort: 1 },
      { id: 't2', title: 'Watch Ad', description: 'Watch a short ad to earn', reward: 200, kind: 'ad', url: '', daily: false, active: true, sort: 2 },
      { id: 't3', title: 'Visit Website', description: 'Visit our website', reward: 200, kind: 'visit', url: '', daily: false, active: true, sort: 3 },
    ],
    taskCompletions: [],  // {id, userId, taskId, day, createdAt}
    miners: [
      { id: 'm1', name: 'Starter Miner', price: 1000, rate: 50, active: true, sort: 1 },
      { id: 'm2', name: 'Pro Miner', price: 5000, rate: 300, active: true, sort: 2 },
      { id: 'm3', name: 'Elite Miner', price: 20000, rate: 1500, active: true, sort: 3 },
      { id: 'm4', name: 'Royal Miner', price: 50000, rate: 5000, active: true, sort: 4 },
    ],
    userMiners: [],       // {id, userId, minerId, createdAt}
    referralEvents: [],   // {id, referrerId, referredId, type, amount, createdAt}
    transactions: [],     // {id, userId, type, amount, note, createdAt}
    withdrawRequests: [], // {id, userId, amount, wallet, status, createdAt, decidedAt}
    adminPinHash: null,   // set on first run if ADMIN_PIN env is absent
  };
}

class Store {
  constructor() {
    this.state = defaultState();
    this.mode = 'file';
    this.pool = null;
    this.file = path.join(__dirname, '..', 'data.json');
    this.queue = Promise.resolve();
  }

  async init() {
    const url = process.env.DATABASE_URL;
    if (url) {
      const { Pool } = require('pg');
      this.pool = new Pool({
        connectionString: url,
        ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false },
      });
      await this.pool.query(
        'CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT now())'
      );
      const res = await this.pool.query('SELECT data FROM app_state WHERE id = 1');
      if (res.rows.length) {
        this.state = Object.assign(defaultState(), res.rows[0].data);
      } else {
        await this.persistNow();
      }
      this.mode = 'postgres';
      console.log('[store] PostgreSQL mode (DATABASE_URL set) — data is persistent.');
    } else {
      try {
        if (fs.existsSync(this.file)) {
          this.state = Object.assign(defaultState(), JSON.parse(fs.readFileSync(this.file, 'utf8')));
        }
      } catch (e) {
        console.error('[store] Could not read data.json, starting fresh:', e.message);
      }
      this.mode = 'file';
      console.log('[store] Local JSON file mode (no DATABASE_URL) — demo only, set DATABASE_URL for real users.');
    }
    return this.state;
  }

  async persistNow() {
    if (this.mode === 'postgres') {
      await this.pool.query(
        'INSERT INTO app_state (id, data, updated_at) VALUES (1, $1, now()) ' +
        'ON CONFLICT (id) DO UPDATE SET data = $1, updated_at = now()',
        [JSON.stringify(this.state)]
      );
    } else {
      fs.writeFileSync(this.file, JSON.stringify(this.state));
    }
  }

  /** Serialize a mutation + persist. fn(state) may return a value. */
  mutate(fn) {
    const run = async () => {
      const out = fn(this.state);
      await this.persistNow();
      return out;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }
}

module.exports = { Store, defaultState };
