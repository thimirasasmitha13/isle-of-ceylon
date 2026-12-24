import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Calculator,
  CalendarCheck,
  Car,
  Coins,
  Compass,
  FileText,
  Globe,
  Image as ImageIcon,
  Landmark,
  LayoutDashboard,
  Lock,
  LogOut,
  MailCheck,
  MapPin,
  Menu,
  RefreshCw,
  Scale,
  Settings,
  ShieldAlert,
  Sparkles,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { DEFAULT_CATALOG_CONFIG } from '../../config/catalogConfig';
import { AdminProfile, useAuth } from '../../context/AuthContext';
import { useCatalog } from '../../context/CatalogContext';
import { useCurrency } from '../../context/CurrencyContext';
import { DESTINATIONS, TOUR_PACKAGES } from '../../data/sriLankaData';
import { FIREBASE_AUTH_ONLY } from '../../firebase';
import {
  AdminActivity,
  AdminActivityLogRecord,
  AdminCityTour,
  AdminDestination,
  AdminFleetVehicle,
  AdminOperationalSettings,
  AdminTourPackage,
  BookingRecord,
  BookingRequestDoc,
  BookingStatus,
  CustomerRecord,
  DEFAULT_ADMIN_SETTINGS,
  DEFAULT_BRAND_LOGO,
  fetchAdminActivityLogs,
  fetchAdminSettings,
  fetchAdminTeam,
  fetchAllAdminActivities,
  fetchAllAdminCityTours,
  fetchAllAdminDestinations,
  fetchAllAdminFleet,
  fetchAllAdminPackages,
  fetchBookingRequestsAdmin,
  fetchBookingsAdmin,
  fetchCustomersAdmin,
  fetchMediaAssetsAdmin,
  logAdminActivity,
  MediaAssetRecord,
  updateBookingAdmin,
} from '../../services/firestoreService';
import {
  AdminBookingsModule,
  AdminCustomersModule,
  AdminFinanceModule,
  AdminOverviewModule,
  AdminPricingModule,
} from './AdminBookingsAndCrm';
import {
  AdminActivitiesModule,
  AdminDestinationsModule,
  AdminTaxiModule,
  AdminToursModule,
} from './AdminCatalogModules';
import {
  AdminContentModule,
  AdminCurrenciesModule,
  AdminLogsModule,
  AdminMediaModule,
  AdminPoliciesModule,
  AdminSeoModule,
  AdminSettingsModule,
} from './AdminSystemModules';
import { SpecialOccasionStudio } from './SpecialOccasionStudio';

type AdminModuleId =
  | 'overview'
  | 'bookings'
  | 'customers'
  | 'finance'
  | 'taxi'
  | 'tours'
  | 'activities'
  | 'destinations'
  | 'pricing'
  | 'currencies'
  | 'media'
  | 'content'
  | 'seo'
  | 'policies'
  | 'seasonal'
  | 'logs'
  | 'settings';

const SIDEBAR_ITEMS: Array<{
  id: AdminModuleId;
  label: string;
  group: 'Operations' | 'Catalog' | 'Platform';
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Overview', group: 'Operations', icon: LayoutDashboard },
  { id: 'bookings', label: 'Bookings', group: 'Operations', icon: CalendarCheck },
  { id: 'customers', label: 'Customers CRM', group: 'Operations', icon: Users },
  { id: 'finance', label: 'Financial Ledger', group: 'Operations', icon: Wallet },
  { id: 'taxi', label: 'Taxi & Transfers', group: 'Catalog', icon: Car },
  { id: 'tours', label: 'Tours & City Tours', group: 'Catalog', icon: Landmark },
  { id: 'activities', label: 'Activities', group: 'Catalog', icon: Compass },
  { id: 'destinations', label: 'Destinations', group: 'Catalog', icon: MapPin },
  { id: 'pricing', label: 'Pricing & Calculator', group: 'Platform', icon: Calculator },
  { id: 'currencies', label: 'Live Currencies', group: 'Platform', icon: Coins },
  { id: 'media', label: 'Media Storage', group: 'Platform', icon: ImageIcon },
  { id: 'content', label: 'Logo, Content & Reviews', group: 'Platform', icon: FileText },
  { id: 'seo', label: 'SEO & Visibility', group: 'Platform', icon: Globe },
  { id: 'policies', label: 'Legal Policies', group: 'Platform', icon: Scale },
  { id: 'seasonal', label: 'Special Occasion Studio', group: 'Platform', icon: Sparkles },
  { id: 'logs', label: 'Activity Logs', group: 'Platform', icon: Activity },
  { id: 'settings', label: 'Settings & Team', group: 'Platform', icon: Settings },
];

export function AdminPortal({
  hasMapsKey,
  onExitToSite,
}: {
  hasMapsKey: boolean;
  onExitToSite: () => void;
}) {
  const {
    authReady,
    user,
    adminProfile,
    isAdmin,
    signingIn,
    authError,
    authWarning,
    pendingVerificationEmail,
    signInWithEmail,
    signUpWithEmail,
    clearPendingVerification,
    clearAuthError,
    signOutAdmin,
  } = useAuth();
  const { siteContent, refreshCatalog, setPreviewTheme } = useCatalog();
  const { setMarkupPercent } = useCurrency();
  const brandLogo = siteContent.brandLogoUrl || DEFAULT_BRAND_LOGO;

  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [activeModule, setActiveModule] = useState<AdminModuleId>('overview');
  const [bookingFilter, setBookingFilter] = useState<'all' | BookingStatus>('all');
  const [focusBookingId, setFocusBookingId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const loginLoggedRef = useRef<string | null>(null);

  const [fleet, setFleet] = useState<AdminFleetVehicle[]>(() =>
    DEFAULT_CATALOG_CONFIG.transfer.vehicles.map((v, i) => ({
      ...v,
      active: true,
      sortOrder: i,
    })),
  );
  const [packages, setPackages] = useState<AdminTourPackage[]>(() =>
    TOUR_PACKAGES.map((p) => ({ ...p, active: true })),
  );
  const [cityTours, setCityTours] = useState<AdminCityTour[]>(() =>
    DEFAULT_CATALOG_CONFIG.cityTours.map((c) => ({ ...c, active: true })),
  );
  const [activities, setActivities] = useState<AdminActivity[]>(() =>
    DEFAULT_CATALOG_CONFIG.activities.map((a) => ({ ...a, active: true })),
  );
  const [destinations, setDestinations] = useState<AdminDestination[]>(() =>
    DESTINATIONS.map((d) => {
      const p = DEFAULT_CATALOG_CONFIG.tourBuilder.destinationPricing[d.id];
      return {
        ...d,
        recommendedNights: p?.recommendedNights ?? 2,
        nightlyEstateUsd: p?.nightlyEstateUsd ?? 450,
        lat: p?.lat ?? 7.29,
        lng: p?.lng ?? 80.63,
        active: true,
      };
    }),
  );
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [bookingRequests, setBookingRequests] = useState<BookingRequestDoc[]>([]);
  const [adminLogs, setAdminLogs] = useState<AdminActivityLogRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [mediaAssets, setMediaAssets] = useState<MediaAssetRecord[]>([]);
  const [team, setTeam] = useState<AdminProfile[]>([]);
  const [settings, setSettings] = useState<AdminOperationalSettings>(
    DEFAULT_ADMIN_SETTINGS,
  );

  const loadAllAdminData = useCallback(async (showFeedback = false) => {
    if (!authReady || !isAdmin) return;
    setLoadingData(true);
    try {
      const results = await Promise.allSettled([
        fetchAllAdminFleet(),
        fetchAllAdminPackages(),
        fetchAllAdminCityTours(),
        fetchAllAdminActivities(),
        fetchAllAdminDestinations(),
        fetchBookingsAdmin(),
        fetchBookingRequestsAdmin(),
        fetchAdminActivityLogs(100),
        fetchCustomersAdmin(),
        fetchMediaAssetsAdmin(),
        fetchAdminTeam(),
        fetchAdminSettings(),
      ]);

      const [
        fleetRes,
        pkgRes,
        cityRes,
        actRes,
        destRes,
        bookingRes,
        requestRes,
        logRes,
        custRes,
        mediaRes,
        teamRes,
        settingsRes,
      ] = results;

      if (fleetRes.status === 'fulfilled' && fleetRes.value.length > 0) setFleet(fleetRes.value);
      if (pkgRes.status === 'fulfilled' && pkgRes.value.length > 0) setPackages(pkgRes.value);
      if (cityRes.status === 'fulfilled' && cityRes.value.length > 0) setCityTours(cityRes.value);
      if (actRes.status === 'fulfilled' && actRes.value.length > 0) setActivities(actRes.value);
      if (destRes.status === 'fulfilled' && destRes.value.length > 0) setDestinations(destRes.value);
      if (bookingRes.status === 'fulfilled') setBookings(bookingRes.value);
      if (requestRes.status === 'fulfilled') setBookingRequests(requestRes.value);
      if (logRes.status === 'fulfilled') setAdminLogs(logRes.value);
      if (custRes.status === 'fulfilled') setCustomers(custRes.value);
      if (mediaRes.status === 'fulfilled') setMediaAssets(mediaRes.value);
      if (teamRes.status === 'fulfilled') setTeam(teamRes.value);
      if (settingsRes.status === 'fulfilled') {
        setSettings(settingsRes.value);
        setMarkupPercent(settingsRes.value.exchangeMarkupPercent || 0);
      }

      const failedCount = results.filter((r) => r.status === 'rejected').length;
      if (failedCount > 0) {
        console.warn(`${failedCount} admin data module(s) failed to load.`);
        setStatusBanner(
          `${failedCount} data section(s) could not be refreshed. Check your connection or settings.`,
        );
      } else if (showFeedback) {
        setStatusBanner(
          FIREBASE_AUTH_ONLY
            ? 'Refreshed bookings, catalog, and settings from local browser storage.'
            : 'Refreshed all bookings, catalog, and settings.',
        );
      }

      await refreshCatalog().catch((err) => {
        console.warn('Catalog refresh failed after admin load:', err);
      });
    } finally {
      setLoadingData(false);
    }
  }, [authReady, isAdmin, refreshCatalog, setMarkupPercent]);

  useEffect(() => {
    if (authReady && isAdmin && user) {
      if (loginLoggedRef.current !== user.uid) {
        loginLoggedRef.current = user.uid;
        void logAdminActivity({
          actorUid: user.uid,
          actorEmail: user.email || 'admin',
          action: 'admin_login',
          targetId: user.uid,
          summary: `Administrator session opened by ${user.email || user.uid}.`,
        }).catch((err) => {
          console.warn('Could not write admin login log:', err);
        });
      }
      void loadAllAdminData();
    }
  }, [authReady, isAdmin, user, loadAllAdminData]);

  const showStatus = (msg: string) => {
    setStatusBanner(msg);
    setTimeout(() => {
      setStatusBanner((prev) => (prev === msg ? null : prev));
    }, 4500);
  };

  const handleInspectBooking = (
    bookingId: string | null,
    filter: 'all' | BookingStatus = 'all',
  ) => {
    setBookingFilter(filter);
    setFocusBookingId(bookingId);
    setActiveModule('bookings');
  };

  const handleQuickBookingStatus = async (
    booking: BookingRecord,
    nextStatus: BookingStatus,
  ) => {
    const actor = user?.email || 'admin@isleofceylon.lk';
    const nextHistory = [
      ...(booking.statusHistory ?? []),
      {
        status: nextStatus,
        changedAt: new Date().toISOString(),
        actor,
        note: `Quick action -> ${nextStatus}`,
      },
    ];
    await updateBookingAdmin(booking.id, {
      status: nextStatus,
      referenceCode: booking.referenceCode,
      statusHistory: nextHistory,
    });
    if (user) {
      await logAdminActivity({
        actorUid: user.uid,
        actorEmail: actor,
        action: `booking_status_${nextStatus}`,
        targetId: booking.referenceCode,
        summary: `Quick-updated booking ${booking.referenceCode} to ${nextStatus}.`,
      });
    }
    await loadAllAdminData();
    const label =
      nextStatus === 'confirmed'
        ? 'Accepted'
        : nextStatus === 'cancelled'
          ? 'Cancelled'
          : nextStatus.replace('_', ' ');
    showStatus(`Booking ${booking.referenceCode} marked as ${label}.`);
  };

  const pendingBookingsCount = bookings.filter(
    (b) => b.status === 'pending' || b.status === 'under_review',
  ).length;
  const openRequestsCount = bookingRequests.filter((r) => r.status === 'open').length;

  // Gate 1: Auth State Loading
  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#040B1A] px-6 text-slate-200">
        <div className="glass-panel rounded-3xl px-8 py-6 text-sm">
          Verifying administrator session...
        </div>
      </div>
    );
  }

  // Gate 2: Email Verification Required Screen
  if (!user && pendingVerificationEmail) {
    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#040B1A] px-4 py-16 text-slate-100">
        <div aria-hidden="true" className="royal-ambient-glow pointer-events-none absolute inset-0" />
        <div className="glass-panel relative z-10 w-full max-w-md rounded-3xl p-8 text-center">
          <img
            src={brandLogo}
            alt="ISLE OF CEYLON emblem"
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.src = DEFAULT_BRAND_LOGO;
            }}
            className="mx-auto h-16 w-16 rounded-2xl border border-blue-400/35 object-cover shadow-[0_8px_28px_rgba(37,99,235,0.35)]"
          />
          <div className="mx-auto mt-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-blue-400/30 bg-blue-600/20 text-blue-300">
            <MailCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 font-display text-3xl font-medium text-white">
            Verify Your Email
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-200">
            We have sent you a verification email to{' '}
            <span className="font-medium text-blue-200">{pendingVerificationEmail}</span>. Please
            verify it and log in.
          </p>

          <button
            type="button"
            onClick={() => {
              clearPendingVerification();
              setAuthMode('signin');
              setAuthPassword('');
            }}
            className="mt-6 flex min-h-[46px] w-full items-center justify-center rounded-xl bg-blue-600 px-6 py-3 text-sm font-medium text-white shadow-[0_8px_28px_rgba(37,99,235,0.45)] transition-colors hover:bg-blue-500 cursor-pointer"
          >
            Login
          </button>

          <button
            type="button"
            onClick={onExitToSite}
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Return to Public Website</span>
          </button>
        </div>
      </div>
    );
  }

  // Gate 3: Unauthenticated Visitor -> Email & Password Auth Screen (same card UI)
  if (!user) {
    const handleAuthSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!authEmail.trim() || !authPassword) return;
      const result =
        authMode === 'signin'
          ? await signInWithEmail(authEmail, authPassword)
          : await signUpWithEmail(authEmail, authPassword);
      if (result === 'authenticated') {
        setAuthPassword('');
        setActiveModule('overview');
      } else if (result === 'verification_sent' || result === 'unverified') {
        setAuthPassword('');
        setAuthMode('signin');
      }
    };

    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#040B1A] px-4 py-16 text-slate-100">
        <div aria-hidden="true" className="royal-ambient-glow pointer-events-none absolute inset-0" />
        <div className="glass-panel relative z-10 w-full max-w-md rounded-3xl p-8 text-center">
          <img
            src={brandLogo}
            alt="ISLE OF CEYLON emblem"
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.src = DEFAULT_BRAND_LOGO;
            }}
            className="mx-auto h-16 w-16 rounded-2xl border border-blue-400/35 object-cover shadow-[0_8px_28px_rgba(37,99,235,0.35)]"
          />
          <p className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-blue-300">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>ISLE OF CEYLON · Private Administration</span>
          </p>
          <h1 className="mt-2 font-display text-3xl font-medium text-white">
            Concierge Command Portal
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-300">
            {authMode === 'signin'
              ? 'Sign in with your email and password to access the dashboard.'
              : 'Create an account with your email and password to access the dashboard.'}
          </p>

          <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl border border-white/12 bg-[#040B1A]/75 p-1">
            <button
              type="button"
              onClick={() => {
                setAuthMode('signin');
                clearAuthError();
              }}
              className={`min-h-[36px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                authMode === 'signin'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('signup');
                clearAuthError();
              }}
              className={`min-h-[36px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                authMode === 'signup'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Sign Up
            </button>
          </div>

          {authError && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-red-400/30 bg-red-950/40 px-4 py-3 text-left text-xs text-red-100"
            >
              <p className="leading-relaxed">{authError}</p>
            </div>
          )}

          <form onSubmit={(e) => void handleAuthSubmit(e)} className="mt-5 space-y-3.5 text-left">
            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300">
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="name@example.com"
                className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/75 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'}
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="Enter password"
                className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/75 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>

            <button
              type="submit"
              disabled={signingIn}
              className="mt-2 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3 text-sm font-medium text-white shadow-[0_8px_28px_rgba(37,99,235,0.45)] transition-colors hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
            >
              <span>
                {signingIn
                  ? authMode === 'signin'
                    ? 'Signing In...'
                    : 'Creating Account...'
                  : authMode === 'signin'
                    ? 'Sign In'
                    : 'Sign Up'}
              </span>
            </button>
          </form>

          <button
            type="button"
            onClick={onExitToSite}
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Return to Public Website</span>
          </button>
        </div>
      </div>
    );
  }

  // Gate 3: Fallback guard if session profile is missing
  if (!isAdmin) {
    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#040B1A] px-4 py-16 text-slate-100">
        <div className="glass-panel w-full max-w-md rounded-3xl p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-950/60 text-red-300">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="mt-4 font-display text-3xl font-medium text-white">
            Session Unavailable
          </h1>
          <p className="mt-2 text-xs font-mono text-blue-200">{user.email}</p>
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={() => void signOutAdmin()}
              className="flex min-h-[42px] flex-1 items-center justify-center rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-medium text-white hover:bg-white/10 cursor-pointer"
            >
              Logout
            </button>
            <button
              type="button"
              onClick={onExitToSite}
              className="flex min-h-[42px] flex-1 items-center justify-center rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
            >
              Public Website
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeNavMeta = SIDEBAR_ITEMS.find((i) => i.id === activeModule) ?? SIDEBAR_ITEMS[0];

  return (
    <div className="flex min-h-screen bg-[#040B1A] text-slate-100">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-white/10 bg-[#050F24]/95 p-5 lg:flex">
        <div>
          <div className="flex items-center gap-3 px-2 pb-5 border-b border-white/10">
            <img
              src={brandLogo}
              alt="ISLE OF CEYLON emblem"
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.src = DEFAULT_BRAND_LOGO;
              }}
              className="h-9 w-9 rounded-xl border border-blue-400/30 object-cover shrink-0"
            />
            <div className="min-w-0">
              <p className="font-display text-lg font-semibold leading-tight tracking-tight text-white truncate">
                ISLE OF CEYLON
              </p>
              <p className="mt-0.5 text-[11px] text-blue-300/90">Private Admin Desk</p>
            </div>
          </div>

          <nav aria-label="Admin sidebar navigation" className="mt-5 space-y-5">
            {(['Operations', 'Catalog', 'Platform'] as const).map((group) => (
              <div key={group}>
                <p className="px-2.5 text-[11px] font-medium text-slate-400">
                  {group}
                </p>
                <div className="mt-1.5 space-y-1">
                  {SIDEBAR_ITEMS.filter((item) => item.group === group).map((item) => {
                    const Icon = item.icon;
                    const active = activeModule === item.id;
                    const badgeCount =
                      item.id === 'bookings'
                        ? pendingBookingsCount + openRequestsCount
                        : 0;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveModule(item.id)}
                        className={`flex min-h-[36px] w-full items-center gap-2.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-blue-600 text-white shadow-[0_4px_16px_rgba(37,99,235,0.4)]'
                            : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="flex-1 text-left">{item.label}</span>
                        {badgeCount > 0 && (
                          <span className="rounded-md bg-amber-500/25 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                            {badgeCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </div>

        <div className="border-t border-white/10 pt-4 text-xs">
          <p className="truncate font-medium text-white">{adminProfile?.displayName}</p>
          <p className="truncate text-[11px] text-slate-400">
            {adminProfile?.email} · {adminProfile?.role}
          </p>
          <button
            type="button"
            onClick={() => void signOutAdmin()}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.03] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-sm"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 flex w-72 flex-col justify-between border-r border-white/15 bg-[#050F24] p-5">
            <div className="overflow-y-auto">
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <div className="flex items-center gap-2.5">
                  <img
                    src={brandLogo}
                    alt="ISLE OF CEYLON emblem"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.src = DEFAULT_BRAND_LOGO;
                    }}
                    className="h-8 w-8 rounded-lg border border-blue-400/30 object-cover shrink-0"
                  />
                  <span className="font-display text-xl font-semibold text-white">
                    ISLE OF CEYLON
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  aria-label="Close sidebar"
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 cursor-pointer"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              <div className="mt-4 space-y-1">
                {SIDEBAR_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeModule === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveModule(item.id);
                        setSidebarOpen(false);
                      }}
                      className={`flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium cursor-pointer ${
                        active
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void signOutAdmin()}
              className="mt-4 flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 text-xs text-slate-200 cursor-pointer"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Contextual Breadcrumb Header */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-white/10 bg-[#040B1A]/85 px-4 py-3.5 backdrop-blur-xl sm:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open admin menu"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-white lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-400 truncate">
              <span className="hidden sm:inline">ISLE OF CEYLON Admin</span>
              <span className="hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-medium text-white truncate">
                {activeNavMeta.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadAllAdminData(true)}
              disabled={loadingData}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => void signOutAdmin()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Logout</span>
            </button>

            <button
              type="button"
              onClick={onExitToSite}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-500 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Public Website</span>
            </button>
          </div>
        </header>

        <main className="relative flex-1 p-4 sm:p-8">
          <div aria-hidden="true" className="royal-ambient-glow pointer-events-none absolute inset-0" />

          <div className="relative z-10 mx-auto max-w-6xl">
            {FIREBASE_AUTH_ONLY && (
              <div
                role="status"
                className="mb-4 rounded-xl border border-blue-400/25 bg-blue-950/35 px-4 py-2.5 text-xs text-blue-100/90"
              >
                Auth-only mode: Firebase Authentication is active while cloud Firestore &amp; Storage are paused. Bookings, catalog updates, and admin actions work locally in this browser.
              </div>
            )}

            {authWarning && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-amber-400/35 bg-amber-950/45 px-4 py-3 text-xs font-medium text-amber-100"
              >
                {authWarning}
              </div>
            )}

            {statusBanner && (
              <div
                role="status"
                className="mb-6 rounded-xl border border-blue-400/35 bg-blue-950/60 px-4 py-3 text-xs font-medium text-blue-100"
              >
                {statusBanner}
              </div>
            )}

            <AnimatePresence mode="wait">
              <motion.div
                key={activeModule}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                {activeModule === 'overview' && (
                  <AdminOverviewModule
                    bookings={bookings}
                    customers={customers}
                    fleetCount={fleet.length}
                    packagesCount={packages.length}
                    cityToursCount={cityTours.length}
                    activitiesCount={activities.length}
                    destinationsCount={destinations.length}
                    onNavigate={(m) => setActiveModule(m as AdminModuleId)}
                    onInspectBooking={handleInspectBooking}
                    onQuickUpdateStatus={handleQuickBookingStatus}
                    onReload={loadAllAdminData}
                    onStatus={showStatus}
                  />
                )}

                {activeModule === 'bookings' && (
                  <AdminBookingsModule
                    bookings={bookings}
                    bookingRequests={bookingRequests}
                    settings={settings}
                    initialStatusFilter={bookingFilter}
                    initialBookingId={focusBookingId}
                    onReload={loadAllAdminData}
                    onStatus={showStatus}
                  />
                )}

                {activeModule === 'customers' && (
                  <AdminCustomersModule
                    customers={customers}
                    onReload={loadAllAdminData}
                    onStatus={showStatus}
                  />
                )}

                {activeModule === 'finance' && (
                  <AdminFinanceModule bookings={bookings} />
                )}

                {activeModule === 'taxi' && (
                  <AdminTaxiModule
                    vehicles={fleet}
                    hasMapsKey={hasMapsKey}
                    onReload={loadAllAdminData}
                    onStatus={showStatus}
                  />
                )}

                {activeModule === 'tours' && (
                  <AdminToursModule
                    packages={packages}
                    cityTours={cityTours}
                    mediaAssets={mediaAssets}
                    onReload={loadAllAdminData}
                    onStatus={showStatus}
                  />
                )}

                {activeModule === 'activities' && (
                  <AdminActivitiesModule
                    activities={activities}
                    destinations={destinations}
                    mediaAssets={mediaAssets}
                    onReload={loadAllAdminData}
                    onStatus={showStatus}
                  />
                )}

                {activeModule === 'destinations' && (
                  <AdminDestinationsModule
                    destinations={destinations}
                    mediaAssets={mediaAssets}
                    onReload={loadAllAdminData}
                    onStatus={showStatus}
                  />
                )}

                {activeModule === 'pricing' && (
                  <AdminPricingModule onStatus={showStatus} />
                )}

                {activeModule === 'currencies' && (
                  <AdminCurrenciesModule
                    settings={settings}
                    onReload={loadAllAdminData}
                    onStatus={showStatus}
                  />
                )}

                {activeModule === 'media' && (
                  <AdminMediaModule
                    mediaAssets={mediaAssets}
                    onReload={loadAllAdminData}
                    onStatus={showStatus}
                  />
                )}

                {activeModule === 'content' && (
                  <AdminContentModule
                    mediaAssets={mediaAssets}
                    onReload={loadAllAdminData}
                    onStatus={showStatus}
                  />
                )}

                {activeModule === 'seo' && (
                  <AdminSeoModule onStatus={showStatus} />
                )}

                {activeModule === 'policies' && (
                  <AdminPoliciesModule onStatus={showStatus} />
                )}

                {activeModule === 'seasonal' && (
                  <SpecialOccasionStudio
                    mediaAssets={mediaAssets}
                    onReload={loadAllAdminData}
                    onStatus={showStatus}
                    onPreviewLiveSite={(theme) => {
                      setPreviewTheme(theme);
                      onExitToSite();
                    }}
                  />
                )}

                {activeModule === 'logs' && (
                  <AdminLogsModule logs={adminLogs} onReload={loadAllAdminData} />
                )}

                {activeModule === 'settings' && (
                  <AdminSettingsModule
                    settings={settings}
                    team={team}
                    onReload={loadAllAdminData}
                    onStatus={showStatus}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>
    </div>
  );
}

