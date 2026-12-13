'use strict';
/** Telegram helpers: WebApp initData verification, membership checks, bot polling. */
const crypto = require('crypto');

const BOT_TOKEN = process.env.BOT_TOKEN || '';
const APP_URL = (process.env.APP_URL || '').replace(/\/$/, '');

/** Verify Telegram WebApp initData HMAC. Returns parsed {user, startParam} or null. */
function verifyInitData(initData) {
  if (!BOT_TOKEN || !initData) return null;
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash) return null;
    params.delete('hash');
    const pairs = [...params.entries()].sort(([a], [b]) => a.localeCompare(b));
    const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join('\n');
    const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
    const computed = crypto.createHmac('sha256', secret).update(dataCheckString).digest('hex');
    const a = Buffer.from(computed);
    const b = Buffer.from(hash);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const authDate = Number(params.get('auth_date') || 0);
    if (authDate && Date.now() / 1000 - authDate > 86400) return null; // stale (>24h)
    return {
      user: JSON.parse(params.get('user') || '{}'),
      startParam: params.get('start_param') || '',
    };
  } catch {
    return null;
  }
}

async function botApi(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  return res.json();
}

/**
 * Check membership for one verify card. chatRef is a chat id (-100...) or @username
 * configured by admin. Returns true/false, or throws with a readable message.
 * NOTE: the bot must be an admin in the channel/group for this to work.
 */
async function isMember(chatRef, telegramUserId) {
  const data = await botApi('getChatMember', { chat_id: chatRef, user_id: telegramUserId });
  if (!data.ok) {
    throw new Error(`Membership check failed for ${chatRef}: ${data.description || 'unknown error'}. Make sure the bot is an admin there.`);
  }
  const status = data.result && data.result.status;
  return ['creator', 'administrator', 'member'].includes(status);
}

let botUsername = '';
/** Fetch and cache the bot's username via getMe (for referral links). */
async function fetchBotUsername() {
  if (!BOT_TOKEN || botUsername) return botUsername;
  try {
    const r = await botApi('getMe', {});
    if (r.ok && r.result && r.result.username) {
      botUsername = r.result.username;
      console.log('[bot] Bot username detected: @' + botUsername);
    }
  } catch (e) { console.warn('[bot] getMe failed:', e.message); }
  return botUsername;
}
function getBotUsername() { return botUsername; }

/** Long-polling bot: /start [ref_CODE] replies with a Web App button. */
function startBot() {
  if (!BOT_TOKEN) {
    console.log('[bot] BOT_TOKEN not set — demo mode, Telegram bot features are OFF.');
    return;
  }
  console.log('[bot] BOT_TOKEN set — Telegram bot polling started.');
  fetchBotUsername();
  if (APP_URL) {
    botApi('setChatMenuButton', {
      menu_button: { type: 'web_app', text: 'Open App', web_app: { url: APP_URL } },
    }).then(r => { if (!r.ok) console.warn('[bot] setChatMenuButton:', r.description); })
      .catch(e => console.warn('[bot] setChatMenuButton failed:', e.message));
  } else {
    console.warn('[bot] APP_URL not set — set it so the bot button opens the mini app.');
  }
  let offset = 0;
  (async function poll() {
    for (;;) {
      try {
        const data = await botApi('getUpdates', { offset, timeout: 25, allowed_updates: ['message'] });
        if (data.ok) {
          for (const upd of data.result) {
            offset = upd.update_id + 1;
            const msg = upd.message;
            if (!msg || !msg.text || !msg.text.startsWith('/start')) continue;
            const param = msg.text.split(' ')[1] || '';
            const ref = param.startsWith('ref_') ? param.slice(4) : '';
            const url = APP_URL + (ref ? `/?ref=${encodeURIComponent(ref)}` : '/');
            await botApi('sendMessage', {
              chat_id: msg.chat.id,
              text: 'Welcome! Tap the button below to open the mining app. ⛏️',
              reply_markup: {
                inline_keyboard: [
                  [{ text: '⛏️ Open Mining App', web_app: { url } }],
                  [{ text: '📢 Need Promotion', url: 'https://t.me/Pepe_Horizon_Support' }],
                ],
              },
            }).catch(() => {});
          }
        }
      } catch (e) {
        console.warn('[bot] polling error:', e.message);
        await new Promise(r => setTimeout(r, 3000));
      }
    }
  })();
}

module.exports = { BOT_TOKEN, APP_URL, verifyInitData, isMember, startBot, getBotUsername };
