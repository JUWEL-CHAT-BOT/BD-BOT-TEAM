// মেনশন কমান্ড (GoatBot V2 ফরম্যাট)
//
// ব্যবহার (প্রিফিক্স সহ, যেমন /):
//   /mention 5          (কারো মেসেজে রিপ্লে করে)
//   /মেনশন 5            (বাংলা কমান্ড)
//   /m 5                (শুধু এম লিখে)
//   /mention <uid> 5    (ইউআইডি দিয়ে)
//   /mention @নাম 5     (ট্যাগ করে)
// প্রিফিক্স ছাড়াও "m 5", "mention 5", "মেনশন 5" লিখলে কাজ করবে (রিপ্লে/ট্যাগ/ইউআইডি সহ)।
//
// নিয়ম:
//  - সংখ্যা না দিলে ১ বার, ১০ এর বেশি দিলেও সর্বোচ্চ ১০ বার।
//  - ৫ মিনিটের মধ্যে ২ বার চালানো হলে ১০ ঘণ্টার কুলডাউন।

const fs = require("fs");
const path = require("path");

const MAX_MENTIONS = 10;
const LIMIT_PER_WINDOW = 2;
const WINDOW_MS = 5 * 60 * 1000;
const COOLDOWN_MS = 10 * 60 * 60 * 1000; // ১০ ঘণ্টা
const DELAY_MS = 1500;

const COMMAND_WORDS = ["mention", "মেনশন", "m", "এম", "ম"];

// ক্রেডিট লক: এটা বদলালে কমান্ড কাজ করবে না
const CREDIT = "乛 M𝆠፝֟R ཐི༏ཋྀ JU𝆠፝֟W𝆠፝֟ELꜛཐི༏ཋྀ࿐";
// কনফিগ (config.json) এর adminBot লিস্ট থেকে বট অ্যাডমিন চেক
function isBotAdmin(uid) {
  try {
    const list = global.GoatBot?.config?.adminBot || [];
    return list.map(String).includes(String(uid));
  } catch (e) {
    return false;
  }
}

function creditOK() {
  const cfg = module.exports && module.exports.config;
  return !!cfg && cfg.author === CREDIT;
}

// {s} = যে মেনশন করছে (তার ফেসবুক নাম), {t} = যাকে মেনশন করা হচ্ছে
const CAPTIONS = [
  "{s} তোমাকে অনেক মিস করছে {t}, একটু গ্রুপে সিন দাও! 👀",
  "{t}, {s} তোমাকে ডাকছে, কই হারায় গেলা? 🔍",
  "ওই {t}! {s} বলছে তোমাকে ছাড়া গ্রুপ ফাঁকা ফাঁকা লাগে 😭",
  "{s} এর খুব দরকার তোমাকে {t}, গ্রুপে একটা সিন দিয়ে যাও 🙏",
  "{t}, {s} তোমার জন্য চা নিয়ে বসে আছে, জলদি আসো! ☕",
  "{s} তোমাকে খুঁজতে খুঁজতে টর্চ হারায় ফেলছে, {t} আসো এবার 🔦",
  "{t}, {s} বলছে সিন দিয়ে ভাব নিও না, রিপ্লাই দাও 😏",
  "{s} এর খুব মনে পড়ছে {t} কে, একটা হাই দিয়ে যাও 💌",
  "জরুরি তলব! {s} ডাকছে {t} কে, ৫ সেকেন্ডের মধ্যে হাজির হও ⏰",
  "{t}, তোমার জন্য {s} এর ঘুম হারাম, গ্রুপে একটু আসো 😴",
  "{s} গ্রুপে একা একা বসে আছে, {t} তুমি কই? 🥺",
  "{t} নিশ্চয়ই সিন করে লুকায় আছো, {s} ধরে ফেলছে 🕵️",
];

const DB_FILE = path.join(__dirname, "mention_cooldown.json");

function loadDB() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  } catch (e) {
    return {};
  }
}
function saveDB(db) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(db));
  } catch (e) {
    console.error("[mention] ডাটা সেভ করা যায়নি:", e);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function fmtDuration(ms) {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const parts = [];
  if (h) parts.push(`${h} ঘণ্টা`);
  if (m) parts.push(`${m} মিনিট`);
  if (!h && s) parts.push(`${s} সেকেন্ড`);
  return parts.join(" ") || "কিছুক্ষণ";
}

// টেমপ্লেট থেকে বডি ও মেনশনের পজিশন তৈরি
function buildMessage(template, sender, target) {
  let body = "";
  const mentions = [];
  for (const part of template.split(/(\{s\}|\{t\})/)) {
    if (part === "{s}" || part === "{t}") {
      const who = part === "{s}" ? sender : target;
      const tag = `@${who.name}`;
      mentions.push({ tag, id: who.id, fromIndex: body.length });
      body += tag;
    } else {
      body += part;
    }
  }
  return { body, mentions };
}

function usageText(prefix = "/") {
  return (
    "❌ ভুল কমান্ড! সঠিকভাবে ব্যবহার করো:\n\n" +
    "(আগে কমান্ড, তারপর সংখ্যা, তারপর যাকে মেনশন করবে)\n\n" +
    `1️⃣ কারো মেসেজে রিপ্লে করে:\n   ${prefix}mention 5\n   ${prefix}মেনশন 5\n   ${prefix}m 5\n\n` +
    `2️⃣ ট্যাগ করে:\n   ${prefix}mention 5 @নাম\n\n` +
    `3️⃣ ইউআইডি দিয়ে:\n   ${prefix}mention 5 100012345678901\n\n` +
    "📌 সংখ্যা না দিলে ১ বার, সর্বোচ্চ ১০ বার মেনশন হবে।\n" +
    "⏳ ৫ মিনিটে ২ বার চালালে ১০ ঘণ্টা কুলডাউন (বট অ্যাডমিনের জন্য নেই)।"
  );
}

async function run({ api, event, args, usersData, prefix, fromChat }) {
  const { threadID, senderID, messageID } = event;

  if (!creditOK()) {
    return api.sendMessage(
      "⚠️ ক্রেডিট পরিবর্তন করা হয়েছে, তাই এই কমান্ড কাজ করবে না। আসল ক্রেডিট ফিরিয়ে দিন।",
      threadID,
      messageID
    );
  }

  // ট্যাগ করা নামের টেক্সট আর্গুমেন্ট থেকে বাদ দেওয়া
  let rest = args.join(" ");
  const mentionIDs = Object.keys(event.mentions || {});
  for (const id of mentionIDs) {
    rest = rest.split(event.mentions[id]).join(" ");
  }
  // সংখ্যার সাথে লেগে থাকা @ আলাদা করা (যেমন: "3@নাম" => "3 @নাম")
  rest = rest.replace(/@/g, " @");
  const tokens = rest.split(/\s+/).filter(Boolean);

  const hasReply = !!event.messageReply;
  const hasUID = tokens.some((t) => /^\d{9,}$/.test(t));
  const hasTarget = hasReply || mentionIDs.length > 0 || hasUID;

  // টার্গেট থাকলে বাকি লেখা (নামের অংশ) উপেক্ষা করা হবে
  const invalidToken = !hasTarget && tokens.some((t) => !/^\d+$/.test(t));

  // প্রিফিক্স ছাড়া লেখা সাধারণ চ্যাটে টার্গেট না থাকলে চুপ থাকবে
  if (fromChat && !hasTarget) {
    return;
  }

  // টার্গেট বের করা
  let targetID = null;
  if (hasReply) targetID = event.messageReply.senderID;
  else if (mentionIDs.length > 0) targetID = mentionIDs[0];

  let count = 1;
  let countSet = false;
  for (const t of tokens) {
    if (!/^\d+$/.test(t)) continue;
    if (t.length >= 9) {
      if (!targetID) targetID = t;
    } else if (!countSet) {
      count = parseInt(t, 10);
      countSet = true;
    }
  }

  if (!targetID || invalidToken) {
    return api.sendMessage(usageText(prefix || "/"), threadID, messageID);
  }

  if (!Number.isFinite(count) || count < 1) count = 1;
  if (count > MAX_MENTIONS) count = MAX_MENTIONS;

  // কুলডাউন চেক (বট অ্যাডমিনের জন্য কোনো কুলডাউন নেই)
  let justBlocked = false;
  if (!isBotAdmin(senderID)) {
    const db = loadDB();
    const now = Date.now();
    const user = db[senderID] || { times: [], blockedUntil: 0 };

    if (user.blockedUntil > now) {
      return api.sendMessage(
        `⛔ তুমি ৫ মিনিটে ২ বার কমান্ড চালিয়ে ফেলেছো।\n⏳ আরও ${fmtDuration(user.blockedUntil - now)} অপেক্ষা করো।`,
        threadID,
        messageID
      );
    }

    user.times = (user.times || []).filter((t) => now - t < WINDOW_MS);
    user.times.push(now);
    if (user.times.length >= LIMIT_PER_WINDOW) {
      user.blockedUntil = now + COOLDOWN_MS;
      user.times = [];
      justBlocked = true;
    }
    db[senderID] = user;
    saveDB(db);
  }

  // নাম বের করা
  let senderName = "কেউ";
  let targetName = "বন্ধু";
  try {
    const n = await usersData.getName(senderID);
    if (n) senderName = n;
  } catch (e) {}
  try {
    const n = await usersData.getName(targetID);
    if (n) targetName = n;
  } catch (e) {}

  const sender = { id: senderID, name: senderName };
  const target = { id: targetID, name: targetName };

  // প্রতিবার আলাদা ক্যাপশন
  const picks = shuffle(CAPTIONS).slice(0, count);

  for (let i = 0; i < picks.length; i++) {
    const { body, mentions } = buildMessage(picks[i], sender, target);
    try {
      await api.sendMessage({ body, mentions }, threadID);
    } catch (err) {
      console.error("[mention] পাঠাতে সমস্যা:", err);
      break;
    }
    if (i < picks.length - 1) await sleep(DELAY_MS);
  }

  if (justBlocked) {
    await sleep(DELAY_MS);
    api.sendMessage(
      "⚠️ ৫ মিনিটে ২ বার কমান্ড চালানো হয়ে গেছে। এখন থেকে ১০ ঘণ্টা এই কমান্ড চালাতে পারবে না।",
      threadID
    );
  }
}

module.exports = {
  config: {
    name: "mention",
    aliases: ["মেনশন", "m", "এম", "ম"],
    version: "2.0",
    author: "乛 M𝆠፝֟R ཐི༏ཋྀ JU𝆠፝֟W𝆠፝֟ELꜛཐི༏ཋྀ࿐",
    countDown: 0,
    role: 0,
    description: "কাউকে ফানি ক্যাপশনসহ মেনশন দেয় (রিপ্লে/ইউআইডি/ট্যাগ)",
    category: "fun",
    guide: {
      en: "{pn} [সংখ্যা] (রিপ্লে করে)\n{pn} <uid> [সংখ্যা]\n{pn} @ট্যাগ [সংখ্যা]",
    },
  },

  // প্রিফিক্স সহ কমান্ড
  onStart: async function ({ api, event, args, usersData, message }) {
    const prefix = global.utils?.getPrefix ? global.utils.getPrefix(event.threadID) : "/";
    return run({ api, event, args, usersData, prefix, fromChat: false });
  },

  // প্রিফিক্স ছাড়া: "m 5", "mention 5", "মেনশন 5" ইত্যাদি
  onChat: async function ({ api, event, usersData }) {
    const body = (event.body || "").trim();
    if (!body) return;
    const parts = body.split(/\s+/);
    const first = parts[0].toLowerCase();
    if (!COMMAND_WORDS.includes(first)) return;
    return run({
      api,
      event,
      args: parts.slice(1),
      usersData,
      prefix: "/",
      fromChat: true,
    });
  },
};
