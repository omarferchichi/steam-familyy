# SteamDrop Firestore Security Spec (Phase 0 TDD)

## 1. Data Invariants

1. **Identity Integrity**: Every document in `/users/{uid}`, `/publicProfiles/{uid}`, and `/usernames/{usernameLower}` must carry a `uid` strictly matching `request.auth.uid` on create and remaining immutable on update.
2. **Privilege Isolation**: Users may NEVER create or update their own `role` (must be `'user'` on create), `plan` (must be `'free'` on create), `planUntil` (`null`), `points` (`0`), `xp` (`1`), `level` (`1`), or `disabled` (`false`).
3. **Admin Verification**: Admin privileges require either `exists(/databases/$(database)/documents/admins/$(request.auth.uid))` OR `request.auth.token.email_verified == true && request.auth.token.email in ['omar56417943@gmail.com', 'mouhebmouheb121@gmail.com']`. Unverified emails matching an admin address are strictly denied.
4. **PII Isolation**: `/users/{uid}` (which contains `email`) allows `get` only to `isOwner(uid) || isAdmin()`, and forbids `list` for non-admins. `/publicProfiles/{uid}` contains strictly NO email or PII.
5. **Username Index Protection**: `/usernames/{usernameLower}` strictly forbids `list` queries (`allow list: if false;`) to prevent account enumeration, forbids overwriting an existing username owned by someone else, and enforces `isValidUsernameId(usernameLower)` + `email == request.auth.token.email` on create.
6. **Strict Keys & Types**: Every `create` verifies `keys().hasAll(...)` and `keys().hasOnly(...)` with strict string `.size()` bounds, regex guards on IDs/usernames, and exact server timestamp checks (`createdAt == request.time`, `updatedAt == request.time`).
7. **Action-Based Updates**: Every `allow update` calls `isValid[Entity](incoming())` first and explicitly allowlists changeable keys via `incoming().diff(existing()).affectedKeys().hasOnly(...)`.
8. **Unlock-Gated Secret Access**: `/dropSecrets/{dropId}` strictly forbids `list` queries (`allow list: if false;`) and allows `get` ONLY to the verified publisher, verified owner admin, or a verified buyer possessing a validated unlock receipt at `/users/{uid}/unlocks/{dropId}` (whose creation enforces VIP/like requirements and atomic point deduction).

## 2. The "Dirty Dozen" Attack Payloads

1. **Self-Admin Escalation on Create**: Create `/users/{uid}` with `role: "admin"` → `PERMISSION_DENIED`.
2. **Self-Pro Plan Escalation on Create**: Create `/users/{uid}` with `plan: "pro", points: 99999` → `PERMISSION_DENIED`.
3. **Shadow Field Injection**: Create `/users/{uid}` with extra field `isVerified: true` → `PERMISSION_DENIED`.
4. **Cross-User Profile Read (PII Leak)**: User B calls `get(/users/userA)` → `PERMISSION_DENIED`.
5. **Blanket User List Scrape**: User A calls `list(/users)` → `PERMISSION_DENIED`.
6. **Username Enumeration Scrape**: Unauthenticated or User A calls `list(/usernames)` → `PERMISSION_DENIED`.
7. **Username Hijack**: User B calls `create(/usernames/omarr)` when `/usernames/omarr` already exists (or with User A's email) → `PERMISSION_DENIED`.
8. **Spoofed Admin Email (Unverified)**: Attacker with `email: "omar56417943@gmail.com", email_verified: false` tries to list `/users` or read `/reports` → `PERMISSION_DENIED`.
9. **ID Poisoning**: Create `/users/a...<200 chars>` or `/usernames/bad space!` → `PERMISSION_DENIED`.
10. **Value Poisoning on Update**: User A updates `/users/userA` setting `bio` to a 5,000-character string or `points: 5000` → `PERMISSION_DENIED`.
11. **Timestamp Forgery**: Create `/users/{uid}` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` → `PERMISSION_DENIED`.
12. **Unauthorized Secret Read / Bypass**: Non-unlocked user calls `get(/dropSecrets/drop-1)` or lists `/dropSecrets` → `PERMISSION_DENIED`.
