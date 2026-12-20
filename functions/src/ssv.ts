import * as crypto from 'crypto';

/**
 * Google AdMob Rewarded Ad Server-Side Verification (SSV) ECDSA signature verifier.
 * Follows Google's official specification:
 * https://developers.google.com/admob/android/rewarded-video-ssv
 */
const ADMOB_KEYS_URL = 'https://gstatic.com/admob/reward/verifier-keys.json';

interface VerifierKey {
  keyId: number;
  pem: string;
  base64?: string;
}

interface VerifierKeysResponse {
  keys: VerifierKey[];
}

let cachedKeys: { fetchedAt: number; keys: Map<string, string> } | null = null;
const CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

async function fetchVerifierKeys(): Promise<Map<string, string>> {
  const now = Date.now();
  if (cachedKeys && now - cachedKeys.fetchedAt < CACHE_TTL_MS) {
    return cachedKeys.keys;
  }
  const res = await fetch(ADMOB_KEYS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch AdMob verifier keys: HTTP ${res.status}`);
  }
  const payload = (await res.json()) as VerifierKeysResponse;
  const map = new Map<string, string>();
  for (const k of payload.keys || []) {
    if (k.keyId !== undefined && k.pem) {
      map.set(String(k.keyId), k.pem);
    }
  }
  cachedKeys = { fetchedAt: now, keys: map };
  return map;
}

export interface SsvVerificationResult {
  valid: boolean;
  reason?: string;
  keyId?: string;
  customData?: string;
  transactionId?: string;
  userId?: string;
}

/**
 * Verifies the raw query string signed by Google AdMob.
 * Note: AdMob signs the exact UTF-8 byte sequence of the query string
 * appearing BEFORE "&signature=".
 */
export async function verifyAdMobSsvQuery(rawQueryString: string): Promise<SsvVerificationResult> {
  if (!rawQueryString || !rawQueryString.includes('signature=')) {
    return { valid: false, reason: 'Missing signature parameter' };
  }

  const sigIndex = rawQueryString.indexOf('&signature=');
  if (sigIndex === -1) {
    return { valid: false, reason: 'Malformed signature parameter position' };
  }

  const signedContent = rawQueryString.slice(0, sigIndex);
  const params = new URLSearchParams(rawQueryString);
  const signatureB64Url = params.get('signature');
  const keyId = params.get('key_id');

  if (!signatureB64Url || !keyId) {
    return { valid: false, reason: 'Missing signature or key_id' };
  }

  const keys = await fetchVerifierKeys();
  const pem = keys.get(keyId);
  if (!pem) {
    return { valid: false, reason: `Unknown AdMob verifier key_id: ${keyId}` };
  }

  // Convert URL-safe base64 to standard base64
  const normalizedSig = signatureB64Url.replace(/-/g, '+').replace(/_/g, '/');
  const signatureBuf = Buffer.from(normalizedSig, 'base64');

  const verifier = crypto.createVerify('SHA256');
  verifier.update(signedContent, 'utf8');
  verifier.end();

  const isValid = verifier.verify(pem, signatureBuf);
  if (!isValid) {
    return { valid: false, reason: 'ECDSA signature verification failed' };
  }

  return {
    valid: true,
    keyId,
    customData: params.get('custom_data') ?? undefined,
    transactionId: params.get('transaction_id') ?? undefined,
    userId: params.get('user_id') ?? undefined,
  };
}
