# SteamDrop — Production Setup Guide

SteamDrop ("Watch. Unlock. Play.") is delivered with:
- **Android app** (`android/`): Kotlin + Jetpack Compose + MVVM + Hilt + Material 3 (EN + AR RTL)
- **Firebase backend**: `firestore.rules`, `storage.rules`, `firestore.indexes.json`, `functions/` (Gen 2 TypeScript), `scripts/seed.ts`, `scripts/createAdmin.ts`, `firestore.rules.test.ts`
- **CI APK builder**: `.github/workflows/build-apk.yml` (builds real installable debug APK + runs unit tests on GitHub Actions)
- **Companion web preview**: `src/` (interactive dark-navy UI preview; never fakes live Firebase/SSV/payments)

---

## 1. Create Firebase Project (Blaze Plan Required for Cloud Functions)
1. Go to [Firebase Console](https://console.firebase.google.com/) and create a project (e.g. `steamdrop-prod`).
2. Upgrade to the **Blaze (pay-as-you-go)** plan to enable Cloud Functions Gen 2 and Secret Manager.
3. Enable:
   - **Authentication** → Email/Password provider
   - **Cloud Firestore** → Production mode
   - **Cloud Storage**
   - **App Check** → Play Integrity (register Android app with SHA-256 fingerprint)

## 2. Register the Android App
1. Package name: `app.steamdrop`
2. Add your debug and release SHA-1 & SHA-256 fingerprints (`./gradlew signingReport`).
3. Download `google-services.json` and place it at:
   ```
   android/app/google-services.json
   ```
   *(Without this file, the app builds cleanly and shows an honest "Firebase not configured" banner.)*

## 3. Configure Secret Manager Encryption Key
Generate a 32-byte (256-bit) base64 master key and store it **only** in Google Cloud Secret Manager:
```bash
openssl rand -base64 32
firebase functions:secrets:set DROPS_ENCRYPTION_KEY
```
Never paste this key into client code, `BuildConfig`, git, or logs.

## 4. Deploy Rules, Indexes & Cloud Functions
```bash
cd functions && npm install && npm run build && cd ..
firebase deploy --only firestore:rules,firestore:indexes,storage:rules,functions
```
Note the deployed URL of `admobSsvCallback` (e.g. `https://<region>-<project>.cloudfunctions.net/admobSsvCallback`).

## 5. Seed Initial Data & Create Owner Admin
```bash
cd scripts && npm install
export GOOGLE_APPLICATION_CREDENTIALS="/path/to/service-account.json"
export DROPS_ENCRYPTION_KEY="<same-base64-key-as-secret-manager>"

# Seed config + sample drops + encrypted dropSecrets
# Add SEED_DEMO_USER=true ONLY on dev/staging environments!
npx ts-node seed.ts

# Grant dual-verified admin (custom claim admin=true + /admins/{uid})
# First register your owner account inside the app or Firebase Console.
npx ts-node createAdmin.ts owner@yourdomain.com
```
After running `createAdmin.ts`, sign out and back in so the client refreshes its ID token.

## 6. AdMob Rewarded Ads + SSV + UMP Consent
By default, `android/app/build.gradle.kts` ships with official **Google TEST AdMob IDs**:
- App ID: `ca-app-pub-3940256099942544~3347511713`
- Rewarded Unit ID: `ca-app-pub-3940256099942544/5224354917`

Before production release:
1. Create your AdMob App + Rewarded Ad Unit.
2. Enable **Server-side verification (SSV)** on the Rewarded Ad Unit and paste your `admobSsvCallback` HTTPS URL.
3. Replace the test IDs in `android/app/build.gradle.kts` / `AndroidManifest.xml` (or pass via Gradle properties).
4. Configure your GDPR/EEA message in **AdMob → Privacy & messaging** (the app already integrates the Google UMP SDK).

## 7. Google Play Billing (VIP Subscriptions)
VIP purchase verification in `functions/src/index.ts` (`verifyPurchase`) and `PlayBillingManager.kt` intentionally returns **"Not configured"** until you:
1. Create `vip_monthly` and `vip_yearly` subscriptions in Play Console.
2. Link a service account with Google Play Android Developer API permissions.
3. Provide `PLAY_BILLING_PACKAGE_NAME` and `PLAY_SERVICE_ACCOUNT_JSON` secrets to Cloud Functions and implement receipt acknowledgment.

## 8. Test Firestore Rules Locally
```bash
npm install -D @firebase/rules-unit-testing firebase
npx firebase emulators:exec --only firestore "npx tsx firestore.rules.test.ts"
```

## 9. Build the Installable Android Debug APK
### Option A — Android Studio / Local CLI
```bash
cd android
gradle testDebugUnitTest assembleDebug
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```
### Option B — GitHub Actions (Recommended)
Push this repository to GitHub. `.github/workflows/build-apk.yml` automatically compiles `app-debug.apk`, runs unit tests, and uploads the APK as a downloadable build artifact.

## 10. Security Checklist
- [ ] `dropSecrets/{dropId}` has `allow read, write: if false;` in `firestore.rules`
- [ ] `ALLOW_DEMO_LOGIN` is strictly `false` in `release` builds
- [ ] `FLAG_SECURE` enabled on `DropDetailScreen` when unlocked credentials are visible
- [ ] `appCheck` Play Integrity enforced on all callable Cloud Functions
- [ ] Every admin Cloud Function re-verifies BOTH `token.admin == true` AND `/admins/{uid}`
- [ ] Replace placeholder passwords in `scripts/seed.ts` before seeding production
