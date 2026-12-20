import { useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged, signOut, type User as FirebaseUser } from 'firebase/auth';
import { AppPage, AuthUser, DropItem, Lang } from './types/steamdrop';
import { apiRequest, setAuthToken, UNAUTHORIZED_EVENT } from './lib/api';
import {
  auth,
  ensureUserDocsExistInFirestore,
  isOwnerEmail,
  loadAllCloudCatalog,
  loadConfigFromFirestore,
  loadDropsFromFirestore,
  loadDropSecretsForAdmin,
  loadFirestoreUserProfile,
  loadPublicProfileById,
  recordReferralInFirestore,
  subscribeToAppConfig,
  subscribeToUserProfile,
  syncUserStatsToFirestore,
  type CloudAppConfig,
} from './lib/firebase';
import { TopBar } from './components/TopBar';
import { BottomNav } from './components/BottomNav';
import { Footer } from './components/Footer';
import { LoginPage } from './pages/LoginPage';
import { HomePage } from './pages/HomePage';
import { DropDetailPage } from './pages/DropDetailPage';
import { SubmitAccountPage } from './pages/SubmitAccountPage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { GiveawaysPage } from './pages/GiveawaysPage';
import { StorePage } from './pages/StorePage';
import { LuckyWheelPage } from './pages/LuckyWheelPage';
import { PremiumPage } from './pages/PremiumPage';
import { ProfilePage } from './pages/ProfilePage';
import { EditProfilePage } from './pages/EditProfilePage';
import { MessagesPage } from './pages/MessagesPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { OwnerCodesPage } from './pages/OwnerCodesPage';
import { AdminPanelPage } from './pages/AdminPanelPage';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const VALID_URL_PAGES: AppPage[] = ['home', 'browse', 'store', 'wheel', 'giveaways', 'leaderboard'];

export default function App() {
  const [lang, setLang] = useState<Lang>('en');
  const [dark, setDark] = useState<boolean>(true);
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [pendingVerifyUser, setPendingVerifyUser] = useState<FirebaseUser | null>(null);
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [unreadMsgs, setUnreadMsgs] = useState(0);
  const [totalMembers, setTotalMembers] = useState(0);
  const [siteConfig, setSiteConfig] = useState<Partial<CloudAppConfig>>({});
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const initialParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const initialUrlQuery = initialParams?.get('q') || '';
  const rawRefParam = initialParams?.get('ref')?.trim() || '';
  if (typeof window !== 'undefined' && rawRefParam && /^[A-Za-z0-9._-]{3,32}$/.test(rawRefParam)) {
    try {
      window.localStorage.setItem('sd_ref_code', rawRefParam.toUpperCase());
      const cleaned = new URL(window.location.href);
      cleaned.searchParams.delete('ref');
      window.history.replaceState({}, '', cleaned.pathname + (cleaned.search || '') + cleaned.hash);
    } catch {
      // ignore storage errors
    }
  }
  const rawUrlPage = initialParams?.get('page') as AppPage | null;
  const initialUrlPage: AppPage =
    rawUrlPage && VALID_URL_PAGES.includes(rawUrlPage) ? rawUrlPage : 'home';

  const [page, setPage] = useState<AppPage>(initialUrlPage);
  const [initialSearchQuery] = useState(initialUrlQuery);
  const [selectedDropId, setSelectedDropId] = useState<string | null>(null);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const [profileReturnPage, setProfileReturnPage] = useState<AppPage>('home');
  const [drops, setDrops] = useState<DropItem[]>([]);
  const [dropsLoading, setDropsLoading] = useState(false);
  const [messageRecipient, setMessageRecipient] = useState('Omar');
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [earnNotice, setEarnNotice] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  useEffect(() => {
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    const canonicalUrl = `${window.location.origin}${window.location.pathname}`;
    let canonical = document.getElementById('sd-canonical') as HTMLLinkElement | null;
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.id = 'sd-canonical';
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = canonicalUrl;
    document.getElementById('sd-og-url')?.setAttribute('content', canonicalUrl);

    const titles: Record<AppPage, string> = {
      home: 'Steam Family — Verified Steam Accounts, Store & Rewards',
      browse: 'Browse Steam Accounts — Steam Family',
      store: 'Digital Store & Rewards — Steam Family',
      wheel: 'Earn Points — Steam Family',
      giveaways: 'Community Giveaways — Steam Family',
      leaderboard: 'Top Players Leaderboard — Steam Family',
      premium: 'VIP & Pro Membership — Steam Family',
      submit: 'Submit Steam Account — Steam Family',
      detail: 'Account Details — Steam Family',
      profile: 'Player Profile — Steam Family',
      'edit-profile': 'Edit Profile — Steam Family',
      messages: 'Messages — Steam Family',
      notifications: 'Notifications — Steam Family',
      'owner-codes': 'Code Generator — Steam Family',
      admin: 'Admin Panel — Steam Family',
    };
    document.title = user ? titles[page] || titles.home : titles.home;
  }, [page, user]);

  const loadDrops = useCallback(async (q = '', filter: 'all' | 'free' | 'points' | 'vip' = 'all') => {
    setDropsLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (filter !== 'all') params.set('filter', filter);
      const [serverData, cloudDrops] = await Promise.all([
        apiRequest<{ drops: DropItem[] }>(`/api/drops?${params.toString()}`).catch(() => ({ drops: [] as DropItem[] })),
        loadDropsFromFirestore().catch(() => [] as DropItem[]),
      ]);

      const serverDrops = Array.isArray(serverData.drops) ? serverData.drops : [];
      const cloudById = new Map(cloudDrops.map((d) => [d.id, d]));
      const seenIds = new Set<string>();
      const qLower = q.trim().toLowerCase();

      const mergedServer = serverDrops
        .map((sd) => {
          seenIds.add(sd.id);
          const cd = cloudById.get(sd.id);
          if (!cd) return sd;
          return {
            ...sd,
            title: cd.title || sd.title,
            description: cd.description || sd.description,
            games: cd.games.length > 0 ? cd.games : sd.games,
            gamesCount: cd.games.length > 0 ? cd.gamesCount : sd.gamesCount,
            pointsCost: cd.pointsCost,
            unlockRequirement: cd.unlockRequirement,
            access: cd.access,
            status: cd.status,
            pinned: cd.pinned,
            instructions: cd.instructions || sd.instructions,
            publisherDisplayName: sd.publisherDisplayName || cd.publisherDisplayName,
            publisherAvatarUrl: sd.publisherAvatarUrl || cd.publisherAvatarUrl,
            publisherColor: sd.publisherColor && sd.publisherColor !== '#E2E8F0' ? sd.publisherColor : cd.publisherColor,
            publisherBadge: sd.publisherBadge || cd.publisherBadge,
            publisherLevel: Math.max(sd.publisherLevel || 1, cd.publisherLevel || 1),
          };
        })
        .filter((d) => d.status === 'active');

      const filteredCloud = cloudDrops.filter((d) => {
        if (seenIds.has(d.id) || d.status !== 'active') return false;
        if (filter === 'free' && (d.access === 'vip' || (d.pointsCost ?? 0) > 0)) return false;
        if (filter === 'points' && (d.access === 'vip' || (d.pointsCost ?? 0) === 0)) return false;
        if (filter === 'vip' && d.access !== 'vip') return false;
        if (qLower) {
          const hit =
            (d.title || '').toLowerCase().includes(qLower) ||
            (d.description || '').toLowerCase().includes(qLower) ||
            (Array.isArray(d.games) && d.games.some((g) => (g || '').toLowerCase().includes(qLower))) ||
            (d.steamPersonaName || '').toLowerCase().includes(qLower) ||
            (d.publisherName || '').toLowerCase().includes(qLower) ||
            (d.publisherDisplayName || '').toLowerCase().includes(qLower);
          if (!hit) return false;
        }
        return true;
      });

      const merged = [...mergedServer, ...filteredCloud].sort(
        (a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt)
      );
      setDrops(merged);
    } catch {
      setDrops([]);
    } finally {
      setDropsLoading(false);
    }
  }, []);

  const syncFirebaseUser = useCallback(async (fbUser: FirebaseUser) => {
    const idToken = await fbUser.getIdToken(true);
    let [fsProfile, pubProfile] = await Promise.all([
      loadFirestoreUserProfile(fbUser.uid).catch(() => null),
      loadPublicProfileById(fbUser.uid).catch(() => null),
    ]);
    if (!fsProfile) {
      await ensureUserDocsExistInFirestore(fbUser).catch(() => {});
      [fsProfile, pubProfile] = await Promise.all([
        loadFirestoreUserProfile(fbUser.uid).catch(() => null),
        loadPublicProfileById(fbUser.uid).catch(() => null),
      ]);
    }
    let pendingRefCode = '';
    try {
      pendingRefCode = (window.localStorage.getItem('sd_ref_code') || '').trim();
    } catch {
      pendingRefCode = '';
    }
    const d = await apiRequest<{
      user: AuthUser;
      token?: string;
      unreadNotifs?: number;
      unreadMsgs?: number;
      referralReward?: {
        inviterUid: string;
        inviterName: string;
        referralCode: string;
        ptsEarned: number;
        xpEarned: number;
      };
    }>('/api/auth/firebase-sync', {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({
        idToken,
        username: fsProfile?.username || pubProfile?.username || '',
        displayName: fsProfile?.displayName || pubProfile?.displayName || fbUser.displayName || '',
        avatarUrl: fsProfile?.avatarUrl || pubProfile?.avatarUrl || fbUser.photoURL || '',
        bio: fsProfile?.bio || pubProfile?.bio || '',
        nameColor: fsProfile?.nameColor || pubProfile?.nameColor || '',
        badge: fsProfile?.badge || pubProfile?.badge || '',
        ...(pendingRefCode ? { referralCode: pendingRefCode } : {}),
      }),
    });
    if (d.referralReward) {
      try {
        window.localStorage.removeItem('sd_ref_code');
      } catch {
        // ignore storage errors
      }
      await recordReferralInFirestore({
        inviterUid: d.referralReward.inviterUid,
        inviteeUid: d.user.id,
        referralCode: d.referralReward.referralCode,
        inviteeName: d.user.displayName || d.user.username,
      }).catch(() => {});
      await syncUserStatsToFirestore(d.user.id, {
        xp: d.user.xp,
        level: d.user.level,
        points: d.user.points,
      }).catch(() => {});
      setEarnNotice(
        lang === 'ar'
          ? `مبروك! ربحت +${d.referralReward.ptsEarned} نقطة و +${d.referralReward.xpEarned} XP من دعوة ${d.referralReward.inviterName}!`
          : `Welcome Bonus! You earned +${d.referralReward.ptsEarned} pts & +${d.referralReward.xpEarned} XP from ${d.referralReward.inviterName}'s invite!`
      );
    }
    const useServerReferral = Boolean(d.referralReward);
    const cloudAuthoritative = useServerReferral ? null : fsProfile || pubProfile;
    const rawLevel = cloudAuthoritative
      ? Math.max(1, Number(cloudAuthoritative.level) || 1)
      : Math.max(1, d.user.level || 1);
    const rawXp = cloudAuthoritative
      ? Math.max(1, Number(cloudAuthoritative.xp) || 1)
      : Math.max(1, d.user.xp || 1);
    const finalXp = Math.max(rawXp, rawLevel > 1 ? (rawLevel - 1) * 100 : 1);
    const finalLevel = Math.max(rawLevel, Math.floor(finalXp / 100) + 1);
    const finalPoints = useServerReferral
      ? Math.max(0, d.user.points || 0)
      : fsProfile && typeof fsProfile.points === 'number'
      ? Math.max(0, Math.floor(fsProfile.points))
      : pubProfile && typeof pubProfile.points === 'number'
      ? Math.max(0, Math.floor(pubProfile.points))
      : Math.max(0, d.user.points || 0);
    const finalPlan: 'free' | 'premium' | 'pro' =
      fsProfile?.plan === 'pro' || fsProfile?.plan === 'premium' || fsProfile?.plan === 'free'
        ? fsProfile.plan
        : pubProfile?.plan === 'pro' || pubProfile?.plan === 'premium' || pubProfile?.plan === 'free'
        ? pubProfile.plan
        : d.user.plan;

    const mergedUser: AuthUser = {
      ...d.user,
      xp: finalXp,
      level: finalLevel,
      points: finalPoints,
      plan: finalPlan,
      planUntil:
        fsProfile && fsProfile.planUntil !== undefined
          ? fsProfile.planUntil
          : d.user.planUntil || null,
      displayName: fsProfile?.displayName || pubProfile?.displayName || d.user.displayName || '',
      avatarUrl: fsProfile?.avatarUrl || pubProfile?.avatarUrl || d.user.avatarUrl || '',
      bio: fsProfile?.bio || pubProfile?.bio || d.user.bio || '',
      nameColor: fsProfile?.nameColor || pubProfile?.nameColor || d.user.nameColor,
      badge: fsProfile?.badge ?? pubProfile?.badge ?? d.user.badge ?? '',
    };

    if (d.token) setAuthToken(d.token);
    setPendingVerifyUser(null);
    setUser(mergedUser);
    setUnreadNotifs(d.unreadNotifs ?? 0);
    setUnreadMsgs(d.unreadMsgs ?? 0);

    // Keep server cache aligned with Firestore automatically for owner/admin sessions
    if (isOwnerEmail(fbUser.email)) {
      void (async () => {
        try {
          const cloud = await loadAllCloudCatalog();
          const secrets =
            cloud.drops.length > 0
              ? await loadDropSecretsForAdmin(cloud.drops.map((item) => item.id)).catch(() => [])
              : [];
          if (
            cloud.config ||
            cloud.products.length > 0 ||
            cloud.giveaways.length > 0 ||
            cloud.drops.length > 0 ||
            cloud.publicProfiles.length > 0
          ) {
            await apiRequest('/api/admin/sync-from-cloud', {
              method: 'POST',
              body: JSON.stringify({ ...cloud, secrets }),
            });
            if (cloud.config) {
              setSiteConfig((prev) => ({ ...prev, ...cloud.config }));
            }
            void loadDrops();
          }
        } catch {
          // Non-fatal background sync
        }
      })();
    }
  }, [lang, loadDrops]);

  const handleUserUpdated = useCallback((updated: AuthUser) => {
    setUser(updated);
    const fbUser = auth.currentUser;
    if (!fbUser || fbUser.uid !== updated.id) return;
    const isAdminSelf = isOwnerEmail(fbUser.email);
    void syncUserStatsToFirestore(updated.id, {
      xp: updated.xp,
      level: updated.level,
      points: updated.points,
      ...(isAdminSelf ? { plan: updated.plan, planUntil: updated.planUntil } : {}),
    });
  }, []);

  useEffect(() => {
    apiRequest<{
      totalMembers: number;
      announcement?: string;
      announcementImageUrl?: string;
      maintenanceMode?: boolean;
    }>('/api/config')
      .then((c) => {
        setTotalMembers(c.totalMembers);
        setSiteConfig((prev) => ({
          ...prev,
          announcement: c.announcement ?? prev.announcement,
          announcementImageUrl: c.announcementImageUrl ?? prev.announcementImageUrl,
          maintenanceMode: c.maintenanceMode ?? prev.maintenanceMode,
        }));
      })
      .catch(() => {});

    loadConfigFromFirestore()
      .then((cloudCfg) => {
        if (cloudCfg) {
          setSiteConfig((prev) => ({ ...prev, ...cloudCfg }));
        }
      })
      .catch(() => {});

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      try {
        if (!fbUser) {
          setPendingVerifyUser(null);
          setAuthToken(null);
          setUser(null);
          return;
        }
        if (!fbUser.emailVerified) {
          setUser(null);
          setPendingVerifyUser(fbUser);
          return;
        }
        await syncFirebaseUser(fbUser);
      } catch {
        setAuthToken(null);
        setUser(null);
      } finally {
        setBooting(false);
      }
    });

    return () => unsubscribe();
  }, [syncFirebaseUser]);

  useEffect(() => {
    const onUnauthorized = async () => {
      const fbUser = auth.currentUser;
      if (fbUser && fbUser.emailVerified) {
        try {
          await syncFirebaseUser(fbUser);
          return;
        } catch {
          // fall through to sign-in prompt
        }
      }
      setAuthToken(null);
      setUser(null);
      setPage('home');
      setAuthNotice(
        lang === 'ar'
          ? 'انتهت صلاحية جلستك أو تم تحديث الخادم. يرجى تسجيل الدخول مرة أخرى.'
          : 'Your session expired or the server restarted. Please sign in again.'
      );
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [lang, syncFirebaseUser]);

  useEffect(() => {
    const unsubCfg = subscribeToAppConfig((cloudCfg) => {
      setSiteConfig((prev) => ({ ...prev, ...cloudCfg }));
    });
    return () => unsubCfg();
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    const unsubUser = subscribeToUserProfile(user.id, (fsProfile) => {
      const nextXpRaw = Math.max(1, Number(fsProfile.xp) || 1);
      const nextLevelRaw = Math.max(1, Number(fsProfile.level) || 1);
      const nextXp = Math.max(nextXpRaw, nextLevelRaw > 1 ? (nextLevelRaw - 1) * 100 : 1);
      const nextLevel = Math.max(nextLevelRaw, Math.floor(nextXp / 100) + 1);
      const nextPoints = Math.max(0, Math.floor(Number(fsProfile.points) || 0));
      const nextPlan: 'free' | 'premium' | 'pro' =
        fsProfile.plan === 'pro' ? 'pro' : fsProfile.plan === 'premium' ? 'premium' : 'free';
      let statsChanged = false;
      setUser((prev) => {
        if (!prev || prev.id !== fsProfile.uid) return prev;
        if (
          prev.xp === nextXp &&
          prev.level === nextLevel &&
          prev.points === nextPoints &&
          prev.plan === nextPlan &&
          (prev.planUntil ?? null) === (fsProfile.planUntil ?? null) &&
          (prev.displayName || '') === (fsProfile.displayName || prev.displayName || '') &&
          (prev.avatarUrl || '') === (fsProfile.avatarUrl || prev.avatarUrl || '') &&
          (prev.bio || '') === (fsProfile.bio || prev.bio || '') &&
          (prev.nameColor || '') === (fsProfile.nameColor || prev.nameColor || '') &&
          (prev.badge || '') === (fsProfile.badge ?? prev.badge ?? '')
        ) {
          return prev;
        }
        if (
          prev.xp !== nextXp ||
          prev.level !== nextLevel ||
          prev.points !== nextPoints ||
          prev.plan !== nextPlan
        ) {
          statsChanged = true;
        }
        return {
          ...prev,
          xp: nextXp,
          level: nextLevel,
          points: nextPoints,
          plan: nextPlan,
          planUntil: fsProfile.planUntil !== undefined ? fsProfile.planUntil : prev.planUntil,
          displayName: fsProfile.displayName ?? prev.displayName,
          avatarUrl: fsProfile.avatarUrl || prev.avatarUrl,
          bio: fsProfile.bio ?? prev.bio,
          nameColor: fsProfile.nameColor || prev.nameColor,
          badge: fsProfile.badge ?? prev.badge,
        };
      });
      if (statsChanged) {
        void apiRequest('/api/auth/sync-stats', { method: 'POST' }).catch(() => {});
      }
    });
    return () => unsubUser();
  }, [user?.id]);

  useEffect(() => {
    if (user) {
      loadDrops();
    }
  }, [user, loadDrops]);

  const openUserProfile = (uid: string) => {
    setProfileReturnPage(page === 'profile' ? profileReturnPage : page);
    setProfileUserId(uid);
    setPage('profile');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openEarnPoints = useCallback((reason?: string) => {
    setEarnNotice(reason || null);
    setPage('wheel');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigate = (next: AppPage) => {
    if (next !== 'wheel') setEarnNotice(null);
    setPage(next);
    if (next === 'home' || next === 'browse') void loadDrops();
    if (next === 'profile') setProfileUserId(null);
    if (next === 'notifications') setUnreadNotifs(0);
    if (next === 'messages') setUnreadMsgs(0);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLogout = async () => {
    await Promise.all([
      signOut(auth).catch(() => {}),
      apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {}),
    ]);
    setPendingVerifyUser(null);
    setAuthToken(null);
    setUser(null);
    setPage('home');
  };

  const handleInstallApp = async () => {
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      await installPrompt.userChoice;
    } catch {
      // ignore dismissed prompt
    } finally {
      setInstallPrompt(null);
    }
  };

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0F172A] text-[#14C8A5]">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-[#14C8A5] border-t-transparent" />
      </div>
    );
  }

  // First screen MUST be Login / Register / Email Verification until verified
  if (!user) {
    return (
      <LoginPage
        lang={lang}
        dark={dark}
        notice={authNotice}
        pendingVerifyUser={pendingVerifyUser}
        totalMembers={totalMembers}
        onToggleLang={() => setLang((l) => (l === 'en' ? 'ar' : 'en'))}
        onToggleTheme={() => setDark((d) => !d)}
        onEmailVerified={async (fbUser) => {
          setAuthNotice(null);
          await syncFirebaseUser(fbUser);
          setPage(initialUrlPage);
          apiRequest<{ totalMembers: number }>('/api/config')
            .then((c) => setTotalMembers(c.totalMembers))
            .catch(() => {});
        }}
        onAuthenticated={(u) => {
          setAuthNotice(null);
          setPendingVerifyUser(null);
          setUser(u);
          setPage(initialUrlPage);
          apiRequest<{ totalMembers: number }>('/api/config')
            .then((c) => setTotalMembers(c.totalMembers))
            .catch(() => {});
        }}
      />
    );
  }

  return (
    <div className="relative flex min-h-screen flex-col bg-[#F4F7FB] text-slate-900 transition-colors dark:bg-[#070E19] dark:text-slate-100">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 hidden dark:block"
        style={{
          background:
            'radial-gradient(ellipse 85% 45% at 50% 0%, rgba(20, 200, 165, 0.14), transparent 70%), radial-gradient(circle at 15% 85%, rgba(56, 189, 248, 0.08), transparent 45%)',
        }}
      />
      <TopBar
        page={page}
        lang={lang}
        dark={dark}
        user={user}
        unreadNotifs={unreadNotifs}
        unreadMsgs={unreadMsgs}
        canInstall={Boolean(installPrompt)}
        onInstallApp={handleInstallApp}
        onNavigate={navigate}
        onToggleLang={() => setLang((l) => (l === 'en' ? 'ar' : 'en'))}
        onToggleTheme={() => setDark((d) => !d)}
        onLogout={handleLogout}
      />

      <main key={page} className="sd-page-enter flex-1">
        {(page === 'home' || page === 'browse') && (
          <HomePage
            mode={page === 'browse' ? 'browse' : 'home'}
            initialQuery={initialSearchQuery}
            user={user}
            drops={drops}
            lang={lang}
            totalMembers={totalMembers}
            loading={dropsLoading}
            announcement={siteConfig.announcement}
            announcementImageUrl={siteConfig.announcementImageUrl}
            maintenanceMode={siteConfig.maintenanceMode}
            onSearch={loadDrops}
            onOpenDrop={(id) => {
              setSelectedDropId(id);
              navigate('detail');
            }}
            onOpenProfile={openUserProfile}
            onNavigate={navigate}
          />
        )}

        {page === 'detail' && selectedDropId && (
          <DropDetailPage
            dropId={selectedDropId}
            lang={lang}
            user={user}
            onBack={() => navigate('home')}
            onUserUpdated={handleUserUpdated}
            onMessagePublisher={(name) => {
              setMessageRecipient(name);
              navigate('messages');
            }}
            onOpenProfile={openUserProfile}
            onOpenPremium={() => navigate('premium')}
            onOpenEarnPoints={openEarnPoints}
            onDeleted={() => {
              void loadDrops();
              navigate('home');
            }}
          />
        )}

        {page === 'submit' && (
          <SubmitAccountPage
            lang={lang}
            onBack={() => navigate('home')}
            onPublished={(drop, updatedUser) => {
              handleUserUpdated(updatedUser);
              setDrops((prev) => [drop, ...prev]);
              setSelectedDropId(drop.id);
              navigate('detail');
            }}
          />
        )}

        {page === 'leaderboard' && (
          <LeaderboardPage
            lang={lang}
            onOpenProfile={openUserProfile}
          />
        )}
        {page === 'giveaways' && <GiveawaysPage />}
        {page === 'store' && (
          <StorePage
            lang={lang}
            user={user}
            onUserUpdated={handleUserUpdated}
            onOpenWheel={openEarnPoints}
          />
        )}
        {page === 'wheel' && (
          <LuckyWheelPage
            lang={lang}
            user={user}
            notice={earnNotice}
            onClearNotice={() => setEarnNotice(null)}
            onUserUpdated={handleUserUpdated}
          />
        )}
        {page === 'premium' && (
          <PremiumPage
            lang={lang}
            user={user}
            onUserUpdated={handleUserUpdated}
            onOpenProfile={() => navigate('profile')}
            onOpenOwnerCodes={() => navigate('owner-codes')}
            onOpenEarnPoints={openEarnPoints}
          />
        )}
        {page === 'owner-codes' && isOwnerEmail(user.email) && (
          <OwnerCodesPage lang={lang} />
        )}
        {page === 'admin' && isOwnerEmail(user.email) && (
          <AdminPanelPage
            lang={lang}
            user={user}
            onBack={() => navigate('home')}
            onOpenOwnerCodes={() => navigate('owner-codes')}
            onConfigUpdated={(cfg) => setSiteConfig(cfg)}
            onDropsChanged={() => void loadDrops()}
            onUserUpdated={setUser}
          />
        )}
        {page === 'profile' && (
          <ProfilePage
            lang={lang}
            user={user}
            targetUserId={profileUserId}
            onBack={() => navigate(profileReturnPage)}
            onEditProfile={() => navigate('edit-profile')}
            onLogout={handleLogout}
            onOpenDrop={(drop) => {
              setSelectedDropId(drop.id);
              navigate('detail');
            }}
          />
        )}
        {page === 'edit-profile' && (
          <EditProfilePage
            lang={lang}
            user={user}
            onBack={() => navigate('profile')}
            onUserUpdated={handleUserUpdated}
            onOpenPremium={() => navigate('premium')}
          />
        )}
        {page === 'messages' && (
          <MessagesPage user={user} lang={lang} initialRecipient={messageRecipient} />
        )}
        {page === 'notifications' && <NotificationsPage />}
      </main>

      <Footer onNavigate={navigate} />
      <BottomNav page={page} lang={lang} onNavigate={navigate} />
    </div>
  );
}
