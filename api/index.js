// server.ts
import "dotenv/config";
import express from "express";
import crypto3 from "node:crypto";
import path3 from "node:path";
import fs3 from "node:fs";

// server/store.ts
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
var REFERRAL_INVITER_REWARD_PTS = 15;
var REFERRAL_INVITER_REWARD_XP = 25;
var REFERRAL_INVITEE_REWARD_PTS = 10;
var REFERRAL_INVITEE_REWARD_XP = 15;
function generateReferralCode(uid) {
  const hash = crypto.createHash("sha256").update(`steamdrop-ref:${uid}`).digest("hex").slice(0, 8).toUpperCase();
  return `SD${hash}`;
}
var IS_SERVERLESS = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY
);
var DATA_DIR = IS_SERVERLESS ? path.join("/tmp", "steamdrop-data") : path.resolve(process.cwd(), ".data");
var DB_PATH = path.join(DATA_DIR, "steamdrop.json");
var SECRETS_PATH = path.join(DATA_DIR, ".secrets.json");
function ensureDataDir() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 448 });
    }
  } catch {
  }
}
function loadOrCreateSecrets() {
  ensureDataDir();
  try {
    if (fs.existsSync(SECRETS_PATH)) {
      const raw = fs.readFileSync(SECRETS_PATH, "utf8");
      return JSON.parse(raw);
    }
  } catch {
  }
  const generated = {
    sessionSecret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"),
    encryptionKeyHex: process.env.CRED_ENCRYPTION_KEY || crypto.randomBytes(32).toString("hex")
  };
  try {
    fs.writeFileSync(SECRETS_PATH, JSON.stringify(generated, null, 2), { mode: 384 });
  } catch {
  }
  return generated;
}
var SECRETS = loadOrCreateSecrets();
function hashPassword(password, existingSalt) {
  const salt = existingSalt || crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return { hash: derived, salt };
}
function verifyPassword(password, expectedHash, salt) {
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, "hex");
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}
function encryptCredential(plaintext) {
  const key = Buffer.from(SECRETS.encryptionKeyHex, "hex");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}
function decryptCredential(envelope) {
  if (!envelope) return "";
  const parts = envelope.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") return "";
  const key = Buffer.from(SECRETS.encryptionKeyHex, "hex");
  const iv = Buffer.from(parts[1], "base64");
  const tag = Buffer.from(parts[2], "base64");
  const data = Buffer.from(parts[3], "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}
function signSessionToken(uid) {
  const payload = Buffer.from(JSON.stringify({ uid, exp: Date.now() + 1e3 * 60 * 60 * 24 * 14 })).toString("base64url");
  const sig = crypto.createHmac("sha256", SECRETS.sessionSecret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}
function verifySessionToken(token) {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = crypto.createHmac("sha256", SECRETS.sessionSecret).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!parsed.uid || Date.now() > parsed.exp) return null;
    return parsed.uid;
  } catch {
    return null;
  }
}
function levelFromXp(xp) {
  return Math.max(1, Math.floor(xp / 100) + 1);
}
function sanitizeUser(u) {
  return {
    id: u.id,
    email: u.email,
    username: u.username,
    displayName: u.displayName || "",
    avatarUrl: u.avatarUrl || "",
    xp: u.xp,
    level: levelFromXp(u.xp),
    points: u.points,
    plan: u.plan,
    planUntil: u.planUntil,
    role: u.role,
    nameColor: u.nameColor,
    badge: u.badge,
    bio: u.bio,
    createdAt: u.createdAt,
    unlocksToday: u.unlocksToday,
    spinsToday: u.spinsDate === (/* @__PURE__ */ new Date()).toISOString().slice(0, 10) ? u.spinsToday ?? 0 : 0,
    storeAdsToday: u.storeAdsDate === (/* @__PURE__ */ new Date()).toISOString().slice(0, 10) ? u.storeAdsToday ?? 0 : 0,
    referralCode: u.referralCode || generateReferralCode(u.id),
    referredBy: u.referredBy || null,
    referralsCount: u.referralsCount ?? 0,
    referralPointsEarned: u.referralPointsEarned ?? 0
  };
}
function createInitialState() {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const makeLeader = (id, username, xp, role, nameColor, badge, plan) => {
    const randomPass = crypto.randomBytes(24).toString("hex");
    const { hash, salt } = hashPassword(randomPass);
    return {
      id,
      email: `${id}@community.steamdrop.local`,
      username,
      passwordHash: hash,
      salt,
      xp,
      points: 120,
      plan,
      planUntil: null,
      role,
      nameColor,
      badge,
      bio: "Verified Steam Family community contributor.",
      createdAt: "2025-03-10T12:00:00.000Z",
      disabled: false,
      unlocksToday: 0,
      unlocksDate: now.slice(0, 10),
      isSeededLeader: true
    };
  };
  const leaders = [
    makeLeader("owner-omar", "Omar", 71189, "admin", "#F5B942", "crown", "pro"),
    makeLeader("lead-aryose", "ARYOSE", 38716, "user", "#38BDF8", "medal", "pro"),
    makeLeader("lead-khaled", "KHALED", 30841, "user", "#F8FAFC", "star", "premium"),
    makeLeader("lead-sinjo", "SINJO", 27286, "user", "#E2E8F0", "", "free"),
    makeLeader("lead-chifou", "Chifou", 19244, "user", "#F5B942", "diamond", "pro"),
    makeLeader("lead-pitfall", "Pitfall", 16624, "user", "#E2E8F0", "", "free"),
    makeLeader("lead-oned", "ONED", 10811, "user", "#E2E8F0", "", "free"),
    makeLeader("lead-hirmano", "Hirmano", 9555, "mod", "#4ADE80", "bolt", "pro"),
    makeLeader("lead-limited", "Limited", 8097, "user", "#E2E8F0", "", "free"),
    makeLeader("lead-zwyyyyx", "zwyyyyx", 6521, "user", "#E2E8F0", "", "free")
  ];
  const giveaways = [
    {
      id: "gw-tg-drop",
      title: "Steam Family Pro Membership Giveaway",
      description: "Join our Telegram channel @omarr_rr1, message or check the pinned post for the entry code, and enter for a full year of Pro.",
      prize: "1-Year Pro VIP",
      status: "active",
      maxEntries: 500,
      entries: ["lead-aryose", "lead-khaled"],
      endsAt: "Jan 30, 2027",
      taskLabel: "Join Telegram @omarr_rr1 & enter the code",
      taskUrl: "https://t.me/omarr_rr1",
      secretCodeHash: null,
      requiresCode: false,
      winner: null
    },
    {
      id: "gw-re-requiem",
      title: "Resident Evil Requiem Offline",
      description: "Resident Evil Requiem Offline Activation giveaway. Winner receives verified Steam offline access details via Telegram.",
      prize: "Offline Activation",
      status: "ended",
      maxEntries: 1e4,
      entries: Array.from({ length: 30 }, (_, i) => `u-${i}`),
      endsAt: "Aug 20, 2026",
      taskLabel: "Join Telegram Channel And Write The Code Below",
      taskUrl: "https://t.me/omarr_rr1",
      secretCodeHash: null,
      requiresCode: true,
      winner: "belkxcem"
    },
    {
      id: "gw-ac-shadows",
      title: "Assassin's Creed Shadows",
      description: "Assassin's Creed Shadows Offline Activation giveaway. Delivered privately to the selected winner.",
      prize: "Assassin's Creed...",
      status: "ended",
      maxEntries: 1e3,
      entries: Array.from({ length: 19 }, (_, i) => `u-${i}`),
      endsAt: "Jul 7, 2026",
      taskLabel: "Open the link and copy the code",
      taskUrl: "https://t.me/omarr_rr1",
      secretCodeHash: null,
      requiresCode: true,
      winner: "Gandraft"
    }
  ];
  const products = [
    {
      id: "prod-dayz",
      title: "DAYZ Steam Account [offline]",
      category: "Steam Account",
      pricePoints: 100,
      inStock: false,
      stockCount: 0,
      rating: 0,
      gradient: "from-slate-600/70 via-slate-800 to-slate-950",
      tag: "DAYZ",
      description: "Restocked periodically via @omarr_rr1 on Telegram."
    },
    {
      id: "prod-badge-pack",
      title: "Custom Profile Badge Pack",
      category: "Cosmetic",
      pricePoints: 40,
      inStock: true,
      stockCount: 50,
      rating: 4.8,
      gradient: "from-teal-500/40 via-slate-800 to-indigo-900",
      tag: "BADGE",
      description: "Unlock extra profile flair badges displayed on comments and leaderboard."
    },
    {
      id: "prod-pro-voucher",
      title: "Pro VIP Telegram Order Pass",
      category: "VIP Upgrade",
      pricePoints: 250,
      inStock: true,
      stockCount: 25,
      rating: 5,
      gradient: "from-amber-500/40 via-slate-800 to-blue-950",
      tag: "VIP",
      description: "Reserve a Pro upgrade or buy directly via Telegram t.me/omarr_rr1 for $2.99/month."
    }
  ];
  return {
    users: [],
    drops: [],
    comments: [],
    giveaways,
    products,
    messages: [],
    notifications: [],
    redeemCodes: [
      {
        code: "WELCOME-XP",
        rewardPlan: "points",
        pointsBonus: 25,
        durationDays: 0,
        maxUses: 1e3,
        usedBy: []
      },
      ...getSeededSubscriptionCodes()
    ],
    adSessions: [],
    planGrants: getSeededPlanGrants(),
    referrals: [],
    config: {
      telegramUrl: "https://t.me/omarr_rr1",
      telegramHandle: "@omarr_rr1",
      dailyFreeUnlockLimit: 5,
      autoDisableReportThreshold: 5,
      memberCountOffset: 0,
      announcement: "",
      maintenanceMode: false
    }
  };
}
function getSeededPlanGrants() {
  return [
    {
      email: "mouhebmouheb121@gmail.com",
      plan: "pro",
      pointsBonus: 1e3,
      durationDays: 365,
      appliedAt: null
    }
  ];
}
var OWNER_EMAIL = (process.env.OWNER_EMAIL || "omar56417943@gmail.com").trim().toLowerCase();
var ADMIN_EMAILS = Array.from(/* @__PURE__ */ new Set([OWNER_EMAIL, "mouhebmouheb121@gmail.com"]));
function isOwnerUser(user) {
  if (!user || user.isSeededLeader) return false;
  return ADMIN_EMAILS.includes(user.email.toLowerCase());
}
function hashRedeemCode(raw) {
  const normalized = raw.trim().toUpperCase().replace(/\s+/g, "");
  return crypto.createHash("sha256").update(normalized).digest("hex");
}
function maskRedeemCode(code) {
  const parts = code.split("-");
  if (parts.length >= 4) {
    return `${parts[0]}-${parts[1]}-\u2022\u2022\u2022\u2022-${parts[parts.length - 1]}`;
  }
  return `\u2022\u2022\u2022\u2022-${code.slice(-4)}`;
}
var CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function randomCodeGroup(len = 4) {
  const bytes = crypto.randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}
function generateRedeemCodeString(plan) {
  const prefix = plan === "pro" ? "PRO" : plan === "premium" ? "PRM" : "PTS";
  return `SD-${prefix}-${randomCodeGroup(4)}-${randomCodeGroup(4)}-${randomCodeGroup(4)}`;
}
function getSeededSubscriptionCodes() {
  const proHashes = [
    "a540184b68b1b74c5584948a3f9353d46e94054e68e3d67ba6124138cf29c227",
    "1327cc27fcc126458ae76d9c82d5f15f54c1ede5d0e665b65b3f148d6049a31d",
    "13ba02d09f59d07a9d9e68a38404f30ee61096b1b190b3b31d0e281c5478069c",
    "890f8b1d84786c6716a6e172dbd95dbedf1daa7d46851120981650a9ea94f967",
    "85f20b88d96b750134fc2bbc9d00d0c6404f707c1175ded60cefe9134c574a0d",
    "17b35a0eeac1cb9e33b992c13e12805bba49e4e8c9cb4be242322570291e060a",
    "e15433b21c7d3adc33528bdfeccfd3162dabf5d642ac0c1d15d052896ae5c9ee",
    "745514e47b01e9c910e3ee6d1f525dd02a2566351254b570c0e2163bef0a28a1",
    "125f9ed18b7bc9d0136c0258e431533d26208ccbbb7ec6db95d94ddc1f0336d4",
    "bdf1cfba9665d26436222522af32f643a197797670d390da83712cc8e703e2c4"
  ];
  const premiumHashes = [
    "81f9f99a09494d85e558590a31fe264567c071f22a4247e99f5bb86dcef21008",
    "c750645905d814815bd29578ab6b9d17906fce6c5e5e8a57dfd4dec4e1dcadb9",
    "da38383dcaf98356d3b740cb482424ca6b4787dcbb6d32993495a4f4e7c291a5",
    "22f75e299fc165d532713ba0b70bf3a856f20ab287fda4a3578ae6775fc54c1d",
    "2d296a53700a6171256face0e818b9cad527ce11059cc881eba6c51a72bba71b"
  ];
  return [
    ...proHashes.map((codeHash, i) => ({
      id: `rc-pro-${i + 1}`,
      codeHash,
      preview: `SD-PRO-\u2022\u2022\u2022\u2022-SEED${i + 1}`,
      label: "Initial Pro Pack",
      createdAt: "2026-12-19T10:37:00.000Z",
      rewardPlan: "pro",
      pointsBonus: 1e3,
      durationDays: 365,
      maxUses: 1,
      usedBy: []
    })),
    ...premiumHashes.map((codeHash, i) => ({
      id: `rc-prm-${i + 1}`,
      codeHash,
      preview: `SD-PRM-\u2022\u2022\u2022\u2022-SEED${i + 1}`,
      label: "Initial Premium Pack",
      createdAt: "2026-12-19T10:37:00.000Z",
      rewardPlan: "premium",
      pointsBonus: 0,
      durationDays: 30,
      maxUses: 1,
      usedBy: []
    }))
  ];
}
function ensureSeededRedeemCodes(db) {
  if (!Array.isArray(db.redeemCodes)) {
    db.redeemCodes = createInitialState().redeemCodes;
    return true;
  }
  let changed = false;
  for (const seeded of getSeededSubscriptionCodes()) {
    const existing = db.redeemCodes.find((c) => c.codeHash === seeded.codeHash);
    if (!existing) {
      db.redeemCodes.push({ ...seeded, usedBy: [] });
      changed = true;
    } else if (!existing.id || !existing.preview) {
      existing.id = existing.id || seeded.id;
      existing.preview = existing.preview || seeded.preview;
      existing.label = existing.label || seeded.label;
      existing.createdAt = existing.createdAt || seeded.createdAt;
      changed = true;
    }
  }
  return changed;
}
function applyPendingPlanGrants(db, targetUser) {
  if (!Array.isArray(db.planGrants) || db.planGrants.length === 0) return false;
  let changed = false;
  const candidates = targetUser ? [targetUser] : db.users;
  for (const grant of db.planGrants) {
    if (grant.appliedAt) continue;
    const match = candidates.find(
      (u) => !u.disabled && !u.isSeededLeader && u.email.toLowerCase() === grant.email.toLowerCase()
    );
    if (!match) continue;
    match.plan = grant.plan;
    match.planUntil = new Date(Date.now() + grant.durationDays * 864e5).toISOString();
    match.points += grant.pointsBonus;
    grant.appliedAt = (/* @__PURE__ */ new Date()).toISOString();
    db.notifications.unshift({
      id: newId("n"),
      uid: match.id,
      title: `${grant.plan.toUpperCase()} VIP Plan Activated!`,
      body: `Your ${grant.plan.toUpperCase()} membership ($2.99/month) is now active for ${grant.durationDays} days with +${grant.pointsBonus} points.`,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      read: false
    });
    changed = true;
  }
  return changed;
}
function ensureSeededPlanGrants(db) {
  if (!Array.isArray(db.planGrants)) {
    db.planGrants = getSeededPlanGrants();
    return true;
  }
  let changed = false;
  for (const seeded of getSeededPlanGrants()) {
    if (!db.planGrants.some((g) => g.email.toLowerCase() === seeded.email.toLowerCase())) {
      db.planGrants.push({ ...seeded });
      changed = true;
    }
  }
  return changed;
}
var cachedDb = null;
var cachedDbMtimeMs = 0;
function getDb() {
  ensureDataDir();
  if (fs.existsSync(DB_PATH)) {
    try {
      const stat = fs.statSync(DB_PATH);
      if (cachedDb && stat.mtimeMs === cachedDbMtimeMs) {
        return cachedDb;
      }
      const parsed = JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
      const rawUsers = Array.isArray(parsed.users) ? parsed.users : [];
      const realUsers = rawUsers.filter((u) => !u.isSeededLeader);
      const missingPlanGrantsField = !Array.isArray(parsed.planGrants);
      cachedDb = {
        ...createInitialState(),
        ...parsed,
        users: realUsers,
        adSessions: Array.isArray(parsed.adSessions) ? parsed.adSessions : [],
        planGrants: missingPlanGrantsField ? getSeededPlanGrants() : parsed.planGrants,
        referrals: Array.isArray(parsed.referrals) ? parsed.referrals : [],
        config: {
          ...createInitialState().config,
          ...parsed.config || {},
          memberCountOffset: 0
        }
      };
      let normalizedExisting = false;
      for (const u of cachedDb.users) {
        if (!u.referralCode) {
          u.referralCode = generateReferralCode(u.id);
          normalizedExisting = true;
        }
      }
      const proVoucher = cachedDb.products.find((p) => p.id === "prod-pro-voucher");
      if (proVoucher && proVoucher.description.includes("$2.99/year")) {
        proVoucher.description = proVoucher.description.replace("$2.99/year", "$2.99/month");
        normalizedExisting = true;
      }
      cachedDbMtimeMs = stat.mtimeMs;
      const seededAdded = ensureSeededPlanGrants(cachedDb);
      const codesAdded = ensureSeededRedeemCodes(cachedDb);
      const grantsApplied = applyPendingPlanGrants(cachedDb);
      if (realUsers.length !== rawUsers.length || missingPlanGrantsField || seededAdded || codesAdded || grantsApplied || normalizedExisting) {
        saveDb(cachedDb);
      }
      return cachedDb;
    } catch {
    }
  }
  cachedDb = createInitialState();
  saveDb(cachedDb);
  return cachedDb;
}
function saveDb(db) {
  ensureDataDir();
  const tmp = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 384 });
  fs.renameSync(tmp, DB_PATH);
  cachedDb = db;
  try {
    cachedDbMtimeMs = fs.statSync(DB_PATH).mtimeMs;
  } catch {
    cachedDbMtimeMs = Date.now();
  }
}
function newId(prefix) {
  return `${prefix}-${crypto.randomBytes(6).toString("hex")}`;
}

// server/steamVerifier.ts
function cleanInput(raw) {
  return raw.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "").trim();
}
function extractTag(xml, tag) {
  const re = new RegExp(`<${tag}><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${tag}>|<${tag}>([^<]*)<\\/${tag}>`, "i");
  const m = xml.match(re);
  if (!m) return "";
  return (m[1] ?? m[2] ?? "").trim();
}
function normalizeTarget(raw) {
  const input = cleanInput(raw);
  if (!input || input.length > 200) return null;
  const profileUrlMatch = input.match(/steamcommunity\.com\/profiles\/(\d{17})/i);
  if (profileUrlMatch) {
    const id = profileUrlMatch[1];
    return { kind: "profiles", value: id, url: `https://steamcommunity.com/profiles/${id}` };
  }
  const vanityUrlMatch = input.match(/steamcommunity\.com\/id\/([A-Za-z0-9._-]{2,64})/i);
  if (vanityUrlMatch) {
    const slug = vanityUrlMatch[1];
    return { kind: "id", value: slug, url: `https://steamcommunity.com/id/${encodeURIComponent(slug)}` };
  }
  if (/^\d{17}$/.test(input)) {
    return { kind: "profiles", value: input, url: `https://steamcommunity.com/profiles/${input}` };
  }
  if (/^[A-Za-z0-9._-]{2,64}$/.test(input)) {
    return { kind: "id", value: input, url: `https://steamcommunity.com/id/${encodeURIComponent(input)}` };
  }
  return null;
}
async function verifySteamProfileOnSteam(rawInput) {
  const cleaned = cleanInput(rawInput || "");
  if (!cleaned) {
    return { ok: false, code: "EMPTY", error: "Please enter a Steam username, profile URL, or SteamID64." };
  }
  const target = normalizeTarget(cleaned);
  if (!target) {
    return {
      ok: false,
      code: "INVALID_FORMAT",
      error: "Invalid Steam handle or URL format. Use letters, numbers, _, -, ., a SteamID64 (17 digits), or a steamcommunity.com URL."
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9e3);
  try {
    const xmlUrl = `${target.url}/?xml=1`;
    const res = await fetch(xmlUrl, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent": "SteamDrop-Verifier/1.0",
        Accept: "application/xml,text/xml;q=0.9,*/*;q=0.8"
      }
    });
    if (!res.ok) {
      if (res.status === 404) {
        return {
          ok: false,
          code: "NOT_FOUND",
          kind: target.kind,
          error: target.kind === "id" ? "No public Steam profile exists at /id/" + target.value + ". Steam keeps login names private \u2014 paste your public Steam Profile URL or 17-digit SteamID64 to verify." : "This Steam account does not exist on Steam. Publishing is blocked."
        };
      }
      return {
        ok: false,
        code: "NETWORK_ERROR",
        error: `Steam returned HTTP ${res.status}. Please try again shortly.`
      };
    }
    const xml = await res.text();
    const errText = extractTag(xml, "error");
    const steamId64 = extractTag(xml, "steamID64");
    if (errText || !steamId64 || !/^\d{17}$/.test(steamId64)) {
      return {
        ok: false,
        code: "NOT_FOUND",
        kind: target.kind,
        error: target.kind === "id" ? `No public Steam profile exists at /id/${target.value}. Steam keeps login names private \u2014 verify using the account's public Steam Profile URL or 17-digit SteamID64.` : errText || "The specified Steam profile could not be found on Steam."
      };
    }
    const personaName = extractTag(xml, "steamID") || target.value;
    const avatarUrl = extractTag(xml, "avatarFull") || extractTag(xml, "avatarMedium") || "";
    const privacyState = extractTag(xml, "privacyState") || "unknown";
    const onlineState = extractTag(xml, "onlineState") || "offline";
    const vacBanned = extractTag(xml, "vacBanned") === "1";
    const tradeBanState = extractTag(xml, "tradeBanState") || "None";
    const isLimitedAccount = extractTag(xml, "isLimitedAccount") === "1";
    return {
      ok: true,
      profile: {
        exists: true,
        steamId64,
        personaName,
        profileUrl: `https://steamcommunity.com/profiles/${steamId64}`,
        avatarUrl,
        privacyState,
        onlineState,
        vacBanned,
        tradeBanState,
        isLimitedAccount,
        queryNormalized: target.value
      }
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      ok: false,
      code: "NETWORK_ERROR",
      error: isAbort ? "Steam verification timed out. Please retry." : "Unable to reach Steam Community to verify this account right now."
    };
  } finally {
    clearTimeout(timer);
  }
}

// server/firebaseToken.ts
import crypto2 from "node:crypto";
import fs2 from "node:fs";
import path2 from "node:path";
var cachedProjectId = null;
var cachedKeys = [];
var cachedKeysExpiresAt = 0;
function getFirebaseProjectId() {
  if (cachedProjectId) return cachedProjectId;
  if (process.env.FIREBASE_PROJECT_ID) {
    cachedProjectId = process.env.FIREBASE_PROJECT_ID;
    return cachedProjectId;
  }
  try {
    const configPath = path2.resolve(process.cwd(), "firebase-applet-config.json");
    if (fs2.existsSync(configPath)) {
      const parsed = JSON.parse(fs2.readFileSync(configPath, "utf8"));
      if (parsed.projectId) {
        cachedProjectId = parsed.projectId;
        return cachedProjectId;
      }
    }
  } catch {
  }
  return null;
}
async function fetchPublicKeys() {
  if (cachedKeys.length > 0 && Date.now() < cachedKeysExpiresAt) {
    return cachedKeys;
  }
  const res = await fetch(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase JWKS (${res.status})`);
  }
  const cacheControl = res.headers.get("cache-control") || "";
  const match = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeMs = match ? Math.max(60, Number(match[1])) * 1e3 : 36e5;
  const body = await res.json();
  cachedKeys = Array.isArray(body.keys) ? body.keys : [];
  cachedKeysExpiresAt = Date.now() + maxAgeMs;
  return cachedKeys;
}
function decodeBase64UrlJson(segment) {
  try {
    return JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}
async function verifyFirebaseIdToken(idToken) {
  const projectId = getFirebaseProjectId();
  if (!projectId || !idToken) return null;
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson(headerB64);
  const payload = decodeBase64UrlJson(payloadB64);
  if (!header || !payload) return null;
  if (header.alg !== "RS256" || !header.kid) return null;
  const nowSec = Math.floor(Date.now() / 1e3);
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (typeof payload.sub !== "string" || payload.sub.length === 0 || payload.sub.length > 128) return null;
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) return null;
  try {
    const keys = await fetchPublicKeys();
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const publicKey = crypto2.createPublicKey({ key: jwk, format: "jwk" });
    const verifier = crypto2.createVerify("RSA-SHA256");
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const ok = verifier.verify(publicKey, Buffer.from(sigB64, "base64url"));
    if (!ok) return null;
    const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
    if (!email) return null;
    return {
      uid: payload.sub,
      email,
      emailVerified: payload.email_verified === true
    };
  } catch {
    return null;
  }
}

// server.ts
var COOKIE_NAME = "sd_session";
var PORT = Number(process.env.PORT || 3e3);
function parseCookies(req) {
  const header = req.headers.cookie || "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}
function setSessionCookie(req, res, token) {
  const isHttps = req.secure || String(req.headers["x-forwarded-proto"] || "").includes("https") || process.env.NODE_ENV === "production";
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    `SameSite=${isHttps ? "None" : "Lax"}`,
    isHttps ? "Secure" : "",
    isHttps ? "Partitioned" : "",
    `Max-Age=${60 * 60 * 24 * 14}`
  ].filter(Boolean);
  res.setHeader("Set-Cookie", attrs.join("; "));
}
function clearSessionCookie(req, res) {
  const isHttps = req.secure || String(req.headers["x-forwarded-proto"] || "").includes("https") || process.env.NODE_ENV === "production";
  const attrs = [
    `${COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "Max-Age=0",
    `SameSite=${isHttps ? "None" : "Lax"}`,
    isHttps ? "Secure" : "",
    isHttps ? "Partitioned" : ""
  ].filter(Boolean);
  res.setHeader("Set-Cookie", attrs.join("; "));
}
function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (typeof header !== "string") return void 0;
  const match = header.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  return token || void 0;
}
function getAuthContext(req) {
  const db = getDb();
  const bearer = extractBearerToken(req);
  if (bearer) {
    const uid = verifySessionToken(bearer);
    if (uid) {
      const user = db.users.find((u) => u.id === uid && !u.disabled);
      if (user) return { user, via: "bearer" };
    }
  }
  const cookies = parseCookies(req);
  const cookieToken = cookies[COOKIE_NAME];
  if (cookieToken) {
    const uid = verifySessionToken(cookieToken);
    if (uid) {
      const user = db.users.find((u) => u.id === uid && !u.disabled);
      if (user) return { user, via: "cookie" };
    }
  }
  return null;
}
function getAuthUser(req) {
  return getAuthContext(req)?.user ?? null;
}
function isSameOriginMutation(req) {
  if (req.headers["x-requested-with"]) return true;
  const origin = req.headers.origin;
  if (typeof origin !== "string" || !origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().toLowerCase();
    return Boolean(expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}
function requireAuth(req, res, next) {
  const ctx = getAuthContext(req);
  if (!ctx) {
    res.status(401).json({ error: "Authentication required. Please sign in." });
    return;
  }
  const isMutation = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method.toUpperCase());
  if (ctx.via === "cookie" && isMutation && !isSameOriginMutation(req)) {
    res.status(403).json({ error: "Request origin could not be verified." });
    return;
  }
  req.authUser = ctx.user;
  next();
}
function requireOwner(req, res, next) {
  requireAuth(req, res, () => {
    const authUser = req.authUser;
    if (!isOwnerUser(authUser)) {
      res.status(403).json({ error: "Owner access required." });
      return;
    }
    next();
  });
}
function formatDropForPublic(drop, viewer, commentCount) {
  const db = getDb();
  const pub = db.users.find((u) => u.id === drop.publisherId) || db.users.find((u) => u.username.toLowerCase() === String(drop.publisherName || "").toLowerCase());
  const resolvedPublisherId = pub?.id || drop.publisherId;
  const isPublisher = viewer?.id === resolvedPublisherId;
  const isUnlocked = Boolean(viewer && (drop.unlockedBy.includes(viewer.id) || isPublisher || isOwnerUser(viewer)));
  const pubDrops = db.drops.filter((d) => d.publisherId === resolvedPublisherId && d.status === "active");
  const pubUploadsCount = pubDrops.length;
  const pubTotalLikes = pubDrops.reduce((sum, d) => sum + (Array.isArray(d.likes) ? d.likes.length : 0), 0);
  return {
    id: drop.id,
    title: drop.title,
    description: drop.description,
    games: drop.games,
    gamesCount: drop.games.length,
    pointsCost: drop.pointsCost,
    unlockRequirement: drop.unlockRequirement,
    access: drop.access,
    status: drop.status,
    pinned: drop.pinned,
    publisherId: resolvedPublisherId,
    publisherName: pub?.username || drop.publisherName,
    publisherDisplayName: pub?.displayName || "",
    publisherAvatarUrl: pub?.avatarUrl || "",
    publisherLevel: pub ? levelFromXp(pub.xp) : drop.publisherLevel,
    publisherRole: pub?.role || drop.publisherRole,
    publisherColor: pub?.nameColor || drop.publisherColor,
    publisherBadge: pub ? pub.badge : drop.publisherBadge,
    publisherJoinedAt: pub?.createdAt || drop.publisherJoinedAt,
    publisherUploadsCount: pubUploadsCount,
    publisherTotalLikes: pubTotalLikes,
    views: drop.views,
    likesCount: drop.likes.length,
    likedByMe: Boolean(viewer && drop.likes.includes(viewer.id)),
    commentsCount: commentCount,
    reportsCount: drop.reports.length,
    salesCount: drop.unlockedBy.filter((uid) => uid !== drop.publisherId).length,
    unlockedByMe: isUnlocked,
    steamVerified: drop.steamVerified,
    steamId64: drop.steamId64,
    steamPersonaName: drop.steamPersonaName,
    steamProfileUrl: drop.steamProfileUrl,
    steamAvatarUrl: drop.steamAvatarUrl,
    steamPrivacy: drop.steamPrivacy,
    vacBanned: drop.vacBanned,
    instructions: drop.instructions,
    credentialsAvailable: Boolean(drop.steamUsername && drop.encryptedPassword),
    createdAt: drop.createdAt
  };
}
function sanitizeImageUrl(raw) {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s) return "";
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s) && s.length <= 7e5) {
    return s;
  }
  if ((s.startsWith("https://") || s.startsWith("http://")) && s.length <= 1e3) {
    return s;
  }
  return "";
}
var cachedFirebaseConfig = null;
function getFirebaseAppletConfig() {
  if (cachedFirebaseConfig) return cachedFirebaseConfig;
  const candidates = [
    path3.resolve(process.cwd(), "firebase-applet-config.json"),
    path3.resolve(process.cwd(), "..", "firebase-applet-config.json"),
    path3.resolve(path3.dirname(new URL(import.meta.url).pathname), "..", "firebase-applet-config.json")
  ];
  for (const candidate of candidates) {
    try {
      const raw = fs3.readFileSync(candidate, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed.projectId) {
        cachedFirebaseConfig = parsed;
        return cachedFirebaseConfig;
      }
    } catch {
    }
  }
  cachedFirebaseConfig = {
    projectId: process.env.FIREBASE_PROJECT_ID || "fifth-aquifer-7k4jk",
    firestoreDatabaseId: process.env.FIREBASE_DATABASE_ID || "ai-studio-steamdrop-86d6af9b-3553-41eb-8e33-79591201471a"
  };
  return cachedFirebaseConfig;
}
function fsStr(fields, key) {
  return typeof fields[key]?.stringValue === "string" ? fields[key].stringValue : "";
}
function fsNum(fields, key) {
  const v = fields[key];
  if (!v) return null;
  if (typeof v.doubleValue === "number" && Number.isFinite(v.doubleValue)) return v.doubleValue;
  if (typeof v.integerValue === "string" && v.integerValue !== "") {
    const n = Number(v.integerValue);
    if (Number.isFinite(n)) return n;
  }
  return null;
}
function fsTimeMs(fields, fallbackIso) {
  const raw = typeof fields.updatedAt?.timestampValue === "string" ? fields.updatedAt.timestampValue : fallbackIso;
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}
async function fetchFirestoreDoc(collection, docId, idToken) {
  const cfg = getFirebaseAppletConfig();
  if (!cfg.projectId || !idToken || !/^[a-zA-Z0-9_-]{1,128}$/.test(docId)) return null;
  const dbId = cfg.firestoreDatabaseId || "(default)";
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/${collection}/${encodeURIComponent(docId)}`;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${idToken}` },
        signal: AbortSignal.timeout(8e3)
      });
      if (res.status === 404) return null;
      if (!res.ok) {
        console.warn(`Firestore REST ${collection}/${docId} returned HTTP ${res.status} (attempt ${attempt + 1})`);
        if (res.status >= 500 && attempt === 0) continue;
        return null;
      }
      const body = await res.json();
      if (!body.fields) return null;
      return {
        fields: body.fields,
        updateTimeMs: fsTimeMs(body.fields, body.updateTime)
      };
    } catch (err) {
      if (attempt === 0) continue;
      console.warn(`Firestore REST ${collection}/${docId} fetch failed:`, err instanceof Error ? err.message : "error");
      return null;
    }
  }
  return null;
}
async function fetchVerifiedFirestoreUser(uid, idToken) {
  const [userDoc, pubDoc] = await Promise.all([
    fetchFirestoreDoc("users", uid, idToken),
    fetchFirestoreDoc("publicProfiles", uid, idToken)
  ]);
  if (!userDoc && !pubDoc) return null;
  const userFields = userDoc?.fields ?? null;
  const pubFields = pubDoc?.fields ?? null;
  const userTime = userDoc?.updateTimeMs ?? 0;
  const pubTime = pubDoc?.updateTimeMs ?? 0;
  const primary = userFields && (!pubFields || userTime >= pubTime) ? userFields : pubFields;
  const secondary = primary === userFields ? pubFields : userFields;
  const updatedAtMs = Math.max(userTime, pubTime);
  const parsePlan = (f) => {
    const raw = f ? fsStr(f, "plan") : "";
    return raw === "pro" ? "pro" : raw === "premium" ? "premium" : "free";
  };
  const plan = primary ? parsePlan(primary) : secondary ? parsePlan(secondary) : "free";
  const primaryXp = primary ? fsNum(primary, "xp") : null;
  const secondaryXp = secondary ? fsNum(secondary, "xp") : null;
  const rawXp = primaryXp !== null ? Math.floor(primaryXp) : secondaryXp !== null ? Math.floor(secondaryXp) : 1;
  const primaryLevel = primary ? fsNum(primary, "level") : null;
  const secondaryLevel = secondary ? fsNum(secondary, "level") : null;
  const rawLevel = Math.max(
    1,
    primaryLevel !== null ? Math.floor(primaryLevel) : secondaryLevel !== null ? Math.floor(secondaryLevel) : 1
  );
  const resolvedXp = Math.max(1, rawXp, rawLevel > 1 ? (rawLevel - 1) * 100 : 1);
  const primaryPoints = primary ? fsNum(primary, "points") : null;
  const secondaryPoints = secondary ? fsNum(secondary, "points") : null;
  const hasPoints = primaryPoints !== null || secondaryPoints !== null;
  const resolvedPoints = Math.max(
    0,
    primaryPoints !== null ? Math.floor(primaryPoints) : secondaryPoints !== null ? Math.floor(secondaryPoints) : 0
  );
  const pickStr = (key) => {
    const pv = primary ? fsStr(primary, key) : "";
    if (pv) return pv;
    return secondary ? fsStr(secondary, key) : "";
  };
  return {
    username: pickStr("username") || void 0,
    displayName: pickStr("displayName"),
    avatarUrl: pickStr("avatarUrl"),
    bio: pickStr("bio"),
    nameColor: pickStr("nameColor"),
    badge: pickStr("badge"),
    plan,
    planUntil: (userFields ? fsStr(userFields, "planUntil") : "") || null,
    xp: resolvedXp,
    points: hasPoints ? resolvedPoints : void 0,
    updatedAtMs
  };
}
function applyVerifiedCloudProfile(user, cloudProfile, force = false) {
  let changed = false;
  const localTs = typeof user.statsUpdatedAt === "number" && Number.isFinite(user.statsUpdatedAt) ? user.statsUpdatedAt : 0;
  const cloudIsAuthoritative = force || cloudProfile.updatedAtMs >= localTs || user.xp <= 1 && user.points === 0;
  if (cloudIsAuthoritative) {
    if (typeof cloudProfile.xp === "number" && cloudProfile.xp > 0 && cloudProfile.xp !== user.xp) {
      user.xp = cloudProfile.xp;
      changed = true;
    }
    if (typeof cloudProfile.points === "number" && cloudProfile.points >= 0 && cloudProfile.points !== user.points) {
      user.points = cloudProfile.points;
      changed = true;
    }
    if (cloudProfile.plan && cloudProfile.plan !== user.plan) {
      user.plan = cloudProfile.plan;
      user.planUntil = cloudProfile.planUntil ?? (cloudProfile.plan === "free" ? null : user.planUntil);
      changed = true;
    } else if (cloudProfile.planUntil !== void 0 && cloudProfile.planUntil !== user.planUntil) {
      user.planUntil = cloudProfile.planUntil;
      changed = true;
    }
    if (cloudProfile.updatedAtMs > localTs) {
      user.statsUpdatedAt = cloudProfile.updatedAtMs;
      changed = true;
    }
  }
  return changed;
}
function extractFirebaseHeaderToken(req) {
  const raw = req.headers["x-firebase-token"];
  if (typeof raw === "string" && raw.trim()) return raw.trim();
  return "";
}
async function syncUserFromFirestoreIfPossible(user, req) {
  const fbToken = extractFirebaseHeaderToken(req);
  if (!fbToken) return false;
  try {
    const verified = await verifyFirebaseIdToken(fbToken);
    if (!verified || verified.uid !== user.id) return false;
    const cloudProfile = await fetchVerifiedFirestoreUser(verified.uid, fbToken);
    if (!cloudProfile) return false;
    return applyVerifiedCloudProfile(user, cloudProfile, false);
  } catch {
    return false;
  }
}
function buildApp() {
  const app2 = express();
  app2.set("trust proxy", 1);
  app2.use(express.json({ limit: "3mb" }));
  const getPublicOrigin = (req) => {
    const envUrl = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
    if (envUrl) return envUrl;
    const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
    const host = String(req.headers["x-forwarded-host"] || req.headers.host || `localhost:${PORT}`).split(",")[0].trim();
    return `${proto}://${host}`;
  };
  app2.get("/robots.txt", (req, res) => {
    const origin = getPublicOrigin(req);
    res.type("text/plain").send(
      `User-agent: *
Allow: /
Disallow: /api/

Sitemap: ${origin}/sitemap.xml
`
    );
  });
  app2.get("/sitemap.xml", (req, res) => {
    const origin = getPublicOrigin(req);
    const today = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
    const urls = [
      { loc: `${origin}/`, priority: "1.0", changefreq: "daily" },
      { loc: `${origin}/?page=browse`, priority: "0.9", changefreq: "hourly" },
      { loc: `${origin}/?page=store`, priority: "0.8", changefreq: "daily" },
      { loc: `${origin}/?page=wheel`, priority: "0.8", changefreq: "daily" },
      { loc: `${origin}/?page=giveaways`, priority: "0.8", changefreq: "daily" },
      { loc: `${origin}/?page=leaderboard`, priority: "0.7", changefreq: "daily" }
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(
      (u) => `  <url>
    <loc>${u.loc.replace(/&/g, "&amp;")}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
    ).join("\n")}
</urlset>`;
    res.type("application/xml").send(xml);
  });
  app2.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
  app2.get("/api/config", (_req, res) => {
    const db = getDb();
    const realMembers = db.users.filter((u) => !u.isSeededLeader).length;
    res.json({
      ...db.config,
      totalMembers: realMembers
    });
  });
  app2.get("/api/auth/me", (req, res) => {
    const user = getAuthUser(req);
    if (!user) {
      res.json({ user: null });
      return;
    }
    const db = getDb();
    let changed = applyPendingPlanGrants(db, user);
    if (isOwnerUser(user) && user.role !== "admin") {
      user.role = "admin";
      changed = true;
    }
    if (changed) {
      saveDb(db);
    }
    const token = signSessionToken(user.id);
    setSessionCookie(req, res, token);
    const unreadNotifs = db.notifications.filter((n) => n.uid === user.id && !n.read).length;
    const unreadMsgs = db.messages.filter((m) => m.toUid === user.id && !m.read).length;
    res.json({
      user: sanitizeUser(user),
      token,
      unreadNotifs,
      unreadMsgs
    });
  });
  app2.post("/api/auth/firebase-sync", async (req, res) => {
    const idToken = extractBearerToken(req) || String(req.body?.idToken || "").trim();
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified) {
      res.status(401).json({ error: "Invalid or expired Firebase authentication token." });
      return;
    }
    const db = getDb();
    let user = db.users.find(
      (u) => !u.isSeededLeader && (u.id === verified.uid || u.email.toLowerCase() === verified.email)
    );
    const cloudProfile = await fetchVerifiedFirestoreUser(verified.uid, idToken);
    const requestedUsername = String(cloudProfile?.username || req.body?.username || "").trim();
    const requestedDisplayName = String(cloudProfile?.displayName || req.body?.displayName || "").trim().slice(0, 32);
    const requestedAvatarUrl = String(cloudProfile?.avatarUrl || req.body?.avatarUrl || "").trim();
    const requestedBio = String(cloudProfile?.bio || req.body?.bio || "").trim().slice(0, 240);
    const requestedNameColor = String(cloudProfile?.nameColor || req.body?.nameColor || "").trim();
    const requestedBadge = String(cloudProfile?.badge || req.body?.badge || "").trim();
    let changed = false;
    if (!user) {
      const emailPrefix = verified.email.split("@")[0].replace(/[^A-Za-z0-9._-]/g, "").slice(0, 18) || "user";
      let username = /^[A-Za-z0-9._-]{3,24}$/.test(requestedUsername) ? requestedUsername : emailPrefix;
      if (username.length < 3) username = `${username}_sd`;
      if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
        username = `${username.slice(0, 19)}_${crypto3.randomBytes(2).toString("hex")}`;
      }
      const { hash, salt } = hashPassword(crypto3.randomBytes(24).toString("hex"));
      user = {
        id: verified.uid,
        email: verified.email,
        username,
        displayName: requestedDisplayName,
        avatarUrl: requestedAvatarUrl.startsWith("data:image/") || requestedAvatarUrl.startsWith("https://") || requestedAvatarUrl.startsWith("http://") ? requestedAvatarUrl.slice(0, 7e5) : "",
        passwordHash: hash,
        salt,
        xp: cloudProfile?.xp ?? 1,
        points: cloudProfile?.points ?? 0,
        plan: cloudProfile?.plan ?? "free",
        planUntil: cloudProfile?.planUntil ?? null,
        role: isOwnerUser({ email: verified.email }) ? "admin" : "user",
        nameColor: requestedNameColor || "#E2E8F0",
        badge: requestedBadge || "",
        bio: requestedBio,
        createdAt: (/* @__PURE__ */ new Date()).toISOString(),
        disabled: false,
        unlocksToday: 0,
        unlocksDate: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)
      };
      db.users.push(user);
      db.notifications.unshift({
        id: newId("n"),
        uid: user.id,
        title: "Welcome to Steam Family!",
        body: "Verify and share a real Steam account via + to earn +50 XP.",
        createdAt: (/* @__PURE__ */ new Date()).toISOString(),
        read: false
      });
      changed = true;
    } else if (user.disabled) {
      res.status(403).json({ error: "This account has been disabled." });
      return;
    } else {
      if (user.email.endsWith("@public.steamdrop.local") && verified.email) {
        user.email = verified.email;
        changed = true;
      }
      if (cloudProfile && applyVerifiedCloudProfile(user, cloudProfile, false)) {
        changed = true;
      }
      if (!user.displayName && requestedDisplayName) {
        user.displayName = requestedDisplayName;
        changed = true;
      }
      if (!user.avatarUrl && requestedAvatarUrl) {
        const isSafe = requestedAvatarUrl.startsWith("data:image/jpeg;base64,") || requestedAvatarUrl.startsWith("data:image/png;base64,") || requestedAvatarUrl.startsWith("data:image/webp;base64,") || requestedAvatarUrl.startsWith("data:image/gif;base64,") || requestedAvatarUrl.startsWith("https://") || requestedAvatarUrl.startsWith("http://");
        if (isSafe && requestedAvatarUrl.length <= 7e5) {
          user.avatarUrl = requestedAvatarUrl;
          changed = true;
        }
      }
      if (!user.bio && requestedBio) {
        user.bio = requestedBio;
        changed = true;
      }
      if (user.plan !== "free" && user.nameColor === "#E2E8F0" && requestedNameColor && requestedNameColor.length <= 32) {
        user.nameColor = requestedNameColor;
        changed = true;
      }
      if (user.plan !== "free" && !user.badge && requestedBadge && requestedBadge.length <= 24) {
        user.badge = requestedBadge;
        changed = true;
      }
    }
    if (isOwnerUser(user) && user.role !== "admin") {
      user.role = "admin";
      changed = true;
    }
    if (!user.referralCode) {
      user.referralCode = generateReferralCode(user.id);
      changed = true;
    }
    let referralReward = null;
    const rawRefCode = typeof req.body?.referralCode === "string" ? req.body.referralCode.trim() : "";
    const isFreshAccount = Date.now() - new Date(user.createdAt).getTime() <= 7 * 864e5;
    if (rawRefCode && !user.referredBy && isFreshAccount) {
      const refRes = applyReferralIfEligible(db, user, rawRefCode);
      if (refRes.applied) {
        referralReward = {
          inviterUid: refRes.inviterUid,
          inviterName: refRes.inviterName,
          referralCode: refRes.referralCode,
          ptsEarned: REFERRAL_INVITEE_REWARD_PTS,
          xpEarned: REFERRAL_INVITEE_REWARD_XP
        };
        changed = true;
      }
    }
    if (applyPendingPlanGrants(db, user)) {
      changed = true;
    }
    if (changed) {
      saveDb(db);
    }
    const token = signSessionToken(user.id);
    setSessionCookie(req, res, token);
    const unreadNotifs = db.notifications.filter((n) => n.uid === user.id && !n.read).length;
    const unreadMsgs = db.messages.filter((m) => m.toUid === user.id && !m.read).length;
    res.json({
      user: sanitizeUser(user),
      token,
      unreadNotifs,
      unreadMsgs,
      ...referralReward ? { referralReward } : {}
    });
  });
  app2.post("/api/auth/sync-stats", requireAuth, async (req, res) => {
    const authUser = req.authUser;
    const idToken = extractFirebaseHeaderToken(req) || String(req.body?.idToken || "").trim();
    if (!idToken) {
      res.status(400).json({ error: "Firebase token required." });
      return;
    }
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified || verified.uid !== authUser.id) {
      res.status(401).json({ error: "Invalid Firebase authentication token." });
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === verified.uid);
    if (!user) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    const cloudProfile = await fetchVerifiedFirestoreUser(verified.uid, idToken);
    if (cloudProfile && applyVerifiedCloudProfile(user, cloudProfile, false)) {
      const nextLevel = levelFromXp(user.xp);
      db.drops.forEach((d) => {
        if (d.publisherId === user.id) d.publisherLevel = nextLevel;
      });
      saveDb(db);
    }
    res.json({ user: sanitizeUser(user) });
  });
  app2.post("/api/auth/register", (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const username = String(req.body?.username || "").trim();
    const password = String(req.body?.password || "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: "Please enter a valid email address." });
      return;
    }
    if (!/^[A-Za-z0-9._-]{3,24}$/.test(username)) {
      res.status(400).json({ error: "Username must be 3-24 characters (letters, numbers, _, ., -)." });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: "Password must be at least 6 characters." });
      return;
    }
    const db = getDb();
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: "An account with this email already exists." });
      return;
    }
    if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
      res.status(409).json({ error: "This username is already taken." });
      return;
    }
    const { hash, salt } = hashPassword(password);
    const user = {
      id: newId("u"),
      email,
      username,
      passwordHash: hash,
      salt,
      xp: 1,
      points: 0,
      plan: "free",
      planUntil: null,
      role: isOwnerUser({ email }) ? "admin" : "user",
      nameColor: "#E2E8F0",
      badge: "",
      bio: "",
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      disabled: false,
      unlocksToday: 0,
      unlocksDate: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)
    };
    db.users.push(user);
    db.notifications.unshift({
      id: newId("n"),
      uid: user.id,
      title: "Welcome to Steam Family!",
      body: "Verify and share a real Steam account via + to earn +50 XP.",
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      read: false
    });
    applyPendingPlanGrants(db, user);
    saveDb(db);
    const token = signSessionToken(user.id);
    setSessionCookie(req, res, token);
    res.status(201).json({ user: sanitizeUser(user), token });
  });
  app2.post("/api/auth/login", (req, res) => {
    const identifier = String(req.body?.identifier || req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (!identifier || !password) {
      res.status(400).json({ error: "Email/username and password are required." });
      return;
    }
    const db = getDb();
    const user = db.users.find(
      (u) => !u.isSeededLeader && (u.email.toLowerCase() === identifier || u.username.toLowerCase() === identifier)
    );
    if (!user || user.disabled || !verifyPassword(password, user.passwordHash, user.salt)) {
      res.status(401).json({ error: "Invalid credentials. Please check your email/username and password." });
      return;
    }
    let loginChanged = applyPendingPlanGrants(db, user);
    if (isOwnerUser(user) && user.role !== "admin") {
      user.role = "admin";
      loginChanged = true;
    }
    if (loginChanged) {
      saveDb(db);
    }
    const token = signSessionToken(user.id);
    setSessionCookie(req, res, token);
    res.json({ user: sanitizeUser(user), token });
  });
  app2.post("/api/auth/logout", (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });
  app2.patch("/api/profile", requireAuth, (req, res) => {
    const authUser = req.authUser;
    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    if (typeof req.body?.username === "string") {
      const nextUsername = req.body.username.trim();
      if (!/^[A-Za-z0-9._-]{3,24}$/.test(nextUsername)) {
        res.status(400).json({ error: "Username must be 3-24 valid characters." });
        return;
      }
      if (nextUsername.toLowerCase() !== user.username.toLowerCase() && db.users.some((u) => u.username.toLowerCase() === nextUsername.toLowerCase())) {
        res.status(409).json({ error: "Username is already taken." });
        return;
      }
      user.username = nextUsername;
    }
    if (typeof req.body?.displayName === "string") {
      user.displayName = req.body.displayName.trim().slice(0, 32);
    }
    if (typeof req.body?.avatarUrl === "string") {
      const rawUrl = req.body.avatarUrl.trim();
      if (!rawUrl) {
        user.avatarUrl = "";
      } else if (rawUrl.startsWith("data:")) {
        const match = rawUrl.match(/^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/);
        if (!match) {
          res.status(400).json({ error: "Only JPG, PNG, WebP, or GIF images are allowed." });
          return;
        }
        const mime = match[1];
        const buf = Buffer.from(match[2], "base64");
        const maxBytes = 512 * 1024;
        if (buf.length === 0 || buf.length > maxBytes) {
          res.status(400).json({ error: "Image is too large. Please choose a smaller image (max 512 KB)." });
          return;
        }
        const isValidMagic = mime === "jpeg" && buf.length >= 3 && buf[0] === 255 && buf[1] === 216 && buf[2] === 255 || mime === "png" && buf.length >= 8 && buf[0] === 137 && buf[1] === 80 && buf[2] === 78 && buf[3] === 71 && buf[4] === 13 && buf[5] === 10 && buf[6] === 26 && buf[7] === 10 || mime === "gif" && buf.length >= 6 && buf.subarray(0, 4).toString("ascii") === "GIF8" && (buf[4] === 55 || buf[4] === 57) && buf[5] === 97 || mime === "webp" && buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP";
        if (!isValidMagic) {
          res.status(400).json({ error: "Invalid image file data." });
          return;
        }
        user.avatarUrl = `data:image/${mime};base64,${match[2]}`;
      } else {
        try {
          const parsedUrl = new URL(rawUrl);
          if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
            res.status(400).json({ error: "Profile picture URL must start with https:// or http://." });
            return;
          }
          user.avatarUrl = parsedUrl.toString().slice(0, 400);
        } catch {
          res.status(400).json({ error: "Please choose an image from your device or enter a valid https:// URL." });
          return;
        }
      }
    }
    if (typeof req.body?.bio === "string") {
      user.bio = req.body.bio.trim().slice(0, 240);
    }
    const allowedColors = [
      "#E2E8F0",
      "#14C8A5",
      "#993333",
      "#9C5221",
      "#947A1B",
      "#2E7D4F",
      "#3B6CB7",
      "#6E4BB0",
      "#963B70",
      "#1C7C96",
      "#9CA3AF",
      "#64748B",
      "#22C55E",
      "#38BDF8",
      "#F5B942",
      "#A78BFA",
      "#4ADE80",
      "#FB7185",
      "grad-rainbow",
      "grad-sunset",
      "grad-teal",
      "grad-violet",
      "grad-gold"
    ];
    if (user.plan !== "free" && typeof req.body?.nameColor === "string" && allowedColors.includes(req.body.nameColor)) {
      user.nameColor = req.body.nameColor;
    }
    const allowedBadges = ["", "gold", "star", "vip", "crown", "fire", "shield", "diamond", "bolt", "medal"];
    if (user.plan !== "free" && typeof req.body?.badge === "string" && allowedBadges.includes(req.body.badge)) {
      user.badge = req.body.badge;
    }
    for (const d of db.drops) {
      if (d.publisherId === user.id) {
        d.publisherName = user.username;
        d.publisherColor = user.nameColor;
        d.publisherBadge = user.badge;
        d.publisherLevel = levelFromXp(user.xp);
      }
    }
    for (const c of db.comments) {
      if (c.uid === user.id) {
        c.username = user.username;
        c.nameColor = user.nameColor;
        c.badge = user.badge;
        c.level = levelFromXp(user.xp);
      }
    }
    saveDb(db);
    res.json({ user: sanitizeUser(user) });
  });
  app2.post("/api/profile/password", requireAuth, (req, res) => {
    const authUser = req.authUser;
    const currentPassword = String(req.body?.currentPassword || "");
    const newPassword = String(req.body?.newPassword || "");
    if (!currentPassword || newPassword.length < 6 || newPassword.length > 128) {
      res.status(400).json({ error: "Current password is required and new password must be at least 6 characters." });
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user || !verifyPassword(currentPassword, user.passwordHash, user.salt)) {
      res.status(401).json({ error: "Current password is incorrect." });
      return;
    }
    const { hash, salt } = hashPassword(newPassword);
    user.passwordHash = hash;
    user.salt = salt;
    saveDb(db);
    res.json({ ok: true });
  });
  app2.post("/api/steam/check", requireAuth, async (req, res) => {
    const steamIdentifier = String(req.body?.steamIdentifier || req.body?.username || "").trim();
    const result = await verifySteamProfileOnSteam(steamIdentifier);
    if (!result.ok) {
      res.status(result.code === "NETWORK_ERROR" ? 502 : 400).json({
        exists: false,
        code: result.code,
        kind: result.kind,
        error: result.error
      });
      return;
    }
    res.json({
      exists: true,
      profile: result.profile
    });
  });
  app2.get("/api/drops", (req, res) => {
    const viewer = getAuthUser(req);
    const db = getDb();
    const q = String(req.query.q || "").trim().toLowerCase();
    const filter = String(req.query.filter || "all");
    const drops = db.drops.filter((d) => d.status === "active").filter((d) => {
      if (filter === "free") return d.access !== "vip" && (d.pointsCost ?? 0) === 0;
      if (filter === "points") return d.access !== "vip" && (d.pointsCost ?? 0) > 0;
      if (filter === "vip") return d.access === "vip";
      return true;
    }).filter((d) => {
      if (!q) return true;
      const pub = db.users.find((u) => u.id === d.publisherId);
      return (d.title || "").toLowerCase().includes(q) || (d.description || "").toLowerCase().includes(q) || Array.isArray(d.games) && d.games.some((g) => (g || "").toLowerCase().includes(q)) || (d.steamPersonaName || "").toLowerCase().includes(q) || (pub?.username || "").toLowerCase().includes(q) || (pub?.displayName || "").toLowerCase().includes(q);
    }).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt)).map((d) => {
      const cc = db.comments.filter((c) => c.dropId === d.id).length;
      return formatDropForPublic(d, viewer, cc);
    });
    res.json({ drops });
  });
  app2.get("/api/drops/:id", (req, res) => {
    const viewer = getAuthUser(req);
    const db = getDb();
    const drop = db.drops.find((d) => d.id === req.params.id && d.status === "active");
    if (!drop) {
      res.status(404).json({ error: "Account listing not found." });
      return;
    }
    drop.views += 1;
    saveDb(db);
    const comments = db.comments.filter((c) => c.dropId === drop.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((c) => {
      const author = db.users.find((u) => u.id === c.uid) || db.users.find((u) => u.username.toLowerCase() === String(c.username || "").toLowerCase());
      return {
        id: c.id,
        dropId: c.dropId,
        uid: author?.id || c.uid,
        username: author?.username || c.username,
        displayName: author?.displayName || "",
        avatarUrl: author?.avatarUrl || "",
        level: author ? levelFromXp(author.xp) : c.level,
        role: author?.role || c.role,
        nameColor: author?.nameColor || c.nameColor,
        badge: author ? author.badge : c.badge,
        text: c.text,
        parentId: c.parentId,
        likesCount: c.likes.length,
        likedByMe: Boolean(viewer && c.likes.includes(viewer.id)),
        createdAt: c.createdAt
      };
    });
    res.json({
      drop: formatDropForPublic(drop, viewer, comments.length),
      comments
    });
  });
  app2.post("/api/drops", requireAuth, async (req, res) => {
    const authUser = req.authUser;
    const title = String(req.body?.title || "").trim();
    const description = String(req.body?.description || "").trim();
    const steamUsername = String(req.body?.steamUsername || "").trim();
    const steamLookup = String(req.body?.steamLookup || steamUsername).trim();
    const steamPassword = String(req.body?.steamPassword || "");
    const instructions = String(req.body?.instructions || "Go Offline Mode after downloading. Do not change password.").trim().slice(0, 600);
    const agreedTerms = req.body?.agreedTerms === true;
    const pointsCostRaw = Number(req.body?.pointsCost ?? 0);
    const pointsCost = Number.isFinite(pointsCostRaw) ? Math.min(500, Math.max(0, Math.floor(pointsCostRaw))) : 0;
    const unlockRequirementRaw = String(req.body?.unlockRequirement || "login");
    const unlockRequirement = unlockRequirementRaw === "like" || unlockRequirementRaw === "comment" || unlockRequirementRaw === "vip" ? unlockRequirementRaw : "login";
    const gamesRaw = Array.isArray(req.body?.games) ? req.body.games : String(req.body?.games || "").split(",");
    const games = gamesRaw.map((g) => String(g).trim().slice(0, 80)).filter((g) => g.length > 0).slice(0, 40);
    if (!agreedTerms) {
      res.status(400).json({ error: "You must agree to the Terms and Rules before publishing." });
      return;
    }
    if (title.length < 3 || title.length > 100) {
      res.status(400).json({ error: "Listing title must be 3-100 characters." });
      return;
    }
    if (description.length < 5 || description.length > 2e3) {
      res.status(400).json({ error: "Description must be 5-2000 characters." });
      return;
    }
    if (games.length === 0) {
      res.status(400).json({ error: "Please list at least one game included in the account." });
      return;
    }
    if (!steamUsername || steamPassword.length < 4) {
      res.status(400).json({ error: "Steam username and password (min 4 characters) are required." });
      return;
    }
    const validLoginOrUrl = /^[A-Za-z0-9._@+-]{2,120}$/.test(steamUsername) || /steamcommunity\.com\/(id|profiles)\//i.test(steamUsername) || /^\d{17}$/.test(steamUsername);
    if (!validLoginOrUrl) {
      res.status(400).json({
        error: "Steam username must be 2-120 valid characters with no spaces."
      });
      return;
    }
    const check = await verifySteamProfileOnSteam(steamLookup);
    if ((!check.ok || !check.profile) && check.kind === "profiles") {
      res.status(400).json({
        error: check.error || "This Steam profile URL or SteamID64 does not exist on Steam."
      });
      return;
    }
    const isVerified = Boolean(check.ok && check.profile);
    const verifiedProfile = isVerified ? check.profile : null;
    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);
    const newDrop = {
      id: newId("drop"),
      title,
      description,
      games,
      pointsCost,
      unlockRequirement,
      access: unlockRequirement === "vip" ? "vip" : "free",
      status: "active",
      pinned: false,
      publisherId: user.id,
      publisherName: user.username,
      publisherLevel: levelFromXp(user.xp),
      publisherRole: user.role,
      publisherColor: user.nameColor,
      publisherBadge: user.badge,
      publisherJoinedAt: user.createdAt,
      views: 1,
      likes: [],
      reports: [],
      unlockedBy: [user.id],
      steamVerified: isVerified,
      steamId64: verifiedProfile?.steamId64 || "",
      steamPersonaName: verifiedProfile?.personaName || steamUsername,
      steamProfileUrl: verifiedProfile?.profileUrl || "",
      steamAvatarUrl: verifiedProfile?.avatarUrl || "",
      steamPrivacy: verifiedProfile?.privacyState || "login-only",
      vacBanned: verifiedProfile?.vacBanned || false,
      steamUsername,
      encryptedPassword: encryptCredential(steamPassword),
      instructions,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    db.drops.unshift(newDrop);
    user.xp += 50;
    user.statsUpdatedAt = Date.now();
    db.notifications.unshift({
      id: newId("n"),
      uid: user.id,
      title: "+50 XP Earned!",
      body: isVerified ? `Your verified Steam account "${newDrop.title}" is now live.` : `Your Steam account "${newDrop.title}" is now live (login-only, unverified publicly).`,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      read: false
    });
    saveDb(db);
    res.status(201).json({
      drop: formatDropForPublic(newDrop, user, 0),
      user: sanitizeUser(user)
    });
  });
  app2.post("/api/drops/:id/unlock", requireAuth, async (req, res) => {
    const authUser = req.authUser;
    const db = getDb();
    const drop = db.drops.find((d) => d.id === req.params.id && d.status === "active");
    const user = db.users.find((u) => u.id === authUser.id);
    if (!drop || !user) {
      res.status(404).json({ error: "Account listing not found." });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);
    if (!drop.steamUsername || !drop.encryptedPassword) {
      res.status(409).json({
        error: "Steam credentials for this older listing were stored on a previous server container before cloud credential storage was enabled. Ask the publisher or admin to re-upload the account credentials."
      });
      return;
    }
    let decryptedPassword = "";
    try {
      decryptedPassword = decryptCredential(drop.encryptedPassword);
    } catch {
      res.status(409).json({
        error: "Saved credentials for this older listing could not be decrypted after a server reset. Ask the publisher or admin to re-submit it."
      });
      return;
    }
    if (!decryptedPassword) {
      res.status(409).json({
        error: "Steam credentials for this listing are missing after a server reset. Ask the publisher or admin to re-submit it."
      });
      return;
    }
    const alreadyUnlocked = drop.unlockedBy.includes(user.id) || drop.publisherId === user.id || isOwnerUser(user);
    if (!alreadyUnlocked) {
      if (drop.unlockRequirement === "vip" && user.plan === "free") {
        res.status(403).json({ error: "VIP / Pro membership required. Upgrade via Telegram @omarr_rr1." });
        return;
      }
      if (drop.unlockRequirement === "like" && !drop.likes.includes(user.id) && user.plan !== "pro") {
        res.status(403).json({ error: "Like this account post first to unlock credentials." });
        return;
      }
      if (drop.unlockRequirement === "comment" && !db.comments.some((c) => c.dropId === drop.id && c.uid === user.id) && user.plan !== "pro") {
        res.status(403).json({ error: "Post a comment in Discussion first to unlock credentials." });
        return;
      }
      const publisher = db.users.find((u) => u.id === drop.publisherId);
      if (drop.pointsCost > 0) {
        if (user.points < drop.pointsCost) {
          res.status(403).json({ error: `Not enough points (${drop.pointsCost} pts required).` });
          return;
        }
        user.points -= drop.pointsCost;
        if (publisher && publisher.id !== user.id) {
          publisher.points += drop.pointsCost;
        }
      }
      if (publisher && publisher.id !== user.id) {
        const prevLevel = levelFromXp(publisher.xp);
        publisher.xp += 20;
        const nextLevel = levelFromXp(publisher.xp);
        db.drops.forEach((d) => {
          if (d.publisherId === publisher.id) d.publisherLevel = nextLevel;
        });
        db.notifications.unshift({
          id: newId("n"),
          uid: publisher.id,
          title: nextLevel > prevLevel ? `Level Up! Lv.${nextLevel}` : drop.pointsCost > 0 ? `+${drop.pointsCost} pts & +20 XP earned` : "+20 XP from unlock",
          body: `${user.username} unlocked "${drop.title}".${nextLevel > prevLevel ? ` You reached Level ${nextLevel}!` : ""}`,
          createdAt: (/* @__PURE__ */ new Date()).toISOString(),
          read: false
        });
      }
      drop.unlockedBy.push(user.id);
      user.xp += 15;
      user.statsUpdatedAt = Date.now();
      saveDb(db);
    }
    res.json({
      accountUsername: drop.steamUsername,
      accountPassword: decryptedPassword,
      instructions: drop.instructions,
      user: sanitizeUser(user)
    });
  });
  app2.post("/api/drops/:id/like", requireAuth, async (req, res) => {
    const authUser = req.authUser;
    const db = getDb();
    const drop = db.drops.find((d) => d.id === req.params.id && d.status === "active");
    const user = db.users.find((u) => u.id === authUser.id);
    if (!drop || !user) {
      res.status(404).json({ error: "Listing not found." });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);
    const idx = drop.likes.indexOf(user.id);
    let liked = false;
    if (idx >= 0) {
      drop.likes.splice(idx, 1);
    } else {
      drop.likes.push(user.id);
      user.xp += 5;
      user.statsUpdatedAt = Date.now();
      liked = true;
    }
    saveDb(db);
    res.json({ liked, likesCount: drop.likes.length, user: sanitizeUser(user) });
  });
  app2.post("/api/drops/:id/comments", requireAuth, async (req, res) => {
    const authUser = req.authUser;
    const text = String(req.body?.text || "").trim();
    const parentId = req.body?.parentId ? String(req.body.parentId) : null;
    if (text.length < 2 || text.length > 1e3) {
      res.status(400).json({ error: "Comment must be 2-1000 characters." });
      return;
    }
    const db = getDb();
    const drop = db.drops.find((d) => d.id === req.params.id && d.status === "active");
    const user = db.users.find((u) => u.id === authUser.id);
    if (!drop || !user) {
      res.status(404).json({ error: "Listing not found." });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);
    const comment = {
      id: newId("c"),
      dropId: drop.id,
      uid: user.id,
      username: user.username,
      level: levelFromXp(user.xp),
      role: user.role,
      nameColor: user.nameColor,
      badge: user.badge,
      text,
      parentId,
      likes: [],
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    db.comments.push(comment);
    user.xp += 10;
    user.statsUpdatedAt = Date.now();
    saveDb(db);
    res.status(201).json({
      comment: { ...comment, likesCount: 0, likedByMe: false },
      user: sanitizeUser(user)
    });
  });
  app2.post("/api/drops/:id/report", requireAuth, (req, res) => {
    const authUser = req.authUser;
    const reason = String(req.body?.reason || "").trim();
    if (reason.length < 4 || reason.length > 300) {
      res.status(400).json({ error: "Please provide a brief report reason." });
      return;
    }
    const db = getDb();
    const drop = db.drops.find((d) => d.id === req.params.id);
    if (!drop) {
      res.status(404).json({ error: "Listing not found." });
      return;
    }
    if (drop.reports.some((r) => r.uid === authUser.id)) {
      res.status(409).json({ error: "You already reported this listing." });
      return;
    }
    drop.reports.push({
      uid: authUser.id,
      username: authUser.username,
      reason,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    if (drop.reports.length >= db.config.autoDisableReportThreshold) {
      drop.status = "disabled";
    }
    saveDb(db);
    res.json({ ok: true, reportsCount: drop.reports.length, autoDisabled: drop.status === "disabled" });
  });
  app2.get("/api/leaderboard", (req, res) => {
    const viewer = getAuthUser(req);
    const db = getDb();
    const realUsers = db.users.filter((u) => !u.isSeededLeader && !u.disabled);
    const sorted = [...realUsers].sort((a, b) => b.xp - a.xp || a.createdAt.localeCompare(b.createdAt));
    const top10 = sorted.slice(0, 10).map((u, idx) => ({
      rank: idx + 1,
      id: u.id,
      username: u.username,
      displayName: u.displayName || "",
      avatarUrl: u.avatarUrl || "",
      xp: u.xp,
      level: levelFromXp(u.xp),
      role: u.role,
      nameColor: u.nameColor,
      badge: u.badge,
      plan: u.plan
    }));
    let myPosition = null;
    if (viewer) {
      const idx = sorted.findIndex((u) => u.id === viewer.id);
      if (idx >= 0) {
        myPosition = {
          rank: idx + 1,
          id: viewer.id,
          username: viewer.username,
          displayName: viewer.displayName || "",
          avatarUrl: viewer.avatarUrl || "",
          xp: viewer.xp,
          level: levelFromXp(viewer.xp)
        };
      }
    }
    res.json({ top10, myPosition, totalRanked: sorted.length });
  });
  app2.get("/api/users/:id/profile", (req, res) => {
    const viewer = getAuthUser(req);
    const db = getDb();
    const rawKey = decodeURIComponent(String(req.params.id || "")).trim();
    const target = db.users.find(
      (u) => !u.isSeededLeader && !u.disabled && (u.id === rawKey || u.username.toLowerCase() === rawKey.toLowerCase())
    );
    if (!target) {
      res.status(404).json({ error: "User profile not found." });
      return;
    }
    const userDrops = db.drops.filter((d) => d.publisherId === target.id && d.status === "active").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const uploadsCount = userDrops.length;
    const totalLikes = userDrops.reduce((sum, d) => sum + d.likes.length, 0);
    const totalSales = userDrops.reduce(
      (sum, d) => sum + d.unlockedBy.filter((uid) => uid !== d.publisherId).length,
      0
    );
    const uploads = userDrops.map((d) => {
      const cc = db.comments.filter((c) => c.dropId === d.id).length;
      return formatDropForPublic(d, viewer, cc);
    });
    res.json({
      profile: {
        id: target.id,
        username: target.username,
        displayName: target.displayName || "",
        avatarUrl: target.avatarUrl || "",
        xp: target.xp,
        level: levelFromXp(target.xp),
        points: target.points,
        plan: target.plan,
        role: target.role,
        nameColor: target.nameColor,
        badge: target.badge,
        bio: target.bio || "",
        createdAt: target.createdAt
      },
      uploadsCount,
      totalLikes,
      totalSales,
      uploads
    });
  });
  app2.get("/api/giveaways", (req, res) => {
    const viewer = getAuthUser(req);
    const db = getDb();
    const list = db.giveaways.map((g) => ({
      id: g.id,
      title: g.title,
      description: g.description,
      prize: g.prize,
      status: g.status,
      entriesCount: g.entries.length,
      maxEntries: g.maxEntries,
      enteredByMe: Boolean(viewer && g.entries.includes(viewer.id)),
      endsAt: g.endsAt,
      taskLabel: g.taskLabel,
      taskUrl: g.taskUrl,
      requiresCode: g.requiresCode,
      winner: g.winner,
      imageUrl: g.imageUrl || ""
    }));
    res.json({ giveaways: list });
  });
  app2.post("/api/giveaways/:id/enter", requireAuth, (req, res) => {
    const authUser = req.authUser;
    const db = getDb();
    const gw = db.giveaways.find((g) => g.id === req.params.id);
    if (!gw || gw.status !== "active") {
      res.status(400).json({ error: "This giveaway has ended." });
      return;
    }
    if (gw.entries.includes(authUser.id)) {
      res.status(409).json({ error: "You already entered this giveaway." });
      return;
    }
    gw.entries.push(authUser.id);
    saveDb(db);
    res.json({ ok: true, entriesCount: gw.entries.length });
  });
  app2.get("/api/store", (_req, res) => {
    const db = getDb();
    res.json({ products: db.products });
  });
  app2.post("/api/store/:id/buy", requireAuth, async (req, res) => {
    const authUser = req.authUser;
    const db = getDb();
    const product = db.products.find((p) => p.id === req.params.id);
    const user = db.users.find((u) => u.id === authUser.id);
    if (!product || !user) {
      res.status(404).json({ error: "Product not found." });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);
    if (!product.inStock || product.stockCount <= 0) {
      res.status(400).json({ error: "This item is currently out of stock." });
      return;
    }
    if (user.points < product.pricePoints) {
      res.status(400).json({ error: `Not enough points (${product.pricePoints} pts required).` });
      return;
    }
    user.points -= product.pricePoints;
    user.statsUpdatedAt = Date.now();
    product.stockCount -= 1;
    if (product.stockCount === 0) product.inStock = false;
    db.notifications.unshift({
      id: newId("n"),
      uid: user.id,
      title: "Store Order Placed",
      body: `You redeemed "${product.title}" for ${product.pricePoints} pts. Contact @omarr_rr1 on Telegram to claim if needed.`,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      read: false
    });
    saveDb(db);
    res.json({ ok: true, user: sanitizeUser(user), product });
  });
  const redeemAttempts = /* @__PURE__ */ new Map();
  app2.post("/api/redeem", requireAuth, async (req, res) => {
    const authUser = req.authUser;
    const now = Date.now();
    const recent = (redeemAttempts.get(authUser.id) || []).filter((t) => now - t < 10 * 6e4);
    if (recent.length >= 15) {
      res.status(429).json({ error: "Too many code attempts. Please wait a few minutes and try again." });
      return;
    }
    recent.push(now);
    redeemAttempts.set(authUser.id, recent);
    const rawCode = String(req.body?.code || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!rawCode || rawCode.length > 64) {
      res.status(400).json({ error: "Please enter a valid redeem code." });
      return;
    }
    const candidateHashBuf = Buffer.from(hashRedeemCode(rawCode), "hex");
    const db = getDb();
    const entry = db.redeemCodes.find((c) => {
      if (c.codeHash) {
        const storedBuf = Buffer.from(c.codeHash, "hex");
        if (storedBuf.length === candidateHashBuf.length && crypto3.timingSafeEqual(storedBuf, candidateHashBuf)) {
          return true;
        }
      }
      if (c.code && c.code.toUpperCase() === rawCode) {
        return true;
      }
      return false;
    });
    const user = db.users.find((u) => u.id === authUser.id);
    if (!entry || !user) {
      res.status(404).json({ error: "Invalid or expired redeem code." });
      return;
    }
    if (entry.usedBy.includes(user.id)) {
      res.status(409).json({ error: "This code has already been used.", codeStatus: "used" });
      return;
    }
    if (entry.usedBy.length >= entry.maxUses) {
      res.status(409).json({ error: "This code has already been used.", codeStatus: "used" });
      return;
    }
    entry.usedBy.push(user.id);
    entry.usedAt = (/* @__PURE__ */ new Date()).toISOString();
    entry.usedByName = user.username;
    let message = "";
    if (entry.rewardPlan === "points") {
      await syncUserFromFirestoreIfPossible(user, req);
      user.points += entry.pointsBonus;
      user.statsUpdatedAt = Date.now();
      message = `Redeemed +${entry.pointsBonus} pts!`;
    } else {
      await syncUserFromFirestoreIfPossible(user, req);
      user.plan = entry.rewardPlan;
      user.planUntil = new Date(Date.now() + entry.durationDays * 864e5).toISOString();
      user.points += entry.pointsBonus;
      user.statsUpdatedAt = Date.now();
      message = entry.pointsBonus > 0 ? `Activated ${entry.rewardPlan.toUpperCase()} plan (${entry.durationDays} days) + ${entry.pointsBonus} pts!` : `Activated ${entry.rewardPlan.toUpperCase()} plan (${entry.durationDays} days)!`;
      db.notifications.unshift({
        id: newId("n"),
        uid: user.id,
        title: `${entry.rewardPlan.toUpperCase()} Plan Activated!`,
        body: entry.pointsBonus > 0 ? `Your ${entry.rewardPlan.toUpperCase()} subscription is active for ${entry.durationDays} days with +${entry.pointsBonus} bonus points.` : `Your ${entry.rewardPlan.toUpperCase()} subscription is active for ${entry.durationDays} days.`,
        createdAt: (/* @__PURE__ */ new Date()).toISOString(),
        read: false
      });
    }
    saveDb(db);
    res.json({
      ok: true,
      message,
      rewardPlan: entry.rewardPlan,
      pointsBonus: entry.pointsBonus,
      durationDays: entry.durationDays,
      user: sanitizeUser(user)
    });
  });
  app2.get("/api/admin/codes", requireOwner, (_req, res) => {
    const db = getDb();
    const list = [...db.redeemCodes].reverse().map((c, idx) => {
      const id = c.id || (c.codeHash ? c.codeHash.slice(0, 12) : c.code || `code-${idx}`);
      const usedCount = c.usedBy.length;
      const used = usedCount >= c.maxUses;
      return {
        id,
        preview: c.preview || c.code || "\u2022\u2022\u2022\u2022",
        label: c.label || "",
        rewardPlan: c.rewardPlan,
        pointsBonus: c.pointsBonus,
        durationDays: c.durationDays,
        maxUses: c.maxUses,
        usedCount,
        used,
        usedAt: c.usedAt || null,
        usedByName: c.usedByName || null,
        createdAt: c.createdAt || null,
        canDelete: !c.code && !used
      };
    });
    res.json({ codes: list });
  });
  app2.post("/api/admin/codes", requireOwner, (req, res) => {
    const authUser = req.authUser;
    const planRaw = String(req.body?.rewardPlan || "pro").toLowerCase();
    const rewardPlan = planRaw === "pro" ? "pro" : planRaw === "premium" ? "premium" : planRaw === "points" ? "points" : null;
    if (!rewardPlan) {
      res.status(400).json({ error: "Invalid reward plan." });
      return;
    }
    const count = Math.floor(Number(req.body?.count));
    if (!Number.isFinite(count) || count < 1 || count > 100) {
      res.status(400).json({ error: "Quantity must be between 1 and 100 codes per batch." });
      return;
    }
    const durationDays = rewardPlan === "points" ? 0 : Math.floor(Number(req.body?.durationDays ?? 30));
    if (rewardPlan !== "points" && (!Number.isFinite(durationDays) || durationDays < 1 || durationDays > 3650)) {
      res.status(400).json({ error: "Duration must be between 1 and 3650 days." });
      return;
    }
    const pointsBonus = Math.floor(
      Number(req.body?.pointsBonus ?? (rewardPlan === "pro" ? 1e3 : rewardPlan === "points" ? 100 : 0))
    );
    if (!Number.isFinite(pointsBonus) || pointsBonus < 0 || pointsBonus > 1e5) {
      res.status(400).json({ error: "Bonus points must be between 0 and 100,000." });
      return;
    }
    const label = String(req.body?.label || "").trim().slice(0, 60);
    const db = getDb();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const existingHashes = new Set(db.redeemCodes.map((c) => c.codeHash).filter(Boolean));
    const generated = [];
    for (let i = 0; i < count; i++) {
      let plainCode = generateRedeemCodeString(rewardPlan);
      let codeHash = hashRedeemCode(plainCode);
      while (existingHashes.has(codeHash)) {
        plainCode = generateRedeemCodeString(rewardPlan);
        codeHash = hashRedeemCode(plainCode);
      }
      existingHashes.add(codeHash);
      const id = newId("rc");
      const preview = maskRedeemCode(plainCode);
      db.redeemCodes.push({
        id,
        codeHash,
        preview,
        label,
        createdAt: now,
        createdBy: authUser.email,
        rewardPlan,
        pointsBonus,
        durationDays,
        maxUses: 1,
        usedBy: []
      });
      generated.push({
        id,
        code: plainCode,
        preview,
        rewardPlan,
        pointsBonus,
        durationDays,
        label
      });
    }
    saveDb(db);
    res.status(201).json({ generated });
  });
  app2.delete("/api/admin/codes/:id", requireOwner, (req, res) => {
    const targetId = String(req.params.id || "").trim();
    const db = getDb();
    const idx = db.redeemCodes.findIndex(
      (c) => c.id && c.id === targetId || c.codeHash && c.codeHash.slice(0, 12) === targetId
    );
    if (idx === -1) {
      res.status(404).json({ error: "Code not found." });
      return;
    }
    const entry = db.redeemCodes[idx];
    if (entry.code) {
      res.status(400).json({ error: "Default public code cannot be deleted here." });
      return;
    }
    if (entry.usedBy.length > 0) {
      res.status(400).json({ error: "Used codes cannot be deleted." });
      return;
    }
    db.redeemCodes.splice(idx, 1);
    saveDb(db);
    res.json({ ok: true });
  });
  app2.get("/api/admin/overview", requireOwner, (_req, res) => {
    const db = getDb();
    const drops = [...db.drops].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt)).map((d) => formatDropForPublic(d, null, db.comments.filter((c) => c.dropId === d.id).length));
    const users = db.users.filter((u) => !u.isSeededLeader).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((u) => sanitizeUser(u));
    const giveaways = db.giveaways.map((g) => ({
      id: g.id,
      title: g.title,
      description: g.description,
      prize: g.prize,
      status: g.status,
      entriesCount: g.entries.length,
      maxEntries: g.maxEntries,
      endsAt: g.endsAt,
      taskLabel: g.taskLabel,
      taskUrl: g.taskUrl,
      winner: g.winner,
      imageUrl: g.imageUrl || ""
    }));
    res.json({
      config: db.config,
      drops,
      products: db.products,
      giveaways,
      users,
      stats: {
        usersCount: users.length,
        dropsCount: drops.length,
        activeDropsCount: drops.filter((d) => d.status === "active").length,
        productsCount: db.products.length,
        giveawaysCount: db.giveaways.length,
        commentsCount: db.comments.length,
        codesCount: db.redeemCodes.length
      }
    });
  });
  app2.patch("/api/admin/config", requireOwner, (req, res) => {
    const db = getDb();
    if (typeof req.body?.telegramHandle === "string") {
      const h = req.body.telegramHandle.trim().slice(0, 64);
      if (h) db.config.telegramHandle = h;
    }
    if (typeof req.body?.telegramUrl === "string") {
      const raw = req.body.telegramUrl.trim().slice(0, 200);
      if (raw && (raw.startsWith("https://") || raw.startsWith("http://"))) {
        db.config.telegramUrl = raw;
      }
    }
    if (req.body?.dailyFreeUnlockLimit !== void 0) {
      const n = Math.floor(Number(req.body.dailyFreeUnlockLimit));
      if (Number.isFinite(n) && n >= 1 && n <= 1e3) db.config.dailyFreeUnlockLimit = n;
    }
    if (req.body?.autoDisableReportThreshold !== void 0) {
      const n = Math.floor(Number(req.body.autoDisableReportThreshold));
      if (Number.isFinite(n) && n >= 1 && n <= 100) db.config.autoDisableReportThreshold = n;
    }
    if (typeof req.body?.announcement === "string") {
      db.config.announcement = req.body.announcement.trim().slice(0, 300);
    }
    if (req.body?.announcementImageUrl !== void 0) {
      db.config.announcementImageUrl = sanitizeImageUrl(req.body.announcementImageUrl);
    }
    if (typeof req.body?.maintenanceMode === "boolean") {
      db.config.maintenanceMode = req.body.maintenanceMode;
    }
    saveDb(db);
    res.json({ config: db.config });
  });
  app2.patch("/api/admin/drops/:id", requireOwner, (req, res) => {
    const db = getDb();
    const drop = db.drops.find((d) => d.id === req.params.id);
    if (!drop) {
      res.status(404).json({ error: "Drop not found." });
      return;
    }
    if (typeof req.body?.title === "string" && req.body.title.trim().length >= 3) {
      drop.title = req.body.title.trim().slice(0, 100);
    }
    if (typeof req.body?.description === "string" && req.body.description.trim().length >= 5) {
      drop.description = req.body.description.trim().slice(0, 2e3);
    }
    if (typeof req.body?.instructions === "string") {
      drop.instructions = req.body.instructions.trim().slice(0, 600);
    }
    if (req.body?.pointsCost !== void 0) {
      const n = Math.floor(Number(req.body.pointsCost));
      if (Number.isFinite(n) && n >= 0 && n <= 5e3) drop.pointsCost = n;
    }
    if (req.body?.status === "active" || req.body?.status === "disabled") {
      drop.status = req.body.status;
    }
    if (typeof req.body?.pinned === "boolean") {
      drop.pinned = req.body.pinned;
    }
    if (req.body?.access === "free" || req.body?.access === "vip") {
      drop.access = req.body.access;
    }
    saveDb(db);
    res.json({
      drop: formatDropForPublic(drop, null, db.comments.filter((c) => c.dropId === drop.id).length)
    });
  });
  app2.delete("/api/drops/:id", requireAuth, (req, res) => {
    const authUser = req.authUser;
    const db = getDb();
    const idx = db.drops.findIndex((d) => d.id === req.params.id);
    if (idx !== -1) {
      const drop = db.drops[idx];
      if (drop.publisherId !== authUser.id && !isOwnerUser(authUser)) {
        res.status(403).json({ error: "Permission denied." });
        return;
      }
      const [removed] = db.drops.splice(idx, 1);
      db.comments = db.comments.filter((c) => c.dropId !== removed.id);
      saveDb(db);
    }
    res.json({ ok: true, id: req.params.id });
  });
  app2.delete("/api/admin/drops", requireOwner, (_req, res) => {
    const db = getDb();
    const deletedDrops = db.drops.length;
    const deletedComments = db.comments.length;
    db.drops = [];
    db.comments = [];
    saveDb(db);
    res.json({ ok: true, deletedDrops, deletedComments });
  });
  app2.delete("/api/admin/drops/:id", requireOwner, (req, res) => {
    const db = getDb();
    const idx = db.drops.findIndex((d) => d.id === req.params.id);
    if (idx !== -1) {
      const [removed] = db.drops.splice(idx, 1);
      db.comments = db.comments.filter((c) => c.dropId !== removed.id);
      saveDb(db);
    }
    res.json({ ok: true, id: req.params.id });
  });
  app2.delete("/api/admin/comments/:id", requireOwner, (req, res) => {
    const db = getDb();
    const idx = db.comments.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: "Comment not found." });
      return;
    }
    const [removed] = db.comments.splice(idx, 1);
    saveDb(db);
    res.json({ ok: true, id: removed.id });
  });
  app2.post("/api/admin/products", requireOwner, (req, res) => {
    const title = String(req.body?.title || "").trim().slice(0, 100);
    if (title.length < 2) {
      res.status(400).json({ error: "Product title must be at least 2 characters." });
      return;
    }
    const pricePoints = Math.max(0, Math.min(1e6, Math.floor(Number(req.body?.pricePoints ?? 50))));
    const stockCount = Math.max(0, Math.min(1e6, Math.floor(Number(req.body?.stockCount ?? 10))));
    const product = {
      id: newId("prod"),
      title,
      category: String(req.body?.category || "Item").trim().slice(0, 60) || "Item",
      pricePoints,
      inStock: stockCount > 0,
      stockCount,
      rating: 5,
      gradient: String(req.body?.gradient || "from-teal-500/40 via-slate-800 to-indigo-900").slice(0, 120),
      tag: String(req.body?.tag || title.slice(0, 6).toUpperCase()).trim().slice(0, 16) || "ITEM",
      description: String(req.body?.description || "").trim().slice(0, 500),
      imageUrl: sanitizeImageUrl(req.body?.imageUrl)
    };
    const db = getDb();
    db.products.unshift(product);
    saveDb(db);
    res.status(201).json({ product });
  });
  app2.patch("/api/admin/products/:id", requireOwner, (req, res) => {
    const db = getDb();
    const product = db.products.find((p) => p.id === req.params.id);
    if (!product) {
      res.status(404).json({ error: "Product not found." });
      return;
    }
    if (typeof req.body?.title === "string" && req.body.title.trim().length >= 2) {
      product.title = req.body.title.trim().slice(0, 100);
    }
    if (typeof req.body?.description === "string") {
      product.description = req.body.description.trim().slice(0, 500);
    }
    if (typeof req.body?.tag === "string" && req.body.tag.trim()) {
      product.tag = req.body.tag.trim().slice(0, 16).toUpperCase();
    }
    if (req.body?.imageUrl !== void 0) {
      product.imageUrl = sanitizeImageUrl(req.body.imageUrl);
    }
    if (req.body?.pricePoints !== void 0) {
      const n = Math.floor(Number(req.body.pricePoints));
      if (Number.isFinite(n) && n >= 0 && n <= 1e6) product.pricePoints = n;
    }
    if (req.body?.stockCount !== void 0) {
      const n = Math.floor(Number(req.body.stockCount));
      if (Number.isFinite(n) && n >= 0 && n <= 1e6) {
        product.stockCount = n;
        product.inStock = n > 0;
      }
    }
    if (typeof req.body?.inStock === "boolean") {
      product.inStock = req.body.inStock;
    }
    saveDb(db);
    res.json({ product });
  });
  app2.delete("/api/admin/products/:id", requireOwner, (req, res) => {
    const db = getDb();
    const idx = db.products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: "Product not found." });
      return;
    }
    db.products.splice(idx, 1);
    saveDb(db);
    res.json({ ok: true });
  });
  app2.post("/api/admin/giveaways", requireOwner, (req, res) => {
    const title = String(req.body?.title || "").trim().slice(0, 120);
    const prize = String(req.body?.prize || "").trim().slice(0, 80);
    if (title.length < 3 || !prize) {
      res.status(400).json({ error: "Giveaway title and prize are required." });
      return;
    }
    const maxEntries = Math.max(1, Math.min(1e6, Math.floor(Number(req.body?.maxEntries ?? 500))));
    const gw = {
      id: newId("gw"),
      title,
      description: String(req.body?.description || "").trim().slice(0, 800),
      prize,
      status: "active",
      maxEntries,
      entries: [],
      endsAt: String(req.body?.endsAt || "Dec 31, 2027").trim().slice(0, 60),
      taskLabel: String(req.body?.taskLabel || "Join Telegram @omarr_rr1").trim().slice(0, 180),
      taskUrl: String(req.body?.taskUrl || "https://t.me/omarr_rr1").trim().slice(0, 300),
      secretCodeHash: null,
      requiresCode: false,
      winner: null,
      imageUrl: sanitizeImageUrl(req.body?.imageUrl)
    };
    const db = getDb();
    db.giveaways.unshift(gw);
    saveDb(db);
    res.status(201).json({ giveaway: { ...gw, entriesCount: 0 } });
  });
  app2.patch("/api/admin/giveaways/:id", requireOwner, (req, res) => {
    const db = getDb();
    const gw = db.giveaways.find((g) => g.id === req.params.id);
    if (!gw) {
      res.status(404).json({ error: "Giveaway not found." });
      return;
    }
    if (typeof req.body?.title === "string" && req.body.title.trim().length >= 3) {
      gw.title = req.body.title.trim().slice(0, 120);
    }
    if (typeof req.body?.prize === "string" && req.body.prize.trim()) {
      gw.prize = req.body.prize.trim().slice(0, 80);
    }
    if (typeof req.body?.description === "string") {
      gw.description = req.body.description.trim().slice(0, 800);
    }
    if (req.body?.imageUrl !== void 0) {
      gw.imageUrl = sanitizeImageUrl(req.body.imageUrl);
    }
    if (req.body?.status === "active" || req.body?.status === "ended") {
      gw.status = req.body.status;
    }
    if (req.body?.winner !== void 0) {
      gw.winner = typeof req.body.winner === "string" && req.body.winner.trim() ? req.body.winner.trim().slice(0, 60) : null;
    }
    saveDb(db);
    res.json({ giveaway: { ...gw, entriesCount: gw.entries.length } });
  });
  app2.delete("/api/admin/giveaways/:id", requireOwner, (req, res) => {
    const db = getDb();
    const idx = db.giveaways.findIndex((g) => g.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: "Giveaway not found." });
      return;
    }
    db.giveaways.splice(idx, 1);
    saveDb(db);
    res.json({ ok: true });
  });
  app2.patch("/api/admin/users/:id", requireOwner, (req, res) => {
    const db = getDb();
    const target = db.users.find((u) => u.id === req.params.id && !u.isSeededLeader);
    if (!target) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    const isTargetOwner = target.email.toLowerCase() === OWNER_EMAIL;
    if (req.body?.plan === "free" || req.body?.plan === "premium" || req.body?.plan === "pro") {
      target.plan = req.body.plan;
      target.planUntil = req.body.plan === "free" ? null : new Date(Date.now() + 30 * 864e5).toISOString();
    }
    if (req.body?.points !== void 0) {
      const n = Math.floor(Number(req.body.points));
      if (Number.isFinite(n) && n >= 0 && n <= 1e8) target.points = n;
    }
    const hasXp = req.body?.xp !== void 0 && Number.isFinite(Number(req.body.xp));
    const hasLevel = req.body?.level !== void 0 && Number.isFinite(Number(req.body.level));
    if (hasXp) {
      const n = Math.floor(Number(req.body.xp));
      if (n >= 0 && n <= 1e8) target.xp = Math.max(1, n);
    }
    if (hasLevel) {
      const lvl = Math.floor(Number(req.body.level));
      if (lvl >= 1 && lvl <= 1e5) {
        const minXpForLevel = lvl > 1 ? (lvl - 1) * 100 : 1;
        if (!hasXp || levelFromXp(target.xp) !== lvl) {
          target.xp = minXpForLevel;
        }
      }
    }
    if (typeof req.body?.disabled === "boolean" && !isTargetOwner) {
      target.disabled = req.body.disabled;
    }
    target.statsUpdatedAt = Date.now();
    const nextLevel = levelFromXp(target.xp);
    for (const d of db.drops) {
      if (d.publisherId === target.id) {
        d.publisherLevel = nextLevel;
      }
    }
    for (const c of db.comments) {
      if (c.uid === target.id) {
        c.level = nextLevel;
      }
    }
    saveDb(db);
    res.json({ user: sanitizeUser(target) });
  });
  app2.delete("/api/admin/users/:id", requireOwner, (req, res) => {
    const db = getDb();
    const idx = db.users.findIndex((u) => u.id === req.params.id && !u.isSeededLeader);
    if (idx === -1) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    if (db.users[idx].email.toLowerCase() === OWNER_EMAIL) {
      res.status(400).json({ error: "The owner account cannot be deleted." });
      return;
    }
    const [removed] = db.users.splice(idx, 1);
    db.drops = db.drops.filter((d) => d.publisherId !== removed.id);
    db.comments = db.comments.filter((c) => c.uid !== removed.id);
    saveDb(db);
    res.json({ ok: true });
  });
  app2.post("/api/admin/sync-from-cloud", requireOwner, (req, res) => {
    const db = getDb();
    let changed = false;
    if (req.body?.config && typeof req.body.config === "object") {
      const c = req.body.config;
      if (typeof c.announcement === "string") {
        db.config.announcement = c.announcement.slice(0, 300);
        changed = true;
      }
      if (typeof c.announcementImageUrl === "string") {
        db.config.announcementImageUrl = sanitizeImageUrl(c.announcementImageUrl);
        changed = true;
      }
      if (typeof c.telegramHandle === "string" && c.telegramHandle.trim()) {
        db.config.telegramHandle = c.telegramHandle.trim().slice(0, 64);
        changed = true;
      }
      if (typeof c.telegramUrl === "string" && c.telegramUrl.startsWith("http")) {
        db.config.telegramUrl = c.telegramUrl.slice(0, 200);
        changed = true;
      }
      if (typeof c.maintenanceMode === "boolean") {
        db.config.maintenanceMode = c.maintenanceMode;
        changed = true;
      }
      if (c.dailyFreeUnlockLimit !== void 0) {
        const n = Math.floor(Number(c.dailyFreeUnlockLimit));
        if (Number.isFinite(n) && n >= 1 && n <= 1e3) {
          db.config.dailyFreeUnlockLimit = n;
          changed = true;
        }
      }
      if (c.autoDisableReportThreshold !== void 0) {
        const n = Math.floor(Number(c.autoDisableReportThreshold));
        if (Number.isFinite(n) && n >= 1 && n <= 100) {
          db.config.autoDisableReportThreshold = n;
          changed = true;
        }
      }
    }
    if (Array.isArray(req.body?.products) && req.body.products.length > 0) {
      for (const p of req.body.products) {
        if (!p || typeof p.id !== "string" || typeof p.title !== "string") continue;
        const existingProd = db.products.find((x) => x.id === p.id);
        const normalized = {
          id: p.id,
          title: String(p.title).slice(0, 100),
          category: String(p.category || "Item").slice(0, 60),
          pricePoints: Math.max(0, Math.floor(Number(p.pricePoints) || 0)),
          inStock: Boolean(p.inStock),
          stockCount: Math.max(0, Math.floor(Number(p.stockCount) || 0)),
          rating: Number(p.rating) || 5,
          gradient: String(p.gradient || "from-teal-500/40 via-slate-800 to-indigo-900").slice(0, 120),
          tag: String(p.tag || "ITEM").slice(0, 16),
          description: String(p.description || "").slice(0, 500),
          imageUrl: sanitizeImageUrl(p.imageUrl)
        };
        if (!existingProd) {
          db.products.push(normalized);
          changed = true;
        } else {
          Object.assign(existingProd, normalized);
          changed = true;
        }
      }
    }
    if (Array.isArray(req.body?.giveaways) && req.body.giveaways.length > 0) {
      for (const g of req.body.giveaways) {
        if (!g || typeof g.id !== "string" || typeof g.title !== "string") continue;
        const existingGw = db.giveaways.find((x) => x.id === g.id);
        const normalizedGw = {
          title: String(g.title).slice(0, 120),
          description: String(g.description || "").slice(0, 800),
          prize: String(g.prize || "").slice(0, 80),
          status: g.status === "ended" ? "ended" : "active",
          maxEntries: Math.max(1, Math.floor(Number(g.maxEntries) || 500)),
          endsAt: String(g.endsAt || "").slice(0, 60),
          taskLabel: String(g.taskLabel || "").slice(0, 180),
          taskUrl: String(g.taskUrl || "https://t.me/omarr_rr1").slice(0, 300),
          winner: typeof g.winner === "string" && g.winner.trim() ? g.winner.slice(0, 60) : null,
          imageUrl: sanitizeImageUrl(g.imageUrl)
        };
        if (!existingGw) {
          db.giveaways.push({
            id: g.id,
            ...normalizedGw,
            entries: [],
            secretCodeHash: null,
            requiresCode: false
          });
          changed = true;
        } else {
          Object.assign(existingGw, normalizedGw);
          changed = true;
        }
      }
    }
    if (Array.isArray(req.body?.publicProfiles) && req.body.publicProfiles.length > 0) {
      for (const p of req.body.publicProfiles) {
        if (!p || typeof p.uid !== "string" || typeof p.username !== "string") continue;
        const pLevel = Math.max(1, Math.floor(Number(p.level) || 1));
        const pXp = Math.max(1, Math.floor(Number(p.xp) || 1), pLevel > 1 ? (pLevel - 1) * 100 : 1);
        const pPoints = Math.max(0, Math.floor(Number(p.points) || 0));
        const pPlan = p.plan === "pro" ? "pro" : p.plan === "premium" ? "premium" : "free";
        const existingUser = db.users.find((u) => u.id === p.uid);
        if (!existingUser) {
          const { hash, salt } = hashPassword(crypto3.randomBytes(24).toString("hex"));
          db.users.push({
            id: p.uid.slice(0, 128),
            email: `${p.uid.slice(0, 64)}@public.steamdrop.local`,
            username: String(p.username).slice(0, 24) || "Member",
            displayName: typeof p.displayName === "string" ? p.displayName.slice(0, 32) : "",
            avatarUrl: sanitizeImageUrl(p.avatarUrl),
            passwordHash: hash,
            salt,
            xp: pXp,
            points: pPoints,
            plan: pPlan,
            planUntil: null,
            role: p.role === "admin" ? "admin" : p.role === "mod" ? "mod" : "user",
            nameColor: typeof p.nameColor === "string" ? p.nameColor.slice(0, 32) : "#E2E8F0",
            badge: typeof p.badge === "string" ? p.badge.slice(0, 24) : "",
            bio: typeof p.bio === "string" ? p.bio.slice(0, 240) : "",
            createdAt: typeof p.createdAt === "string" ? p.createdAt : (/* @__PURE__ */ new Date()).toISOString(),
            disabled: false,
            unlocksToday: 0,
            unlocksDate: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)
          });
          changed = true;
        } else {
          if (pXp !== existingUser.xp && pXp > 1) {
            existingUser.xp = pXp;
            changed = true;
          }
          if (pPoints !== existingUser.points) {
            existingUser.points = pPoints;
            changed = true;
          }
          if (pPlan !== existingUser.plan) {
            existingUser.plan = pPlan;
            changed = true;
          }
          if (typeof p.displayName === "string" && p.displayName && !existingUser.displayName) {
            existingUser.displayName = p.displayName.slice(0, 32);
            changed = true;
          }
          if (typeof p.avatarUrl === "string" && p.avatarUrl && !existingUser.avatarUrl) {
            existingUser.avatarUrl = sanitizeImageUrl(p.avatarUrl);
            changed = true;
          }
          if (typeof p.bio === "string" && p.bio && !existingUser.bio) {
            existingUser.bio = p.bio.slice(0, 240);
            changed = true;
          }
          if (typeof p.nameColor === "string" && p.nameColor && p.nameColor !== "#E2E8F0" && existingUser.nameColor === "#E2E8F0") {
            existingUser.nameColor = p.nameColor.slice(0, 32);
            changed = true;
          }
          if (typeof p.badge === "string" && p.badge && !existingUser.badge) {
            existingUser.badge = p.badge.slice(0, 24);
            changed = true;
          }
        }
      }
    }
    const secretMap = /* @__PURE__ */ new Map();
    if (Array.isArray(req.body?.secrets)) {
      for (const s of req.body.secrets) {
        if (!s || typeof s.dropId !== "string") continue;
        const u = typeof s.steamUsername === "string" ? s.steamUsername.trim().slice(0, 200) : "";
        const p = typeof s.steamPassword === "string" ? s.steamPassword.slice(0, 500) : "";
        const inst = typeof s.instructions === "string" ? s.instructions.trim().slice(0, 600) : "";
        if (u && p) {
          secretMap.set(s.dropId, { steamUsername: u, steamPassword: p, instructions: inst });
        }
      }
    }
    if (Array.isArray(req.body?.drops) && req.body.drops.length > 0) {
      for (const d of req.body.drops) {
        if (!d || typeof d.id !== "string" || typeof d.title !== "string") continue;
        const sec = secretMap.get(d.id);
        const existingDrop = db.drops.find((x) => x.id === d.id);
        const games = Array.isArray(d.games) ? d.games.map((g) => String(g).slice(0, 80)).filter(Boolean).slice(0, 40) : [];
        const unlockReq = d.unlockRequirement === "like" || d.unlockRequirement === "comment" || d.unlockRequirement === "vip" ? d.unlockRequirement : "login";
        if (existingDrop) {
          existingDrop.title = String(d.title).slice(0, 100);
          existingDrop.description = String(d.description || existingDrop.description).slice(0, 2e3);
          if (games.length > 0) existingDrop.games = games;
          existingDrop.pointsCost = Math.max(0, Math.min(5e3, Math.floor(Number(d.pointsCost) || 0)));
          existingDrop.unlockRequirement = unlockReq;
          existingDrop.access = d.access === "vip" ? "vip" : "free";
          existingDrop.status = d.status === "disabled" ? "disabled" : "active";
          existingDrop.pinned = Boolean(d.pinned);
          if (typeof d.instructions === "string") {
            existingDrop.instructions = d.instructions.slice(0, 600);
          }
          changed = true;
          continue;
        }
        if (!sec && req.body?.allowWithoutSecrets !== true) continue;
        db.drops.push({
          id: d.id.slice(0, 128),
          title: String(d.title).slice(0, 100),
          description: String(d.description || "Steam account listing").slice(0, 2e3),
          games,
          pointsCost: Math.max(0, Math.min(5e3, Math.floor(Number(d.pointsCost) || 0))),
          unlockRequirement: unlockReq,
          access: d.access === "vip" ? "vip" : "free",
          status: d.status === "disabled" ? "disabled" : "active",
          pinned: Boolean(d.pinned),
          publisherId: String(d.publisherId || "").slice(0, 128),
          publisherName: String(d.publisherName || "Member").slice(0, 32),
          publisherLevel: Math.max(1, Math.floor(Number(d.publisherLevel) || 1)),
          publisherRole: d.publisherRole === "admin" ? "admin" : d.publisherRole === "mod" ? "mod" : "user",
          publisherColor: String(d.publisherColor || "#E2E8F0").slice(0, 32),
          publisherBadge: String(d.publisherBadge || "").slice(0, 24),
          publisherJoinedAt: typeof d.publisherJoinedAt === "string" ? d.publisherJoinedAt : (/* @__PURE__ */ new Date()).toISOString(),
          views: 0,
          likes: [],
          reports: [],
          unlockedBy: [],
          steamVerified: Boolean(d.steamVerified),
          steamId64: String(d.steamId64 || "").slice(0, 64),
          steamPersonaName: String(d.steamPersonaName || "").slice(0, 64),
          steamProfileUrl: String(d.steamProfileUrl || "").slice(0, 300),
          steamAvatarUrl: sanitizeImageUrl(d.steamAvatarUrl),
          steamPrivacy: d.steamVerified ? "public" : "login-only",
          vacBanned: false,
          steamUsername: sec?.steamUsername || "",
          encryptedPassword: sec?.steamPassword ? encryptCredential(sec.steamPassword) : "",
          instructions: sec?.instructions || String(d.instructions || "").slice(0, 600),
          createdAt: typeof d.createdAt === "string" ? d.createdAt : (/* @__PURE__ */ new Date()).toISOString()
        });
        changed = true;
      }
    }
    for (const [dropId, sec] of secretMap.entries()) {
      const drop = db.drops.find((x) => x.id === dropId);
      if (!drop) continue;
      if (!drop.steamUsername || !drop.encryptedPassword) {
        drop.steamUsername = sec.steamUsername;
        drop.encryptedPassword = encryptCredential(sec.steamPassword);
        if (sec.instructions) {
          drop.instructions = sec.instructions;
        }
        changed = true;
      }
    }
    if (changed) saveDb(db);
    res.json({ ok: true, restored: changed });
  });
  app2.get("/api/admin/export-backup", requireOwner, (_req, res) => {
    const db = getDb();
    const drops = db.drops.map((d) => {
      let plainPass = "";
      try {
        plainPass = d.encryptedPassword ? decryptCredential(d.encryptedPassword) : "";
      } catch {
        plainPass = "";
      }
      return {
        id: d.id,
        title: d.title,
        description: d.description,
        games: d.games,
        gamesCount: d.games.length,
        pointsCost: d.pointsCost,
        unlockRequirement: d.unlockRequirement,
        access: d.access,
        status: d.status,
        pinned: d.pinned,
        publisherId: d.publisherId,
        publisherName: d.publisherName,
        publisherLevel: d.publisherLevel,
        publisherRole: d.publisherRole,
        publisherColor: d.publisherColor,
        publisherBadge: d.publisherBadge,
        publisherJoinedAt: d.publisherJoinedAt,
        views: d.views,
        steamVerified: d.steamVerified,
        steamId64: d.steamId64,
        steamPersonaName: d.steamPersonaName,
        steamProfileUrl: d.steamProfileUrl,
        steamAvatarUrl: d.steamAvatarUrl,
        steamPrivacy: d.steamPrivacy,
        vacBanned: d.vacBanned,
        steamUsername: d.steamUsername,
        steamPassword: plainPass,
        instructions: d.instructions,
        createdAt: d.createdAt
      };
    });
    const users = db.users.filter((u) => !u.isSeededLeader).map((u) => ({
      ...sanitizeUser(u),
      disabled: u.disabled
    }));
    res.json({
      exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
      config: db.config,
      users,
      drops,
      comments: db.comments,
      products: db.products,
      giveaways: db.giveaways
    });
  });
  app2.post("/api/admin/import-backup", requireOwner, (req, res) => {
    const db = getDb();
    const payload = req.body || {};
    let importedUsers = 0;
    let importedDrops = 0;
    let importedCredentials = 0;
    let importedComments = 0;
    if (payload.config && typeof payload.config === "object") {
      const c = payload.config;
      if (typeof c.announcement === "string") db.config.announcement = c.announcement.slice(0, 300);
      if (typeof c.announcementImageUrl === "string") {
        db.config.announcementImageUrl = sanitizeImageUrl(c.announcementImageUrl);
      }
      if (typeof c.telegramHandle === "string" && c.telegramHandle.trim()) {
        db.config.telegramHandle = c.telegramHandle.trim().slice(0, 64);
      }
      if (typeof c.telegramUrl === "string" && c.telegramUrl.startsWith("http")) {
        db.config.telegramUrl = c.telegramUrl.slice(0, 200);
      }
      if (typeof c.maintenanceMode === "boolean") db.config.maintenanceMode = c.maintenanceMode;
    }
    if (Array.isArray(payload.users)) {
      for (const raw of payload.users) {
        if (!raw || typeof raw.id !== "string" || typeof raw.username !== "string") continue;
        const id = raw.id.trim().slice(0, 128);
        const email = typeof raw.email === "string" ? raw.email.trim().toLowerCase() : `${id}@public.steamdrop.local`;
        const existing = db.users.find((u) => u.id === id || !email.endsWith("@public.steamdrop.local") && u.email.toLowerCase() === email);
        if (!existing) {
          const { hash, salt } = hashPassword(crypto3.randomBytes(24).toString("hex"));
          db.users.push({
            id,
            email,
            username: raw.username.trim().slice(0, 24) || "Member",
            displayName: typeof raw.displayName === "string" ? raw.displayName.trim().slice(0, 32) : "",
            avatarUrl: sanitizeImageUrl(raw.avatarUrl),
            passwordHash: hash,
            salt,
            xp: Math.max(1, Math.floor(Number(raw.xp) || 1)),
            points: Math.max(0, Math.floor(Number(raw.points) || 0)),
            plan: raw.plan === "pro" ? "pro" : raw.plan === "premium" ? "premium" : "free",
            planUntil: typeof raw.planUntil === "string" ? raw.planUntil : null,
            role: isOwnerUser({ email }) ? "admin" : raw.role === "mod" ? "mod" : "user",
            nameColor: typeof raw.nameColor === "string" ? raw.nameColor.slice(0, 32) : "#E2E8F0",
            badge: typeof raw.badge === "string" ? raw.badge.slice(0, 24) : "",
            bio: typeof raw.bio === "string" ? raw.bio.slice(0, 240) : "",
            createdAt: typeof raw.createdAt === "string" ? raw.createdAt : (/* @__PURE__ */ new Date()).toISOString(),
            disabled: Boolean(raw.disabled),
            unlocksToday: 0,
            unlocksDate: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)
          });
          importedUsers += 1;
        } else {
          if (typeof raw.xp === "number" && raw.xp > existing.xp) existing.xp = Math.floor(raw.xp);
          if (typeof raw.points === "number" && raw.points > existing.points) existing.points = Math.floor(raw.points);
          if (raw.plan === "pro" || raw.plan === "premium") existing.plan = raw.plan;
          if (!existing.displayName && typeof raw.displayName === "string") existing.displayName = raw.displayName.slice(0, 32);
          if (!existing.avatarUrl && typeof raw.avatarUrl === "string") existing.avatarUrl = sanitizeImageUrl(raw.avatarUrl);
        }
      }
    }
    if (Array.isArray(payload.drops)) {
      for (const raw of payload.drops) {
        if (!raw || typeof raw.title !== "string") continue;
        const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 128) : newId("drop");
        const steamUsername = typeof raw.steamUsername === "string" ? raw.steamUsername.trim().slice(0, 200) : typeof raw.accountUsername === "string" ? raw.accountUsername.trim().slice(0, 200) : "";
        const steamPassword = typeof raw.steamPassword === "string" ? raw.steamPassword.slice(0, 500) : typeof raw.accountPassword === "string" ? raw.accountPassword.slice(0, 500) : "";
        const existing = db.drops.find((d) => d.id === id);
        if (existing) {
          if (steamUsername && steamPassword) {
            existing.steamUsername = steamUsername;
            existing.encryptedPassword = encryptCredential(steamPassword);
            importedCredentials += 1;
          }
          if (typeof raw.instructions === "string" && raw.instructions.trim()) {
            existing.instructions = raw.instructions.trim().slice(0, 600);
          }
          continue;
        }
        const games = Array.isArray(raw.games) ? raw.games.map((g) => String(g).trim().slice(0, 80)).filter(Boolean).slice(0, 40) : ["Steam Game"];
        const unlockReq = raw.unlockRequirement === "like" || raw.unlockRequirement === "comment" || raw.unlockRequirement === "vip" ? raw.unlockRequirement : "login";
        db.drops.push({
          id,
          title: raw.title.trim().slice(0, 100) || "Steam Drop",
          description: String(raw.description || "Steam account listing").trim().slice(0, 2e3),
          games: games.length ? games : ["Steam Game"],
          pointsCost: Math.max(0, Math.min(5e3, Math.floor(Number(raw.pointsCost) || 0))),
          unlockRequirement: unlockReq,
          access: raw.access === "vip" ? "vip" : "free",
          status: raw.status === "disabled" ? "disabled" : "active",
          pinned: Boolean(raw.pinned),
          publisherId: String(raw.publisherId || "").slice(0, 128),
          publisherName: String(raw.publisherName || "Member").slice(0, 32),
          publisherLevel: Math.max(1, Math.floor(Number(raw.publisherLevel) || 1)),
          publisherRole: raw.publisherRole === "admin" ? "admin" : raw.publisherRole === "mod" ? "mod" : "user",
          publisherColor: String(raw.publisherColor || "#E2E8F0").slice(0, 32),
          publisherBadge: String(raw.publisherBadge || "").slice(0, 24),
          publisherJoinedAt: typeof raw.publisherJoinedAt === "string" ? raw.publisherJoinedAt : (/* @__PURE__ */ new Date()).toISOString(),
          views: Math.max(0, Math.floor(Number(raw.views) || 0)),
          likes: [],
          reports: [],
          unlockedBy: [],
          steamVerified: Boolean(raw.steamVerified),
          steamId64: String(raw.steamId64 || "").slice(0, 64),
          steamPersonaName: String(raw.steamPersonaName || "").slice(0, 64),
          steamProfileUrl: String(raw.steamProfileUrl || "").slice(0, 300),
          steamAvatarUrl: sanitizeImageUrl(raw.steamAvatarUrl),
          steamPrivacy: raw.steamVerified ? "public" : "login-only",
          vacBanned: Boolean(raw.vacBanned),
          steamUsername,
          encryptedPassword: steamPassword ? encryptCredential(steamPassword) : "",
          instructions: String(raw.instructions || "Switch to Offline Mode after downloading.").slice(0, 600),
          createdAt: typeof raw.createdAt === "string" ? raw.createdAt : (/* @__PURE__ */ new Date()).toISOString()
        });
        importedDrops += 1;
        if (steamUsername && steamPassword) importedCredentials += 1;
      }
    }
    if (Array.isArray(payload.comments)) {
      for (const c of payload.comments) {
        if (!c || typeof c.dropId !== "string" || typeof c.text !== "string") continue;
        const id = typeof c.id === "string" && c.id.trim() ? c.id.trim().slice(0, 128) : newId("c");
        if (!db.comments.some((x) => x.id === id)) {
          db.comments.push({
            id,
            dropId: c.dropId.slice(0, 128),
            uid: String(c.uid || "").slice(0, 128),
            username: String(c.username || "Member").slice(0, 32),
            level: Math.max(1, Math.floor(Number(c.level) || 1)),
            role: c.role === "admin" ? "admin" : c.role === "mod" ? "mod" : "user",
            nameColor: String(c.nameColor || "#E2E8F0").slice(0, 32),
            badge: String(c.badge || "").slice(0, 24),
            text: c.text.slice(0, 1e3),
            parentId: null,
            likes: [],
            createdAt: typeof c.createdAt === "string" ? c.createdAt : (/* @__PURE__ */ new Date()).toISOString()
          });
          importedComments += 1;
        }
      }
    }
    if (Array.isArray(payload.products)) {
      for (const p of payload.products) {
        if (!p || typeof p.id !== "string" || typeof p.title !== "string") continue;
        if (!db.products.some((x) => x.id === p.id)) {
          db.products.push({
            id: p.id,
            title: String(p.title).slice(0, 100),
            category: String(p.category || "Item").slice(0, 60),
            pricePoints: Math.max(0, Math.floor(Number(p.pricePoints) || 0)),
            inStock: Boolean(p.inStock),
            stockCount: Math.max(0, Math.floor(Number(p.stockCount) || 0)),
            rating: Number(p.rating) || 5,
            gradient: String(p.gradient || "from-teal-500/40 via-slate-800 to-indigo-900").slice(0, 120),
            tag: String(p.tag || "ITEM").slice(0, 16),
            description: String(p.description || "").slice(0, 500),
            imageUrl: sanitizeImageUrl(p.imageUrl)
          });
        }
      }
    }
    if (Array.isArray(payload.giveaways)) {
      for (const g of payload.giveaways) {
        if (!g || typeof g.id !== "string" || typeof g.title !== "string") continue;
        if (!db.giveaways.some((x) => x.id === g.id)) {
          db.giveaways.push({
            id: g.id,
            title: String(g.title).slice(0, 120),
            description: String(g.description || "").slice(0, 800),
            prize: String(g.prize || "").slice(0, 80),
            status: g.status === "ended" ? "ended" : "active",
            maxEntries: Math.max(1, Math.floor(Number(g.maxEntries) || 500)),
            entries: [],
            endsAt: String(g.endsAt || "").slice(0, 60),
            taskLabel: String(g.taskLabel || "").slice(0, 180),
            taskUrl: String(g.taskUrl || "https://t.me/omarr_rr1").slice(0, 300),
            secretCodeHash: null,
            requiresCode: false,
            winner: typeof g.winner === "string" ? g.winner.slice(0, 60) : null,
            imageUrl: sanitizeImageUrl(g.imageUrl)
          });
        }
      }
    }
    saveDb(db);
    res.json({
      ok: true,
      importedUsers,
      importedDrops,
      importedCredentials,
      importedComments
    });
  });
  app2.post("/api/premium/buy-with-points", requireAuth, async (req, res) => {
    const authUser = req.authUser;
    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);
    if (user.points < 499) {
      res.status(400).json({ error: "You need 499 pts to buy Premium, or pay directly via Telegram @omarr_rr1." });
      return;
    }
    user.points -= 499;
    user.plan = "premium";
    user.planUntil = new Date(Date.now() + 30 * 864e5).toISOString();
    user.statsUpdatedAt = Date.now();
    saveDb(db);
    res.json({ ok: true, user: sanitizeUser(user) });
  });
  app2.get("/api/messages", requireAuth, (req, res) => {
    const authUser = req.authUser;
    const db = getDb();
    const list = db.messages.filter((m) => m.fromUid === authUser.id || m.toUid === authUser.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    db.messages.forEach((m) => {
      if (m.toUid === authUser.id) m.read = true;
    });
    saveDb(db);
    res.json({ messages: list });
  });
  app2.post("/api/messages", requireAuth, (req, res) => {
    const authUser = req.authUser;
    const toUsername = String(req.body?.toUsername || "Omar").trim();
    const text = String(req.body?.text || "").trim();
    if (text.length < 1 || text.length > 800) {
      res.status(400).json({ error: "Message cannot be empty." });
      return;
    }
    const db = getDb();
    const target = db.users.find((u) => u.username.toLowerCase() === toUsername.toLowerCase());
    if (!target) {
      res.status(404).json({ error: "Recipient not found." });
      return;
    }
    const msg = {
      id: newId("m"),
      fromUid: authUser.id,
      fromName: authUser.username,
      toUid: target.id,
      text,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      read: false
    };
    db.messages.push(msg);
    saveDb(db);
    res.status(201).json({ message: msg });
  });
  app2.get("/api/notifications", requireAuth, (req, res) => {
    const authUser = req.authUser;
    const db = getDb();
    const list = db.notifications.filter((n) => n.uid === authUser.id).slice(0, 30);
    db.notifications.forEach((n) => {
      if (n.uid === authUser.id) n.read = true;
    });
    saveDb(db);
    res.json({ notifications: list });
  });
  app2.get("/api/profile/stats", requireAuth, (req, res) => {
    const authUser = req.authUser;
    const db = getDb();
    const myDrops = db.drops.filter((d) => d.publisherId === authUser.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const uploadsCount = myDrops.length;
    const totalLikes = myDrops.reduce((sum, d) => sum + d.likes.length, 0);
    const totalSales = myDrops.reduce(
      (sum, d) => sum + d.unlockedBy.filter((uid) => uid !== d.publisherId).length,
      0
    );
    const uploads = myDrops.map((d) => {
      const cc = db.comments.filter((c) => c.dropId === d.id).length;
      return formatDropForPublic(d, authUser, cc);
    });
    res.json({ uploadsCount, totalLikes, totalSales, uploads });
  });
  const WHEEL_DAILY_LIMIT = 5;
  const AD_MIN_ELAPSED_MS = 7500;
  function syncDailyCounters(u) {
    const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    if (u.spinsDate !== today) {
      u.spinsDate = today;
      u.spinsToday = 0;
    }
    if (u.storeAdsDate !== today) {
      u.storeAdsDate = today;
      u.storeAdsToday = 0;
    }
  }
  app2.get("/api/wheel/status", requireAuth, (req, res) => {
    const authUser = req.authUser;
    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    syncDailyCounters(user);
    saveDb(db);
    res.json({
      spinsUsedToday: user.spinsToday ?? 0,
      spinsLimit: WHEEL_DAILY_LIMIT,
      spinsRemaining: Math.max(0, WHEEL_DAILY_LIMIT - (user.spinsToday ?? 0)),
      storeAdsToday: user.storeAdsToday ?? 0,
      storeAdsLimit: null,
      storeAdsRemaining: null
    });
  });
  app2.post("/api/ads/session", requireAuth, (req, res) => {
    const authUser = req.authUser;
    const purpose = req.body?.purpose === "wheel" ? "wheel" : req.body?.purpose === "store" ? "store" : null;
    if (!purpose) {
      res.status(400).json({ error: "Invalid ad session purpose." });
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    syncDailyCounters(user);
    if (purpose === "wheel" && (user.spinsToday ?? 0) >= WHEEL_DAILY_LIMIT) {
      res.status(429).json({ error: `Daily limit reached (${WHEEL_DAILY_LIMIT}/${WHEEL_DAILY_LIMIT} spins today). Come back tomorrow!` });
      return;
    }
    const session = {
      id: newId("ad"),
      uid: user.id,
      purpose,
      startedAt: Date.now(),
      consumed: false
    };
    db.adSessions.push(session);
    if (db.adSessions.length > 500) {
      db.adSessions = db.adSessions.slice(-500);
    }
    saveDb(db);
    res.json({ sessionId: session.id, purpose });
  });
  app2.post("/api/wheel/spin", requireAuth, async (req, res) => {
    const authUser = req.authUser;
    const sessionId = String(req.body?.sessionId || "");
    const adGranted = req.body?.adGranted === true;
    if (!adGranted) {
      res.status(400).json({ error: "Please finish watching the rewarded ad before spinning." });
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);
    syncDailyCounters(user);
    if ((user.spinsToday ?? 0) >= WHEEL_DAILY_LIMIT) {
      res.status(429).json({ error: `Daily limit reached (${WHEEL_DAILY_LIMIT}/${WHEEL_DAILY_LIMIT} spins).` });
      return;
    }
    const session = db.adSessions.find(
      (s) => s.id === sessionId && s.uid === user.id && s.purpose === "wheel" && !s.consumed
    );
    if (!session) {
      res.status(400).json({ error: "Invalid or already used rewarded ad session." });
      return;
    }
    const elapsedWheelMs = Date.now() - session.startedAt;
    if (elapsedWheelMs < AD_MIN_ELAPSED_MS) {
      res.status(400).json({ error: `Please finish watching the ad (${Math.ceil((AD_MIN_ELAPSED_MS - elapsedWheelMs) / 1e3)}s left).` });
      return;
    }
    session.consumed = true;
    user.spinsToday = (user.spinsToday ?? 0) + 1;
    const roll = crypto3.randomInt(100);
    let prize = 1;
    if (roll < 80) prize = 1;
    else if (roll < 92) prize = 2;
    else if (roll < 97) prize = 3;
    else prize = 4;
    user.points += prize;
    user.xp += 5;
    user.statsUpdatedAt = Date.now();
    db.notifications.unshift({
      id: newId("n"),
      uid: user.id,
      title: `Lucky Wheel: +${prize} pt${prize > 1 ? "s" : ""}!`,
      body: `Spin ${user.spinsToday}/${WHEEL_DAILY_LIMIT} today awarded ${prize} point${prize > 1 ? "s" : ""} and +5 XP.`,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      read: false
    });
    saveDb(db);
    res.json({
      prize,
      spinsUsedToday: user.spinsToday,
      spinsLimit: WHEEL_DAILY_LIMIT,
      spinsRemaining: Math.max(0, WHEEL_DAILY_LIMIT - user.spinsToday),
      user: sanitizeUser(user)
    });
  });
  app2.post("/api/store/claim-ad-reward", requireAuth, async (req, res) => {
    const authUser = req.authUser;
    const sessionId = String(req.body?.sessionId || "");
    const adGranted = req.body?.adGranted === true;
    if (!adGranted) {
      res.status(400).json({ error: "Ad reward was not completed yet." });
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);
    syncDailyCounters(user);
    const session = db.adSessions.find(
      (s) => s.id === sessionId && s.uid === user.id && s.purpose === "store" && !s.consumed
    );
    if (!session) {
      res.status(400).json({ error: "Invalid or already claimed rewarded ad session." });
      return;
    }
    const elapsedStoreMs = Date.now() - session.startedAt;
    if (elapsedStoreMs < AD_MIN_ELAPSED_MS) {
      res.status(400).json({ error: `Please finish watching the ad (${Math.ceil((AD_MIN_ELAPSED_MS - elapsedStoreMs) / 1e3)}s left).` });
      return;
    }
    session.consumed = true;
    user.storeAdsToday = (user.storeAdsToday ?? 0) + 1;
    const rewardPts = 1;
    user.points += rewardPts;
    user.xp += 5;
    user.statsUpdatedAt = Date.now();
    db.notifications.unshift({
      id: newId("n"),
      uid: user.id,
      title: `+${rewardPts} pt Earned!`,
      body: `Rewarded ad completed (#${user.storeAdsToday} today).`,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      read: false
    });
    saveDb(db);
    res.json({
      rewardPts,
      storeAdsToday: user.storeAdsToday,
      storeAdsLimit: null,
      storeAdsRemaining: null,
      user: sanitizeUser(user)
    });
  });
  function applyReferralIfEligible(db, invitee, rawCode) {
    const normalized = String(rawCode || "").trim().toUpperCase().slice(0, 32);
    if (!normalized || normalized.length < 3) {
      return { applied: false, reason: "empty" };
    }
    if (invitee.referredBy || db.referrals.some((r) => r.inviteeUid === invitee.id)) {
      return { applied: false, reason: "already_referred" };
    }
    const inviter = db.users.find(
      (u) => !u.isSeededLeader && !u.disabled && ((u.referralCode || generateReferralCode(u.id)).toUpperCase() === normalized || u.username.toUpperCase() === normalized)
    );
    if (!inviter) {
      return { applied: false, reason: "invalid_code" };
    }
    if (inviter.id === invitee.id || inviter.email.toLowerCase() === invitee.email.toLowerCase()) {
      return { applied: false, reason: "self_referral" };
    }
    if (inviter.referredBy === invitee.id) {
      return { applied: false, reason: "circular" };
    }
    const inviterCode = inviter.referralCode || generateReferralCode(inviter.id);
    inviter.referralCode = inviterCode;
    inviter.points += REFERRAL_INVITER_REWARD_PTS;
    inviter.xp += REFERRAL_INVITER_REWARD_XP;
    inviter.referralsCount = (inviter.referralsCount ?? 0) + 1;
    inviter.referralPointsEarned = (inviter.referralPointsEarned ?? 0) + REFERRAL_INVITER_REWARD_PTS;
    invitee.referredBy = inviter.id;
    invitee.points += REFERRAL_INVITEE_REWARD_PTS;
    invitee.xp += REFERRAL_INVITEE_REWARD_XP;
    const inviterName = inviter.displayName || inviter.username;
    const inviteeName = invitee.displayName || invitee.username;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.referrals.unshift({
      id: newId("ref"),
      inviterUid: inviter.id,
      inviterName,
      inviteeUid: invitee.id,
      inviteeName,
      inviterRewardPts: REFERRAL_INVITER_REWARD_PTS,
      inviteeRewardPts: REFERRAL_INVITEE_REWARD_PTS,
      createdAt: now
    });
    db.notifications.unshift({
      id: newId("n"),
      uid: inviter.id,
      title: `Referral Bonus: +${REFERRAL_INVITER_REWARD_PTS} pts!`,
      body: `${inviteeName} joined using your invite link. You earned +${REFERRAL_INVITER_REWARD_PTS} pts and +${REFERRAL_INVITER_REWARD_XP} XP!`,
      createdAt: now,
      read: false
    });
    db.notifications.unshift({
      id: newId("n"),
      uid: invitee.id,
      title: `Welcome Bonus: +${REFERRAL_INVITEE_REWARD_PTS} pts!`,
      body: `You joined with ${inviterName}'s invite code and earned +${REFERRAL_INVITEE_REWARD_PTS} pts and +${REFERRAL_INVITEE_REWARD_XP} XP!`,
      createdAt: now,
      read: false
    });
    return {
      applied: true,
      inviterUid: inviter.id,
      inviterName,
      referralCode: inviterCode
    };
  }
  app2.get("/api/referrals/status", requireAuth, (req, res) => {
    const authUser = req.authUser;
    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    if (!user.referralCode) {
      user.referralCode = generateReferralCode(user.id);
      saveDb(db);
    }
    const referralCode = user.referralCode;
    const origin = getPublicOrigin(req);
    const shareUrl = `${origin}/?ref=${encodeURIComponent(referralCode)}`;
    const recentReferrals = db.referrals.filter((r) => r.inviterUid === user.id).slice(0, 20).map((r) => ({
      id: r.id,
      inviteeName: r.inviteeName,
      rewardPts: r.inviterRewardPts,
      createdAt: r.createdAt
    }));
    const totalReferrals = Math.max(user.referralsCount ?? 0, db.referrals.filter((r) => r.inviterUid === user.id).length);
    const totalEarnedPts = Math.max(
      user.referralPointsEarned ?? 0,
      db.referrals.filter((r) => r.inviterUid === user.id).reduce((sum, r) => sum + r.inviterRewardPts, 0)
    );
    const inviterDoc = user.referredBy ? db.users.find((u) => u.id === user.referredBy) : null;
    const accountAgeMs = Date.now() - new Date(user.createdAt).getTime();
    const canClaimCode = !user.referredBy && accountAgeMs <= 7 * 864e5;
    res.json({
      referralCode,
      shareUrl,
      referralsCount: totalReferrals,
      referralPointsEarned: totalEarnedPts,
      inviterRewardPts: REFERRAL_INVITER_REWARD_PTS,
      inviterRewardXp: REFERRAL_INVITER_REWARD_XP,
      inviteeRewardPts: REFERRAL_INVITEE_REWARD_PTS,
      inviteeRewardXp: REFERRAL_INVITEE_REWARD_XP,
      referredByName: inviterDoc ? inviterDoc.displayName || inviterDoc.username : null,
      canClaimCode,
      recentReferrals,
      user: sanitizeUser(user)
    });
  });
  app2.post("/api/referrals/claim", requireAuth, async (req, res) => {
    const authUser = req.authUser;
    const rawCode = String(req.body?.code || "").trim();
    if (!rawCode || rawCode.length < 3) {
      res.status(400).json({ error: "Please enter a valid referral code." });
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);
    if (user.referredBy) {
      res.status(409).json({ error: "You have already claimed a referral reward." });
      return;
    }
    const accountAgeMs = Date.now() - new Date(user.createdAt).getTime();
    if (accountAgeMs > 7 * 864e5) {
      res.status(403).json({ error: "Referral codes can only be claimed within 7 days of joining." });
      return;
    }
    const result = applyReferralIfEligible(db, user, rawCode);
    if (!result.applied) {
      const msgMap = {
        empty: { status: 400, msg: "Please enter a valid referral code." },
        already_referred: { status: 409, msg: "You have already claimed a referral reward." },
        invalid_code: { status: 404, msg: "Referral code not found." },
        self_referral: { status: 400, msg: "You cannot use your own referral code." },
        circular: { status: 400, msg: "Cannot mutually refer the user who invited you." }
      };
      const info = msgMap[result.reason] || { status: 400, msg: "Could not apply referral code." };
      res.status(info.status).json({ error: info.msg });
      return;
    }
    user.statsUpdatedAt = Date.now();
    saveDb(db);
    res.json({
      ok: true,
      inviterUid: result.inviterUid,
      inviterName: result.inviterName,
      referralCode: result.referralCode,
      ptsEarned: REFERRAL_INVITEE_REWARD_PTS,
      xpEarned: REFERRAL_INVITEE_REWARD_XP,
      user: sanitizeUser(user)
    });
  });
  return app2;
}
async function startServer() {
  const app2 = buildApp();
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app2.use(vite.middlewares);
  } else {
    const distDir = path3.resolve(process.cwd(), "dist");
    if (fs3.existsSync(distDir)) {
      app2.use(express.static(distDir));
      app2.get("*", (_req, res) => {
        res.sendFile(path3.join(distDir, "index.html"));
      });
    }
  }
  app2.listen(PORT, "0.0.0.0", () => {
    console.log(`Steam Family server running on http://0.0.0.0:${PORT}`);
  });
}
var entryFile = process.argv[1] ? path3.resolve(process.argv[1]) : "";
var isDirectServerRun = !process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_NAME && /(?:^|[\\/])server\.(?:ts|js|mjs)$/.test(entryFile);
if (isDirectServerRun) {
  startServer().catch((err) => {
    console.error("Failed to start Steam Family server:", err);
    process.exit(1);
  });
}

// server/vercelEntry.ts
var app = buildApp();
var vercelEntry_default = app;
export {
  vercelEntry_default as default
};
