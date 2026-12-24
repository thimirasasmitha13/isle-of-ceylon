import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ActivityItem,
  CatalogConfig,
  CityTourItem,
  DEFAULT_CATALOG_CONFIG,
  TransferVehicle,
} from '../config/catalogConfig';
import {
  DESTINATIONS,
  Destination,
  TOUR_PACKAGES,
  TourPackage,
} from '../data/sriLankaData';
import {
  BUILTIN_OCCASION_THEMES,
  OccasionDisplayMode,
  SpecialOccasionTheme,
} from '../config/specialOccasions';
import { db, FIREBASE_AUTH_ONLY, handleFirestoreError, OperationType } from '../firebase';
import {
  localDeleteDoc,
  localGetDoc,
  localListDocs,
  localSetDoc,
  localUpdateDoc,
} from './localAuthOnlyStore';
import { AdminProfile } from '../context/AuthContext';
import { SupportedCurrency } from '../context/CurrencyContext';

import {
  DEFAULT_SITE_POLICIES,
  DEFAULT_SITE_SEO,
  SitePoliciesConfig,
  SiteSeoConfig,
} from '../config/policiesAndSeo';

export const DEFAULT_BRAND_LOGO =
  '/src/assets/images/ceylon_horizon_logo_1796909123548.jpg';

export interface SiteContentConfig {
  heroEyebrow: string;
  heroTitle: string;
  heroSubtitle: string;
  aboutTitle: string;
  aboutSubtitle: string;
  conciergeEmail: string;
  conciergePhone: string;
  conciergeWhatsapp: string;
  officeAddress: string;
  brandLogoUrl: string;
  activeOccasionId: string;
  occasionDisplayMode: OccasionDisplayMode;
  seasonalMode: string;
  seasonalModeEnabled: boolean;
  seasonalAutoSchedule: boolean;
  seasonalEffectsEnabled: boolean;
  seasonalSpotlightEnabled: boolean;
  seasonalBannerText: string;
  googleReviewsUrl: string;
  googlePlaceId: string;
  tripadvisorReviewsUrl: string;
}

export const DEFAULT_SITE_CONTENT: SiteContentConfig = {
  heroEyebrow: 'Sri Lanka · Private Editions',
  heroTitle: 'Beyond Travel, Discover Sri Lanka',
  heroSubtitle:
    'Private seaplane routes, secluded tea-country estates, and after-hours access to ancient citadels—curated across Sri Lanka with quiet architectural precision.',
  aboutTitle: 'Curated With Architectural Precision',
  aboutSubtitle:
    'From Colombo studios to Galle Fort courtyards, our aviation, wildlife, and estate specialists orchestrate seamless private journeys across Sri Lanka.',
  conciergeEmail: 'concierge@isleofceylon.lk',
  conciergePhone: '+94 11 269 4800',
  conciergeWhatsapp: '+94 77 123 4567',
  officeAddress: '42 Ward Place, Colombo 07 · Lighthouse Street, Galle Fort',
  brandLogoUrl: DEFAULT_BRAND_LOGO,
  activeOccasionId: 'default',
  occasionDisplayMode: 'full',
  seasonalMode: 'default',
  seasonalModeEnabled: false,
  seasonalAutoSchedule: false,
  seasonalEffectsEnabled: true,
  seasonalSpotlightEnabled: true,
  seasonalBannerText: '',
  googleReviewsUrl: '',
  googlePlaceId: '',
  tripadvisorReviewsUrl: '',
};

export interface AdminFleetVehicle extends TransferVehicle {
  active: boolean;
  sortOrder: number;
}

export interface AdminTourPackage extends TourPackage {
  active: boolean;
}

export interface AdminCityTour extends CityTourItem {
  active: boolean;
}

export interface AdminActivity extends ActivityItem {
  active: boolean;
}

export interface AdminDestination extends Destination {
  recommendedNights: number;
  nightlyEstateUsd: number;
  lat: number;
  lng: number;
  active: boolean;
}

export type BookingStatus =
  | 'pending'
  | 'under_review'
  | 'confirmed'
  | 'driver_assigned'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export type PaymentStatus =
  | 'unpaid'
  | 'deposit_paid'
  | 'paid'
  | 'partially_refunded'
  | 'refunded';

export type PaymentMethod =
  | 'pending'
  | 'bank_transfer'
  | 'stripe_link'
  | 'payhere_link'
  | 'card_terminal'
  | 'cash';

export interface BookingStatusHistoryEntry {
  status: BookingStatus;
  changedAt: string;
  actor: string;
  note?: string;
}

export interface BookingCommunicationEntry {
  at: string;
  channel: 'email' | 'whatsapp' | 'phone' | 'internal';
  actor: string;
  summary: string;
}

export interface BookingNotificationEntry {
  at: string;
  channel: 'email' | 'whatsapp';
  eventType: string;
  deliveryStatus: 'sent' | 'not_configured' | 'failed' | 'link_ready';
  recipient: string;
  error?: string;
}

export interface BookingRecord {
  id: string;
  referenceCode: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  packageId: string;
  packageName: string;
  serviceCategory?: 'package' | 'custom_tour' | 'taxi' | 'city_tour' | 'activity';
  travelWindow: string;
  travelDate?: string;
  returnDate?: string;
  guests: number;
  destinations: string[];
  transferSummary?: string;
  transferKm?: number;
  transferUsd?: number;
  cityToursSummary?: string;
  activitiesSummary?: string;
  totalUsd: number;
  currencyCode: SupportedCurrency;
  notes?: string;
  internalNotes?: string;
  status: BookingStatus;
  paymentStatus?: PaymentStatus;
  paymentMethod?: PaymentMethod;
  paymentReference?: string;
  amountPaidUsd?: number;
  refundAmountUsd?: number;
  refundNotes?: string;
  assignedDriverName?: string;
  assignedDriverPhone?: string;
  assignedVehiclePlate?: string;
  policyAccepted?: boolean;
  policyAcceptedAt?: string;
  statusHistory?: BookingStatusHistoryEntry[];
  communicationLogs?: BookingCommunicationEntry[];
  notificationLogs?: BookingNotificationEntry[];
  pricingBreakdownJson?: string;
  customerId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BookingPublicStatus {
  id: string;
  referenceCode: string;
  emailHash: string;
  packageName: string;
  serviceCategory?: 'package' | 'custom_tour' | 'taxi' | 'city_tour' | 'activity';
  travelDate?: string;
  guests: number;
  destinations?: string[];
  totalUsd: number;
  currencyCode: SupportedCurrency;
  status: BookingStatus;
  paymentStatus?: PaymentStatus;
  amountPaidUsd?: number;
  assignedDriverLabel?: string;
  statusHistory?: BookingStatusHistoryEntry[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BookingRequestDoc {
  id: string;
  referenceCode: string;
  customerEmail: string;
  requestType: 'cancellation' | 'modification';
  reason: string;
  requestedDetails?: string;
  status: 'open' | 'reviewed' | 'applied' | 'declined';
  adminNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminActivityLogRecord {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetId?: string;
  summary: string;
  createdAt?: unknown;
}

export interface CustomerRecord {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  country?: string;
  preferredCurrency: SupportedCurrency;
  vipTier: 'Standard' | 'Priority' | 'Sovereign';
  bookingsCount: number;
  lifetimeValueUsd: number;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MediaAssetRecord {
  id: string;
  title: string;
  category: 'Hero' | 'Destination' | 'Tour' | 'Activity' | 'Fleet' | 'Occasion' | 'Brand';
  url: string;
  storagePath: string;
  altText: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OccasionThemeStudioRecord {
  id: string;
  name: string;
  category: SpecialOccasionTheme['category'];
  isCustom: boolean;
  published: boolean;
  hasUnpublishedChanges: boolean;
  publishedTheme: SpecialOccasionTheme;
  draftTheme: SpecialOccasionTheme;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminOperationalSettings {
  id: string;
  defaultCurrency: SupportedCurrency;
  exchangeMarkupPercent: number;
  emailNotificationsEnabled: boolean;
  alertRecipientEmail: string;
  whatsappNotificationsEnabled: boolean;
  whatsappBusinessNumber: string;
  autoReplyTemplate: string;
}

export const DEFAULT_ADMIN_SETTINGS: AdminOperationalSettings = {
  id: 'operations',
  defaultCurrency: 'USD',
  exchangeMarkupPercent: 0,
  emailNotificationsEnabled: true,
  alertRecipientEmail: 'concierge@isleofceylon.lk',
  whatsappNotificationsEnabled: false,
  whatsappBusinessNumber: '+94771234567',
  autoReplyTemplate:
    'Ayubowan from ISLE OF CEYLON. Your Sri Lanka itinerary dossier has been received by our Colombo desk.',
};

export function sanitizeId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned.length >= 2 ? cleaned : `item-${Date.now()}`;
}

function clampStr(val: string | undefined, max: number, fallback = ''): string {
  const trimmed = (val ?? '').trim();
  const s = trimmed || fallback.trim();
  return s.slice(0, max);
}

function clampMinStr(
  val: string | undefined,
  min: number,
  max: number,
  fallback: string,
): string {
  const candidate = (val ?? '').trim();
  const resolved = candidate.length >= min ? candidate : fallback.trim();
  if (resolved.length >= min) {
    return resolved.slice(0, max);
  }
  return resolved.padEnd(min, '-').slice(0, max);
}

function safeFiniteInt(val: unknown, fallback: number, min: number, max: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function safeNonEmptyList(
  items: string[] | undefined,
  maxItems: number,
  maxChar: number,
  fallback: string[],
): string[] {
  const cleaned = (items ?? [])
    .map((s) => (s ?? '').trim().slice(0, maxChar))
    .filter((s) => s.length > 0)
    .slice(0, maxItems);
  return cleaned.length > 0 ? cleaned : fallback;
}

export async function hashEmailForTracker(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const bytes = new TextEncoder().encode(normalized);
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic 64-char hex only if subtle crypto is absent in an insecure context
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < normalized.length; i += 1) {
    const c = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0)
    .toString(16)
    .padStart(8, '0')}`.repeat(4);
}

// ---------------------------------------------------------------------------
// Public Storefront Catalog Loader (Graceful Defaults + Firestore Overlay)
// ---------------------------------------------------------------------------
export interface LoadedStorefrontCatalog {
  config: CatalogConfig;
  packages: TourPackage[];
  destinations: Destination[];
  siteContent: SiteContentConfig;
  seoConfig: SiteSeoConfig;
  policiesConfig: SitePoliciesConfig;
  customThemesMap: Record<string, SpecialOccasionTheme>;
  fromFirestore: boolean;
}

export async function loadPublishedCatalog(): Promise<LoadedStorefrontCatalog> {
  const nextConfig: CatalogConfig = {
    ...DEFAULT_CATALOG_CONFIG,
    transfer: { ...DEFAULT_CATALOG_CONFIG.transfer },
    tourBuilder: {
      ...DEFAULT_CATALOG_CONFIG.tourBuilder,
      destinationPricing: {
        ...DEFAULT_CATALOG_CONFIG.tourBuilder.destinationPricing,
      },
    },
  };
  let nextPackages = [...TOUR_PACKAGES];
  let nextDestinations = [...DESTINATIONS];
  let nextContent = { ...DEFAULT_SITE_CONTENT };
  let nextSeo = { ...DEFAULT_SITE_SEO };
  let nextPolicies = { ...DEFAULT_SITE_POLICIES };
  const customThemesMap: Record<string, SpecialOccasionTheme> = {};
  let fromFirestore = false;

  if (FIREBASE_AUTH_ONLY) {
    const localFleet = localListDocs<AdminFleetVehicle>('fleetVehicles').filter(
      (v) => v.active !== false,
    );
    if (localFleet.length > 0) {
      fromFirestore = true;
      nextConfig.transfer.vehicles = localFleet.sort(
        (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
      );
    }
    const localPkgs = localListDocs<AdminTourPackage>('tourPackages').filter(
      (p) => p.active !== false,
    );
    if (localPkgs.length > 0) {
      fromFirestore = true;
      nextPackages = localPkgs;
    }
    const localCityTours = localListDocs<AdminCityTour>('cityTours').filter(
      (c) => c.active !== false,
    );
    if (localCityTours.length > 0) {
      fromFirestore = true;
      nextConfig.cityTours = localCityTours;
    }
    const localActs = localListDocs<AdminActivity>('activities').filter(
      (a) => a.active !== false,
    );
    if (localActs.length > 0) {
      fromFirestore = true;
      nextConfig.activities = localActs;
    }
    const localDests = localListDocs<AdminDestination>('destinations').filter(
      (d) => d.active !== false,
    );
    if (localDests.length > 0) {
      fromFirestore = true;
      nextDestinations = localDests.map((d) => ({
        ...d,
        svgContourType:
          d.svgContourType === 'highlands' || d.svgContourType === 'ocean'
            ? d.svgContourType
            : undefined,
      }));
      const pricingMap: typeof nextConfig.tourBuilder.destinationPricing = {};
      for (const d of localDests) {
        pricingMap[d.id] = {
          destinationId: d.id,
          recommendedNights: d.recommendedNights,
          nightlyEstateUsd: d.nightlyEstateUsd,
          lat: d.lat,
          lng: d.lng,
        };
      }
      nextConfig.tourBuilder.destinationPricing = pricingMap;
    }
    const p = localGetDoc<Record<string, unknown>>('siteConfig', 'pricing');
    if (p) {
      fromFirestore = true;
      if (typeof p.roundTripDiscountRate === 'number') {
        nextConfig.transfer.roundTripDiscountRate = p.roundTripDiscountRate;
      }
      if (typeof p.baseLogisticsPerDayUsd === 'number') {
        nextConfig.tourBuilder.baseLogisticsPerDayUsd = p.baseLogisticsPerDayUsd;
      }
      if (typeof p.additionalGuestPerNightUsd === 'number') {
        nextConfig.tourBuilder.additionalGuestPerNightUsd =
          p.additionalGuestPerNightUsd;
      }
      if (Array.isArray(p.accommodationTiers) && p.accommodationTiers.length > 0) {
        nextConfig.tourBuilder.accommodationTiers = p.accommodationTiers;
      }
      if (Array.isArray(p.transportOptions) && p.transportOptions.length > 0) {
        nextConfig.tourBuilder.transportOptions = p.transportOptions;
      }
    }
    const c = localGetDoc<Partial<SiteContentConfig>>('siteConfig', 'content');
    if (c) {
      fromFirestore = true;
      const resolvedId =
        c.activeOccasionId ||
        (c.seasonalModeEnabled === false ? 'default' : c.seasonalMode) ||
        'default';
      nextContent = {
        ...nextContent,
        ...c,
        activeOccasionId: c.seasonalModeEnabled === false ? 'default' : resolvedId,
        occasionDisplayMode: c.occasionDisplayMode === 'subtle' ? 'subtle' : 'full',
        seasonalMode: c.seasonalMode || resolvedId,
        seasonalModeEnabled:
          typeof c.seasonalModeEnabled === 'boolean'
            ? c.seasonalModeEnabled
            : resolvedId !== 'default',
      };
    }
    const s = localGetDoc<Partial<SiteSeoConfig>>('siteConfig', 'seo');
    if (s) {
      fromFirestore = true;
      nextSeo = { ...nextSeo, ...s };
    }
    const pol = localGetDoc<Partial<SitePoliciesConfig>>('siteConfig', 'policies');
    if (pol) {
      fromFirestore = true;
      nextPolicies = { ...nextPolicies, ...pol };
    }
    const localThemes = localListDocs<{ published?: boolean; publishedJson?: string }>(
      'specialOccasionThemes',
    ).filter((t) => Boolean(t.published));
    for (const t of localThemes) {
      if (typeof t.publishedJson === 'string') {
        try {
          const parsed = JSON.parse(t.publishedJson) as SpecialOccasionTheme;
          if (parsed && parsed.id) {
            customThemesMap[parsed.id] = { ...parsed, published: true };
            fromFirestore = true;
          }
        } catch {
          // Skip invalid local theme JSON
        }
      }
    }

    return {
      config: nextConfig,
      packages: nextPackages,
      destinations: nextDestinations,
      siteContent: nextContent,
      seoConfig: nextSeo,
      policiesConfig: nextPolicies,
      customThemesMap,
      fromFirestore,
    };
  }

  try {
    const [
      fleetSnap,
      pkgSnap,
      citySnap,
      actSnap,
      destSnap,
      pricingSnap,
      contentSnap,
      seoSnap,
      policiesSnap,
      themesSnap,
    ] = await Promise.all([
      getDocs(query(collection(db, 'fleetVehicles'), where('active', '==', true), limit(25))),
      getDocs(query(collection(db, 'tourPackages'), where('active', '==', true), limit(25))),
      getDocs(query(collection(db, 'cityTours'), where('active', '==', true), limit(25))),
      getDocs(query(collection(db, 'activities'), where('active', '==', true), limit(50))),
      getDocs(query(collection(db, 'destinations'), where('active', '==', true), limit(30))),
      getDoc(doc(db, 'siteConfig', 'pricing')),
      getDoc(doc(db, 'siteConfig', 'content')),
      getDoc(doc(db, 'siteConfig', 'seo')),
      getDoc(doc(db, 'siteConfig', 'policies')),
      getDocs(query(collection(db, 'specialOccasionThemes'), where('published', '==', true), limit(80))),
    ]);

    if (!fleetSnap.empty) {
      fromFirestore = true;
      nextConfig.transfer.vehicles = fleetSnap.docs
        .map((d) => d.data() as AdminFleetVehicle)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    }

    if (!pkgSnap.empty) {
      fromFirestore = true;
      nextPackages = pkgSnap.docs.map((d) => d.data() as AdminTourPackage);
    }

    if (!citySnap.empty) {
      fromFirestore = true;
      nextConfig.cityTours = citySnap.docs.map((d) => d.data() as AdminCityTour);
    }

    if (!actSnap.empty) {
      fromFirestore = true;
      nextConfig.activities = actSnap.docs.map((d) => d.data() as AdminActivity);
    }

    if (!destSnap.empty) {
      fromFirestore = true;
      const loadedDests = destSnap.docs.map((d) => d.data() as AdminDestination);
      nextDestinations = loadedDests.map((d) => ({
        ...d,
        svgContourType:
          d.svgContourType === 'highlands' || d.svgContourType === 'ocean'
            ? d.svgContourType
            : undefined,
      }));
      const pricingMap: typeof nextConfig.tourBuilder.destinationPricing = {};
      for (const d of loadedDests) {
        pricingMap[d.id] = {
          destinationId: d.id,
          recommendedNights: d.recommendedNights,
          nightlyEstateUsd: d.nightlyEstateUsd,
          lat: d.lat,
          lng: d.lng,
        };
      }
      nextConfig.tourBuilder.destinationPricing = pricingMap;
    }

    if (pricingSnap.exists()) {
      fromFirestore = true;
      const p = pricingSnap.data();
      if (typeof p.roundTripDiscountRate === 'number') {
        nextConfig.transfer.roundTripDiscountRate = p.roundTripDiscountRate;
      }
      if (typeof p.baseLogisticsPerDayUsd === 'number') {
        nextConfig.tourBuilder.baseLogisticsPerDayUsd = p.baseLogisticsPerDayUsd;
      }
      if (typeof p.additionalGuestPerNightUsd === 'number') {
        nextConfig.tourBuilder.additionalGuestPerNightUsd =
          p.additionalGuestPerNightUsd;
      }
      if (Array.isArray(p.accommodationTiers) && p.accommodationTiers.length > 0) {
        nextConfig.tourBuilder.accommodationTiers = p.accommodationTiers;
      }
      if (Array.isArray(p.transportOptions) && p.transportOptions.length > 0) {
        nextConfig.tourBuilder.transportOptions = p.transportOptions;
      }
    }

    if (!themesSnap.empty) {
      fromFirestore = true;
      for (const docSnap of themesSnap.docs) {
        const d = docSnap.data() as { publishedJson?: string };
        if (typeof d.publishedJson === 'string') {
          try {
            const parsed = JSON.parse(d.publishedJson) as SpecialOccasionTheme;
            if (parsed && parsed.id) {
              customThemesMap[parsed.id] = { ...parsed, published: true };
            }
          } catch {
            // Skip malformed stored theme JSON
          }
        }
      }
    }

    if (contentSnap.exists()) {
      fromFirestore = true;
      const c = contentSnap.data() as Partial<SiteContentConfig>;
      const resolvedId =
        c.activeOccasionId ||
        (c.seasonalModeEnabled === false ? 'default' : c.seasonalMode) ||
        'default';
      nextContent = {
        heroEyebrow: c.heroEyebrow || nextContent.heroEyebrow,
        heroTitle: c.heroTitle || nextContent.heroTitle,
        heroSubtitle: c.heroSubtitle || nextContent.heroSubtitle,
        aboutTitle: c.aboutTitle || nextContent.aboutTitle,
        aboutSubtitle: c.aboutSubtitle || nextContent.aboutSubtitle,
        conciergeEmail: c.conciergeEmail || nextContent.conciergeEmail,
        conciergePhone: c.conciergePhone || nextContent.conciergePhone,
        conciergeWhatsapp:
          c.conciergeWhatsapp || c.conciergePhone || nextContent.conciergeWhatsapp,
        officeAddress: c.officeAddress || nextContent.officeAddress,
        brandLogoUrl: c.brandLogoUrl || nextContent.brandLogoUrl,
        activeOccasionId:
          c.seasonalModeEnabled === false ? 'default' : resolvedId,
        occasionDisplayMode:
          c.occasionDisplayMode === 'subtle' ? 'subtle' : 'full',
        seasonalMode: c.seasonalMode || resolvedId,
        seasonalModeEnabled:
          typeof c.seasonalModeEnabled === 'boolean'
            ? c.seasonalModeEnabled
            : resolvedId !== 'default',
        seasonalAutoSchedule: false,
        seasonalEffectsEnabled:
          typeof c.seasonalEffectsEnabled === 'boolean'
            ? c.seasonalEffectsEnabled
            : nextContent.seasonalEffectsEnabled,
        seasonalSpotlightEnabled:
          typeof c.seasonalSpotlightEnabled === 'boolean'
            ? c.seasonalSpotlightEnabled
            : nextContent.seasonalSpotlightEnabled,
        seasonalBannerText:
          typeof c.seasonalBannerText === 'string'
            ? c.seasonalBannerText
            : nextContent.seasonalBannerText,
        googleReviewsUrl:
          typeof c.googleReviewsUrl === 'string' ? c.googleReviewsUrl : '',
        googlePlaceId:
          typeof c.googlePlaceId === 'string' ? c.googlePlaceId : '',
        tripadvisorReviewsUrl:
          typeof c.tripadvisorReviewsUrl === 'string'
            ? c.tripadvisorReviewsUrl
            : '',
      };
    }

    if (seoSnap.exists()) {
      fromFirestore = true;
      const s = seoSnap.data() as Partial<SiteSeoConfig>;
      nextSeo = {
        seoTitle: s.seoTitle || nextSeo.seoTitle,
        seoDescription: s.seoDescription || nextSeo.seoDescription,
        canonicalBaseUrl: s.canonicalBaseUrl ?? '',
        ogImageUrl: s.ogImageUrl || nextSeo.ogImageUrl,
        keywords: s.keywords || nextSeo.keywords,
        googleAnalyticsId: s.googleAnalyticsId ?? '',
        googleSearchConsoleMeta: s.googleSearchConsoleMeta ?? '',
        businessName: s.businessName || nextSeo.businessName,
        businessLegalName: s.businessLegalName || nextSeo.businessLegalName,
        businessCountry: s.businessCountry || nextSeo.businessCountry,
      };
    }

    if (policiesSnap.exists()) {
      fromFirestore = true;
      const p = policiesSnap.data() as Partial<SitePoliciesConfig>;
      nextPolicies = {
        privacyPolicy: p.privacyPolicy || nextPolicies.privacyPolicy,
        termsConditions: p.termsConditions || nextPolicies.termsConditions,
        bookingPolicy: p.bookingPolicy || nextPolicies.bookingPolicy,
        cancellationPolicy: p.cancellationPolicy || nextPolicies.cancellationPolicy,
        refundPolicy: p.refundPolicy || nextPolicies.refundPolicy,
        paymentPolicy: p.paymentPolicy || nextPolicies.paymentPolicy,
        cookiePolicy: p.cookiePolicy || nextPolicies.cookiePolicy,
        policyUpdatedLabel: p.policyUpdatedLabel || nextPolicies.policyUpdatedLabel,
      };
    }
  } catch (err) {
    // Storefront gracefully stays functional with built-in catalog defaults on network interruption
    console.warn('Catalog loaded with local defaults:', err);
  }

  return {
    config: nextConfig,
    packages: nextPackages,
    destinations: nextDestinations,
    siteContent: nextContent,
    seoConfig: nextSeo,
    policiesConfig: nextPolicies,
    customThemesMap,
    fromFirestore,
  };
}

// ---------------------------------------------------------------------------
// Public Booking Submission & PII-Free Booking Tracker
// ---------------------------------------------------------------------------
export async function submitPublicBooking(input: {
  referenceCode: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  packageId: string;
  packageName: string;
  serviceCategory?: 'package' | 'custom_tour' | 'taxi' | 'city_tour' | 'activity';
  travelWindow: string;
  travelDate?: string;
  returnDate?: string;
  guests: number;
  destinations: string[];
  transferSummary?: string;
  transferKm?: number;
  transferUsd?: number;
  cityToursSummary?: string;
  activitiesSummary?: string;
  totalUsd: number;
  currencyCode: SupportedCurrency;
  notes?: string;
  policyAccepted?: boolean;
  pricingBreakdownJson?: string;
}): Promise<string> {
  const cleanedRef = (input.referenceCode ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .toUpperCase();
  const refCode = clampMinStr(cleanedRef, 6, 32, 'CH-BOOKING');
  const bookingId = sanitizeId(`bk-${Date.now()}-${Math.floor(Math.random() * 1000)}`);
  const customerEmail = clampMinStr(input.customerEmail, 5, 160, 'guest@example.com');
  const emailHash = await hashEmailForTracker(customerEmail);
  const nowIso = new Date().toISOString();
  const safeGuests = safeFiniteInt(input.guests, 2, 1, 30);
  const safeTransferKm = safeFiniteInt(input.transferKm, 0, 0, 5000);
  const safeTransferUsd = safeFiniteInt(input.transferUsd, 0, 0, 50000);
  const safeTotalUsd = safeFiniteInt(input.totalUsd, 0, 0, 500000);
  const safeDestinations = (input.destinations ?? [])
    .map((d) => clampStr(d, 60))
    .filter((d) => d.length > 0)
    .slice(0, 12);

  const initialHistory: BookingStatusHistoryEntry[] = [
    {
      status: 'pending',
      changedAt: nowIso,
      actor: 'traveler-online',
      note: 'Reservation submitted online',
    },
  ];

  const payload: Record<string, unknown> = {
    id: bookingId,
    referenceCode: refCode,
    customerName: clampMinStr(input.customerName, 2, 120, 'Guest Traveler'),
    customerEmail,
    customerPhone: clampStr(input.customerPhone, 40),
    packageId: clampMinStr(input.packageId, 2, 80, 'custom'),
    packageName: clampMinStr(input.packageName, 2, 140, 'Custom Island Circuit'),
    serviceCategory: input.serviceCategory || 'package',
    travelWindow: clampMinStr(input.travelWindow, 2, 120, 'Flexible'),
    travelDate: clampStr(input.travelDate, 40),
    returnDate: clampStr(input.returnDate, 40),
    guests: safeGuests,
    destinations: safeDestinations,
    transferSummary: clampStr(input.transferSummary, 300),
    transferKm: safeTransferKm,
    transferUsd: safeTransferUsd,
    cityToursSummary: clampStr(input.cityToursSummary, 400),
    activitiesSummary: clampStr(input.activitiesSummary, 400),
    totalUsd: safeTotalUsd,
    currencyCode: input.currencyCode,
    notes: clampStr(input.notes, 1000),
    status: 'pending',
    paymentStatus: 'unpaid',
    amountPaidUsd: 0,
    policyAccepted: Boolean(input.policyAccepted ?? true),
    policyAcceptedAt: nowIso,
    statusHistory: initialHistory,
    pricingBreakdownJson: clampStr(input.pricingBreakdownJson, 3900),
    customerId: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const publicTrackerPayload: Record<string, unknown> = {
    id: refCode,
    referenceCode: refCode,
    emailHash,
    packageName: clampMinStr(input.packageName, 2, 140, 'Custom Island Circuit'),
    serviceCategory: input.serviceCategory || 'package',
    travelDate: clampStr(input.travelDate, 40),
    guests: safeGuests,
    destinations: safeDestinations,
    totalUsd: safeTotalUsd,
    currencyCode: input.currencyCode,
    status: 'pending',
    paymentStatus: 'unpaid',
    amountPaidUsd: 0,
    statusHistory: initialHistory,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (FIREBASE_AUTH_ONLY) {
    localSetDoc('bookings', bookingId, {
      ...payload,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    localSetDoc('bookingPublicStatus', refCode, {
      ...publicTrackerPayload,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    return bookingId;
  }

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'bookings', bookingId), payload);
    batch.set(doc(db, 'bookingPublicStatus', refCode), publicTrackerPayload);
    await batch.commit();
    return bookingId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `bookings/${bookingId}`);
  }
}

export async function lookupPublicBookingStatus(
  referenceCode: string,
  email: string,
): Promise<BookingPublicStatus | null> {
  const cleanRef = referenceCode.trim().replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase();
  if (cleanRef.length < 6) return null;
  if (FIREBASE_AUTH_ONLY) {
    const data = localGetDoc<BookingPublicStatus>('bookingPublicStatus', cleanRef);
    if (!data) return null;
    const candidateHash = await hashEmailForTracker(email);
    return candidateHash === data.emailHash ? data : null;
  }
  try {
    const snap = await getDoc(doc(db, 'bookingPublicStatus', cleanRef));
    if (!snap.exists()) return null;
    const data = snap.data() as BookingPublicStatus;
    const candidateHash = await hashEmailForTracker(email);
    if (candidateHash !== data.emailHash) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

export async function submitCustomerBookingRequest(input: {
  referenceCode: string;
  customerEmail: string;
  requestType: 'cancellation' | 'modification';
  reason: string;
  requestedDetails?: string;
}): Promise<string> {
  const reqId = sanitizeId(`req-${Date.now()}-${Math.floor(Math.random() * 1000)}`);
  const cleanRef = clampMinStr(
    input.referenceCode
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .toUpperCase(),
    6,
    32,
    'CHBOOK',
  );

  if (FIREBASE_AUTH_ONLY) {
    const nowIso = new Date().toISOString();
    localSetDoc('bookingRequests', reqId, {
      id: reqId,
      referenceCode: cleanRef,
      customerEmail: clampMinStr(input.customerEmail, 5, 160, 'guest@example.com'),
      requestType: input.requestType,
      reason: clampMinStr(input.reason, 3, 500, 'Customer request'),
      requestedDetails: clampStr(input.requestedDetails, 600),
      status: 'open',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    return reqId;
  }

  try {
    await setDoc(doc(db, 'bookingRequests', reqId), {
      id: reqId,
      referenceCode: cleanRef,
      customerEmail: clampMinStr(input.customerEmail, 5, 160, 'guest@example.com'),
      requestType: input.requestType,
      reason: clampMinStr(input.reason, 3, 500, 'Customer request'),
      requestedDetails: clampStr(input.requestedDetails, 600),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return reqId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `bookingRequests/${reqId}`);
  }
}

// ---------------------------------------------------------------------------
// Explicit Admin Database Seed (Publishes Initial Sri Lanka Catalog Once)
// ---------------------------------------------------------------------------
export async function seedDefaultCatalogToFirestore(): Promise<void> {
  if (FIREBASE_AUTH_ONLY) {
    const nowIso = new Date().toISOString();
    DEFAULT_CATALOG_CONFIG.transfer.vehicles.forEach((v, idx) => {
      localSetDoc('fleetVehicles', v.id, { ...v, active: true, sortOrder: idx, updatedAt: nowIso });
    });
    TOUR_PACKAGES.forEach((pkg) => {
      localSetDoc('tourPackages', pkg.id, { ...pkg, active: true, updatedAt: nowIso });
    });
    DEFAULT_CATALOG_CONFIG.cityTours.forEach((cityTour) => {
      localSetDoc('cityTours', cityTour.id, { ...cityTour, active: true, updatedAt: nowIso });
    });
    DEFAULT_CATALOG_CONFIG.activities.forEach((act) => {
      localSetDoc('activities', act.id, { ...act, active: true, updatedAt: nowIso });
    });
    DESTINATIONS.forEach((dest) => {
      const p = DEFAULT_CATALOG_CONFIG.tourBuilder.destinationPricing[dest.id];
      localSetDoc('destinations', dest.id, {
        id: dest.id,
        name: dest.name,
        region: dest.region,
        category: dest.category,
        coordinates: dest.coordinates,
        elevationOrCoast: dest.elevationOrCoast,
        bestSeason: dest.bestSeason,
        tagline: dest.tagline,
        description: dest.description,
        highlights: dest.highlights,
        stayStyle: dest.stayStyle,
        image: dest.image ?? '',
        imageAlt: dest.imageAlt,
        svgContourType: dest.svgContourType ?? 'none',
        recommendedNights: p?.recommendedNights ?? 2,
        nightlyEstateUsd: p?.nightlyEstateUsd ?? 450,
        lat: p?.lat ?? 7.2906,
        lng: p?.lng ?? 80.6337,
        active: true,
        updatedAt: nowIso,
      });
    });
    localSetDoc('siteConfig', 'pricing', {
      configType: 'pricing',
      roundTripDiscountRate: DEFAULT_CATALOG_CONFIG.transfer.roundTripDiscountRate,
      baseLogisticsPerDayUsd: DEFAULT_CATALOG_CONFIG.tourBuilder.baseLogisticsPerDayUsd,
      additionalGuestPerNightUsd:
        DEFAULT_CATALOG_CONFIG.tourBuilder.additionalGuestPerNightUsd,
      accommodationTiers: DEFAULT_CATALOG_CONFIG.tourBuilder.accommodationTiers,
      transportOptions: DEFAULT_CATALOG_CONFIG.tourBuilder.transportOptions,
      updatedAt: nowIso,
    });
    localSetDoc('siteConfig', 'content', {
      configType: 'content',
      ...DEFAULT_SITE_CONTENT,
      updatedAt: nowIso,
    });
    localSetDoc('adminSettings', 'operations', {
      ...DEFAULT_ADMIN_SETTINGS,
      updatedAt: nowIso,
    });
    return;
  }

  try {
    const batch = writeBatch(db);

    DEFAULT_CATALOG_CONFIG.transfer.vehicles.forEach((v, idx) => {
      const ref = doc(db, 'fleetVehicles', v.id);
      batch.set(ref, {
        ...v,
        active: true,
        sortOrder: idx,
        updatedAt: serverTimestamp(),
      });
    });

    TOUR_PACKAGES.forEach((pkg) => {
      const ref = doc(db, 'tourPackages', pkg.id);
      batch.set(ref, {
        ...pkg,
        active: true,
        updatedAt: serverTimestamp(),
      });
    });

    DEFAULT_CATALOG_CONFIG.cityTours.forEach((cityTour) => {
      const ref = doc(db, 'cityTours', cityTour.id);
      batch.set(ref, {
        ...cityTour,
        active: true,
        updatedAt: serverTimestamp(),
      });
    });

    DEFAULT_CATALOG_CONFIG.activities.forEach((act) => {
      const ref = doc(db, 'activities', act.id);
      batch.set(ref, {
        ...act,
        active: true,
        updatedAt: serverTimestamp(),
      });
    });

    DESTINATIONS.forEach((dest) => {
      const p = DEFAULT_CATALOG_CONFIG.tourBuilder.destinationPricing[dest.id];
      const ref = doc(db, 'destinations', dest.id);
      batch.set(ref, {
        id: dest.id,
        name: dest.name,
        region: dest.region,
        category: dest.category,
        coordinates: dest.coordinates,
        elevationOrCoast: dest.elevationOrCoast,
        bestSeason: dest.bestSeason,
        tagline: dest.tagline,
        description: dest.description,
        highlights: dest.highlights,
        stayStyle: dest.stayStyle,
        image: dest.image ?? '',
        imageAlt: dest.imageAlt,
        svgContourType: dest.svgContourType ?? 'none',
        recommendedNights: p?.recommendedNights ?? 2,
        nightlyEstateUsd: p?.nightlyEstateUsd ?? 450,
        lat: p?.lat ?? 7.2906,
        lng: p?.lng ?? 80.6337,
        active: true,
        updatedAt: serverTimestamp(),
      });
    });

    batch.set(doc(db, 'siteConfig', 'pricing'), {
      configType: 'pricing',
      roundTripDiscountRate: DEFAULT_CATALOG_CONFIG.transfer.roundTripDiscountRate,
      baseLogisticsPerDayUsd: DEFAULT_CATALOG_CONFIG.tourBuilder.baseLogisticsPerDayUsd,
      additionalGuestPerNightUsd:
        DEFAULT_CATALOG_CONFIG.tourBuilder.additionalGuestPerNightUsd,
      accommodationTiers: DEFAULT_CATALOG_CONFIG.tourBuilder.accommodationTiers,
      transportOptions: DEFAULT_CATALOG_CONFIG.tourBuilder.transportOptions,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'siteConfig', 'content'), {
      configType: 'content',
      ...DEFAULT_SITE_CONTENT,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'adminSettings', 'operations'), {
      ...DEFAULT_ADMIN_SETTINGS,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'catalog-seed');
  }
}

// ---------------------------------------------------------------------------
// Admin Fetch Helpers (Bounded Queries)
// ---------------------------------------------------------------------------
export async function fetchAllAdminFleet(): Promise<AdminFleetVehicle[]> {
  if (FIREBASE_AUTH_ONLY) {
    return localListDocs<AdminFleetVehicle>('fleetVehicles').sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
    );
  }
  try {
    const snap = await getDocs(query(collection(db, 'fleetVehicles'), limit(40)));
    return snap.docs
      .map((d) => d.data() as AdminFleetVehicle)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'fleetVehicles');
  }
}

export async function fetchAllAdminPackages(): Promise<AdminTourPackage[]> {
  if (FIREBASE_AUTH_ONLY) {
    return localListDocs<AdminTourPackage>('tourPackages');
  }
  try {
    const snap = await getDocs(query(collection(db, 'tourPackages'), limit(40)));
    return snap.docs.map((d) => d.data() as AdminTourPackage);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'tourPackages');
  }
}

export async function fetchAllAdminCityTours(): Promise<AdminCityTour[]> {
  if (FIREBASE_AUTH_ONLY) {
    return localListDocs<AdminCityTour>('cityTours');
  }
  try {
    const snap = await getDocs(query(collection(db, 'cityTours'), limit(40)));
    return snap.docs.map((d) => d.data() as AdminCityTour);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'cityTours');
  }
}

export async function fetchAllAdminActivities(): Promise<AdminActivity[]> {
  if (FIREBASE_AUTH_ONLY) {
    return localListDocs<AdminActivity>('activities');
  }
  try {
    const snap = await getDocs(query(collection(db, 'activities'), limit(60)));
    return snap.docs.map((d) => d.data() as AdminActivity);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'activities');
  }
}

export async function fetchAllAdminDestinations(): Promise<AdminDestination[]> {
  if (FIREBASE_AUTH_ONLY) {
    return localListDocs<AdminDestination>('destinations');
  }
  try {
    const snap = await getDocs(query(collection(db, 'destinations'), limit(40)));
    return snap.docs.map((d) => d.data() as AdminDestination);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'destinations');
  }
}

export async function fetchBookingsAdmin(): Promise<BookingRecord[]> {
  if (FIREBASE_AUTH_ONLY) {
    return localListDocs<BookingRecord>('bookings', true);
  }
  try {
    const snap = await getDocs(
      query(collection(db, 'bookings'), orderBy('createdAt', 'desc'), limit(100)),
    );
    return snap.docs.map((d) => d.data() as BookingRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'bookings');
  }
}

export async function fetchCustomersAdmin(): Promise<CustomerRecord[]> {
  if (FIREBASE_AUTH_ONLY) {
    return localListDocs<CustomerRecord>('customers', true);
  }
  try {
    const snap = await getDocs(
      query(collection(db, 'customers'), orderBy('updatedAt', 'desc'), limit(100)),
    );
    return snap.docs.map((d) => d.data() as CustomerRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'customers');
  }
}

export async function fetchMediaAssetsAdmin(): Promise<MediaAssetRecord[]> {
  if (FIREBASE_AUTH_ONLY) {
    return localListDocs<MediaAssetRecord>('mediaAssets', true);
  }
  try {
    const snap = await getDocs(
      query(collection(db, 'mediaAssets'), orderBy('createdAt', 'desc'), limit(100)),
    );
    return snap.docs.map((d) => d.data() as MediaAssetRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'mediaAssets');
  }
}

export async function fetchAdminTeam(): Promise<AdminProfile[]> {
  if (FIREBASE_AUTH_ONLY) {
    return localListDocs<AdminProfile>('admins');
  }
  try {
    const snap = await getDocs(query(collection(db, 'admins'), limit(30)));
    return snap.docs.map((d) => d.data() as AdminProfile);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admins');
  }
}

export async function fetchAdminSettings(): Promise<AdminOperationalSettings> {
  if (FIREBASE_AUTH_ONLY) {
    return localGetDoc<AdminOperationalSettings>('adminSettings', 'operations') ?? DEFAULT_ADMIN_SETTINGS;
  }
  try {
    const snap = await getDoc(doc(db, 'adminSettings', 'operations'));
    if (snap.exists()) {
      return snap.data() as AdminOperationalSettings;
    }
    return DEFAULT_ADMIN_SETTINGS;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'adminSettings/operations');
  }
}

// ---------------------------------------------------------------------------
// Admin Mutation Helpers (Strictly Key-Validated)
// ---------------------------------------------------------------------------
export async function saveFleetVehicle(vehicle: AdminFleetVehicle): Promise<void> {
  const id = sanitizeId(vehicle.id);
  const path = `fleetVehicles/${id}`;
  const docData: Record<string, unknown> = {
    id,
    name: clampMinStr(vehicle.name, 2, 120, 'Chauffeur Class'),
    category: clampMinStr(vehicle.category, 2, 60, 'Private Cabin'),
    seats: Math.max(1, Math.min(24, Number(vehicle.seats) || 2)),
    luggage: Math.max(0, Math.min(30, Number(vehicle.luggage) || 2)),
    baseFareUsd: Math.max(0, Math.min(5000, Number(vehicle.baseFareUsd) || 0)),
    perKmUsd: Math.max(0, Math.min(100, Number(vehicle.perKmUsd) || 0)),
    minFareUsd: Math.max(0, Math.min(5000, Number(vehicle.minFareUsd) || 0)),
    waitingChargePerHourUsd: Math.max(
      0,
      Math.min(1000, Number(vehicle.waitingChargePerHourUsd) || 0),
    ),
    extraStopFeeUsd: Math.max(0, Math.min(500, Number(vehicle.extraStopFeeUsd) || 0)),
    nightSurchargePercent: Math.max(
      0,
      Math.min(100, Number(vehicle.nightSurchargePercent) || 0),
    ),
    tollFeeUsd: Math.max(0, Math.min(500, Number(vehicle.tollFeeUsd) || 0)),
    airportMeetGreetUsd: Math.max(
      0,
      Math.min(1000, Number(vehicle.airportMeetGreetUsd) || 0),
    ),
    description: clampMinStr(
      vehicle.description,
      2,
      400,
      'Private chauffeured transfer across Sri Lanka.',
    ),
    amenities: vehicle.amenities
      .slice(0, 10)
      .map((a) => clampStr(a, 80))
      .filter((a) => a.length > 0),
    blockedDates: (vehicle.blockedDates ?? [])
      .slice(0, 120)
      .map((d) => clampStr(d, 20))
      .filter((d) => d.length > 0),
    assignedDriverDefault: clampStr(vehicle.assignedDriverDefault, 100),
    active: Boolean(vehicle.active),
    sortOrder: Number(vehicle.sortOrder) || 0,
  };
  if (FIREBASE_AUTH_ONLY) {
    localSetDoc('fleetVehicles', id, { ...docData, updatedAt: new Date().toISOString() });
    return;
  }
  try {
    await setDoc(doc(db, 'fleetVehicles', id), {
      ...docData,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteFleetVehicle(id: string): Promise<void> {
  if (FIREBASE_AUTH_ONLY) {
    localDeleteDoc('fleetVehicles', id);
    return;
  }
  try {
    await deleteDoc(doc(db, 'fleetVehicles', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `fleetVehicles/${id}`);
  }
}

export async function saveTourPackage(pkg: AdminTourPackage): Promise<void> {
  const id = sanitizeId(pkg.id);
  const safeName = clampMinStr(pkg.name, 2, 140, 'Sri Lanka Private Edition');
  const safeDestIds = (pkg.destinationIds ?? [])
    .map((d) => sanitizeId(d))
    .filter((d) => d.length > 0)
    .slice(0, 12);
  const docData: Record<string, unknown> = {
    id,
    name: safeName,
    duration: clampMinStr(pkg.duration, 2, 60, '7 Nights'),
    route: clampMinStr(pkg.route, 2, 200, 'Colombo · Sigiriya · Galle'),
    guests: clampMinStr(pkg.guests, 2, 60, '2 – 6 Guests'),
    pricePerGuest: Math.max(0, Math.min(100000, Number(pkg.pricePerGuest) || 0)),
    summary: clampMinStr(
      pkg.summary,
      2,
      500,
      'Curated private Sri Lanka sanctuary itinerary.',
    ),
    image: clampMinStr(
      pkg.image,
      1,
      800,
      '/src/assets/images/dest_ella_highlands_1796904503809.jpg',
    ),
    imageAlt: clampMinStr(pkg.imageAlt, 2, 240, safeName),
    inclusions: safeNonEmptyList(pkg.inclusions, 12, 160, ['Private chauffeur']),
    destinationIds: safeDestIds.length > 0 ? safeDestIds : ['sigiriya'],
    blockedDates: (pkg.blockedDates ?? [])
      .slice(0, 120)
      .map((d) => clampStr(d, 20))
      .filter((d) => d.length > 0),
    maxGuests: Math.max(1, Math.min(40, Number(pkg.maxGuests) || 12)),
    active: Boolean(pkg.active),
  };
  if (FIREBASE_AUTH_ONLY) {
    localSetDoc('tourPackages', id, { ...docData, updatedAt: new Date().toISOString() });
    return;
  }
  try {
    await setDoc(doc(db, 'tourPackages', id), {
      ...docData,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tourPackages/${id}`);
  }
}

export async function deleteTourPackage(id: string): Promise<void> {
  if (FIREBASE_AUTH_ONLY) {
    localDeleteDoc('tourPackages', id);
    return;
  }
  try {
    await deleteDoc(doc(db, 'tourPackages', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `tourPackages/${id}`);
  }
}

export async function saveCityTour(tour: AdminCityTour): Promise<void> {
  const id = sanitizeId(tour.id);
  const safeCity = clampMinStr(tour.city, 2, 80, 'Colombo');
  const safeTitle = clampMinStr(tour.title, 2, 140, 'Private City Circuit');
  const docData: Record<string, unknown> = {
    id,
    city: safeCity,
    title: safeTitle,
    duration: clampMinStr(tour.duration, 2, 80, '4 Hours · Private'),
    pricePerGuestUsd: Math.max(0, Math.min(10000, Number(tour.pricePerGuestUsd) || 0)),
    privateVehicleAddonUsd: Math.max(
      0,
      Math.min(5000, Number(tour.privateVehicleAddonUsd) || 0),
    ),
    startTimes: safeNonEmptyList(tour.startTimes, 6, 60, ['09:00 AM']),
    routeStops: safeNonEmptyList(tour.routeStops, 10, 100, [safeCity]),
    blockedDates: (tour.blockedDates ?? [])
      .slice(0, 120)
      .map((d) => clampStr(d, 20))
      .filter((d) => d.length > 0),
    maxGuests: Math.max(1, Math.min(40, Number(tour.maxGuests) || 10)),
    description: clampMinStr(
      tour.description,
      2,
      500,
      'Guided private cultural and architectural city circuit.',
    ),
    image: clampMinStr(
      tour.image,
      1,
      800,
      '/src/assets/images/dest_galle_fort_1796904503646.jpg',
    ),
    imageAlt: clampMinStr(tour.imageAlt, 2, 240, safeTitle),
    active: Boolean(tour.active),
  };
  if (FIREBASE_AUTH_ONLY) {
    localSetDoc('cityTours', id, { ...docData, updatedAt: new Date().toISOString() });
    return;
  }
  try {
    await setDoc(doc(db, 'cityTours', id), {
      ...docData,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `cityTours/${id}`);
  }
}

export async function deleteCityTour(id: string): Promise<void> {
  if (FIREBASE_AUTH_ONLY) {
    localDeleteDoc('cityTours', id);
    return;
  }
  try {
    await deleteDoc(doc(db, 'cityTours', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `cityTours/${id}`);
  }
}

export async function saveActivity(act: AdminActivity): Promise<void> {
  const id = sanitizeId(act.id);
  const safeTitle = clampMinStr(act.title, 2, 140, 'Private Excursion');
  const safeMinGuests = Math.max(1, Math.min(20, Number(act.minGuests) || 1));
  const safeMaxGuests = Math.max(safeMinGuests, Math.min(40, Number(act.maxGuests) || 6));
  const docData: Record<string, unknown> = {
    id,
    title: safeTitle,
    category: act.category,
    region: clampMinStr(act.region, 2, 100, 'Sri Lanka'),
    destinationId: sanitizeId(act.destinationId || 'yala'),
    duration: clampMinStr(act.duration, 2, 80, '4 Hours'),
    pricePerGuestUsd: Math.max(0, Math.min(25000, Number(act.pricePerGuestUsd) || 0)),
    privateCharterAddonUsd: Math.max(
      0,
      Math.min(25000, Number(act.privateCharterAddonUsd) || 0),
    ),
    minGuests: safeMinGuests,
    maxGuests: safeMaxGuests,
    timeSlots: safeNonEmptyList(act.timeSlots, 6, 60, ['06:00 AM']),
    blockedDates: (act.blockedDates ?? [])
      .slice(0, 120)
      .map((d) => clampStr(d, 20))
      .filter((d) => d.length > 0),
    description: clampMinStr(
      act.description,
      2,
      500,
      'Private wildlife or coastal expedition led by specialists.',
    ),
    highlights: safeNonEmptyList(act.highlights, 10, 120, ['Private naturalist']),
    image: clampMinStr(
      act.image,
      1,
      800,
      '/src/assets/images/dest_yala_leopard_1796904504124.jpg',
    ),
    imageAlt: clampMinStr(act.imageAlt, 2, 240, safeTitle),
    active: Boolean(act.active),
  };
  if (FIREBASE_AUTH_ONLY) {
    localSetDoc('activities', id, { ...docData, updatedAt: new Date().toISOString() });
    return;
  }
  try {
    await setDoc(doc(db, 'activities', id), {
      ...docData,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `activities/${id}`);
  }
}

export async function deleteActivity(id: string): Promise<void> {
  if (FIREBASE_AUTH_ONLY) {
    localDeleteDoc('activities', id);
    return;
  }
  try {
    await deleteDoc(doc(db, 'activities', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `activities/${id}`);
  }
}

export async function saveDestination(dest: AdminDestination): Promise<void> {
  const id = sanitizeId(dest.id);
  const safeName = clampMinStr(dest.name, 2, 100, 'Sri Lanka Region');
  const docData: Record<string, unknown> = {
    id,
    name: safeName,
    region: clampMinStr(dest.region, 2, 100, 'Sri Lanka'),
    category: dest.category,
    coordinates: clampMinStr(dest.coordinates, 2, 80, '07.2906° N, 80.6337° E'),
    elevationOrCoast: clampMinStr(dest.elevationOrCoast, 2, 80, 'Private Sanctuary'),
    bestSeason: clampMinStr(dest.bestSeason, 2, 80, 'Year-Round'),
    tagline: clampMinStr(dest.tagline, 2, 200, 'Secluded enclave in Sri Lanka.'),
    description: clampMinStr(
      dest.description,
      2,
      700,
      'Handpicked regional sanctuary with private villa access.',
    ),
    highlights: safeNonEmptyList(dest.highlights, 10, 140, ['Private curation']),
    stayStyle: clampMinStr(dest.stayStyle, 2, 140, 'Private architectural villa'),
    image: clampStr(dest.image, 500),
    imageAlt: clampMinStr(dest.imageAlt, 2, 240, safeName),
    svgContourType:
      dest.svgContourType === 'highlands' || dest.svgContourType === 'ocean'
        ? dest.svgContourType
        : 'none',
    recommendedNights: Math.max(1, Math.min(14, Number(dest.recommendedNights) || 2)),
    nightlyEstateUsd: Math.max(50, Math.min(20000, Number(dest.nightlyEstateUsd) || 450)),
    lat: Math.max(5.5, Math.min(10.5, Number(dest.lat) || 7.29)),
    lng: Math.max(79.4, Math.min(82.2, Number(dest.lng) || 80.63)),
    active: Boolean(dest.active),
  };
  if (FIREBASE_AUTH_ONLY) {
    localSetDoc('destinations', id, { ...docData, updatedAt: new Date().toISOString() });
    return;
  }
  try {
    await setDoc(doc(db, 'destinations', id), {
      ...docData,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `destinations/${id}`);
  }
}

export async function deleteDestination(id: string): Promise<void> {
  if (FIREBASE_AUTH_ONLY) {
    localDeleteDoc('destinations', id);
    return;
  }
  try {
    await deleteDoc(doc(db, 'destinations', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `destinations/${id}`);
  }
}

export async function savePricingSiteConfig(config: CatalogConfig): Promise<void> {
  const docData: Record<string, unknown> = {
    configType: 'pricing',
    roundTripDiscountRate: Math.max(
      0,
      Math.min(0.5, Number(config.transfer.roundTripDiscountRate) || 0),
    ),
    baseLogisticsPerDayUsd: Math.max(
      0,
      Math.min(5000, Number(config.tourBuilder.baseLogisticsPerDayUsd) || 0),
    ),
    additionalGuestPerNightUsd: Math.max(
      0,
      Math.min(5000, Number(config.tourBuilder.additionalGuestPerNightUsd) || 0),
    ),
    accommodationTiers: config.tourBuilder.accommodationTiers.slice(0, 6),
    transportOptions: config.tourBuilder.transportOptions.slice(0, 6),
  };
  if (FIREBASE_AUTH_ONLY) {
    localSetDoc('siteConfig', 'pricing', { ...docData, updatedAt: new Date().toISOString() });
    return;
  }
  try {
    await setDoc(doc(db, 'siteConfig', 'pricing'), {
      ...docData,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'siteConfig/pricing');
  }
}

export async function saveContentSiteConfig(content: SiteContentConfig): Promise<void> {
  const docData: Record<string, unknown> = {
    configType: 'content',
    heroEyebrow: clampMinStr(content.heroEyebrow, 2, 120, DEFAULT_SITE_CONTENT.heroEyebrow),
    heroTitle: clampMinStr(content.heroTitle, 2, 180, DEFAULT_SITE_CONTENT.heroTitle),
    heroSubtitle: clampMinStr(content.heroSubtitle, 2, 400, DEFAULT_SITE_CONTENT.heroSubtitle),
    aboutTitle: clampMinStr(content.aboutTitle, 2, 180, DEFAULT_SITE_CONTENT.aboutTitle),
    aboutSubtitle: clampMinStr(content.aboutSubtitle, 2, 500, DEFAULT_SITE_CONTENT.aboutSubtitle),
    conciergeEmail: clampStr(content.conciergeEmail, 140),
    conciergePhone: clampStr(content.conciergePhone, 60),
    conciergeWhatsapp: clampStr(content.conciergeWhatsapp, 60),
    officeAddress: clampStr(content.officeAddress, 200),
    brandLogoUrl: clampStr(
      content.brandLogoUrl || DEFAULT_BRAND_LOGO,
      1000,
      DEFAULT_BRAND_LOGO,
    ),
    activeOccasionId: clampStr(
      content.activeOccasionId || content.seasonalMode || 'default',
      100,
      'default',
    ),
    occasionDisplayMode:
      content.occasionDisplayMode === 'subtle' ? 'subtle' : 'full',
    seasonalMode: clampStr(
      content.activeOccasionId || content.seasonalMode || 'default',
      100,
      'default',
    ),
    seasonalModeEnabled: content.seasonalModeEnabled !== false,
    seasonalAutoSchedule: Boolean(content.seasonalAutoSchedule),
    seasonalEffectsEnabled: content.seasonalEffectsEnabled !== false,
    seasonalSpotlightEnabled: content.seasonalSpotlightEnabled !== false,
    seasonalBannerText: clampStr(content.seasonalBannerText, 200, ''),
    googleReviewsUrl: clampStr(content.googleReviewsUrl, 500, ''),
    googlePlaceId: clampStr(content.googlePlaceId, 140, ''),
    tripadvisorReviewsUrl: clampStr(content.tripadvisorReviewsUrl, 500, ''),
  };
  if (FIREBASE_AUTH_ONLY) {
    localSetDoc('siteConfig', 'content', { ...docData, updatedAt: new Date().toISOString() });
    return;
  }
  try {
    await setDoc(doc(db, 'siteConfig', 'content'), {
      ...docData,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'siteConfig/content');
  }
}

export async function saveSeoSiteConfig(seo: SiteSeoConfig): Promise<void> {
  const docData: Record<string, unknown> = {
    configType: 'seo',
    seoTitle: clampStr(seo.seoTitle, 160),
    seoDescription: clampStr(seo.seoDescription, 360),
    canonicalBaseUrl: clampStr(seo.canonicalBaseUrl, 300),
    ogImageUrl: clampStr(seo.ogImageUrl, 1000),
    keywords: clampStr(seo.keywords, 400),
    googleAnalyticsId: clampStr(seo.googleAnalyticsId, 60),
    googleSearchConsoleMeta: clampStr(seo.googleSearchConsoleMeta, 160),
    businessName: clampStr(seo.businessName, 120),
    businessLegalName: clampStr(seo.businessLegalName, 160),
    businessCountry: clampStr(seo.businessCountry, 80),
  };
  if (FIREBASE_AUTH_ONLY) {
    localSetDoc('siteConfig', 'seo', { ...docData, updatedAt: new Date().toISOString() });
    return;
  }
  try {
    await setDoc(doc(db, 'siteConfig', 'seo'), {
      ...docData,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'siteConfig/seo');
  }
}

export async function savePoliciesSiteConfig(policies: SitePoliciesConfig): Promise<void> {
  const docData: Record<string, unknown> = {
    configType: 'policies',
    privacyPolicy: clampStr(policies.privacyPolicy, 12000),
    termsConditions: clampStr(policies.termsConditions, 12000),
    bookingPolicy: clampStr(policies.bookingPolicy, 12000),
    cancellationPolicy: clampStr(policies.cancellationPolicy, 12000),
    refundPolicy: clampStr(policies.refundPolicy, 12000),
    paymentPolicy: clampStr(policies.paymentPolicy, 12000),
    cookiePolicy: clampStr(policies.cookiePolicy, 12000),
    policyUpdatedLabel: clampStr(policies.policyUpdatedLabel, 80),
  };
  if (FIREBASE_AUTH_ONLY) {
    localSetDoc('siteConfig', 'policies', { ...docData, updatedAt: new Date().toISOString() });
    return;
  }
  try {
    await setDoc(doc(db, 'siteConfig', 'policies'), {
      ...docData,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'siteConfig/policies');
  }
}

// ---------------------------------------------------------------------------
// Special Occasion Studio Persistence (Drafts, Publish, Custom Themes, Restore)
// ---------------------------------------------------------------------------
export async function fetchAllOccasionThemesAdmin(): Promise<OccasionThemeStudioRecord[]> {
  if (FIREBASE_AUTH_ONLY) {
    const rawList = localListDocs<{
      id: string;
      name: string;
      category: SpecialOccasionTheme['category'];
      isCustom: boolean;
      published: boolean;
      hasUnpublishedChanges: boolean;
      publishedJson: string;
      draftJson: string;
      createdAt?: unknown;
      updatedAt?: unknown;
    }>('specialOccasionThemes');
    const list: OccasionThemeStudioRecord[] = [];
    for (const raw of rawList) {
      try {
        list.push({
          id: raw.id,
          name: raw.name,
          category: raw.category,
          isCustom: Boolean(raw.isCustom),
          published: Boolean(raw.published),
          hasUnpublishedChanges: Boolean(raw.hasUnpublishedChanges),
          publishedTheme: JSON.parse(raw.publishedJson) as SpecialOccasionTheme,
          draftTheme: JSON.parse(raw.draftJson) as SpecialOccasionTheme,
          createdAt: raw.createdAt,
          updatedAt: raw.updatedAt,
        });
      } catch {
        // Ignore corrupted local theme entry
      }
    }
    return list;
  }
  try {
    const snap = await getDocs(
      query(collection(db, 'specialOccasionThemes'), limit(100)),
    );
    const list: OccasionThemeStudioRecord[] = [];
    for (const docSnap of snap.docs) {
      const raw = docSnap.data() as {
        id: string;
        name: string;
        category: SpecialOccasionTheme['category'];
        isCustom: boolean;
        published: boolean;
        hasUnpublishedChanges: boolean;
        publishedJson: string;
        draftJson: string;
        createdAt?: unknown;
        updatedAt?: unknown;
      };
      try {
        const publishedTheme = JSON.parse(raw.publishedJson) as SpecialOccasionTheme;
        const draftTheme = JSON.parse(raw.draftJson) as SpecialOccasionTheme;
        list.push({
          id: raw.id,
          name: raw.name,
          category: raw.category,
          isCustom: Boolean(raw.isCustom),
          published: Boolean(raw.published),
          hasUnpublishedChanges: Boolean(raw.hasUnpublishedChanges),
          publishedTheme,
          draftTheme,
          createdAt: raw.createdAt,
          updatedAt: raw.updatedAt,
        });
      } catch {
        // Ignore corrupted doc
      }
    }
    return list;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'specialOccasionThemes');
  }
}

export async function saveOccasionThemeStudio(
  theme: SpecialOccasionTheme,
  opts: { publishNow: boolean },
): Promise<void> {
  const id = sanitizeId(theme.id);
  const cleanTheme: SpecialOccasionTheme = {
    ...theme,
    id,
    published: opts.publishNow ? true : Boolean(theme.published),
    hasUnpublishedChanges: !opts.publishNow,
  };
  const draftJson = JSON.stringify(cleanTheme).slice(0, 23800);
  const safeThemeName = clampMinStr(cleanTheme.name, 2, 120, 'Custom Occasion');

  if (FIREBASE_AUTH_ONLY) {
    const prev = localGetDoc<{ publishedJson?: string; published?: boolean; createdAt?: string }>(
      'specialOccasionThemes',
      id,
    );
    let publishedJson = draftJson;
    let isPublished = opts.publishNow;
    if (!opts.publishNow && prev?.publishedJson) {
      publishedJson = prev.publishedJson;
      isPublished = Boolean(prev.published);
    } else if (!opts.publishNow && id in BUILTIN_OCCASION_THEMES) {
      const base = BUILTIN_OCCASION_THEMES[id as keyof typeof BUILTIN_OCCASION_THEMES];
      publishedJson = JSON.stringify(base).slice(0, 23800);
    }
    const nowIso = new Date().toISOString();
    localSetDoc('specialOccasionThemes', id, {
      id,
      name: safeThemeName,
      category: cleanTheme.category,
      isCustom: Boolean(cleanTheme.isCustom || !(id in BUILTIN_OCCASION_THEMES)),
      published: isPublished,
      hasUnpublishedChanges: !opts.publishNow,
      publishedJson,
      draftJson,
      createdAt: prev?.createdAt || nowIso,
      updatedAt: nowIso,
    });
    return;
  }

  const docRef = doc(db, 'specialOccasionThemes', id);
  const existing = await getDoc(docRef);

  let publishedJson = draftJson;
  let isPublished = opts.publishNow;
  if (!opts.publishNow && existing.exists()) {
    const prev = existing.data() as { publishedJson?: string; published?: boolean };
    if (prev.publishedJson) publishedJson = prev.publishedJson;
    isPublished = Boolean(prev.published);
  } else if (!opts.publishNow && id in BUILTIN_OCCASION_THEMES) {
    const base = BUILTIN_OCCASION_THEMES[id as keyof typeof BUILTIN_OCCASION_THEMES];
    publishedJson = JSON.stringify(base).slice(0, 23800);
  }

  try {
    if (existing.exists()) {
      await updateDoc(docRef, {
        name: safeThemeName,
        category: cleanTheme.category,
        published: isPublished,
        hasUnpublishedChanges: !opts.publishNow,
        publishedJson,
        draftJson,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        id,
        name: safeThemeName,
        category: cleanTheme.category,
        isCustom: Boolean(cleanTheme.isCustom || !(id in BUILTIN_OCCASION_THEMES)),
        published: isPublished,
        hasUnpublishedChanges: !opts.publishNow,
        publishedJson,
        draftJson,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `specialOccasionThemes/${id}`);
  }
}

export async function publishOccasionThemeById(themeId: string): Promise<void> {
  const id = sanitizeId(themeId);
  if (FIREBASE_AUTH_ONLY) {
    const raw = localGetDoc<{ draftJson?: string }>('specialOccasionThemes', id);
    if (!raw) return;
    let nextJson = raw.draftJson || '{}';
    try {
      if (raw.draftJson) {
        const parsed = JSON.parse(raw.draftJson) as SpecialOccasionTheme;
        parsed.published = true;
        parsed.hasUnpublishedChanges = false;
        nextJson = JSON.stringify(parsed).slice(0, 23800);
      }
    } catch {
      // Keep draft JSON as-is
    }
    localUpdateDoc('specialOccasionThemes', id, {
      published: true,
      hasUnpublishedChanges: false,
      publishedJson: nextJson,
      draftJson: nextJson,
      updatedAt: new Date().toISOString(),
    });
    return;
  }
  const docRef = doc(db, 'specialOccasionThemes', id);
  const existing = await getDoc(docRef);
  if (!existing.exists()) return;
  const raw = existing.data() as { draftJson?: string; name?: string };
  let parsed: SpecialOccasionTheme | null = null;
  try {
    if (raw.draftJson) {
      parsed = JSON.parse(raw.draftJson) as SpecialOccasionTheme;
      parsed.published = true;
      parsed.hasUnpublishedChanges = false;
    }
  } catch {
    parsed = null;
  }
  const nextJson = parsed ? JSON.stringify(parsed).slice(0, 23800) : raw.draftJson || '{}';
  try {
    await updateDoc(docRef, {
      published: true,
      hasUnpublishedChanges: false,
      publishedJson: nextJson,
      draftJson: nextJson,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `specialOccasionThemes/${id}`);
  }
}

export async function deleteOccasionThemeAdmin(themeId: string): Promise<void> {
  if (FIREBASE_AUTH_ONLY) {
    localDeleteDoc('specialOccasionThemes', themeId);
    return;
  }
  try {
    await deleteDoc(doc(db, 'specialOccasionThemes', themeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `specialOccasionThemes/${themeId}`);
  }
}

export async function activateOccasionOnSite(params: {
  siteContent: SiteContentConfig;
  occasionId: string;
  displayMode: OccasionDisplayMode;
}): Promise<void> {
  const isDefault = params.occasionId === 'default';
  await saveContentSiteConfig({
    ...params.siteContent,
    activeOccasionId: params.occasionId,
    seasonalMode: params.occasionId,
    occasionDisplayMode: params.displayMode,
    seasonalModeEnabled: !isDefault,
    seasonalAutoSchedule: false,
  });
}

export async function restoreOriginalWebsiteDesign(
  siteContent: SiteContentConfig,
): Promise<void> {
  await saveContentSiteConfig({
    ...siteContent,
    activeOccasionId: 'default',
    seasonalMode: 'default',
    seasonalModeEnabled: false,
    seasonalAutoSchedule: false,
    seasonalBannerText: '',
  });
}

export async function saveMediaAsset(
  asset: Omit<MediaAssetRecord, 'createdAt' | 'updatedAt'>,
): Promise<void> {
  const id = sanitizeId(asset.id);
  const safeTitle = clampMinStr(asset.title, 2, 120, 'Media Asset');
  const docData: Record<string, unknown> = {
    id,
    title: safeTitle,
    category: asset.category,
    url: clampMinStr(asset.url, 5, 1000, DEFAULT_BRAND_LOGO),
    storagePath: clampStr(asset.storagePath, 350),
    altText: clampMinStr(asset.altText, 2, 240, safeTitle),
    mimeType: clampMinStr(asset.mimeType, 3, 80, 'image/jpeg'),
    sizeBytes: Math.max(0, Math.min(52428800, Number(asset.sizeBytes) || 0)),
    uploadedBy: clampMinStr(asset.uploadedBy, 2, 128, 'admin'),
  };
  if (FIREBASE_AUTH_ONLY) {
    const nowIso = new Date().toISOString();
    localSetDoc('mediaAssets', id, {
      ...docData,
      url: (asset.url || DEFAULT_BRAND_LOGO).trim(),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    return;
  }
  try {
    await setDoc(doc(db, 'mediaAssets', id), {
      ...docData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `mediaAssets/${id}`);
  }
}

export async function updateMediaAsset(
  id: string,
  updates: Partial<Pick<MediaAssetRecord, 'title' | 'category' | 'url' | 'storagePath' | 'altText' | 'mimeType' | 'sizeBytes'>>,
): Promise<void> {
  const payload: Record<string, unknown> = {};
  if (updates.title !== undefined) {
    payload.title = clampMinStr(updates.title, 2, 120, 'Media Asset');
  }
  if (updates.category !== undefined) payload.category = updates.category;
  if (updates.url !== undefined) {
    payload.url = FIREBASE_AUTH_ONLY
      ? updates.url.trim() || DEFAULT_BRAND_LOGO
      : clampMinStr(updates.url, 5, 1000, DEFAULT_BRAND_LOGO);
  }
  if (updates.storagePath !== undefined) payload.storagePath = clampStr(updates.storagePath, 350);
  if (updates.altText !== undefined) {
    payload.altText = clampMinStr(updates.altText, 2, 240, 'ISLE OF CEYLON asset');
  }
  if (updates.mimeType !== undefined) {
    payload.mimeType = clampMinStr(updates.mimeType, 3, 80, 'image/jpeg');
  }
  if (updates.sizeBytes !== undefined) {
    payload.sizeBytes = Math.max(0, Math.min(52428800, Number(updates.sizeBytes) || 0));
  }
  if (FIREBASE_AUTH_ONLY) {
    localUpdateDoc('mediaAssets', id, { ...payload, updatedAt: new Date().toISOString() });
    return;
  }
  try {
    await updateDoc(doc(db, 'mediaAssets', id), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `mediaAssets/${id}`);
  }
}

export async function deleteMediaAsset(id: string): Promise<void> {
  if (FIREBASE_AUTH_ONLY) {
    localDeleteDoc('mediaAssets', id);
    return;
  }
  try {
    await deleteDoc(doc(db, 'mediaAssets', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `mediaAssets/${id}`);
  }
}

export async function updateBookingAdmin(
  bookingId: string,
  updates: {
    status: BookingStatus;
    referenceCode?: string;
    notes?: string;
    internalNotes?: string;
    totalUsd?: number;
    currencyCode?: SupportedCurrency;
    customerId?: string;
    paymentStatus?: PaymentStatus;
    paymentMethod?: PaymentMethod;
    paymentReference?: string;
    amountPaidUsd?: number;
    refundAmountUsd?: number;
    refundNotes?: string;
    assignedDriverName?: string;
    assignedDriverPhone?: string;
    assignedVehiclePlate?: string;
    statusHistory?: BookingStatusHistoryEntry[];
    communicationLogs?: BookingCommunicationEntry[];
    notificationLogs?: BookingNotificationEntry[];
  },
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      status: updates.status,
      updatedAt: serverTimestamp(),
    };
    if (updates.notes !== undefined) payload.notes = clampStr(updates.notes, 1000);
    if (updates.internalNotes !== undefined) {
      payload.internalNotes = clampStr(updates.internalNotes, 1000);
    }
    if (updates.totalUsd !== undefined) {
      payload.totalUsd = safeFiniteInt(updates.totalUsd, 0, 0, 500000);
    }
    if (updates.currencyCode !== undefined) {
      payload.currencyCode = updates.currencyCode;
    }
    if (updates.customerId !== undefined) {
      payload.customerId = clampStr(updates.customerId, 120);
    }
    if (updates.paymentStatus !== undefined) payload.paymentStatus = updates.paymentStatus;
    if (updates.paymentMethod !== undefined) payload.paymentMethod = updates.paymentMethod;
    if (updates.paymentReference !== undefined) {
      payload.paymentReference = clampStr(updates.paymentReference, 120);
    }
    if (updates.amountPaidUsd !== undefined) {
      payload.amountPaidUsd = safeFiniteInt(updates.amountPaidUsd, 0, 0, 500000);
    }
    if (updates.refundAmountUsd !== undefined) {
      payload.refundAmountUsd = safeFiniteInt(updates.refundAmountUsd, 0, 0, 500000);
    }
    if (updates.refundNotes !== undefined) {
      payload.refundNotes = clampStr(updates.refundNotes, 400);
    }
    if (updates.assignedDriverName !== undefined) {
      payload.assignedDriverName = clampStr(updates.assignedDriverName, 100);
    }
    if (updates.assignedDriverPhone !== undefined) {
      payload.assignedDriverPhone = clampStr(updates.assignedDriverPhone, 40);
    }
    if (updates.assignedVehiclePlate !== undefined) {
      payload.assignedVehiclePlate = clampStr(updates.assignedVehiclePlate, 60);
    }
    if (updates.statusHistory !== undefined) {
      payload.statusHistory = updates.statusHistory.slice(-25);
    }
    if (updates.communicationLogs !== undefined) {
      payload.communicationLogs = updates.communicationLogs.slice(-30);
    }
    if (updates.notificationLogs !== undefined) {
      payload.notificationLogs = updates.notificationLogs.slice(-30);
    }

    if (FIREBASE_AUTH_ONLY) {
      const nowIso = new Date().toISOString();
      localUpdateDoc('bookings', bookingId, { ...payload, updatedAt: nowIso });
      if (updates.referenceCode) {
        const cleanRef = updates.referenceCode
          .trim()
          .replace(/[^a-zA-Z0-9_-]/g, '')
          .toUpperCase();
        if (cleanRef && localGetDoc('bookingPublicStatus', cleanRef)) {
          const trackerUpdates: Record<string, unknown> = {
            status: updates.status,
            updatedAt: nowIso,
          };
          if (updates.totalUsd !== undefined) {
            trackerUpdates.totalUsd = safeFiniteInt(updates.totalUsd, 0, 0, 500000);
          }
          if (updates.currencyCode !== undefined) {
            trackerUpdates.currencyCode = updates.currencyCode;
          }
          if (updates.paymentStatus !== undefined) {
            trackerUpdates.paymentStatus = updates.paymentStatus;
          }
          if (updates.amountPaidUsd !== undefined) {
            trackerUpdates.amountPaidUsd = safeFiniteInt(updates.amountPaidUsd, 0, 0, 500000);
          }
          if (updates.assignedDriverName !== undefined) {
            const firstPart = updates.assignedDriverName.trim().split(/\s+/)[0] || '';
            const vehiclePart = updates.assignedVehiclePlate?.trim() || '';
            trackerUpdates.assignedDriverLabel = clampStr(
              [firstPart, vehiclePart].filter(Boolean).join(' · '),
              100,
            );
          }
          if (updates.statusHistory !== undefined) {
            trackerUpdates.statusHistory = updates.statusHistory.slice(-25);
          }
          localUpdateDoc('bookingPublicStatus', cleanRef, trackerUpdates);
        }
      }
      return;
    }

    await updateDoc(doc(db, 'bookings', bookingId), payload);

    // Sync public PII-free tracker if present
    if (updates.referenceCode) {
      const cleanRef = updates.referenceCode
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .toUpperCase();
      if (cleanRef) {
        const trackerRef = doc(db, 'bookingPublicStatus', cleanRef);
        const trackerSnap = await getDoc(trackerRef);
        if (trackerSnap.exists()) {
          const trackerUpdates: Record<string, unknown> = {
            status: updates.status,
            updatedAt: serverTimestamp(),
          };
          if (updates.totalUsd !== undefined) {
            trackerUpdates.totalUsd = safeFiniteInt(updates.totalUsd, 0, 0, 500000);
          }
          if (updates.currencyCode !== undefined) {
            trackerUpdates.currencyCode = updates.currencyCode;
          }
          if (updates.paymentStatus !== undefined) {
            trackerUpdates.paymentStatus = updates.paymentStatus;
          }
          if (updates.amountPaidUsd !== undefined) {
            trackerUpdates.amountPaidUsd = safeFiniteInt(updates.amountPaidUsd, 0, 0, 500000);
          }
          if (updates.assignedDriverName !== undefined) {
            const firstPart = updates.assignedDriverName.trim().split(/\s+/)[0] || '';
            const vehiclePart = updates.assignedVehiclePlate?.trim() || '';
            trackerUpdates.assignedDriverLabel = clampStr(
              [firstPart, vehiclePart].filter(Boolean).join(' · '),
              100,
            );
          }
          if (updates.statusHistory !== undefined) {
            trackerUpdates.statusHistory = updates.statusHistory.slice(-25);
          }
          await updateDoc(trackerRef, trackerUpdates);
        }
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `bookings/${bookingId}`);
  }
}

export async function deleteBookingAdmin(bookingId: string): Promise<void> {
  if (FIREBASE_AUTH_ONLY) {
    localDeleteDoc('bookings', bookingId);
    return;
  }
  try {
    await deleteDoc(doc(db, 'bookings', bookingId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `bookings/${bookingId}`);
  }
}

export async function fetchBookingRequestsAdmin(): Promise<BookingRequestDoc[]> {
  if (FIREBASE_AUTH_ONLY) {
    return localListDocs<BookingRequestDoc>('bookingRequests', true);
  }
  try {
    const snap = await getDocs(
      query(collection(db, 'bookingRequests'), orderBy('createdAt', 'desc'), limit(80)),
    );
    return snap.docs.map((d) => d.data() as BookingRequestDoc);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'bookingRequests');
  }
}

export async function updateBookingRequestAdmin(
  reqId: string,
  updates: { status: BookingRequestDoc['status']; adminNote?: string },
): Promise<void> {
  if (FIREBASE_AUTH_ONLY) {
    localUpdateDoc('bookingRequests', reqId, {
      status: updates.status,
      adminNote: clampStr(updates.adminNote, 400),
      updatedAt: new Date().toISOString(),
    });
    return;
  }
  try {
    await updateDoc(doc(db, 'bookingRequests', reqId), {
      status: updates.status,
      adminNote: clampStr(updates.adminNote, 400),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `bookingRequests/${reqId}`);
  }
}

export async function fetchAdminActivityLogs(maxItems = 80): Promise<AdminActivityLogRecord[]> {
  if (FIREBASE_AUTH_ONLY) {
    return localListDocs<AdminActivityLogRecord>('adminLogs', true).slice(0, maxItems);
  }
  try {
    const snap = await getDocs(
      query(collection(db, 'adminLogs'), orderBy('createdAt', 'desc'), limit(maxItems)),
    );
    return snap.docs.map((d) => d.data() as AdminActivityLogRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'adminLogs');
  }
}

export async function logAdminActivity(input: {
  actorUid: string;
  actorEmail: string;
  action: string;
  targetId?: string;
  summary: string;
}): Promise<void> {
  const id = sanitizeId(`log-${Date.now()}-${Math.floor(Math.random() * 1000)}`);
  if (FIREBASE_AUTH_ONLY) {
    localSetDoc('adminLogs', id, {
      id,
      actorUid: clampStr(input.actorUid, 128, 'admin'),
      actorEmail: clampStr(input.actorEmail, 160, 'admin@isleofceylon.lk'),
      action: clampStr(input.action, 80, 'admin_action'),
      targetId: clampStr(input.targetId, 120),
      summary: clampStr(input.summary, 400, 'Admin action recorded'),
      createdAt: new Date().toISOString(),
    });
    return;
  }
  try {
    await setDoc(doc(db, 'adminLogs', id), {
      id,
      actorUid: clampStr(input.actorUid, 128, 'admin'),
      actorEmail: clampStr(input.actorEmail, 160, 'admin@isleofceylon.lk'),
      action: clampStr(input.action, 80, 'admin_action'),
      targetId: clampStr(input.targetId, 120),
      summary: clampStr(input.summary, 400, 'Admin action recorded'),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Audit logging must not crash primary admin workflow if throttled
  }
}

export async function saveCustomerAdmin(customer: CustomerRecord): Promise<void> {
  const id = sanitizeId(customer.id);
  const safeName = clampMinStr(customer.fullName, 2, 120, 'Guest Traveler');
  const safeEmail = clampMinStr(customer.email, 5, 160, 'guest@example.com');
  if (FIREBASE_AUTH_ONLY) {
    const existing = localGetDoc<{ createdAt?: string }>('customers', id);
    const nowIso = new Date().toISOString();
    localSetDoc('customers', id, {
      id,
      fullName: safeName,
      email: safeEmail,
      phone: clampStr(customer.phone, 40),
      country: clampStr(customer.country, 80),
      preferredCurrency: customer.preferredCurrency,
      vipTier: customer.vipTier,
      bookingsCount: Math.max(0, Math.min(1000, Number(customer.bookingsCount) || 0)),
      lifetimeValueUsd: Math.max(
        0,
        Math.min(5000000, Number(customer.lifetimeValueUsd) || 0),
      ),
      notes: clampStr(customer.notes, 600),
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    });
    return;
  }
  const existing = await getDoc(doc(db, 'customers', id));
  try {
    if (existing.exists()) {
      await updateDoc(doc(db, 'customers', id), {
        fullName: safeName,
        email: safeEmail,
        phone: clampStr(customer.phone, 40),
        country: clampStr(customer.country, 80),
        preferredCurrency: customer.preferredCurrency,
        vipTier: customer.vipTier,
        bookingsCount: Math.max(0, Math.min(1000, Number(customer.bookingsCount) || 0)),
        lifetimeValueUsd: Math.max(
          0,
          Math.min(5000000, Number(customer.lifetimeValueUsd) || 0),
        ),
        notes: clampStr(customer.notes, 600),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'customers', id), {
        id,
        fullName: safeName,
        email: safeEmail,
        phone: clampStr(customer.phone, 40),
        country: clampStr(customer.country, 80),
        preferredCurrency: customer.preferredCurrency,
        vipTier: customer.vipTier,
        bookingsCount: Math.max(0, Math.min(1000, Number(customer.bookingsCount) || 0)),
        lifetimeValueUsd: Math.max(
          0,
          Math.min(5000000, Number(customer.lifetimeValueUsd) || 0),
        ),
        notes: clampStr(customer.notes, 600),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `customers/${id}`);
  }
}

export async function deleteCustomerAdmin(customerId: string): Promise<void> {
  if (FIREBASE_AUTH_ONLY) {
    localDeleteDoc('customers', customerId);
    return;
  }
  try {
    await deleteDoc(doc(db, 'customers', customerId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `customers/${customerId}`);
  }
}

export async function saveAdminOperationalSettings(
  settings: AdminOperationalSettings,
): Promise<void> {
  const docData: Record<string, unknown> = {
    id: 'operations',
    defaultCurrency: settings.defaultCurrency,
    exchangeMarkupPercent: Math.max(
      0,
      Math.min(25, Number(settings.exchangeMarkupPercent) || 0),
    ),
    emailNotificationsEnabled: Boolean(settings.emailNotificationsEnabled),
    alertRecipientEmail: clampStr(settings.alertRecipientEmail, 160),
    whatsappNotificationsEnabled: Boolean(settings.whatsappNotificationsEnabled),
    whatsappBusinessNumber: clampStr(settings.whatsappBusinessNumber, 40),
    autoReplyTemplate: clampStr(settings.autoReplyTemplate, 500),
  };
  if (FIREBASE_AUTH_ONLY) {
    localSetDoc('adminSettings', 'operations', {
      ...docData,
      updatedAt: new Date().toISOString(),
    });
    return;
  }
  try {
    await setDoc(doc(db, 'adminSettings', 'operations'), {
      ...docData,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'adminSettings/operations');
  }
}

export async function saveAdminTeamMember(member: AdminProfile): Promise<void> {
  const uid = member.uid.trim();
  const safeDisplayName = clampMinStr(member.displayName, 2, 100, 'Concierge Admin');
  const safeEmail = clampMinStr(member.email, 5, 160, 'admin@isleofceylon.lk');
  if (FIREBASE_AUTH_ONLY) {
    const existing = localGetDoc<{ createdAt?: string }>('admins', uid);
    const nowIso = new Date().toISOString();
    localSetDoc('admins', uid, {
      uid,
      email: safeEmail,
      displayName: safeDisplayName,
      role: member.role,
      status: member.status,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    });
    return;
  }
  const existing = await getDoc(doc(db, 'admins', uid));
  try {
    if (existing.exists()) {
      await updateDoc(doc(db, 'admins', uid), {
        displayName: safeDisplayName,
        role: member.role,
        status: member.status,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'admins', uid), {
        uid,
        email: safeEmail,
        displayName: safeDisplayName,
        role: member.role,
        status: member.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `admins/${uid}`);
  }
}

export async function removeAdminTeamMember(uid: string): Promise<void> {
  if (FIREBASE_AUTH_ONLY) {
    localDeleteDoc('admins', uid);
    return;
  }
  try {
    await deleteDoc(doc(db, 'admins', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `admins/${uid}`);
  }
}
