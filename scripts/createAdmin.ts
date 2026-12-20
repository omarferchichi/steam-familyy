/**
 * Grants dual-verified Admin privileges to an existing Firebase Auth user:
 * 1) Sets custom claim { admin: true }
 * 2) Creates /admins/{uid} document in Firestore
 *
 * Usage:
 *   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json npx ts-node createAdmin.ts owner@example.com
 */
import * as admin from 'firebase-admin';

const email = process.argv[2];
if (!email) {
  console.error('Usage: npx ts-node createAdmin.ts <owner-email>');
  process.exit(1);
}

admin.initializeApp();

async function main() {
  const user = await admin.auth().getUserByEmail(email);
  await admin.auth().setCustomUserClaims(user.uid, {
    ...(user.customClaims ?? {}),
    admin: true,
  });

  await admin.firestore().collection('admins').doc(user.uid).set(
    {
      email: user.email,
      role: 'owner',
      grantedAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  console.log(`Granted admin claim + /admins/${user.uid} to ${email}.`);
  console.log('User must sign out and back in to refresh their ID token.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
