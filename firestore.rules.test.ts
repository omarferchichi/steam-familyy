/**
 * Firestore Security Rules Emulator Unit Tests
 * Run: npx firebase emulators:exec --only firestore "npx tsx firestore.rules.test.ts"
 */
import * as fs from 'fs';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';

async function runTests() {
  const testEnv = await initializeTestEnvironment({
    projectId: 'steamdrop-rules-test',
    firestore: {
      rules: fs.readFileSync('firestore.rules', 'utf8'),
    },
  });

  try {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'drops/drop1'), { title: 'Test Drop', status: 'active', access: 'free' });
      await setDoc(doc(db, 'drops/dropDisabled'), { title: 'Hidden Drop', status: 'disabled', access: 'free' });
      await setDoc(doc(db, 'dropSecrets/drop1'), { encryptedUsername: 'v1:x', encryptedPassword: 'v1:y', version: 1 });
      await setDoc(doc(db, 'admins/adminUid'), { role: 'owner' });
      await setDoc(doc(db, 'users/user1'), {
        email: 'user1@steamdrop.app',
        username: 'user1',
        photoUrl: null,
        level: 1,
        xp: 0,
        plan: 'free',
        vipUntil: null,
        createdAt: '2026-01-01T00:00:00Z',
        disabled: false,
        unlocksToday: 0,
        unlocksDate: '2026-01-01',
        deviceHash: 'abc',
      });
    });

    const anonDb = testEnv.unauthenticatedContext().firestore();
    const userDb = testEnv.authenticatedContext('user1', { email: 'user1@steamdrop.app', email_verified: true }).firestore();
    const fakeAdminDb = testEnv.authenticatedContext('fakeAdmin', { email: 'fake@steamdrop.app', admin: true }).firestore();
    const realAdminDb = testEnv.authenticatedContext('adminUid', { email: 'owner@steamdrop.app', admin: true }).firestore();

    // Public reads active drop, cannot read disabled drop
    await assertSucceeds(getDoc(doc(anonDb, 'drops/drop1')));
    await assertFails(getDoc(doc(anonDb, 'drops/dropDisabled')));

    // ZERO client access to dropSecrets
    await assertFails(getDoc(doc(anonDb, 'dropSecrets/drop1')));
    await assertFails(getDoc(doc(userDb, 'dropSecrets/drop1')));
    await assertFails(getDoc(doc(realAdminDb, 'dropSecrets/drop1')));

    // Regular user cannot self-escalate VIP or level
    await assertFails(updateDoc(doc(userDb, 'users/user1'), { plan: 'vip' }));
    await assertFails(updateDoc(doc(userDb, 'users/user1'), { level: 99 }));
    await assertSucceeds(updateDoc(doc(userDb, 'users/user1'), { username: 'GamerOne' }));

    // Client cannot write drops or unlocks or admins
    await assertFails(setDoc(doc(userDb, 'drops/hacked'), { title: 'x', status: 'active' }));
    await assertFails(setDoc(doc(userDb, 'users/user1/unlocks/drop1'), { dropId: 'drop1', method: 'vip' }));
    await assertFails(setDoc(doc(userDb, 'admins/user1'), { role: 'owner' }));

    // Admin with claim BUT NOT in /admins/{uid} cannot read disabled drops or auditLog
    await assertFails(getDoc(doc(fakeAdminDb, 'drops/dropDisabled')));
    await assertFails(getDoc(doc(fakeAdminDb, 'auditLog/entry1')));
    await assertSucceeds(getDoc(doc(realAdminDb, 'drops/dropDisabled')));

    console.log('All SteamDrop Firestore security rules tests passed.');
  } finally {
    await testEnv.cleanup();
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
