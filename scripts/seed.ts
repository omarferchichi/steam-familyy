/**
 * Seeds SteamDrop Firestore config, sample Drops, encrypted dropSecrets,
 * and the optional DEBUG-only demo user (user@steamdrop.app / mtp123).
 *
 * Usage:
 *   DROPS_ENCRYPTION_KEY="<base64-32-bytes>" \
 *   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json \
 *   npx ts-node seed.ts
 */
import * as crypto from 'crypto';
import * as admin from 'firebase-admin';

const ENC_KEY = process.env.DROPS_ENCRYPTION_KEY;
if (!ENC_KEY) {
  console.error('Missing DROPS_ENCRYPTION_KEY env var (base64 32 bytes or 64 hex chars).');
  process.exit(1);
}

function encryptSecret(plaintext: string, rawKey: string): string {
  const trimmed = rawKey.trim();
  const key = /^[0-9a-fA-F]{64}$/.test(trimmed)
    ? Buffer.from(trimmed, 'hex')
    : Buffer.from(trimmed, 'base64');
  if (key.length !== 32) {
    throw new Error('DROPS_ENCRYPTION_KEY must be 32 bytes.');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

admin.initializeApp();
const db = admin.firestore();

const SEED_DROPS = [
  {
    id: 'drop-aaa-rpg-vault',
    title: 'AAA Action RPG Mega Vault',
    description: 'Massive curated library of open-world RPGs and souls-like adventures. Launch in offline mode after initial download for uninterrupted play.',
    access: 'free',
    pinned: true,
    instructions: '1. Sign in to the client.\n2. Download your chosen title.\n3. Switch to Offline Mode immediately.\n4. Do NOT change password or email.',
    games: [
      { name: 'Elden Ring', coverUrl: '' },
      { name: 'Cyberpunk 2077', coverUrl: '' },
      { name: 'Baldur’s Gate 3', coverUrl: '' },
      { name: 'Black Myth: Wukong', coverUrl: '' },
      { name: 'The Witcher 3', coverUrl: '' },
      { name: 'Sekiro: Shadows Die Twice', coverUrl: '' },
    ],
    sampleUser: 'sd_vault_rpg_01',
    samplePass: 'REPLACE_WITH_REAL_ROTATED_PASS_1',
  },
  {
    id: 'drop-vip-story-pack',
    title: 'VIP Cinematic Story Collection',
    description: 'Exclusive owner-verified story masterpieces with Day-1 DLC included. Instant zero-ad unlock for active VIP members.',
    access: 'vip',
    pinned: true,
    instructions: 'VIP instant access. Always keep Steam Cloud disabled on shared saves and switch to Offline Mode.',
    games: [
      { name: 'Ghost of Tsushima', coverUrl: '' },
      { name: 'Red Dead Redemption 2', coverUrl: '' },
      { name: 'God of War Ragnarök', coverUrl: '' },
      { name: 'Horizon Forbidden West', coverUrl: '' },
      { name: 'The Last of Us Part I', coverUrl: '' },
    ],
    sampleUser: 'sd_vip_story_09',
    samplePass: 'REPLACE_WITH_REAL_ROTATED_PASS_2',
  },
  {
    id: 'drop-indie-gems',
    title: 'Best Indie & Roguelike Gems',
    description: 'Lightweight, critically acclaimed indie hits perfect for laptops, handhelds, and weekend sessions.',
    access: 'free',
    pinned: false,
    instructions: 'Offline mode recommended so everyone keeps separate local saves.',
    games: [
      { name: 'Hades II', coverUrl: '' },
      { name: 'Hollow Knight', coverUrl: '' },
      { name: 'Balatro', coverUrl: '' },
      { name: 'Dave the Diver', coverUrl: '' },
      { name: 'Celeste', coverUrl: '' },
    ],
    sampleUser: 'sd_indie_pack_04',
    samplePass: 'REPLACE_WITH_REAL_ROTATED_PASS_3',
  },
];

async function seedDemoUser() {
  if (process.env.SEED_DEMO_USER !== 'true') {
    console.log('Skipping demo user creation (set SEED_DEMO_USER=true for dev/staging only).');
    return;
  }
  const email = 'user@steamdrop.app';
  let user: admin.auth.UserRecord;
  try {
    user = await admin.auth().getUserByEmail(email);
  } catch {
    user = await admin.auth().createUser({
      email,
      password: process.env.DEMO_USER_PASSWORD ?? 'mtp123',
      displayName: 'user',
      emailVerified: true,
      disabled: false,
    });
  }
  await db.collection('users').doc(user.uid).set(
    {
      email,
      username: 'user',
      photoUrl: null,
      level: 1,
      xp: 0,
      plan: 'free',
      vipUntil: null,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      disabled: false,
      unlocksToday: 0,
      unlocksDate: new Date().toISOString().slice(0, 10),
      deviceHash: 'demo-seed',
    },
    { merge: true }
  );
  console.log(`Seeded DEBUG demo user ${email} (${user.uid}) — free plan, verified, non-admin.`);
}

async function main() {
  await db.collection('config').doc('app').set(
    {
      dailyFreeUnlockLimit: 5,
      autoDisableReportThreshold: 5,
      maintenanceMode: false,
      donateUrl: 'https://buymeacoffee.com/steamdrop',
      vipMonthlyPriceUsd: 4.99,
      vipYearlyPriceUsd: 39.99,
      bannerSlotsEnabled: true,
      memberCountOffset: 30140,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  for (const drop of SEED_DROPS) {
    await db.collection('drops').doc(drop.id).set(
      {
        title: drop.title,
        description: drop.description,
        games: drop.games,
        gamesCount: drop.games.length,
        access: drop.access,
        instructions: drop.instructions,
        pinned: drop.pinned,
        status: 'active',
        views: 1200 + Math.floor(Math.random() * 9000),
        likes: 180 + Math.floor(Math.random() * 600),
        reportsCount: 0,
        unlocksCount: 0,
        publisherName: 'SteamDrop Owner',
        publisherLevel: 10,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    await db.collection('dropSecrets').doc(drop.id).set({
      encryptedUsername: encryptSecret(drop.sampleUser, ENC_KEY!),
      encryptedPassword: encryptSecret(drop.samplePass, ENC_KEY!),
      version: 1,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }

  await seedDemoUser();
  console.log('SteamDrop seed complete.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
