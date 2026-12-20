/**
 * Real-time Steam Community profile verifier.
 * Parses public XML endpoints on steamcommunity.com to verify whether a Steam
 * account genuinely exists (vanity username, profile URL, or SteamID64).
 *
 * Security / honesty note:
 * - Never sends user passwords to third parties or attempts automated Valve logins.
 * - Verifies real profile existence, SteamID64, persona name, avatar, and VAC state.
 * - Rejects non-existent accounts strictly.
 */

export interface VerifiedSteamProfile {
  exists: boolean;
  steamId64: string;
  personaName: string;
  profileUrl: string;
  avatarUrl: string;
  privacyState: string;
  onlineState: string;
  vacBanned: boolean;
  tradeBanState: string;
  isLimitedAccount: boolean;
  queryNormalized: string;
}

export interface SteamCheckResult {
  ok: boolean;
  profile?: VerifiedSteamProfile;
  error?: string;
  code?: 'EMPTY' | 'INVALID_FORMAT' | 'NOT_FOUND' | 'NETWORK_ERROR';
  kind?: 'id' | 'profiles';
}

function cleanInput(raw: string): string {
  return raw
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .trim();
}

function extractTag(xml: string, tag: string): string {
  const re = new RegExp(`<${tag}><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${tag}>|<${tag}>([^<]*)<\\/${tag}>`, 'i');
  const m = xml.match(re);
  if (!m) return '';
  return (m[1] ?? m[2] ?? '').trim();
}

function normalizeTarget(raw: string): { kind: 'id' | 'profiles'; value: string; url: string } | null {
  const input = cleanInput(raw);
  if (!input || input.length > 200) return null;

  // Full URL: https://steamcommunity.com/profiles/7656119...
  const profileUrlMatch = input.match(/steamcommunity\.com\/profiles\/(\d{17})/i);
  if (profileUrlMatch) {
    const id = profileUrlMatch[1];
    return { kind: 'profiles', value: id, url: `https://steamcommunity.com/profiles/${id}` };
  }

  // Full URL: https://steamcommunity.com/id/customname
  const vanityUrlMatch = input.match(/steamcommunity\.com\/id\/([A-Za-z0-9._-]{2,64})/i);
  if (vanityUrlMatch) {
    const slug = vanityUrlMatch[1];
    return { kind: 'id', value: slug, url: `https://steamcommunity.com/id/${encodeURIComponent(slug)}` };
  }

  // Raw 17-digit SteamID64
  if (/^\d{17}$/.test(input)) {
    return { kind: 'profiles', value: input, url: `https://steamcommunity.com/profiles/${input}` };
  }

  // Vanity / Steam username handle (safe characters only)
  if (/^[A-Za-z0-9._-]{2,64}$/.test(input)) {
    return { kind: 'id', value: input, url: `https://steamcommunity.com/id/${encodeURIComponent(input)}` };
  }

  return null;
}

export async function verifySteamProfileOnSteam(rawInput: string): Promise<SteamCheckResult> {
  const cleaned = cleanInput(rawInput || '');
  if (!cleaned) {
    return { ok: false, code: 'EMPTY', error: 'Please enter a Steam username, profile URL, or SteamID64.' };
  }

  const target = normalizeTarget(cleaned);
  if (!target) {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      error: 'Invalid Steam handle or URL format. Use letters, numbers, _, -, ., a SteamID64 (17 digits), or a steamcommunity.com URL.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  try {
    const xmlUrl = `${target.url}/?xml=1`;
    const res = await fetch(xmlUrl, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'SteamDrop-Verifier/1.0',
        Accept: 'application/xml,text/xml;q=0.9,*/*;q=0.8',
      },
    });

    if (!res.ok) {
      if (res.status === 404) {
        return {
          ok: false,
          code: 'NOT_FOUND',
          kind: target.kind,
          error:
            target.kind === 'id'
              ? 'No public Steam profile exists at /id/' + target.value + '. Steam keeps login names private — paste your public Steam Profile URL or 17-digit SteamID64 to verify.'
              : 'This Steam account does not exist on Steam. Publishing is blocked.',
        };
      }
      return {
        ok: false,
        code: 'NETWORK_ERROR',
        error: `Steam returned HTTP ${res.status}. Please try again shortly.`,
      };
    }

    const xml = await res.text();
    const errText = extractTag(xml, 'error');
    const steamId64 = extractTag(xml, 'steamID64');

    if (errText || !steamId64 || !/^\d{17}$/.test(steamId64)) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        kind: target.kind,
        error:
          target.kind === 'id'
            ? `No public Steam profile exists at /id/${target.value}. Steam keeps login names private — verify using the account's public Steam Profile URL or 17-digit SteamID64.`
            : errText || 'The specified Steam profile could not be found on Steam.',
      };
    }

    const personaName = extractTag(xml, 'steamID') || target.value;
    const avatarUrl = extractTag(xml, 'avatarFull') || extractTag(xml, 'avatarMedium') || '';
    const privacyState = extractTag(xml, 'privacyState') || 'unknown';
    const onlineState = extractTag(xml, 'onlineState') || 'offline';
    const vacBanned = extractTag(xml, 'vacBanned') === '1';
    const tradeBanState = extractTag(xml, 'tradeBanState') || 'None';
    const isLimitedAccount = extractTag(xml, 'isLimitedAccount') === '1';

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
        queryNormalized: target.value,
      },
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: isAbort
        ? 'Steam verification timed out. Please retry.'
        : 'Unable to reach Steam Community to verify this account right now.',
    };
  } finally {
    clearTimeout(timer);
  }
}
