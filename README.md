# ⛏️ Mining Mini App (Telegram)

Telegram Mining Mini App + Admin Panel. একটাই সার্ভিস — ফ্রি হোস্টিংয়ে চলবে।
শুধু নিজের **BOT_TOKEN** বসালেই লাইভ।

**Features:** Channel-verify onboarding (Join → Verify → Earn), Mining (300/hour, 8h cycle, Claim),
Tasks, Miners shop, Referral (বন্ধু সব টাস্ক শেষ করলে তবেই count + bonus + 10% commission),
Leaderboard, Profile + Withdraw request, আর বাংলায় সম্পূর্ণ Admin Panel
(কে কাকে রেফার করেছে, ব্যালেন্স, ব্যান, withdraw অনুমোদন, টাস্ক/মাইনার/সেটিংস — সব কন্ট্রোল)।

> ⚠️ **Withdraw নিয়ে সৎ নোট:** অ্যাপ নিজে কোনো আসল টাকা/ক্রিপ্টো ধরে না বা পাঠায় না।
> ইউজার withdraw চাইলে অ্যাডমিন প্যানেলে অনুরোধ আসবে; আপনি অনুমোদন দিয়ে **নিজে** তার
> ওয়ালেটে ক্রিপ্টো পাঠাবেন। পেমেন্টের দায়িত্ব সম্পূর্ণ আপনার।

---

## 🚀 ফ্রি ডিপ্লয় গাইড (ধাপে ধাপে)

### ধাপ ১ — ফ্রি ডাটাবেস (Neon)
1. https://neon.tech এ ফ্রি অ্যাকাউন্ট খুলুন → নতুন Project বানান।
2. Dashboard থেকে **Connection string** কপি করুন (দেখতে এমন: `postgresql://user:pass@host/db?sslmode=require`)।
   এটাই আপনার `DATABASE_URL`।
   *(Supabase দিয়েও হবে: supabase.com → Project → Settings → Database → Connection string URI)*

### ধাপ ২ — ফ্রি হোস্টিং (Render)
1. এই ফোল্ডারটা GitHub-এ তুলুন (নতুন repository বানিয়ে সব ফাইল আপলোড করুন)।
2. https://render.com এ ফ্রি অ্যাকাউন্ট খুলুন → **New → Blueprint** → আপনার GitHub repo সিলেক্ট করুন।
   `render.yaml` থাকায় সার্ভিস নিজে নিজে তৈরি হবে। *(Blueprint না হলে: New → Web Service →
   Build: `npm install`, Start: `npm start`, Plan: Free)*
3. সার্ভিসের **Environment** ট্যাবে এই ভ্যারিয়েবলগুলো বসান:
   | Key | Value |
   |---|---|
   | `DATABASE_URL` | ধাপ ১-এর connection string |
   | `ADMIN_PIN` | আপনার পছন্দের অ্যাডমিন PIN (যেমন 123456 — শক্ত কিছু দিন) |
   | `BOT_TOKEN` | ধাপ ৩-এর টোকেন (এখন খালি রাখলেও চলবে, পরে বসালে হবে) |
   | `APP_URL` | আপনার Render URL, যেমন `https://mining-mini-app.onrender.com` |
4. Deploy শেষ হলে URL খুলে দেখুন — অ্যাপ চলবে।

> 💤 Render ফ্রি প্ল্যানে সার্ভিস কিছুক্ষণ ব্যবহার না হলে ঘুমিয়ে যায়; প্রথম খুলতে ~৩০–৫০ সেকেন্ড লাগতে পারে।
> ইউজার বাড়লে পেইড প্ল্যানে গেলেই এটা থাকবে না।

### ধাপ ৩ — Telegram বট (BotFather)
1. Telegram-এ **@BotFather** খুলুন → `/newbot` → নাম ও username দিন।
2. BotFather একটা **token** দেবে — সেটাই `BOT_TOKEN`। Render-এর Environment-এ বসিয়ে
   সার্ভিসটা **Restart/Redeploy** করুন। ব্যস — বট চালু!
3. বটে `/start` দিলে "Open Mining App" বাটন আসবে, আর মেনু বাটনেও অ্যাপ বসে যাবে (APP_URL ঠিক থাকলে)।
4. (ঐচ্ছিক, সুন্দর দেখাতে) BotFather → `/setmenubutton` দিয়েও একই URL বসাতে পারেন।

### ধাপ ৪ — চ্যানেল Verify সেটআপ
1. অ্যাপ খুলুন → উপরের 🛡️ আইকন → PIN দিয়ে অ্যাডমিন প্যানেলে ঢুকুন।
2. **Verify স্ক্রিন সেটিংস**-এ তিনটা কার্ডে নিজের চ্যানেল/গ্রুপের নাম, handle (@YourChannel)
   আর জয়েন লিংক (https://t.me/YourChannel) বসিয়ে সেভ করুন।
3. **আসল জয়েন-যাচাইয়ের জন্য:** আপনার বটকে ওই চ্যানেল/গ্রুপগুলোতে **Admin** করুন।
   তাহলেই Verify চাপলে সত্যিকারের membership check হবে। (বট অ্যাডমিন না হলে যাচাই ব্যর্থ হবে।)
4. **সাধারণ সেটিংস**-এ বট লিংক (`https://t.me/YourBot`) বসান — তাহলে invite লিংক ঠিকমতো তৈরি হবে।
5. কয়েনের নাম, মাইনিং স্পিড, বোনাস, টাস্ক, মাইনার — সব অ্যাডমিন প্যানেল থেকেই বদলাতে পারবেন।

---

## 🛡️ অ্যাডমিন প্যানেল
অ্যাপের উপরের ডানদিকের 🛡️ আইকনে ক্লিক → PIN দিন।
`ADMIN_PIN` env না দিলে প্রথমবার প্যানেল খুললেই PIN সেট করতে বলবে।

প্যানেলে যা যা পারবেন: ড্যাশবোর্ড পরিসংখ্যান, সব ইউজার (কে কয়জনকে কাকে কাকে রেফার করেছে,
কার টাস্ক কয়টা শেষ, কার থেকে কত আয়), ব্যালেন্স যোগ/কাটা, ব্যান/আনব্যান, রেফারার বদল,
ফ্রি মাইনার, মাইনিং রিসেট, verify রিসেট, ইউজার মোছা, রেফারেল ইতিহাস,
withdraw অনুমোদন/বাতিল, টাস্ক ও মাইনার তৈরি/সম্পাদনা, Verify স্ক্রিন সেটিংস,
কয়েনের নাম/স্পিড/বোনাস/কমিশন/ঘোষণা/মেইনটেন্যান্স — সব।

## 💻 লোকালে চালানো (টেস্ট)
```bash
npm install
npm start          # http://localhost:3000 — ডেমো মোড (BOT_TOKEN ছাড়া)
```
`BOT_TOKEN` না থাকলে ব্রাউজারে ডেমো অ্যাকাউন্ট অটো তৈরি হয়। `DATABASE_URL` না থাকলে
ডাটা `data.json` ফাইলে থাকে (শুধু টেস্টের জন্য — ফ্রি হোস্টিংয়ে ডিস্ক মুছে যায়, তাই
আসল ইউজারের জন্য অবশ্যই `DATABASE_URL` দিন)।

## 🔧 Environment Variables
| Key | দরকার? | বিবরণ |
|---|---|---|
| `BOT_TOKEN` | লাইভের জন্য হ্যাঁ | BotFather থেকে পাওয়া টোকেন। না থাকলে ডেমো মোড। |
| `DATABASE_URL` | হ্যাঁ (আসল ইউজার) | Neon/Supabase PostgreSQL connection string |
| `ADMIN_PIN` | ঐচ্ছিক | অ্যাডমিন PIN। না দিলে প্রথমবার সেট করতে হবে। |
| `APP_URL` | হ্যাঁ | অ্যাপের পাবলিক URL (বট বাটন + invite লিংকের জন্য) |
| `PORT` | অটো | হোস্টিং নিজে দেয়; লোকালে ডিফল্ট 3000 |

## 📁 ফাইল পরিচিতি
- `server.js` — ব্যাকএন্ড API + সব নিয়ম (রেফারেল, টাস্ক গেট, মাইনিং, অ্যাডমিন)
- `src/store.js` — ডাটাবেস (PostgreSQL / লোকাল JSON ফলব্যাক)
- `src/telegram.js` — Telegram auth (initData যাচাই), membership check, বট
- `public/` — অ্যাপের ডিজাইন (English UI + বাংলা অ্যাডমিন প্যানেল)
- `render.yaml` — Render-এ এক-ক্লিক ফ্রি ডিপ্লয়

**Vercel/Railway নোট:** Railway-তেও একইভাবে চলবে (Start: `npm start`, env vars বসান)।
Vercel serverless — বট polling-এর জন্য উপযুক্ত নয়, তাই Render/Railway-ই ভালো।
