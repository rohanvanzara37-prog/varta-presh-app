import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { ProDeskView } from './components/ProDeskView';
import { AiSuiteView } from './components/AiSuiteView';
import { BottomNavBar } from './components/BottomNavBar';
import { DemoAccountDrawer } from './components/DemoAccountDrawer';
import { ForexMarketView } from './components/ForexMarketView';
import { HeaderNav } from './components/HeaderNav';
import { MarketDetails } from './components/MarketDetails';
import { NewsTerminalView } from './components/NewsTerminalView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PrivacyPolicyModal } from './components/PrivacyPolicyModal';
import { TermsConditionsModal } from './components/TermsConditionsModal';
import {
  WelcomeComplianceModal,
  hasAcceptedCompliance,
  saveComplianceAccepted,
} from './components/WelcomeComplianceModal';
import {
  loadSavedTvSymbol,
  saveActivePairStorage,
  type ExecuteOrderOptions,
  type SmcSymbol,
} from './components/ProSmcTerminal';
import {
  DEFAULT_TYPOGRAPHY,
  LIGHT_TERMINAL_PALETTE,
  PRESET_PALETTES,
} from './data/newsData';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  testConnection,
} from './firebase';
import type {
  AppTab,
  ColorPalette,
  MarketAsset,
  PriceAlertRecord,
  ThemeMode,
  TypographySettings,
} from './types/news';
import { getContrastText } from './utils/colorContrast';
import {
  DEMO_SYMBOL_SPECS,
  calcPositionPnl,
  calcRequiredMargin,
  computeDemoAccountMetrics,
  createInitialDemoAccount,
  getBidAskPrices,
  loadDemoAccount,
  playTradeChime,
  reviewClosedTradeWithAi,
  saveDemoAccount,
  triggerHaptic,
  type BrokerSimMode,
  type DemoAccountState,
  type DemoClosedTrade,
  type DemoLeverage,
  type DemoLimitOrder,
  type DemoPosition,
  type PropShieldConfig,
  type TradeEmotionTag,
  type TrailingMode,
} from './utils/demoAccount';
import { getLatestBusPrices, publishAccountTickDirect } from './utils/liveTickBus';
import { fetchAllLiveMarkets } from './utils/marketFeeds';
import {
  FRIDAY_REAL_CLOSE_GOLD,
  getMarketStatusInfo,
  isMarketOpenForSymbol,
} from './utils/marketHours';
import {
  getPushPermission,
  requestPushPermission,
  sendPushNotification,
  type PushPermissionState,
} from './utils/pushNotifications';

const STORAGE_KEYS = {
  palette: 'vp_active_palette_v3',
  themeMode: 'vp_theme_mode_v3',
  typography: 'vp_typography_v2',
  watchlist: 'vp_watchlist_symbols_v1',
  localAlerts: 'vp_local_price_alerts_v1',
  pushEnabled: 'vp_push_alerts_enabled_v1',
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const DEFAULT_MARKET_ASSETS: MarketAsset[] = [
  {
    id: 'xauusd',
    tvSymbol: 'OANDA:XAUUSD',
    displayPair: 'XAU/USD',
    name: 'Gold Spot (Troy Oz)',
    category: 'Metals',
    livePrice: 0,
    changePct24h: 0,
    provider: 'Syncing Live Feed',
    unitLabel: 'oz',
  },
  {
    id: 'btcusd',
    tvSymbol: 'BINANCE:BTCUSDT',
    displayPair: 'BTC/USD',
    name: 'Bitcoin',
    category: 'Crypto',
    livePrice: 0,
    changePct24h: 0,
    provider: 'Syncing Live Feed',
  },
  {
    id: 'ethusd',
    tvSymbol: 'BINANCE:ETHUSDT',
    displayPair: 'ETH/USD',
    name: 'Ethereum',
    category: 'Crypto',
    livePrice: 0,
    changePct24h: 0,
    provider: 'Syncing Live Feed',
  },
  {
    id: 'eurusd',
    tvSymbol: 'FX:EURUSD',
    displayPair: 'EUR/USD',
    name: 'Euro / US Dollar',
    category: 'Forex',
    livePrice: 0,
    changePct24h: 0,
    provider: 'Syncing Live Feed',
  },
  {
    id: 'us500',
    tvSymbol: 'FOREXCOM:SPXUSD',
    displayPair: 'S&P 500',
    name: 'S&P 500 Index (US500)',
    category: 'Indices',
    livePrice: 0,
    changePct24h: 0,
    provider: 'Syncing Live Feed',
  },
  {
    id: 'us30',
    tvSymbol: 'TVC:DJI',
    displayPair: 'US30',
    name: 'Dow Jones 30 (US30)',
    category: 'Indices',
    livePrice: 0,
    changePct24h: 0,
    provider: 'Syncing Live Feed',
  },
  {
    id: 'usoil',
    tvSymbol: 'TVC:USOIL',
    displayPair: 'US OIL',
    name: 'WTI Crude Oil (bbl)',
    category: 'Commodities',
    livePrice: 0,
    changePct24h: 0,
    provider: 'Syncing Live Feed',
    unitLabel: 'bbl',
  },
  {
    id: 'solusd',
    tvSymbol: 'BINANCE:SOLUSDT',
    displayPair: 'SOL/USD',
    name: 'Solana',
    category: 'Crypto',
    livePrice: 0,
    changePct24h: 0,
    provider: 'Syncing Live Feed',
  },
  {
    id: 'bnbusd',
    tvSymbol: 'BINANCE:BNBUSDT',
    displayPair: 'BNB/USD',
    name: 'BNB',
    category: 'Crypto',
    livePrice: 0,
    changePct24h: 0,
    provider: 'Syncing Live Feed',
  },
];

export default function App() {

  const [activeTab, setActiveTab] = useState<AppTab>('terminal');
  const [activeMarketAsset, setActiveMarketAsset] = useState<MarketAsset | null>(null);
  const [selectedMarketSymbol, setSelectedMarketSymbol] = useState<string>(() => loadSavedTvSymbol());

  const handleSelectMarketSymbol = useCallback((tvSymbol: string) => {
    setSelectedMarketSymbol(tvSymbol);
    saveActivePairStorage(tvSymbol);
  }, []);

  // TREDAURA Native-Style Startup Splash Screen (smooth fade-out on pure white background)
  const [showIntroSplash, setShowIntroSplash] = useState<boolean>(true);
  const [splashExiting, setSplashExiting] = useState<boolean>(false);
  useEffect(() => {
    const fadeTimer = window.setTimeout(() => setSplashExiting(true), 1200);
    const hideTimer = window.setTimeout(() => setShowIntroSplash(false), 1500);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, []);

  // Play Store / Amazon Appstore First-Time Educational Compliance Modal
  const [complianceAccepted, setComplianceAccepted] = useState<boolean>(() =>
    hasAcceptedCompliance()
  );
  const [complianceModalOpen, setComplianceModalOpen] = useState<boolean>(false);
  useEffect(() => {
    if (!showIntroSplash && !complianceAccepted) {
      setComplianceModalOpen(true);
    }
  }, [showIntroSplash, complianceAccepted]);

  const handleAcceptCompliance = useCallback(() => {
    saveComplianceAccepted();
    setComplianceAccepted(true);
    setComplianceModalOpen(false);
    triggerHaptic(18, demoAccountRef.current.propShield.hapticsEnabled);
  }, []);

  // Theme Mode (Clean White Theme default, with optional Dark switcher in settings) & Typography
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.themeMode);
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const activePalette: ColorPalette =
    themeMode === 'light' ? LIGHT_TERMINAL_PALETTE : PRESET_PALETTES[2];
  const [typography] = useState<TypographySettings>(() =>
    loadJson<TypographySettings>(STORAGE_KEYS.typography, DEFAULT_TYPOGRAPHY)
  );

  // Watchlist
  const [watchlistSymbols, setWatchlistSymbols] = useState<string[]>(() =>
    loadJson<string[]>(STORAGE_KEYS.watchlist, ['OANDA:XAUUSD', 'OANDA:XAGUSD', 'BINANCE:BTCUSDT', 'BINANCE:ETHUSDT'])
  );

  // Live Markets & Price Alerts
  const [marketAssets, setMarketAssets] = useState<MarketAsset[]>(DEFAULT_MARKET_ASSETS);
  const [isRefreshingMarkets, setIsRefreshingMarkets] = useState(false);
  const [localAlerts, setLocalAlerts] = useState<PriceAlertRecord[]>(() =>
    loadJson<PriceAlertRecord[]>(STORAGE_KEYS.localAlerts, [])
  );
  const [cloudAlerts, setCloudAlerts] = useState<PriceAlertRecord[]>([]);

  // Firebase Auth & Push Notifications
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [pushPermission, setPushPermission] = useState<PushPermissionState>(() => getPushPermission());
  const [pushEnabled, setPushEnabled] = useState<boolean>(() =>
    loadJson<boolean>(STORAGE_KEYS.pushEnabled, true)
  );
  const [alertBanner, setAlertBanner] = useState<{ title: string; body: string } | null>(null);
  const [orderToast, setOrderToast] = useState<{ id: number; side: 'BUY' | 'SELL'; message: string } | null>(null);
  const [aiSignalsUnlocked, setAiSignalsUnlocked] = useState<boolean>(false);

  useEffect(() => {
    if (!orderToast) return;
    const timer = window.setTimeout(() => setOrderToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [orderToast]);

  // $1,000 Paper Demo Account State (fully persisted)
  const [demoAccount, setDemoAccount] = useState<DemoAccountState>(() => loadDemoAccount());
  const demoAccountRef = useRef<DemoAccountState>(demoAccount);
  demoAccountRef.current = demoAccount;
  const [demoDrawerOpen, setDemoDrawerOpen] = useState(false);
  const [privacyModalOpen, setPrivacyModalOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.location.hash === '#privacy' || window.location.search.includes('privacy=1');
  });
  const [termsModalOpen, setTermsModalOpen] = useState<boolean>(false);
  const [marginCallActive, setMarginCallActive] = useState<boolean>(() => demoAccount.balance <= 0);
  const marginCallActiveRef = useRef<boolean>(marginCallActive);
  marginCallActiveRef.current = marginCallActive;
  const [stopOutLiquidated, setStopOutLiquidated] = useState<boolean>(false);
  const liveSymbolPricesRef = useRef<Partial<Record<SmcSymbol, number>>>({});
  const lastLiveTickAtRef = useRef<Partial<Record<SmcSymbol, number>>>({});
  const lastWatermarkWrittenRef = useRef<number>(demoAccount.propShield.maxEquity);

  useEffect(() => {
    const onOpenPrivacy = () => setPrivacyModalOpen(true);
    const onOpenTerms = () => setTermsModalOpen(true);
    const onOpenCompliance = () => setComplianceModalOpen(true);
    window.addEventListener('tredaura-open-privacy', onOpenPrivacy);
    window.addEventListener('tredaura-open-terms', onOpenTerms);
    window.addEventListener('tredaura-open-compliance', onOpenCompliance);
    return () => {
      window.removeEventListener('tredaura-open-privacy', onOpenPrivacy);
      window.removeEventListener('tredaura-open-terms', onOpenTerms);
      window.removeEventListener('tredaura-open-compliance', onOpenCompliance);
    };
  }, []);

  const triggeredIdsRef = useRef<Set<string>>(new Set());

  // Apply palette & dark/light CSS variables
  useEffect(() => {
    const root = document.documentElement;
    const isDark = themeMode === 'dark';
    root.classList.toggle('dark', isDark);
    root.classList.toggle('light', !isDark);
    root.style.colorScheme = themeMode;
    root.style.setProperty('--vp-primary', activePalette.primary);
    root.style.setProperty('--vp-primary-fg', isDark ? '#060911' : getContrastText(activePalette.primary));
    root.style.setProperty('--vp-secondary', activePalette.secondary);
    root.style.setProperty('--vp-secondary-fg', isDark ? '#FFFFFF' : getContrastText(activePalette.secondary));
    root.style.setProperty('--vp-accent', activePalette.accent);
    root.style.setProperty('--vp-accent-fg', isDark ? '#060911' : getContrastText(activePalette.accent));
    root.style.setProperty('--vp-accent-text', isDark ? '#60A5FA' : '#1D4ED8');
    root.style.setProperty('--vp-canvas', activePalette.canvas);
    root.style.setProperty('--vp-surface', activePalette.surface);
    root.style.setProperty(
      '--vp-surface-glass',
      isDark ? 'rgba(15, 22, 38, 0.94)' : 'rgba(255, 255, 255, 0.94)'
    );
    root.style.setProperty('--vp-header', isDark ? '#0F1626' : '#FFFFFF');
    root.style.setProperty('--vp-elevated', activePalette.elevated);
    root.style.setProperty('--vp-control', isDark ? '#162138' : '#E2E8F0');
    root.style.setProperty('--vp-text', activePalette.text);
    root.style.setProperty('--vp-muted', activePalette.mutedText);
    root.style.setProperty('--vp-border', isDark ? 'rgba(255, 255, 255, 0.25)' : '#E2E8F0');
    root.style.setProperty('--vp-bull', '#10B981');
    root.style.setProperty('--vp-bear', '#F43F5E');
    root.style.setProperty(
      '--vp-card-shadow',
      isDark
        ? '0 8px 24px -6px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(255, 255, 255, 0.08)'
        : '0 10px 26px -12px rgba(15, 23, 42, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.9)'
    );

    const selfBg =
      typography.messageColorMode === 'custom' ? typography.customMsgSelfBg : activePalette.msgSelfBg;
    const otherBg =
      typography.messageColorMode === 'custom' ? typography.customMsgOtherBg : activePalette.msgOtherBg;
    root.style.setProperty('--vp-msg-self-bg', selfBg);
    root.style.setProperty('--vp-msg-self-fg', getContrastText(selfBg));
    root.style.setProperty('--vp-msg-other-bg', otherBg);
    root.style.setProperty('--vp-msg-other-fg', getContrastText(otherBg));

    try {
      localStorage.setItem(STORAGE_KEYS.themeMode, themeMode);
      localStorage.setItem(STORAGE_KEYS.palette, JSON.stringify(activePalette));
    } catch {
      // ignore storage errors
    }
  }, [themeMode, activePalette, typography]);

  useEffect(() => {
    document.documentElement.style.backgroundColor = activePalette.canvas;
    document.body.style.backgroundColor = activePalette.canvas;
    document.body.style.color = activePalette.text;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', activePalette.canvas);
    }
  }, [activePalette]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.typography, JSON.stringify(typography));
  }, [typography]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.watchlist, JSON.stringify(watchlistSymbols));
  }, [watchlistSymbols]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.localAlerts, JSON.stringify(localAlerts));
  }, [localAlerts]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.pushEnabled, JSON.stringify(pushEnabled));
  }, [pushEnabled]);

  useEffect(() => {
    const handleTvLinkOpen = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener('tv-link-open', handleTvLinkOpen, true);
    return () => {
      document.removeEventListener('tv-link-open', handleTvLinkOpen, true);
    };
  }, []);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setCloudAlerts([]);
        return;
      }

      try {
        const privRef = doc(db, 'users_private', user.uid);
        const snap = await getDoc(privRef);
        if (snap.exists()) {
          const data = snap.data();
          if (Array.isArray(data.watchlistSymbols)) {
            setWatchlistSymbols(data.watchlistSymbols.slice(0, 50));
          }
          if (typeof data.pushAlertsEnabled === 'boolean') {
            setPushEnabled(data.pushAlertsEnabled);
          }
        } else {
          await setDoc(privRef, {
            uid: user.uid,
            email: (user.email ?? 'user@tredaura.app').slice(0, 200),
            savedPostIds: [],
            watchlistSymbols: watchlistSymbols.slice(0, 50),
            pushAlertsEnabled: pushEnabled,
            language: 'en',
            darkMode: activePalette.mode === 'dark',
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        console.error('User private sync warning:', err);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !firebaseUser) {
      setCloudAlerts([]);
      return;
    }

    const q = query(
      collection(db, 'price_alerts'),
      where('ownerId', '==', firebaseUser.uid)
    );

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const rows: PriceAlertRecord[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PriceAlertRecord, 'id'>),
        }));
        rows.sort((a, b) => Number(a.triggered) - Number(b.triggered));
        setCloudAlerts(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'price_alerts');
      }
    );

    return () => unsub();
  }, [authReady, firebaseUser]);

  const activeAlerts = firebaseUser ? cloudAlerts : localAlerts;
  const activeAlertsRef = useRef(activeAlerts);
  activeAlertsRef.current = activeAlerts;
  const pushEnabledRef = useRef(pushEnabled);
  pushEnabledRef.current = pushEnabled;
  const firebaseUserRef = useRef(firebaseUser);
  firebaseUserRef.current = firebaseUser;

  const loadLiveMarkets = useCallback(async () => {
    setIsRefreshingMarkets(true);
    try {
      const snap = await fetchAllLiveMarkets();
      setMarketAssets(snap.assets);

      setActiveMarketAsset((curr) => {
        if (!curr) return null;
        const updated = snap.assets.find((a) => a.tvSymbol === curr.tvSymbol);
        return updated ? { ...curr, livePrice: updated.livePrice, changePct24h: updated.changePct24h, provider: updated.provider } : curr;
      });
    } finally {
      setIsRefreshingMarkets(false);
    }
  }, []);

  useEffect(() => {
    loadLiveMarkets();
    const timer = window.setInterval(loadLiveMarkets, 15000);
    return () => window.clearInterval(timer);
  }, [loadLiveMarkets]);

  useEffect(() => {
    if (activeAlerts.length === 0 || marketAssets.length === 0) return;

    activeAlerts.forEach(async (alert) => {
      if (!alert.active || alert.triggered || triggeredIdsRef.current.has(alert.id)) return;
      const matched = marketAssets.find((a) => a.tvSymbol === alert.symbol);
      if (!matched || !Number.isFinite(matched.livePrice) || matched.livePrice <= 0) return;

      const hit =
        alert.condition === 'above'
          ? matched.livePrice >= alert.targetPrice
          : matched.livePrice <= alert.targetPrice;

      if (!hit) return;
      triggeredIdsRef.current.add(alert.id);

      const title = `Price Alert: ${alert.displayPair}`;
      const body = `${alert.displayPair} hit ${matched.livePrice} (${alert.condition} ${alert.targetPrice})`;
      setAlertBanner({ title, body });
      playTradeChime('alert', demoAccount.propShield.soundEnabled);
      triggerHaptic([20, 30, 20], demoAccount.propShield.hapticsEnabled);
      if (pushEnabled) {
        sendPushNotification({ title, body, tag: `price-${alert.id}` });
      }

      if (firebaseUser) {
        try {
          await updateDoc(doc(db, 'price_alerts', alert.id), {
            active: false,
            triggered: true,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `price_alerts/${alert.id}`);
        }
      } else {
        setLocalAlerts((prev) =>
          prev.map((a) => (a.id === alert.id ? { ...a, active: false, triggered: true } : a))
        );
      }
    });
  }, [marketAssets, activeAlerts, firebaseUser, pushEnabled, demoAccount.propShield.soundEnabled, demoAccount.propShield.hapticsEnabled]);

  const handleRefreshCharts = useCallback(() => {
    void loadLiveMarkets();
    window.dispatchEvent(new CustomEvent('tredaura-refresh-charts'));
  }, [loadLiveMarkets]);

  const handleOpenMarketDetails = (asset: MarketAsset) => {
    setActiveMarketAsset(asset);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleWatchlist = async (tvSymbol: string) => {
    const next = watchlistSymbols.includes(tvSymbol)
      ? watchlistSymbols.filter((s) => s !== tvSymbol)
      : [tvSymbol, ...watchlistSymbols].slice(0, 50);
    setWatchlistSymbols(next);

    if (firebaseUser) {
      try {
        await updateDoc(doc(db, 'users_private', firebaseUser.uid), {
          watchlistSymbols: next,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // local state kept in sync
      }
    }
  };

  const handleCreatePriceAlert = async (params: {
    symbol: string;
    displayPair: string;
    condition: 'above' | 'below';
    targetPrice: number;
  }) => {
    const cleanSymbol = params.symbol.slice(0, 40);
    const cleanPair = params.displayPair.slice(0, 40);

    if (firebaseUser) {
      const alertId = `alert_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      try {
        await setDoc(doc(db, 'price_alerts', alertId), {
          ownerId: firebaseUser.uid,
          symbol: cleanSymbol,
          displayPair: cleanPair,
          condition: params.condition,
          targetPrice: params.targetPrice,
          active: true,
          triggered: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `price_alerts/${alertId}`);
      }
      triggerHaptic([15, 25], demoAccountRef.current.propShield.hapticsEnabled);
      return;
    }

    const newLocal: PriceAlertRecord = {
      id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      ownerId: 'local',
      symbol: cleanSymbol,
      displayPair: cleanPair,
      condition: params.condition,
      targetPrice: params.targetPrice,
      active: true,
      triggered: false,
    };
    setLocalAlerts((prev) => [newLocal, ...prev]);
    triggerHaptic([15, 25], demoAccountRef.current.propShield.hapticsEnabled);
  };

  const handleDeletePriceAlert = async (alertId: string) => {
    if (firebaseUser && !alertId.startsWith('local_')) {
      try {
        await deleteDoc(doc(db, 'price_alerts', alertId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `price_alerts/${alertId}`);
      }
      return;
    }
    setLocalAlerts((prev) => prev.filter((a) => a.id !== alertId));
  };

  const handleSelectTab = (tab: AppTab) => {
    setActiveTab(tab);
    setActiveMarketAsset(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenPairInTerminal = (tvSymbol: string) => {
    handleSelectMarketSymbol(tvSymbol);
    setActiveMarketAsset(null);
    setActiveTab('terminal');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Sync exact --app-height for Android WebView / mobile system bars & orientation changes
  useEffect(() => {
    const syncAppHeight = () => {
      const h = Math.round(
        window.visualViewport?.height || window.innerHeight || document.documentElement.clientHeight || 0
      );
      if (h > 100) {
        document.documentElement.style.setProperty('--app-height', `${h}px`);
      }
    };
    syncAppHeight();
    window.addEventListener('resize', syncAppHeight);
    window.addEventListener('orientationchange', syncAppHeight);
    window.addEventListener('pageshow', syncAppHeight);
    window.visualViewport?.addEventListener('resize', syncAppHeight);
    return () => {
      window.removeEventListener('resize', syncAppHeight);
      window.removeEventListener('orientationchange', syncAppHeight);
      window.removeEventListener('pageshow', syncAppHeight);
      window.visualViewport?.removeEventListener('resize', syncAppHeight);
    };
  }, []);

  // Persist Demo Account on every change & before tab/WebView close
  useEffect(() => {
    saveDemoAccount(demoAccount);
  }, [demoAccount]);

  useEffect(() => {
    const flushDemoState = () => {
      saveDemoAccount(demoAccountRef.current);
    };
    window.addEventListener('pagehide', flushDemoState);
    window.addEventListener('beforeunload', flushDemoState);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushDemoState();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushDemoState);
      window.removeEventListener('beforeunload', flushDemoState);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const liveSymbolPrices = useMemo<Partial<Record<SmcSymbol, number>>>(() => {
    const merged: Partial<Record<SmcSymbol, number>> = {};
    for (const asset of marketAssets) {
      if (!Number.isFinite(asset.livePrice) || asset.livePrice <= 0) continue;
      if (asset.tvSymbol.includes('XAU')) merged.XAUUSD = asset.livePrice;
      else if (asset.tvSymbol.includes('EUR')) merged.EURUSD = asset.livePrice;
      else if (asset.tvSymbol.includes('XAG')) merged.XAGUSD = asset.livePrice;
      else if (asset.tvSymbol.includes('BTC')) merged.BTCUSDT = asset.livePrice;
      else if (asset.tvSymbol.includes('ETH')) merged.ETHUSDT = asset.livePrice;
      else if (asset.tvSymbol.includes('SOL')) merged.SOLUSDT = asset.livePrice;
      else if (asset.tvSymbol.includes('BNB')) merged.BNBUSDT = asset.livePrice;
      else if (asset.tvSymbol.includes('XRP')) merged.XRPUSDT = asset.livePrice;
      else if (asset.tvSymbol.includes('DJI') || asset.tvSymbol.includes('US30')) merged.US30 = asset.livePrice;
      else if (asset.tvSymbol.includes('SPX') || asset.tvSymbol.includes('US500')) merged.US500 = asset.livePrice;
      else if (asset.tvSymbol.includes('USOIL')) merged.USOIL = asset.livePrice;
    }
    const now = Date.now();
    if (!isMarketOpenForSymbol('XAUUSD', now)) {
      const closedSpot = merged.XAUUSD ?? liveSymbolPricesRef.current.XAUUSD;
      if (typeof closedSpot === 'number' && closedSpot > 0) {
        merged.XAUUSD = closedSpot;
        liveSymbolPricesRef.current.XAUUSD = closedSpot;
      }
    }
    (Object.keys(merged) as SmcSymbol[]).forEach((sym) => {
      if (!isMarketOpenForSymbol(sym, now)) {
        if (sym === 'XAUUSD') {
          const xauClosed = merged.XAUUSD ?? liveSymbolPricesRef.current.XAUUSD;
          if (typeof xauClosed === 'number' && xauClosed > 0) {
            liveSymbolPricesRef.current.XAUUSD = xauClosed;
          }
        } else if (liveSymbolPricesRef.current[sym] === undefined && merged[sym] !== undefined) {
          liveSymbolPricesRef.current[sym] = merged[sym];
        }
        return;
      }
      const lastTick = lastLiveTickAtRef.current[sym] ?? 0;
      if (now - lastTick > 3000 && merged[sym] !== undefined) {
        liveSymbolPricesRef.current[sym] = merged[sym];
      }
    });
    return { ...merged, ...liveSymbolPricesRef.current };
  }, [marketAssets]);

  const demoMetrics = useMemo(
    () => computeDemoAccountMetrics(demoAccount, { ...liveSymbolPrices, ...liveSymbolPricesRef.current }),
    [demoAccount, liveSymbolPrices]
  );

  const createClosedRow = useCallback(
    (pos: DemoPosition, closePrice: number, lotsToClose: number, closedAt: number, simMode: BrokerSimMode): DemoClosedTrade => {
      const scaledPos = { ...pos, lots: lotsToClose };
      const pnl = Number(calcPositionPnl(scaledPos, closePrice, simMode).toFixed(2));
      const spec = DEMO_SYMBOL_SPECS[pos.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
      const risk = pos.initialSlDistance ? pos.initialSlDistance * lotsToClose * spec.contractSize : Math.max(5, lotsToClose * spec.defaultPrice * 0.002 * spec.contractSize);
      const rMultiple = risk > 0 ? Number((pnl / risk).toFixed(2)) : undefined;
      const baseRow: DemoClosedTrade = {
        id: `${pos.id}_${closedAt}_${Math.random().toString(36).slice(2, 5)}`,
        symbol: pos.symbol,
        side: pos.side,
        lots: lotsToClose,
        entryPrice: pos.entryPrice,
        closePrice,
        pnl,
        closedAt,
        openedAt: pos.openedAt,
        emotionTag: 'Plan',
        rMultiple,
        note: pos.note,
      };
      baseRow.aiReview = reviewClosedTradeWithAi(baseRow);
      return baseRow;
    },
    []
  );

  // Synchronous 0ms tick evaluation: updates liveSymbolPricesRef, publishes Header/Drawer tick bus,
  // and only triggers React setState when limits fill, SL/TP/BE triggers, Stop-Out occurs, or watermark shifts > $2.
  const handleLivePriceTick = useCallback(
    (sym: SmcSymbol, price: number, isBullHint?: boolean) => {
      if (!Number.isFinite(price) || price <= 0) return;
      if (!isMarketOpenForSymbol(sym)) return;

      const prevPrice = liveSymbolPricesRef.current[sym];
      const isBull = isBullHint !== undefined ? isBullHint : prevPrice !== undefined ? price >= prevPrice : true;
      liveSymbolPricesRef.current[sym] = price;
      lastLiveTickAtRef.current[sym] = Date.now();

      const acct = demoAccountRef.current;
      const prices = liveSymbolPricesRef.current;

      // 1. Check active price alerts for this symbol
      if (activeAlertsRef.current.length > 0) {
        for (const alert of activeAlertsRef.current) {
          if (!alert.active || alert.triggered || triggeredIdsRef.current.has(alert.id)) continue;
          const matchesSym =
            alert.symbol.includes(sym) ||
            (sym === 'US30' && alert.symbol.includes('DJI')) ||
            (sym === 'US500' && alert.symbol.includes('SPX'));
          if (!matchesSym) continue;
          const hit = alert.condition === 'above' ? price >= alert.targetPrice : price <= alert.targetPrice;
          if (!hit) continue;
          triggeredIdsRef.current.add(alert.id);
          const title = `Price Alert: ${alert.displayPair}`;
          const body = `${alert.displayPair} hit ${price} (${alert.condition} ${alert.targetPrice})`;
          setAlertBanner({ title, body });
          playTradeChime('alert', acct.propShield.soundEnabled);
          triggerHaptic([20, 30, 20], acct.propShield.hapticsEnabled);
          if (pushEnabledRef.current) {
            sendPushNotification({ title, body, tag: `price-${alert.id}` });
          }
          if (firebaseUserRef.current) {
            updateDoc(doc(db, 'price_alerts', alert.id), {
              active: false,
              triggered: true,
              updatedAt: serverTimestamp(),
            }).catch((err) => handleFirestoreError(err, OperationType.UPDATE, `price_alerts/${alert.id}`));
          } else {
            setLocalAlerts((prev) => prev.map((a) => (a.id === alert.id ? { ...a, active: false, triggered: true } : a)));
          }
        }
      }

      let nextAcct = acct;
      let mutated = false;
      let triggeredStopOut = false;

      // 2. Auto-fill pending Limit Orders when price touches limit
      if (!marginCallActiveRef.current && nextAcct.balance > 0 && nextAcct.pendingOrders.length > 0) {
        const filledIds = new Set<string>();
        const newlyOpened: DemoPosition[] = [];
        for (const ord of nextAcct.pendingOrders) {
          const mid = prices[ord.symbol];
          if (!mid || !Number.isFinite(mid)) continue;
          const { bid, ask } = getBidAskPrices(ord.symbol, mid, { simMode: nextAcct.simMode });
          const execPx = ord.side === 'BUY' ? ask : bid;
          const touched =
            ord.triggerMode === 'above'
              ? execPx >= ord.limitPrice
              : ord.triggerMode === 'below'
                ? execPx <= ord.limitPrice
                : ord.side === 'BUY'
                  ? ask <= ord.limitPrice
                  : bid >= ord.limitPrice;
          if (touched) {
            filledIds.add(ord.id);
            newlyOpened.push({
              id: `limfill_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              symbol: ord.symbol,
              side: ord.side,
              lots: ord.lots,
              entryPrice: ord.limitPrice,
              openedAt: Date.now(),
              tp: ord.tp,
              sl: ord.sl,
              initialSlDistance: ord.sl ? Math.abs(ord.limitPrice - ord.sl) : undefined,
              note: ord.label ?? 'Limit Filled',
            });
          }
        }
        if (filledIds.size > 0) {
          mutated = true;
          playTradeChime('entry', nextAcct.propShield.soundEnabled);
          triggerHaptic([15, 25, 15], nextAcct.propShield.hapticsEnabled);
          nextAcct = {
            ...nextAcct,
            pendingOrders: nextAcct.pendingOrders.filter((o) => !filledIds.has(o.id)),
            positions: [...newlyOpened, ...nextAcct.positions].slice(0, 40),
          };
        }
      }

      // 3. Auto-Breakeven (+1R), Smart Trailing SL, Trailing TP & TP/SL Execution
      if (nextAcct.positions.length > 0) {
        let anyPosUpdated = false;
        const updatedPositions = nextAcct.positions.map((pos) => {
          const mark = prices[pos.symbol];
          if (!mark || !Number.isFinite(mark)) return pos;
          const pSpec = DEMO_SYMBOL_SPECS[pos.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
          let nextPos = pos;

          if (pos.autoBreakeven && !pos.breakevenTriggered && pos.sl !== undefined) {
            const riskDist = pos.initialSlDistance ?? Math.abs(pos.entryPrice - pos.sl);
            const fav = pos.side === 'BUY' ? mark - pos.entryPrice : pos.entryPrice - mark;
            if (riskDist > 0 && fav >= riskDist) {
              anyPosUpdated = true;
              nextPos = {
                ...nextPos,
                sl: Number(pos.entryPrice.toFixed(pSpec.precision)),
                breakevenTriggered: true,
              };
            }
          }

          if (nextPos.trailingDistance !== undefined && nextPos.sl !== undefined) {
            if (nextPos.side === 'BUY') {
              const candSl = Number((mark - nextPos.trailingDistance).toFixed(pSpec.precision));
              if (candSl > nextPos.sl && candSl < mark) {
                anyPosUpdated = true;
                nextPos = { ...nextPos, sl: candSl };
              }
            } else {
              const candSl = Number((mark + nextPos.trailingDistance).toFixed(pSpec.precision));
              if (candSl < nextPos.sl && candSl > mark) {
                anyPosUpdated = true;
                nextPos = { ...nextPos, sl: candSl };
              }
            }
          }

          if (nextPos.trailingTpStep && nextPos.tp !== undefined) {
            const distToTp = nextPos.side === 'BUY' ? nextPos.tp - mark : mark - nextPos.tp;
            if (distToTp > 0 && distToTp <= nextPos.trailingTpStep * 0.25) {
              anyPosUpdated = true;
              const extendedTp =
                nextPos.side === 'BUY'
                  ? Number((nextPos.tp + nextPos.trailingTpStep).toFixed(pSpec.precision))
                  : Number((nextPos.tp - nextPos.trailingTpStep).toFixed(pSpec.precision));
              const lockSl = Number(
                (nextPos.side === 'BUY' ? mark - nextPos.trailingTpStep * 0.6 : mark + nextPos.trailingTpStep * 0.6).toFixed(pSpec.precision)
              );
              nextPos = { ...nextPos, tp: extendedTp, sl: lockSl };
            }
          }

          return nextPos;
        });

        const triggeredIds = new Set<string>();
        const partialRows: DemoClosedTrade[] = [];
        let partialRealized = 0;
        let anyTpHit = false;
        const nextPositionsAfterTp1 = updatedPositions.map((pos) => {
          const mid = prices[pos.symbol];
          if (!mid || !Number.isFinite(mid)) return pos;
          const pSpec = DEMO_SYMBOL_SPECS[pos.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
          const { bid, ask } = getBidAskPrices(pos.symbol, mid, { simMode: nextAcct.simMode });
          const isBuy = pos.side === 'BUY';
          const hitTp = pos.tp !== undefined && (isBuy ? bid >= pos.tp : ask <= pos.tp);
          const hitSl = pos.sl !== undefined && (isBuy ? bid <= pos.sl : ask >= pos.sl);

          if (hitTp && pos.partialAtTp1 && !pos.tp1Triggered) {
            const closeLots = Number((pos.lots * 0.5).toFixed(2));
            if (closeLots >= 0.01 && pos.lots - closeLots >= 0.01) {
              anyPosUpdated = true;
              anyTpHit = true;
              const now = Date.now();
              const row = createClosedRow(pos, mid, closeLots, now, nextAcct.simMode);
              partialRows.push({
                ...row,
                aiReview: 'TP1 Hit: 50% Partial Profit closed, SL moved to Break-Even & trailing to TP2.',
              });
              if (Number.isFinite(row.pnl)) partialRealized += row.pnl;
              const slRiskDist = pos.initialSlDistance ?? (pos.sl !== undefined ? Math.abs(pos.entryPrice - pos.sl) : pSpec.pipSize * 10);
              return {
                ...pos,
                lots: Number((pos.lots - closeLots).toFixed(2)),
                sl: Number(pos.entryPrice.toFixed(pSpec.precision)),
                breakevenTriggered: true,
                tp1Triggered: true,
                tp: pos.tp2 ?? undefined,
                trailingDistance:
                  pos.trailingDistance ??
                  Math.max(pSpec.pipSize * 4, Number((slRiskDist * 0.55).toFixed(pSpec.precision))),
              };
            }
          }

          if (hitTp || hitSl) {
            if (hitTp) anyTpHit = true;
            triggeredIds.add(pos.id);
          }
          return pos;
        });

        if (anyPosUpdated || triggeredIds.size > 0 || partialRows.length > 0) {
          mutated = true;
          if (triggeredIds.size > 0 || partialRows.length > 0) {
            playTradeChime(anyTpHit ? 'tp' : 'sl', nextAcct.propShield.soundEnabled);
            triggerHaptic(anyTpHit ? [20, 40, 20] : 40, nextAcct.propShield.hapticsEnabled);
          }
          let realized = partialRealized;
          const closedRows: DemoClosedTrade[] = [...partialRows];
          const remaining: DemoPosition[] = [];
          const now = Date.now();
          for (const uPos of nextPositionsAfterTp1) {
            if (!triggeredIds.has(uPos.id)) {
              remaining.push(uPos);
              continue;
            }
            const pSpec = DEMO_SYMBOL_SPECS[uPos.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
            const closePrice = prices[uPos.symbol] ?? uPos.entryPrice ?? pSpec.defaultPrice;
            const row = createClosedRow(uPos, closePrice, uPos.lots, now, nextAcct.simMode);
            if (Number.isFinite(row.pnl)) realized += row.pnl;
            closedRows.push(row);
          }
          const nextBalance = Number.isFinite(nextAcct.balance + realized)
            ? Math.max(0, Number((nextAcct.balance + realized).toFixed(2)))
            : nextAcct.balance;
          nextAcct = {
            ...nextAcct,
            balance: nextBalance,
            positions: remaining,
            history: closedRows.length > 0 ? [...closedRows, ...nextAcct.history].slice(0, 150) : nextAcct.history,
          };
        }
      }

      // 4. Compute live metrics & check Auto-Liquidation Stop-Out (Equity <= 0 or Margin Level < 20%)
      let liveMetrics = computeDemoAccountMetrics(nextAcct, prices);
      if (nextAcct.positions.length > 0) {
        const equityZeroOrNegative = liveMetrics.equity <= 0;
        const marginLevelBreached =
          liveMetrics.usedMargin > 0.01 &&
          liveMetrics.marginLevelPct !== null &&
          liveMetrics.marginLevelPct < 20;

        if (equityZeroOrNegative || marginLevelBreached) {
          mutated = true;
          triggeredStopOut = true;
          playTradeChime('sl', nextAcct.propShield.soundEnabled);
          triggerHaptic([60, 40, 80], nextAcct.propShield.hapticsEnabled);
          let totalRealized = 0;
          const now = Date.now();
          const liquidatedRows: DemoClosedTrade[] = nextAcct.positions.map((pos) => {
            const pSpec = DEMO_SYMBOL_SPECS[pos.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
            const markPrice = prices[pos.symbol] ?? pos.entryPrice ?? pSpec.defaultPrice;
            const baseRow = createClosedRow(pos, markPrice, pos.lots, now, nextAcct.simMode);
            if (Number.isFinite(baseRow.pnl)) totalRealized += baseRow.pnl;
            return {
              ...baseRow,
              aiReview: 'Stop-Out Liquidation (<20% Margin Level or $0 Equity). Always cap lot risk & keep a protective SL.',
            };
          });
          const computedNext = Number((nextAcct.balance + totalRealized).toFixed(2));
          const clampedBalance = equityZeroOrNegative || !Number.isFinite(computedNext) || computedNext <= 0 ? 0 : Math.max(0, computedNext);
          nextAcct = {
            ...nextAcct,
            balance: clampedBalance,
            positions: [],
            pendingOrders: clampedBalance <= 0 ? [] : nextAcct.pendingOrders,
            history: [...liquidatedRows, ...nextAcct.history].slice(0, 150),
          };
          liveMetrics = computeDemoAccountMetrics(nextAcct, prices);
        }
      }

      // 5. High-Watermark check (batch > $2 moves to keep ticks zero-render)
      if (
        liveMetrics.equity > nextAcct.propShield.maxEquity + 2 &&
        liveMetrics.equity > lastWatermarkWrittenRef.current + 2
      ) {
        mutated = true;
        const roundedEq = Number(liveMetrics.equity.toFixed(2));
        lastWatermarkWrittenRef.current = roundedEq;
        nextAcct = {
          ...nextAcct,
          propShield: {
            ...nextAcct.propShield,
            maxEquity: roundedEq,
          },
        };
      }

      if (mutated) {
        demoAccountRef.current = nextAcct;
        setDemoAccount(nextAcct);
        if (triggeredStopOut) {
          setStopOutLiquidated(true);
          marginCallActiveRef.current = true;
          setMarginCallActive(true);
        }
      }

      // 6. Publish direct zero-render account update to HeaderNav & open DemoAccountDrawer
      publishAccountTickDirect({
        equity: liveMetrics.equity,
        floatingPnl: liveMetrics.floatingPnl,
        balance: nextAcct.balance,
        usedMargin: liveMetrics.usedMargin,
        marginLevelPct: liveMetrics.marginLevelPct,
        openPositionsCount: nextAcct.positions.length,
        symbol: sym,
        price,
        isBull,
        simMode: nextAcct.simMode,
      });
    },
    [createClosedRow]
  );

  const activeDemoSymbol = useMemo<SmcSymbol>(() => {
    if (selectedMarketSymbol.includes('GBPUSD')) return 'GBPUSD';
    if (selectedMarketSymbol.includes('USDJPY')) return 'USDJPY';
    if (selectedMarketSymbol.includes('AUDUSD')) return 'AUDUSD';
    if (selectedMarketSymbol.includes('USDCAD')) return 'USDCAD';
    if (selectedMarketSymbol.includes('EUR')) return 'EURUSD';
    if (selectedMarketSymbol.includes('BTC')) return 'BTCUSDT';
    if (selectedMarketSymbol.includes('ETH')) return 'ETHUSDT';
    if (selectedMarketSymbol.includes('SOL')) return 'SOLUSDT';
    if (selectedMarketSymbol.includes('BNB')) return 'BNBUSDT';
    if (selectedMarketSymbol.includes('XRP')) return 'XRPUSDT';
    if (selectedMarketSymbol.includes('XAG')) return 'XAGUSD';
    if (selectedMarketSymbol.includes('BANKNIFTY')) return 'BANKNIFTY';
    if (selectedMarketSymbol.includes('NIFTY')) return 'NIFTY50';
    if (selectedMarketSymbol.includes('NAS100') || selectedMarketSymbol.includes('NDX')) return 'NAS100';
    if (selectedMarketSymbol.includes('DJI') || selectedMarketSymbol.includes('US30')) return 'US30';
    if (selectedMarketSymbol.includes('SPX') || selectedMarketSymbol.includes('US500')) return 'US500';
    if (selectedMarketSymbol.includes('AAPL')) return 'AAPL';
    if (selectedMarketSymbol.includes('TSLA')) return 'TSLA';
    if (selectedMarketSymbol.includes('NVDA')) return 'NVDA';
    if (selectedMarketSymbol.includes('MSFT')) return 'MSFT';
    if (selectedMarketSymbol.includes('AMZN')) return 'AMZN';
    if (selectedMarketSymbol.includes('META')) return 'META';
    if (selectedMarketSymbol.includes('RELIANCE')) return 'RELIANCE';
    if (selectedMarketSymbol.includes('TCS')) return 'TCS';
    if (selectedMarketSymbol.includes('HDFCBANK')) return 'HDFCBANK';
    if (selectedMarketSymbol.includes('INFY')) return 'INFY';
    if (selectedMarketSymbol.includes('TATAMOTORS')) return 'TATAMOTORS';
    if (selectedMarketSymbol.includes('USOIL')) return 'USOIL';
    return 'XAUUSD';
  }, [selectedMarketSymbol]);

  const handleExecuteDemoOrder = useCallback(
    (sym: SmcSymbol, side: 'BUY' | 'SELL', lots: number, opts?: ExecuteOrderOptions): string | null => {
      const marketStatus = getMarketStatusInfo(sym);
      if (!marketStatus.isOpen) {
        return marketStatus.reopenMessage;
      }
      const acct = demoAccountRef.current;
      const livePricesNow = { ...liveSymbolPrices, ...getLatestBusPrices(), ...liveSymbolPricesRef.current };
      const liveMetricsNow = computeDemoAccountMetrics(acct, livePricesNow);

      if (marginCallActiveRef.current || acct.balance <= 0 || liveMetricsNow.equity <= 0) {
        return 'Margin Call: Balance Depleted — Reset $1,000 Demo';
      }

      // Revenge-trade / overtrading guard
      const recent2 = acct.history.slice(0, 2);
      const isRevengeRisk =
        recent2.length === 2 &&
        recent2[0].pnl < 0 &&
        recent2[1].pnl < 0 &&
        Date.now() - recent2[0].closedAt < 120_000;

      const cleanLots = Number.isFinite(lots) ? Math.max(0.01, Number(lots.toFixed(2))) : 0.01;
      const spec = DEMO_SYMBOL_SPECS[sym] ?? DEMO_SYMBOL_SPECS.XAUUSD;
      const exactExec =
        typeof opts?.executionPrice === 'number' &&
        Number.isFinite(opts.executionPrice) &&
        opts.executionPrice > 0
          ? Number(opts.executionPrice.toFixed(spec.precision))
          : null;
      const midPrice = exactExec ?? livePricesNow[sym] ?? spec.defaultPrice;
      const { bid, ask } = getBidAskPrices(sym, midPrice, { simMode: acct.simMode });
      const entryPrice = exactExec ?? (side === 'BUY' ? ask : bid);
      const reqMargin = calcRequiredMargin(sym, cleanLots, entryPrice, acct.leverage);
      if (reqMargin > liveMetricsNow.freeMargin) {
        return `Insufficient free margin (need $${reqMargin.toFixed(2)})`;
      }

      const cleanTp =
        typeof opts?.tp === 'number' && Number.isFinite(opts.tp) && opts.tp > 0
          ? Number(opts.tp.toFixed(spec.precision))
          : undefined;
      const cleanTp2 =
        typeof opts?.tp2 === 'number' && Number.isFinite(opts.tp2) && opts.tp2 > 0
          ? Number(opts.tp2.toFixed(spec.precision))
          : undefined;
      const cleanTp3 =
        typeof opts?.tp3 === 'number' && Number.isFinite(opts.tp3) && opts.tp3 > 0
          ? Number(opts.tp3.toFixed(spec.precision))
          : undefined;
      const cleanSl =
        typeof opts?.sl === 'number' && Number.isFinite(opts.sl) && opts.sl > 0
          ? Number(opts.sl.toFixed(spec.precision))
          : undefined;

      const newPos: DemoPosition = {
        id: `demo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        symbol: sym,
        side,
        lots: cleanLots,
        entryPrice,
        openedAt: Date.now(),
        tp: cleanTp,
        tp2: cleanTp2,
        tp3: cleanTp3,
        sl: cleanSl,
        initialSlDistance: cleanSl ? Math.abs(entryPrice - cleanSl) : undefined,
        autoBreakeven: opts?.autoBreakeven ?? false,
        partialAtTp1: opts?.partialAtTp1 ?? false,
        tp1Triggered: false,
        trailingMode: opts?.trailingMode ?? 'fixed',
        note: opts?.note,
      };
      setDemoAccount((prev) => ({
        ...prev,
        defaultLot: cleanLots,
        positions: [newPos, ...prev.positions].slice(0, 40),
      }));
      playTradeChime('entry', acct.propShield.soundEnabled);
      triggerHaptic(40, acct.propShield.hapticsEnabled);
      setOrderToast({
        id: Date.now(),
        side,
        message: `✅ ${side} ${cleanLots.toFixed(2)} ${spec.shortLabel} Executed`,
      });

      if (isRevengeRisk) {
        setAlertBanner({
          title: 'Psychology Guard',
          body: '2 rapid losses detected within 2m — verify A+ confluence before sizing up.',
        });
      }
      return null;
    },
    [liveSymbolPrices]
  );

  const handlePlaceLimitOrder = useCallback(
    (
      sym: SmcSymbol,
      side: 'BUY' | 'SELL',
      lots: number,
      limitPrice: number,
      tp?: number,
      sl?: number,
      label?: string
    ): string | null => {
      const marketStatus = getMarketStatusInfo(sym);
      if (!marketStatus.isOpen) {
        return marketStatus.reopenMessage;
      }
      const acct = demoAccountRef.current;
      if (marginCallActiveRef.current || acct.balance <= 0) {
        return 'Balance Depleted — Reset Demo Account first';
      }
      const spec = DEMO_SYMBOL_SPECS[sym] ?? DEMO_SYMBOL_SPECS.XAUUSD;
      const cleanLots = Number.isFinite(lots) ? Math.max(0.01, Number(lots.toFixed(2))) : 0.01;
      const cleanLimit = Number(limitPrice.toFixed(spec.precision));
      const midPrice =
        liveSymbolPricesRef.current[sym] ?? getLatestBusPrices()[sym] ?? liveSymbolPrices[sym] ?? spec.defaultPrice;
      const { bid, ask } = getBidAskPrices(sym, midPrice, { simMode: acct.simMode });
      const refPrice = side === 'BUY' ? ask : bid;
      const triggerMode: 'above' | 'below' = cleanLimit >= refPrice ? 'above' : 'below';
      const order: DemoLimitOrder = {
        id: `lim_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        symbol: sym,
        side,
        lots: cleanLots,
        limitPrice: cleanLimit,
        triggerMode,
        tp: typeof tp === 'number' && Number.isFinite(tp) && tp > 0 ? Number(tp.toFixed(spec.precision)) : undefined,
        sl: typeof sl === 'number' && Number.isFinite(sl) && sl > 0 ? Number(sl.toFixed(spec.precision)) : undefined,
        createdAt: Date.now(),
        label,
      };
      setDemoAccount((prev) => ({
        ...prev,
        pendingOrders: [order, ...prev.pendingOrders].slice(0, 30),
      }));
      playTradeChime('entry', acct.propShield.soundEnabled);
      triggerHaptic(12, acct.propShield.hapticsEnabled);
      return null;
    },
    [liveSymbolPrices]
  );

  const handleCancelLimitOrder = useCallback((orderId: string) => {
    setDemoAccount((prev) => ({
      ...prev,
      pendingOrders: prev.pendingOrders.filter((o) => o.id !== orderId),
    }));
  }, []);

  const handleCloseDemoPosition = useCallback(
    (positionId: string) => {
      setDemoAccount((prev) => {
        const target = prev.positions.find((p) => p.id === positionId);
        if (!target) return prev;
        const spec = DEMO_SYMBOL_SPECS[target.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
        const closePrice =
          liveSymbolPricesRef.current[target.symbol] ??
          getLatestBusPrices()[target.symbol] ??
          liveSymbolPrices[target.symbol] ??
          target.entryPrice ??
          spec.defaultPrice;
        const row = createClosedRow(target, closePrice, target.lots, Date.now(), prev.simMode);
        playTradeChime(row.pnl >= 0 ? 'tp' : 'sl', prev.propShield.soundEnabled);
        triggerHaptic(row.pnl >= 0 ? [20, 35, 20] : 35, prev.propShield.hapticsEnabled);
        return {
          ...prev,
          balance: Math.max(0, Number((prev.balance + row.pnl).toFixed(2))),
          positions: prev.positions.filter((p) => p.id !== positionId),
          history: [row, ...prev.history].slice(0, 150),
        };
      });
    },
    [liveSymbolPrices, createClosedRow]
  );

  const handlePartialCloseDemoPosition = useCallback(
    (positionId: string, pct: 0.25 | 0.5) => {
      setDemoAccount((prev) => {
        const target = prev.positions.find((p) => p.id === positionId);
        if (!target) return prev;
        const closeLots = Number((target.lots * pct).toFixed(2));
        const spec = DEMO_SYMBOL_SPECS[target.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
        const closePrice =
          liveSymbolPricesRef.current[target.symbol] ??
          getLatestBusPrices()[target.symbol] ??
          liveSymbolPrices[target.symbol] ??
          target.entryPrice ??
          spec.defaultPrice;
        if (closeLots < 0.01 || target.lots - closeLots < 0.01) {
          const row = createClosedRow(target, closePrice, target.lots, Date.now(), prev.simMode);
          triggerHaptic(22, prev.propShield.hapticsEnabled);
          return {
            ...prev,
            balance: Math.max(0, Number((prev.balance + row.pnl).toFixed(2))),
            positions: prev.positions.filter((p) => p.id !== positionId),
            history: [row, ...prev.history].slice(0, 150),
          };
        }
        const remLots = Number((target.lots - closeLots).toFixed(2));
        const row = createClosedRow(target, closePrice, closeLots, Date.now(), prev.simMode);
        playTradeChime('tp', prev.propShield.soundEnabled);
        triggerHaptic(22, prev.propShield.hapticsEnabled);
        return {
          ...prev,
          balance: Math.max(0, Number((prev.balance + row.pnl).toFixed(2))),
          positions: prev.positions.map((p) => (p.id === positionId ? { ...p, lots: remLots } : p)),
          history: [row, ...prev.history].slice(0, 150),
        };
      });
    },
    [liveSymbolPrices, createClosedRow]
  );

  const handleReverseDemoPosition = useCallback(
    (positionId: string) => {
      setDemoAccount((prev) => {
        const target = prev.positions.find((p) => p.id === positionId);
        if (!target) return prev;
        const spec = DEMO_SYMBOL_SPECS[target.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
        const mid =
          liveSymbolPricesRef.current[target.symbol] ??
          getLatestBusPrices()[target.symbol] ??
          liveSymbolPrices[target.symbol] ??
          target.entryPrice ??
          spec.defaultPrice;
        const { bid, ask } = getBidAskPrices(target.symbol, mid, { simMode: prev.simMode });
        const closed = createClosedRow(target, mid, target.lots, Date.now(), prev.simMode);
        const revSide: 'BUY' | 'SELL' = target.side === 'BUY' ? 'SELL' : 'BUY';
        const revEntry = revSide === 'BUY' ? ask : bid;
        const reversed: DemoPosition = {
          id: `rev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          symbol: target.symbol,
          side: revSide,
          lots: target.lots,
          entryPrice: revEntry,
          openedAt: Date.now(),
        };
        playTradeChime('entry', prev.propShield.soundEnabled);
        triggerHaptic(32, prev.propShield.hapticsEnabled);
        return {
          ...prev,
          balance: Math.max(0, Number((prev.balance + closed.pnl).toFixed(2))),
          positions: [reversed, ...prev.positions.filter((p) => p.id !== positionId)],
          history: [closed, ...prev.history].slice(0, 150),
        };
      });
    },
    [liveSymbolPrices, createClosedRow]
  );

  const handleHedgeDemoPosition = useCallback(
    (positionId: string) => {
      setDemoAccount((prev) => {
        const target = prev.positions.find((p) => p.id === positionId);
        if (!target) return prev;
        const spec = DEMO_SYMBOL_SPECS[target.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
        const mid =
          liveSymbolPricesRef.current[target.symbol] ??
          getLatestBusPrices()[target.symbol] ??
          liveSymbolPrices[target.symbol] ??
          target.entryPrice ??
          spec.defaultPrice;
        const { bid, ask } = getBidAskPrices(target.symbol, mid, { simMode: prev.simMode });
        const hedgeSide: 'BUY' | 'SELL' = target.side === 'BUY' ? 'SELL' : 'BUY';
        const hedgePos: DemoPosition = {
          id: `hdg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          symbol: target.symbol,
          side: hedgeSide,
          lots: target.lots,
          entryPrice: hedgeSide === 'BUY' ? ask : bid,
          openedAt: Date.now(),
          isHedge: true,
          hedgeOfId: target.id,
          note: 'Hedge Lock',
        };
        playTradeChime('entry', prev.propShield.soundEnabled);
        triggerHaptic(28, prev.propShield.hapticsEnabled);
        return {
          ...prev,
          positions: [hedgePos, ...prev.positions].slice(0, 40),
        };
      });
    },
    [liveSymbolPrices]
  );

  const handleCloseAllDemoPositions = useCallback(() => {
    setDemoAccount((prev) => {
      if (prev.positions.length === 0) return prev;
      let totalPnl = 0;
      const now = Date.now();
      const closedRows = prev.positions.map((pos) => {
        const spec = DEMO_SYMBOL_SPECS[pos.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
        const closePrice =
          liveSymbolPricesRef.current[pos.symbol] ??
          getLatestBusPrices()[pos.symbol] ??
          liveSymbolPrices[pos.symbol] ??
          pos.entryPrice ??
          spec.defaultPrice;
        const row = createClosedRow(pos, closePrice, pos.lots, now, prev.simMode);
        totalPnl += row.pnl;
        return row;
      });
      triggerHaptic(35, prev.propShield.hapticsEnabled);
      return {
        ...prev,
        balance: Math.max(0, Number((prev.balance + totalPnl).toFixed(2))),
        positions: [],
        history: [...closedRows, ...prev.history].slice(0, 150),
      };
    });
  }, [liveSymbolPrices, createClosedRow]);

  const handleCloseProfitablePositions = useCallback(() => {
    setDemoAccount((prev) => {
      const now = Date.now();
      let realized = 0;
      const closed: DemoClosedTrade[] = [];
      const kept: DemoPosition[] = [];
      for (const pos of prev.positions) {
        const spec = DEMO_SYMBOL_SPECS[pos.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
        const mark =
          liveSymbolPricesRef.current[pos.symbol] ??
          getLatestBusPrices()[pos.symbol] ??
          liveSymbolPrices[pos.symbol] ??
          pos.entryPrice ??
          spec.defaultPrice;
        const pnl = calcPositionPnl(pos, mark, prev.simMode);
        if (pnl > 0) {
          const row = createClosedRow(pos, mark, pos.lots, now, prev.simMode);
          realized += row.pnl;
          closed.push(row);
        } else {
          kept.push(pos);
        }
      }
      if (closed.length === 0) return prev;
      playTradeChime('tp', prev.propShield.soundEnabled);
      triggerHaptic([20, 35, 20], prev.propShield.hapticsEnabled);
      return {
        ...prev,
        balance: Math.max(0, Number((prev.balance + realized).toFixed(2))),
        positions: kept,
        history: [...closed, ...prev.history].slice(0, 150),
      };
    });
  }, [liveSymbolPrices, createClosedRow]);

  const handleCloseLosingPositions = useCallback(() => {
    setDemoAccount((prev) => {
      const now = Date.now();
      let realized = 0;
      const closed: DemoClosedTrade[] = [];
      const kept: DemoPosition[] = [];
      for (const pos of prev.positions) {
        const spec = DEMO_SYMBOL_SPECS[pos.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
        const mark =
          liveSymbolPricesRef.current[pos.symbol] ??
          getLatestBusPrices()[pos.symbol] ??
          liveSymbolPrices[pos.symbol] ??
          pos.entryPrice ??
          spec.defaultPrice;
        const pnl = calcPositionPnl(pos, mark, prev.simMode);
        if (pnl < 0) {
          const row = createClosedRow(pos, mark, pos.lots, now, prev.simMode);
          realized += row.pnl;
          closed.push(row);
        } else {
          kept.push(pos);
        }
      }
      if (closed.length === 0) return prev;
      return {
        ...prev,
        balance: Math.max(0, Number((prev.balance + realized).toFixed(2))),
        positions: kept,
        history: [...closed, ...prev.history].slice(0, 150),
      };
    });
  }, [liveSymbolPrices, createClosedRow]);

  const handleChangeDemoLeverage = useCallback((leverage: DemoLeverage) => {
    const cleanLev = Number.isFinite(leverage) && leverage >= 1 ? Math.floor(leverage) : 1000;
    setDemoAccount((prev) => ({ ...prev, leverage: cleanLev }));
  }, []);

  const handleChangeDemoDefaultLot = useCallback((defaultLot: number) => {
    const clean = Number.isFinite(defaultLot) ? Math.max(0.01, Number(defaultLot.toFixed(2))) : 0.01;
    setDemoAccount((prev) => ({ ...prev, defaultLot: clean }));
  }, []);

  const handleChangeSimMode = useCallback((simMode: BrokerSimMode) => {
    setDemoAccount((prev) => ({ ...prev, simMode }));
  }, []);

  const handleUpdatePropShield = useCallback((patch: Partial<PropShieldConfig>) => {
    setDemoAccount((prev) => ({
      ...prev,
      propShield: { ...prev.propShield, ...patch },
    }));
  }, []);

  const handleUpdateTradeEmotion = useCallback((tradeId: string, emotionTag: TradeEmotionTag) => {
    setDemoAccount((prev) => ({
      ...prev,
      history: prev.history.map((tr) => {
        if (tr.id !== tradeId) return tr;
        const updated = { ...tr, emotionTag };
        return { ...updated, aiReview: reviewClosedTradeWithAi(updated) };
      }),
    }));
  }, []);

  const handleResetDemoAccount = useCallback(() => {
    const fresh = createInitialDemoAccount();
    saveDemoAccount(fresh);
    setDemoAccount(fresh);
    setStopOutLiquidated(false);
    setMarginCallActive(false);
  }, []);

  const handleSetCustomBalance = useCallback((balance: number) => {
    const clean = Number.isFinite(balance) ? Math.max(1, Number(balance.toFixed(2))) : 1000;
    setDemoAccount((prev) => ({
      ...prev,
      balance: clean,
      propShield: {
        ...prev.propShield,
        dailyStartEquity: clean,
        maxEquity: Math.max(clean, 1),
      },
    }));
    setStopOutLiquidated(false);
    setMarginCallActive(false);
  }, []);

  const handleUpdateDemoPositionTpSl = useCallback(
    (positionId: string, tp: number | undefined, sl: number | undefined) => {
      setDemoAccount((prev) => ({
        ...prev,
        positions: prev.positions.map((pos) => {
          if (pos.id !== positionId) return pos;
          const spec = DEMO_SYMBOL_SPECS[pos.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
          const cleanTp =
            typeof tp === 'number' && Number.isFinite(tp) && tp > 0
              ? Number(tp.toFixed(spec.precision))
              : undefined;
          const cleanSl =
            typeof sl === 'number' && Number.isFinite(sl) && sl > 0
              ? Number(sl.toFixed(spec.precision))
              : undefined;
          return {
            ...pos,
            tp: cleanTp,
            sl: cleanSl,
            initialSlDistance: cleanSl ? Math.abs(pos.entryPrice - cleanSl) : pos.initialSlDistance,
            trailingDistance: cleanSl === undefined ? undefined : pos.trailingDistance,
          };
        }),
      }));
    },
    []
  );

  const handleToggleDemoTrailingStop = useCallback(
    (positionId: string, mode: TrailingMode = 'fixed') => {
      setDemoAccount((prev) => ({
        ...prev,
        positions: prev.positions.map((pos) => {
          if (pos.id !== positionId || pos.sl === undefined) return pos;
          if (pos.trailingDistance !== undefined && pos.trailingMode === mode) {
            return { ...pos, trailingDistance: undefined };
          }
          const spec = DEMO_SYMBOL_SPECS[pos.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
          const mark =
            liveSymbolPricesRef.current[pos.symbol] ??
            getLatestBusPrices()[pos.symbol] ??
            liveSymbolPrices[pos.symbol] ??
            pos.entryPrice ??
            spec.defaultPrice;
          const baseDist = Math.abs(mark - pos.sl);
          const mult = mode === 'atr' ? 1.25 : mode === 'ema20' ? 0.9 : mode === 'swing' ? 1.1 : 1;
          const minStep = Math.max(spec.defaultPrice * 0.0005, baseDist * mult);
          return {
            ...pos,
            trailingMode: mode,
            trailingDistance: Number(minStep.toFixed(spec.precision)),
          };
        }),
      }));
    },
    [liveSymbolPrices]
  );

  // Publish account snapshot on non-tick account changes (balance reset, leverage, manual close, etc.)
  useEffect(() => {
    const prices = { ...liveSymbolPrices, ...liveSymbolPricesRef.current };
    const m = computeDemoAccountMetrics(demoAccount, prices);
    const symPrice = prices[activeDemoSymbol] ?? DEMO_SYMBOL_SPECS[activeDemoSymbol]?.defaultPrice ?? 0;
    publishAccountTickDirect({
      equity: m.equity,
      floatingPnl: m.floatingPnl,
      balance: demoAccount.balance,
      usedMargin: m.usedMargin,
      marginLevelPct: m.marginLevelPct,
      openPositionsCount: demoAccount.positions.length,
      symbol: activeDemoSymbol,
      price: symPrice,
      isBull: true,
      simMode: demoAccount.simMode,
    });
  }, [demoAccount, activeDemoSymbol, liveSymbolPrices]);

  // Margin Call Status Sync (clamped balance <= 0 or active stop-out alert until user resets)
  useEffect(() => {
    const isDepleted = demoAccount.balance <= 0 || stopOutLiquidated;
    if (isDepleted !== marginCallActive) {
      setMarginCallActive(isDepleted);
    }
  }, [demoAccount.balance, stopOutLiquidated, marginCallActive]);

  const introSplashOverlay = showIntroSplash ? (
    <div
      role="status"
      aria-label="Loading TREDAURA"
      className={`fixed inset-0 z-[10000] flex flex-col items-center justify-center bg-[#FFFFFF] text-[#0F172A] px-6 select-none transition-opacity duration-300 ${
        splashExiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="flex flex-col items-center gap-4 vp-modal-in">
        <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] shadow-[0_12px_32px_rgba(15,23,42,0.08)]">
          <img
            src="/logo.png"
            alt="TREDAURA"
            className="h-14 w-14 rounded-full object-cover"
          />
        </div>
        <div className="text-center space-y-1">
          <h1 className="text-2xl sm:text-3xl font-medium tracking-tight text-[#0F172A]">
            TREDAURA
          </h1>
          <p className="text-xs font-medium tracking-wide text-[#64748B]">
            Market Analysis &amp; Trading Simulator
          </p>
        </div>
        <div className="mt-1 h-1 w-28 overflow-hidden rounded-full bg-[#E2E8F0]">
          <div className="h-full w-2/3 animate-pulse rounded-full bg-[#2563EB]" />
        </div>
      </div>
    </div>
  ) : null;

  const sharedComplianceOverlays = (
    <>
      <WelcomeComplianceModal
        isOpen={complianceModalOpen}
        onAccept={handleAcceptCompliance}
        onOpenPrivacy={() => setPrivacyModalOpen(true)}
        onOpenTerms={() => setTermsModalOpen(true)}
      />
      <PrivacyPolicyModal
        isOpen={privacyModalOpen}
        onClose={() => setPrivacyModalOpen(false)}
      />
      <TermsConditionsModal
        isOpen={termsModalOpen}
        onClose={() => setTermsModalOpen(false)}
      />
      <OfflineIndicator onRetrySuccess={loadLiveMarkets} />
    </>
  );

  if (activeTab === 'prodesk') {
    return (
      <div
        className="vp-tab-stage flex flex-col w-full min-h-[100dvh] h-[100dvh] overflow-hidden bg-white text-slate-900"
      >
        {introSplashOverlay}
        <HeaderNav
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          typography={typography}
          demoEquity={demoMetrics.equity}
          demoFloatingPnl={demoMetrics.floatingPnl}
          openPositionsCount={demoAccount.positions.length}
          onOpenDemoDrawer={() => setDemoDrawerOpen(true)}
          onRefreshCharts={handleRefreshCharts}
          isRefreshingCharts={isRefreshingMarkets}
        />
        <ProDeskView
          demoAccount={demoAccount}
          demoMetrics={demoMetrics}
          activeSymbol={activeDemoSymbol}
          liveSymbolPrices={liveSymbolPrices}
          themeMode={themeMode}
          onChangeDemoDefaultLot={handleChangeDemoDefaultLot}
          onNavigateTab={handleSelectTab}
          onOpenDemoDrawer={() => setDemoDrawerOpen(true)}
          onOpenTerms={() => setTermsModalOpen(true)}
        />
        <BottomNavBar activeTab={activeTab} onSelectTab={handleSelectTab} />
        <DemoAccountDrawer
          isOpen={demoDrawerOpen}
          onClose={() => setDemoDrawerOpen(false)}
          account={demoAccount}
          metrics={demoMetrics}
          activeSymbol={activeDemoSymbol}
          livePrices={liveSymbolPrices}
          marginCallActive={marginCallActive}
          onExecuteOrder={handleExecuteDemoOrder}
          onPlaceLimitOrder={handlePlaceLimitOrder}
          onCancelLimitOrder={handleCancelLimitOrder}
          onClosePosition={handleCloseDemoPosition}
          onPartialClosePosition={handlePartialCloseDemoPosition}
          onReversePosition={handleReverseDemoPosition}
          onHedgePosition={handleHedgeDemoPosition}
          onCloseProfitablePositions={handleCloseProfitablePositions}
          onCloseLosingPositions={handleCloseLosingPositions}
          onCloseAllPositions={handleCloseAllDemoPositions}
          onUpdateTpSl={handleUpdateDemoPositionTpSl}
          onToggleTrailingStop={handleToggleDemoTrailingStop}
          onChangeLeverage={handleChangeDemoLeverage}
          onChangeDefaultLot={handleChangeDemoDefaultLot}
          onChangeSimMode={handleChangeSimMode}
          onUpdatePropShield={handleUpdatePropShield}
          onUpdateTradeEmotion={handleUpdateTradeEmotion}
          onResetAccount={handleResetDemoAccount}
          onSetCustomBalance={handleSetCustomBalance}
          onOpenPrivacyPolicy={() => setPrivacyModalOpen(true)}
          onOpenTerms={() => setTermsModalOpen(true)}
        />
        {sharedComplianceOverlays}
      </div>
    );
  }

  const isFixedViewportTab =
    (activeTab === 'terminal' && !activeMarketAsset) ||
    activeTab === 'ai' ||
    activeTab === 'news';

  return (
    <div
      className={
        isFixedViewportTab
          ? 'flex flex-col w-full max-w-full min-h-[100dvh] h-[100dvh] overflow-hidden bg-[var(--vp-canvas)] text-[var(--vp-text)] transition-colors'
          : 'min-h-[100dvh] w-full max-w-full bg-[var(--vp-canvas)] text-[var(--vp-text)] transition-colors overflow-x-clip'
      }
    >
      {introSplashOverlay}
      <HeaderNav
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        typography={typography}
        demoEquity={demoMetrics.equity}
        demoFloatingPnl={demoMetrics.floatingPnl}
        openPositionsCount={demoAccount.positions.length}
        onOpenDemoDrawer={() => setDemoDrawerOpen(true)}
        onRefreshCharts={handleRefreshCharts}
        isRefreshingCharts={isRefreshingMarkets}
      />

      {orderToast && (
        <div
          key={orderToast.id}
          role="status"
          aria-live="polite"
          className="vp-modal-in pointer-events-none fixed top-2.5 left-1/2 -translate-x-1/2 z-[160] flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium shadow-2xl backdrop-blur-md whitespace-nowrap"
          style={{
            backgroundColor: themeMode === 'dark' ? 'rgba(15, 22, 38, 0.96)' : 'rgba(255, 255, 255, 0.96)',
            borderColor: orderToast.side === 'BUY' ? '#10B981' : '#F43F5E',
            color: themeMode === 'dark' ? '#FFFFFF' : '#0F172A',
            boxShadow:
              orderToast.side === 'BUY'
                ? '0 10px 28px -6px rgba(16, 185, 129, 0.45)'
                : '0 10px 28px -6px rgba(244, 63, 94, 0.45)',
          }}
        >
          <span>{orderToast.message}</span>
        </div>
      )}

      {alertBanner && (
        <div className="mx-auto max-w-7xl px-3 sm:px-6 pt-3">
          <div
            role="alert"
            className="vp-glass-card flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm"
            style={{
              borderColor: 'var(--vp-primary)',
              color: 'var(--vp-text)',
            }}
          >
            <div className="min-w-0">
              <strong className="font-medium" style={{ color: 'var(--vp-accent-text)' }}>
                {alertBanner.title}:{' '}
              </strong>
              <span className="break-words">{alertBanner.body}</span>
            </div>
            <button
              type="button"
              onClick={() => setAlertBanner(null)}
              className="vp-pill-btn px-3 py-1 text-xs font-medium cursor-pointer shrink-0 border border-[var(--vp-border)] bg-[var(--vp-elevated)]"
              style={{ color: 'var(--vp-accent-text)' }}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <main
        key={activeTab}
        className={
          (activeTab === 'terminal' && !activeMarketAsset) || activeTab === 'ai'
            ? 'vp-tab-stage flex-1 min-h-0 w-full mx-auto max-w-7xl px-1.5 sm:px-4 pt-1 pb-[calc(4.15rem+env(safe-area-inset-bottom))] md:pb-1 overflow-clip flex flex-col'
            : activeTab === 'news'
              ? 'vp-tab-stage flex-1 min-h-0 w-full mx-auto max-w-7xl px-2 sm:px-4 pt-1 pb-[calc(4.15rem+env(safe-area-inset-bottom))] md:pb-1 overflow-clip flex flex-col'
              : 'vp-tab-stage mx-auto max-w-7xl px-2 sm:px-5 pt-2.5 pb-20 md:pb-6 overflow-x-clip'
        }
      >
        {activeTab === 'ai' ? (
          <AiSuiteView
            onNavigateTab={handleSelectTab}
            onSelectSymbolAndJump={handleOpenPairInTerminal}
            externalTvSymbol={selectedMarketSymbol}
            onSelectTvSymbol={handleSelectMarketSymbol}
            themeMode={themeMode}
            demoPositions={demoAccount.positions}
            demoHistory={demoAccount.history}
            demoMetrics={demoMetrics}
            demoBalance={demoAccount.balance}
            demoDefaultLot={demoAccount.defaultLot}
            simMode={demoAccount.simMode}
            liveSymbolPrices={liveSymbolPrices}
            onLivePriceTick={handleLivePriceTick}
            onExecuteDemoOrder={handleExecuteDemoOrder}
            onPlaceLimitOrder={handlePlaceLimitOrder}
            onPartialCloseDemoPosition={handlePartialCloseDemoPosition}
            onUpdateDemoPositionTpSl={handleUpdateDemoPositionTpSl}
            onCloseDemoPosition={handleCloseDemoPosition}
            onChangeDemoDefaultLot={handleChangeDemoDefaultLot}
            onApplyAiSetupToTerminal={(_setup, sym) => {
              const tvMap: Record<string, string> = {
                XAUUSD: 'OANDA:XAUUSD',
                EURUSD: 'FX:EURUSD',
                GBPUSD: 'FX:GBPUSD',
                USDJPY: 'FX:USDJPY',
                AUDUSD: 'FX:AUDUSD',
                USDCAD: 'FX:USDCAD',
                XAGUSD: 'OANDA:XAGUSD',
                BTCUSDT: 'BINANCE:BTCUSDT',
                ETHUSDT: 'BINANCE:ETHUSDT',
                SOLUSDT: 'BINANCE:SOLUSDT',
                BNBUSDT: 'BINANCE:BNBUSDT',
                XRPUSDT: 'BINANCE:XRPUSDT',
                US500: 'FOREXCOM:SPXUSD',
                US30: 'TVC:DJI',
                NAS100: 'PEPPERSTONE:NAS100',
                NIFTY50: 'NSE:NIFTY',
                BANKNIFTY: 'NSE:BANKNIFTY',
                AAPL: 'NASDAQ:AAPL',
                TSLA: 'NASDAQ:TSLA',
                NVDA: 'NASDAQ:NVDA',
                MSFT: 'NASDAQ:MSFT',
                AMZN: 'NASDAQ:AMZN',
                META: 'NASDAQ:META',
                RELIANCE: 'NSE:RELIANCE',
                TCS: 'NSE:TCS',
                HDFCBANK: 'NSE:HDFCBANK',
                INFY: 'NSE:INFY',
                TATAMOTORS: 'NSE:TATAMOTORS',
                USOIL: 'TVC:USOIL',
              };
              handleSelectMarketSymbol(tvMap[sym] ?? loadSavedTvSymbol());
              setAiSignalsUnlocked(true);
              setActiveTab('terminal');
            }}
          />
        ) : activeTab === 'terminal' ? (
          activeMarketAsset ? (
            <MarketDetails
              asset={activeMarketAsset}
              allAssets={marketAssets}
              onSelectAsset={handleOpenMarketDetails}
              onBack={() => {
                setActiveMarketAsset(null);
                setActiveTab('terminal');
              }}
              themeMode={themeMode}
              typography={typography}
              watchlistSymbols={watchlistSymbols}
              onToggleWatchlist={handleToggleWatchlist}
              alerts={activeAlerts}
              onCreateAlert={handleCreatePriceAlert}
              onDeleteAlert={handleDeletePriceAlert}
              pushPermission={pushPermission}
              onRequestPushPermission={async () => {
                const res = await requestPushPermission();
                setPushPermission(res);
                if (res === 'granted') setPushEnabled(true);
              }}
              onRefreshMarkets={loadLiveMarkets}
              isRefreshingMarkets={isRefreshingMarkets}
            />
          ) : (
            <ForexMarketView
              typography={typography}
              themeMode={themeMode}
              onChangeThemeMode={setThemeMode}
              marketAssets={marketAssets}
              watchlistSymbols={watchlistSymbols}
              selectedSymbol={selectedMarketSymbol}
              onSelectSymbol={handleSelectMarketSymbol}
              onOpenMarketDetails={handleOpenMarketDetails}
              onRefreshMarkets={loadLiveMarkets}
              isRefreshingMarkets={isRefreshingMarkets}
              onNavigateTab={handleSelectTab}
              demoPositions={demoAccount.positions}
              demoPendingOrders={demoAccount.pendingOrders}
              demoHistory={demoAccount.history}
              demoMetrics={demoMetrics}
              demoDefaultLot={demoAccount.defaultLot}
              simMode={demoAccount.simMode}
              marginCallActive={marginCallActive}
              onExecuteDemoOrder={handleExecuteDemoOrder}
              onPlaceLimitOrder={handlePlaceLimitOrder}
              onCancelLimitOrder={handleCancelLimitOrder}
              onCloseDemoPosition={handleCloseDemoPosition}
              onPartialCloseDemoPosition={handlePartialCloseDemoPosition}
              onReverseDemoPosition={handleReverseDemoPosition}
              onHedgeDemoPosition={handleHedgeDemoPosition}
              onCloseProfitablePositions={handleCloseProfitablePositions}
              onCloseLosingPositions={handleCloseLosingPositions}
              onCloseAllPositions={handleCloseAllDemoPositions}
              onUpdateDemoPositionTpSl={handleUpdateDemoPositionTpSl}
              onToggleDemoTrailingStop={handleToggleDemoTrailingStop}
              onChangeDemoDefaultLot={handleChangeDemoDefaultLot}
              onResetDemoAccount={handleResetDemoAccount}
              onOpenDemoDrawer={() => setDemoDrawerOpen(true)}
              onLivePriceTick={handleLivePriceTick}
              liveSymbolPrices={liveSymbolPrices}
              initialShowAiSignals={aiSignalsUnlocked}
            />
          )
        ) : (
          <NewsTerminalView themeMode={themeMode} livePrices={liveSymbolPrices} />
        )}
      </main>

      <DemoAccountDrawer
        isOpen={demoDrawerOpen}
        onClose={() => setDemoDrawerOpen(false)}
        account={demoAccount}
        metrics={demoMetrics}
        activeSymbol={activeDemoSymbol}
        livePrices={liveSymbolPrices}
        marginCallActive={marginCallActive}
        onExecuteOrder={handleExecuteDemoOrder}
        onPlaceLimitOrder={handlePlaceLimitOrder}
        onCancelLimitOrder={handleCancelLimitOrder}
        onClosePosition={handleCloseDemoPosition}
        onPartialClosePosition={handlePartialCloseDemoPosition}
        onReversePosition={handleReverseDemoPosition}
        onHedgePosition={handleHedgeDemoPosition}
        onCloseProfitablePositions={handleCloseProfitablePositions}
        onCloseLosingPositions={handleCloseLosingPositions}
        onCloseAllPositions={handleCloseAllDemoPositions}
        onUpdateTpSl={handleUpdateDemoPositionTpSl}
        onToggleTrailingStop={handleToggleDemoTrailingStop}
        onChangeLeverage={handleChangeDemoLeverage}
        onChangeDefaultLot={handleChangeDemoDefaultLot}
        onChangeSimMode={handleChangeSimMode}
        onUpdatePropShield={handleUpdatePropShield}
        onUpdateTradeEmotion={handleUpdateTradeEmotion}
        onResetAccount={handleResetDemoAccount}
        onSetCustomBalance={handleSetCustomBalance}
        onOpenPrivacyPolicy={() => setPrivacyModalOpen(true)}
        onOpenTerms={() => setTermsModalOpen(true)}
      />

      <BottomNavBar activeTab={activeTab} onSelectTab={handleSelectTab} />
      {sharedComplianceOverlays}
    </div>
  );
}
