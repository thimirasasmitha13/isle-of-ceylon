import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number.parseInt(process.env.PORT || '', 10) || 3000;
const distDir = path.resolve(__dirname, 'dist');
const hasBuiltDist = fs.existsSync(path.join(distDir, 'index.html'));
const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  (process.env.NODE_ENV !== 'development' && hasBuiltDist);

// Load Firebase web config for Identity Toolkit token lookup (no private IAM secrets required)
const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = fs.existsSync(firebaseConfigPath)
  ? (JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8')) as {
      apiKey?: string;
      projectId?: string;
      firestoreDatabaseId?: string;
    })
  : {};

const BOOTSTRAPPED_OWNER_EMAIL = 'thimirasasmitha13@gmail.com';
const UPLOADS_DIR = path.resolve(__dirname, 'public', 'uploads');
try {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
} catch {
  // Continue cleanly if filesystem is read-only during startup
}

// ---------------------------------------------------------------------------
// Currency Exchange Cache (Base: USD)
// ---------------------------------------------------------------------------
interface CachedRatesPayload {
  base: 'USD';
  rates: Record<string, number>;
  source: 'live' | 'cached' | 'fallback';
  updatedAt: string;
  fetchedAtMs: number;
}

const FALLBACK_RATES: Record<string, number> = {
  USD: 1,
  LKR: 298.5,
  EUR: 0.92,
  GBP: 0.79,
  AUD: 1.54,
  SGD: 1.34,
  AED: 3.67,
};

let currencyCache: CachedRatesPayload | null = null;
const CURRENCY_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

async function fetchLiveExchangeRates(): Promise<CachedRatesPayload> {
  const now = Date.now();
  if (currencyCache && now - currencyCache.fetchedAtMs < CURRENCY_CACHE_TTL_MS) {
    return { ...currencyCache, source: 'cached' };
  }

  const supportedCodes = Object.keys(FALLBACK_RATES);
  const endpoints = [
    'https://open.er-api.com/v6/latest/USD',
    'https://api.frankfurter.app/latest?from=USD',
  ];

  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, {
        signal: AbortSignal.timeout(4500),
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) continue;
      const json = (await response.json()) as {
        rates?: Record<string, number>;
        time_last_update_utc?: string;
      };
      if (json.rates && typeof json.rates === 'object') {
        const filtered: Record<string, number> = { USD: 1 };
        for (const code of supportedCodes) {
          const val = json.rates[code];
          filtered[code] =
            typeof val === 'number' && Number.isFinite(val) && val > 0
              ? Number(val.toFixed(4))
              : FALLBACK_RATES[code];
        }
        currencyCache = {
          base: 'USD',
          rates: filtered,
          source: 'live',
          updatedAt: new Date().toISOString(),
          fetchedAtMs: now,
        };
        return currencyCache;
      }
    } catch {
      // Try next FX provider or fall back gracefully
    }
  }

  return {
    base: 'USD',
    rates: { ...FALLBACK_RATES },
    source: 'fallback',
    updatedAt: new Date().toISOString(),
    fetchedAtMs: now,
  };
}

// ---------------------------------------------------------------------------
// Live Reviews Fetcher & Cache (Google & Tripadvisor — Strictly Allowlisted)
// ---------------------------------------------------------------------------
interface LiveReviewEntry {
  id: string;
  authorName: string;
  authorAvatarUrl?: string;
  rating: number;
  relativeTime: string;
  publishedAt: string;
  text: string;
  title?: string;
  sourceUrl?: string;
}

interface PlatformReviewsResult {
  platform: 'google' | 'tripadvisor';
  linked: boolean;
  status: 'unlinked' | 'live' | 'summary-only' | 'external-link-only' | 'invalid-url';
  profileUrl: string;
  placeName: string;
  rating: number | null;
  reviewCount: number | null;
  reviews: LiveReviewEntry[];
  statusNote: string;
  updatedAt: string;
}

interface LiveReviewsBundle {
  google: PlatformReviewsResult;
  tripadvisor: PlatformReviewsResult;
  cached: boolean;
  updatedAt: string;
}

const REVIEWS_CACHE_TTL_MS = 15 * 60 * 1000;
const reviewsCache = new Map<string, { expiresAt: number; data: LiveReviewsBundle }>();

function isDisallowedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === '[::1]' ||
    lower.includes(':')
  ) {
    return true;
  }
  // Block raw IPv4 addresses (public or private) — only named domain allowlists allowed
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(lower)) {
    return true;
  }
  return false;
}

function validateAllowedReviewUrl(
  rawUrl: string,
  platform: 'google' | 'tripadvisor',
): URL | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.username || parsed.password) return null;

  const host = parsed.hostname.toLowerCase();
  if (!host || isDisallowedHostname(host)) return null;

  if (platform === 'google') {
    const isGoogleHost =
      /^(?:(?:www|maps|search)\.)?google\.[a-z]{2,6}(?:\.[a-z]{2,3})?$/.test(host) ||
      host === 'maps.app.goo.gl' ||
      host === 'goo.gl' ||
      host === 'g.page' ||
      host === 'share.google';
    return isGoogleHost ? parsed : null;
  }

  const isTripadvisorHost =
    /^(?:www\.)?tripadvisor\.[a-z]{2,6}(?:\.[a-z]{2,3})?$/.test(host);
  return isTripadvisorHost ? parsed : null;
}

async function safeFetchAllowlisted(
  initialUrl: URL,
  platform: 'google' | 'tripadvisor',
  maxRedirects = 4,
): Promise<{ finalUrl: string; status: number; html: string } | null> {
  let currentUrl: URL = initialUrl;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    try {
      const response = await fetch(currentUrl.toString(), {
        redirect: 'manual',
        signal: AbortSignal.timeout(6500),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; CeylonHorizonReviewsSync/1.0; +https://ceylonhorizon.lk)',
          Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) return { finalUrl: currentUrl.toString(), status: response.status, html: '' };
        let resolvedNext: URL;
        try {
          resolvedNext = new URL(location, currentUrl);
        } catch {
          return null;
        }
        const validatedNext = validateAllowedReviewUrl(resolvedNext.toString(), platform);
        if (!validatedNext) {
          return { finalUrl: currentUrl.toString(), status: response.status, html: '' };
        }
        currentUrl = validatedNext;
        continue;
      }

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('text/html') && !contentType.includes('application/json')) {
        return { finalUrl: currentUrl.toString(), status: response.status, html: '' };
      }

      const reader = response.body?.getReader();
      if (!reader) {
        return { finalUrl: currentUrl.toString(), status: response.status, html: '' };
      }
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      const MAX_BYTES = 512 * 1024;
      while (totalBytes < MAX_BYTES) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        chunks.push(value);
        totalBytes += value.byteLength;
      }
      try {
        await reader.cancel();
      } catch {
        // Ignore stream cancel errors
      }
      const html = Buffer.concat(chunks).toString('utf8');
      return { finalUrl: currentUrl.toString(), status: response.status, html };
    } catch {
      return null;
    }
  }
  return { finalUrl: currentUrl.toString(), status: 302, html: '' };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMetaTitle(html: string): string {
  const ogMatch = /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(html);
  if (ogMatch?.[1]) return decodeHtmlEntities(ogMatch[1]);
  const titleMatch = /<title[^>]*>([^<]+)<\/title>/i.exec(html);
  return titleMatch?.[1] ? decodeHtmlEntities(titleMatch[1]) : '';
}

function extractJsonLdReviews(html: string): {
  placeName: string;
  rating: number | null;
  reviewCount: number | null;
  reviews: LiveReviewEntry[];
} {
  let placeName = '';
  let rating: number | null = null;
  let reviewCount: number | null = null;
  const reviews: LiveReviewEntry[] = [];

  const scriptRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRegex.exec(html)) !== null) {
    try {
      const rawJson = JSON.parse(match[1].trim()) as unknown;
      const nodes = Array.isArray(rawJson) ? rawJson : [rawJson];
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        const obj = node as Record<string, unknown>;
        if (!placeName && typeof obj.name === 'string') {
          placeName = decodeHtmlEntities(obj.name);
        }
        if (obj.aggregateRating && typeof obj.aggregateRating === 'object') {
          const agg = obj.aggregateRating as Record<string, unknown>;
          const rv = Number(agg.ratingValue);
          const rc = Number(agg.reviewCount ?? agg.ratingCount);
          if (Number.isFinite(rv) && rv > 0 && rv <= 5) rating = Number(rv.toFixed(1));
          if (Number.isFinite(rc) && rc >= 0) reviewCount = Math.round(rc);
        }
        if (Array.isArray(obj.review)) {
          for (const r of obj.review.slice(0, 8)) {
            if (!r || typeof r !== 'object') continue;
            const rec = r as Record<string, unknown>;
            const authorObj =
              rec.author && typeof rec.author === 'object'
                ? (rec.author as Record<string, unknown>)
                : null;
            const authorName =
              typeof authorObj?.name === 'string'
                ? decodeHtmlEntities(authorObj.name)
                : typeof rec.author === 'string'
                  ? decodeHtmlEntities(rec.author)
                  : 'Verified Guest';
            const ratingObj =
              rec.reviewRating && typeof rec.reviewRating === 'object'
                ? (rec.reviewRating as Record<string, unknown>)
                : null;
            const revRating = Number(ratingObj?.ratingValue ?? rec.ratingValue ?? 5);
            const body =
              typeof rec.reviewBody === 'string'
                ? decodeHtmlEntities(rec.reviewBody)
                : typeof rec.description === 'string'
                  ? decodeHtmlEntities(rec.description)
                  : '';
            const title =
              typeof rec.headline === 'string'
                ? decodeHtmlEntities(rec.headline)
                : typeof rec.name === 'string'
                  ? decodeHtmlEntities(rec.name)
                  : undefined;
            const publishedAt =
              typeof rec.datePublished === 'string' ? rec.datePublished : '';
            if (body) {
              reviews.push({
                id: `ld-${reviews.length + 1}`,
                authorName,
                rating:
                  Number.isFinite(revRating) && revRating >= 1 && revRating <= 5
                    ? Number(revRating.toFixed(1))
                    : 5,
                relativeTime: publishedAt ? publishedAt.slice(0, 10) : 'Verified review',
                publishedAt,
                text: body.slice(0, 700),
                title,
              });
            }
          }
        }
      }
    } catch {
      // Ignore non-parseable JSON-LD blocks
    }
  }

  return { placeName, rating, reviewCount, reviews };
}

function parseGoogleIdentifiers(urlStr: string, explicitPlaceId: string): {
  placeId: string;
  textQuery: string;
} {
  let placeId = /^[A-Za-z0-9_-]{10,120}$/.test(explicitPlaceId) ? explicitPlaceId : '';
  let textQuery = '';

  try {
    const u = new URL(urlStr);
    const qpPlaceId = u.searchParams.get('place_id') || u.searchParams.get('placeid');
    if (!placeId && qpPlaceId && /^[A-Za-z0-9_-]{10,120}$/.test(qpPlaceId)) {
      placeId = qpPlaceId;
    }
    const chijMatch = /(ChIJ[A-Za-z0-9_-]{10,100})/.exec(urlStr);
    if (!placeId && chijMatch?.[1]) {
      placeId = chijMatch[1];
    }
    const placePathMatch = /\/maps\/place\/([^/@]+)/.exec(u.pathname);
    if (placePathMatch?.[1]) {
      textQuery = decodeURIComponent(placePathMatch[1].replace(/\+/g, ' ')).trim();
    } else if (u.searchParams.get('q')) {
      textQuery = (u.searchParams.get('q') || '').trim();
    } else if (u.hostname.toLowerCase() === 'g.page') {
      const seg = u.pathname.replace(/^\/+|\/.*$/g, '').trim();
      if (seg && seg !== 'r') textQuery = seg.replace(/[-_]+/g, ' ');
    }
  } catch {
    // Ignore parse errors
  }

  return { placeId, textQuery };
}

async function resolveGoogleReviews(
  googleUrl: string,
  explicitPlaceId: string,
): Promise<PlatformReviewsResult> {
  const nowIso = new Date().toISOString();
  if (!googleUrl && !explicitPlaceId) {
    return {
      platform: 'google',
      linked: false,
      status: 'unlinked',
      profileUrl: '',
      placeName: '',
      rating: null,
      reviewCount: null,
      reviews: [],
      statusNote: 'Awaiting Google Business Profile link from admin.',
      updatedAt: nowIso,
    };
  }

  const fallbackProfileUrl = explicitPlaceId
    ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(explicitPlaceId)}`
    : '';
  const validatedUrl = googleUrl
    ? validateAllowedReviewUrl(googleUrl, 'google')
    : validateAllowedReviewUrl(fallbackProfileUrl, 'google');

  if (!validatedUrl) {
    return {
      platform: 'google',
      linked: false,
      status: 'invalid-url',
      profileUrl: '',
      placeName: '',
      rating: null,
      reviewCount: null,
      reviews: [],
      statusNote:
        'Please enter a valid Google Maps or Google Business URL (google.com, maps.app.goo.gl, g.page).',
      updatedAt: nowIso,
    };
  }

  let resolvedUrl = validatedUrl.toString();
  let pageTitle = '';
  let jsonLd: ReturnType<typeof extractJsonLdReviews> | null = null;

  const fetched = await safeFetchAllowlisted(validatedUrl, 'google');
  if (fetched) {
    resolvedUrl = fetched.finalUrl;
    if (fetched.html) {
      pageTitle = extractMetaTitle(fetched.html).replace(/\s*-\s*Google Maps$/i, '').trim();
      jsonLd = extractJsonLdReviews(fetched.html);
    }
  }

  const parsedIds = parseGoogleIdentifiers(resolvedUrl, explicitPlaceId);
  const textQuery = parsedIds.textQuery || pageTitle;
  const mapsApiKey =
    (process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();

  if (mapsApiKey && (parsedIds.placeId || textQuery)) {
    try {
      interface GooglePlaceApiShape {
        id?: string;
        displayName?: { text?: string };
        rating?: number;
        userRatingCount?: number;
        googleMapsUri?: string;
        reviews?: Array<{
          name?: string;
          rating?: number;
          relativePublishTimeDescription?: string;
          publishTime?: string;
          text?: { text?: string };
          originalText?: { text?: string };
          authorAttribution?: { displayName?: string; photoUri?: string; uri?: string };
        }>;
      }

      let place: GooglePlaceApiShape | null = null;

      if (parsedIds.placeId) {
        const res = await fetch(
          `https://places.googleapis.com/v1/places/${encodeURIComponent(
            parsedIds.placeId,
          )}?languageCode=en`,
          {
            headers: {
              'X-Goog-Api-Key': mapsApiKey,
              'X-Goog-FieldMask':
                'id,displayName,rating,userRatingCount,reviews,googleMapsUri',
            },
            signal: AbortSignal.timeout(6000),
          },
        );
        if (res.ok) {
          place = (await res.json()) as GooglePlaceApiShape;
        }
      }

      if (!place && textQuery) {
        const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': mapsApiKey,
            'X-Goog-FieldMask':
              'places.id,places.displayName,places.rating,places.userRatingCount,places.reviews,places.googleMapsUri',
          },
          body: JSON.stringify({
            textQuery,
            languageCode: 'en',
            maxResultCount: 1,
          }),
          signal: AbortSignal.timeout(6000),
        });
        if (res.ok) {
          const data = (await res.json()) as { places?: GooglePlaceApiShape[] };
          place = data.places?.[0] ?? null;
        }
      }

      if (place) {
        const reviews: LiveReviewEntry[] = (place.reviews ?? [])
          .filter((r) => Boolean(r.text?.text || r.originalText?.text))
          .slice(0, 6)
          .map((r, idx) => ({
            id: r.name || `google-${idx + 1}`,
            authorName: r.authorAttribution?.displayName || 'Google Traveler',
            authorAvatarUrl: r.authorAttribution?.photoUri,
            rating:
              typeof r.rating === 'number' && r.rating >= 1 && r.rating <= 5
                ? r.rating
                : 5,
            relativeTime: r.relativePublishTimeDescription || 'Verified Google Review',
            publishedAt: r.publishTime || '',
            text: (r.text?.text || r.originalText?.text || '').slice(0, 800),
            sourceUrl: r.authorAttribution?.uri || place?.googleMapsUri || resolvedUrl,
          }));

        return {
          platform: 'google',
          linked: true,
          status: reviews.length > 0 ? 'live' : 'summary-only',
          profileUrl: place.googleMapsUri || resolvedUrl,
          placeName: place.displayName?.text || textQuery || 'Google Business Profile',
          rating: typeof place.rating === 'number' ? Number(place.rating.toFixed(1)) : null,
          reviewCount:
            typeof place.userRatingCount === 'number' ? place.userRatingCount : null,
          reviews,
          statusNote:
            reviews.length > 0
              ? 'Synced live from Google Places.'
              : 'Google Business listing verified; no public review entries yet.',
          updatedAt: nowIso,
        };
      }
    } catch {
      // Fall through cleanly to metadata / profile link state
    }
  }

  if (jsonLd && (jsonLd.reviews.length > 0 || jsonLd.rating !== null)) {
    return {
      platform: 'google',
      linked: true,
      status: jsonLd.reviews.length > 0 ? 'live' : 'summary-only',
      profileUrl: resolvedUrl,
      placeName: jsonLd.placeName || textQuery || 'Google Business Profile',
      rating: jsonLd.rating,
      reviewCount: jsonLd.reviewCount,
      reviews: jsonLd.reviews,
      statusNote: 'Synced from linked Google Business profile.',
      updatedAt: nowIso,
    };
  }

  return {
    platform: 'google',
    linked: true,
    status: 'external-link-only',
    profileUrl: resolvedUrl,
    placeName: textQuery || pageTitle || 'Google Business Profile',
    rating: null,
    reviewCount: null,
    reviews: [],
    statusNote: mapsApiKey
      ? 'Google profile linked. Add your exact Google Place ID (ChIJ...) in Admin to stream live review cards automatically.'
      : 'Google profile linked. Configure GOOGLE_MAPS_API_KEY on the server or open the linked Google profile directly.',
    updatedAt: nowIso,
  };
}

async function resolveTripadvisorReviews(
  tripadvisorUrl: string,
): Promise<PlatformReviewsResult> {
  const nowIso = new Date().toISOString();
  if (!tripadvisorUrl) {
    return {
      platform: 'tripadvisor',
      linked: false,
      status: 'unlinked',
      profileUrl: '',
      placeName: '',
      rating: null,
      reviewCount: null,
      reviews: [],
      statusNote: 'Awaiting Tripadvisor profile link from admin.',
      updatedAt: nowIso,
    };
  }

  const validatedUrl = validateAllowedReviewUrl(tripadvisorUrl, 'tripadvisor');
  if (!validatedUrl) {
    return {
      platform: 'tripadvisor',
      linked: false,
      status: 'invalid-url',
      profileUrl: '',
      placeName: '',
      rating: null,
      reviewCount: null,
      reviews: [],
      statusNote: 'Please enter a valid Tripadvisor URL (tripadvisor.com/...).',
      updatedAt: nowIso,
    };
  }

  const taApiKey = (process.env.TRIPADVISOR_API_KEY || '').trim();
  const locMatch = /-d(\d+)(?:-|\.html|$)/i.exec(validatedUrl.pathname);
  const locationId = locMatch?.[1] || '';

  if (taApiKey && locationId) {
    try {
      const [detailsRes, reviewsRes] = await Promise.all([
        fetch(
          `https://api.content.tripadvisor.com/api/v1/location/${encodeURIComponent(
            locationId,
          )}/details?key=${encodeURIComponent(taApiKey)}&language=en`,
          { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5500) },
        ),
        fetch(
          `https://api.content.tripadvisor.com/api/v1/location/${encodeURIComponent(
            locationId,
          )}/reviews?key=${encodeURIComponent(taApiKey)}&language=en`,
          { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5500) },
        ),
      ]);

      const detailsJson = detailsRes.ok
        ? ((await detailsRes.json()) as {
            name?: string;
            rating?: string | number;
            num_reviews?: string | number;
            web_url?: string;
          })
        : {};
      const reviewsJson = reviewsRes.ok
        ? ((await reviewsRes.json()) as {
            data?: Array<{
              id?: number | string;
              title?: string;
              text?: string;
              rating?: number;
              published_date?: string;
              url?: string;
              user?: { username?: string };
            }>;
          })
        : {};

      const reviews: LiveReviewEntry[] = (reviewsJson.data ?? [])
        .filter((r) => Boolean(r.text))
        .slice(0, 6)
        .map((r, idx) => ({
          id: String(r.id ?? `ta-${idx + 1}`),
          authorName: r.user?.username || 'Tripadvisor Traveler',
          rating:
            typeof r.rating === 'number' && r.rating >= 1 && r.rating <= 5 ? r.rating : 5,
          relativeTime: r.published_date ? r.published_date.slice(0, 10) : 'Tripadvisor Review',
          publishedAt: r.published_date || '',
          title: r.title,
          text: (r.text || '').slice(0, 800),
          sourceUrl: r.url || detailsJson.web_url || validatedUrl.toString(),
        }));

      const parsedRating = Number(detailsJson.rating);
      const parsedCount = Number(detailsJson.num_reviews);
      if (reviews.length > 0 || Number.isFinite(parsedRating)) {
        return {
          platform: 'tripadvisor',
          linked: true,
          status: reviews.length > 0 ? 'live' : 'summary-only',
          profileUrl: detailsJson.web_url || validatedUrl.toString(),
          placeName: detailsJson.name || 'Tripadvisor Listing',
          rating: Number.isFinite(parsedRating) ? Number(parsedRating.toFixed(1)) : null,
          reviewCount: Number.isFinite(parsedCount) ? Math.round(parsedCount) : null,
          reviews,
          statusNote: 'Synced live from Tripadvisor.',
          updatedAt: nowIso,
        };
      }
    } catch {
      // Fall through cleanly to public page structured-data check
    }
  }

  const fetched = await safeFetchAllowlisted(validatedUrl, 'tripadvisor');
  if (fetched && fetched.status < 400 && fetched.html) {
    const jsonLd = extractJsonLdReviews(fetched.html);
    const metaTitle = extractMetaTitle(fetched.html)
      .replace(/\s*-\s*Tripadvisor.*$/i, '')
      .trim();
    if (jsonLd.reviews.length > 0 || jsonLd.rating !== null) {
      return {
        platform: 'tripadvisor',
        linked: true,
        status: jsonLd.reviews.length > 0 ? 'live' : 'summary-only',
        profileUrl: fetched.finalUrl,
        placeName: jsonLd.placeName || metaTitle || 'Tripadvisor Listing',
        rating: jsonLd.rating,
        reviewCount: jsonLd.reviewCount,
        reviews: jsonLd.reviews,
        statusNote: 'Synced from linked Tripadvisor listing.',
        updatedAt: nowIso,
      };
    }
  }

  return {
    platform: 'tripadvisor',
    linked: true,
    status: 'external-link-only',
    profileUrl: fetched?.finalUrl || validatedUrl.toString(),
    placeName: 'Tripadvisor Listing',
    rating: null,
    reviewCount: null,
    reviews: [],
    statusNote:
      'Tripadvisor profile linked. Direct Tripadvisor review page is connected; add TRIPADVISOR_API_KEY on the server for inline feed streaming if Tripadvisor restricts automated HTML reads.',
    updatedAt: nowIso,
  };
}

async function fetchLiveReviewsBundle(params: {
  googleUrl: string;
  googlePlaceId: string;
  tripadvisorUrl: string;
  forceRefresh?: boolean;
}): Promise<LiveReviewsBundle> {
  const cacheKey = `${params.googleUrl}|${params.googlePlaceId}|${params.tripadvisorUrl}`;
  const now = Date.now();
  if (!params.forceRefresh) {
    const hit = reviewsCache.get(cacheKey);
    if (hit && hit.expiresAt > now) {
      return { ...hit.data, cached: true };
    }
  }

  const [google, tripadvisor] = await Promise.all([
    resolveGoogleReviews(params.googleUrl, params.googlePlaceId),
    resolveTripadvisorReviews(params.tripadvisorUrl),
  ]);

  const bundle: LiveReviewsBundle = {
    google,
    tripadvisor,
    cached: false,
    updatedAt: new Date().toISOString(),
  };

  if (reviewsCache.size >= 50) {
    const oldestKey = reviewsCache.keys().next().value;
    if (typeof oldestKey === 'string') reviewsCache.delete(oldestKey);
  }
  reviewsCache.set(cacheKey, {
    expiresAt: now + REVIEWS_CACHE_TTL_MS,
    data: bundle,
  });

  return bundle;
}

// ---------------------------------------------------------------------------
// Backend Admin Authorization Middleware (Firebase ID Token + Firestore Check)
// ---------------------------------------------------------------------------
interface VerifiedAdmin {
  uid: string;
  email: string;
}

interface AuthedRequest extends Request {
  adminUser?: VerifiedAdmin;
}

async function verifyFirebaseAdminToken(idToken: string): Promise<VerifiedAdmin | null> {
  const apiKey = firebaseConfig.apiKey;
  if (!apiKey || !idToken || idToken.length > 4096) return null;

  try {
    // 1. Cryptographically verify ID token via Firebase Identity Toolkit accounts:lookup
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!lookupRes.ok) return null;
    const lookupData = (await lookupRes.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        disabled?: boolean;
      }>;
    };
    const user = lookupData.users?.[0];
    if (!user || !user.localId || !user.email || !user.emailVerified || user.disabled) {
      return null;
    }

    // 2. Bootstrapped owner check
    if (user.email.toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL) {
      return { uid: user.localId, email: user.email };
    }

    // 3. Otherwise verify active admin record via Firestore REST API using caller's ID token
    const projectId = firebaseConfig.projectId;
    const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
    if (!projectId) return null;

    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId,
    )}/databases/${encodeURIComponent(dbId)}/documents/admins/${encodeURIComponent(
      user.localId,
    )}`;

    const adminDocRes = await fetch(docUrl, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!adminDocRes.ok) return null;

    const docJson = (await adminDocRes.json()) as {
      fields?: { status?: { stringValue?: string } };
    };
    if (docJson.fields?.status?.stringValue !== 'active') {
      return null;
    }

    return { uid: user.localId, email: user.email };
  } catch {
    return null;
  }
}

async function requireAdminAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or invalid authorization token.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const verified = await verifyFirebaseAdminToken(token);
  if (!verified) {
    res.status(403).json({ error: 'Forbidden: verified administrator privileges required.' });
    return;
  }
  req.adminUser = verified;
  next();
}

// ---------------------------------------------------------------------------
// Rate Limiting & Booking Duplicate Protection
// ---------------------------------------------------------------------------
const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
}) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.keyPrefix}:${ip}`;
    const now = Date.now();
    const hit = rateLimitStore.get(key);

    if (!hit || hit.resetAt <= now) {
      if (rateLimitStore.size > 2000) {
        for (const [k, v] of rateLimitStore.entries()) {
          if (v.resetAt <= now) rateLimitStore.delete(k);
        }
      }
      rateLimitStore.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (hit.count >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((hit.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Too many requests. Please wait a moment before trying again.',
        retryAfterSec,
      });
      return;
    }

    hit.count += 1;
    next();
  };
}

const recentBookingSignatures = new Map<string, number>();

// ---------------------------------------------------------------------------
// Transactional Email Engine & Branded HTML Templates
// ---------------------------------------------------------------------------
type NotificationEventType =
  | 'booking_received'
  | 'booking_confirmed'
  | 'booking_modified'
  | 'booking_cancelled'
  | 'payment_confirmed'
  | 'booking_completed'
  | 'new_booking'
  | 'new_taxi'
  | 'new_custom_tour'
  | 'new_activity'
  | 'cancellation_requested'
  | 'modification_requested';

interface EmailTemplatePayload {
  eventType: NotificationEventType;
  referenceCode: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  packageName: string;
  travelDate?: string;
  guests?: number;
  priceBreakdown?: string;
  totalDisplay?: string;
  statusLabel?: string;
  summaryText?: string;
  companyEmail?: string;
  companyPhone?: string;
  companyWhatsapp?: string;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getEventCopy(eventType: NotificationEventType): {
  subjectPrefix: string;
  headline: string;
  intro: string;
  audience: 'customer' | 'admin';
} {
  switch (eventType) {
    case 'booking_received':
      return {
        subjectPrefix: 'Booking Received',
        headline: 'Your Ceylon Horizon Reservation Request',
        intro:
          'Thank you for reserving with Ceylon Horizon. Our senior concierge team is reviewing your itinerary and availability.',
        audience: 'customer',
      };
    case 'booking_confirmed':
      return {
        subjectPrefix: 'Booking Confirmed',
        headline: 'Your Sri Lanka Journey Is Confirmed',
        intro:
          'We are pleased to confirm your reservation. Your chauffeur, schedule, and ground logistics are now locked in.',
        audience: 'customer',
      };
    case 'booking_modified':
      return {
        subjectPrefix: 'Booking Updated',
        headline: 'Reservation Schedule Updated',
        intro:
          'Your itinerary details or travel preferences have been updated as requested.',
        audience: 'customer',
      };
    case 'booking_cancelled':
      return {
        subjectPrefix: 'Booking Cancelled',
        headline: 'Reservation Cancellation Notice',
        intro:
          'This reservation has been marked as cancelled in accordance with our cancellation policy. Any applicable refund notes appear below.',
        audience: 'customer',
      };
    case 'payment_confirmed':
      return {
        subjectPrefix: 'Payment Confirmed',
        headline: 'Payment Receipt & Balance Summary',
        intro:
          'We acknowledge receipt of your reservation payment. Your updated financial summary is enclosed below.',
        audience: 'customer',
      };
    case 'booking_completed':
      return {
        subjectPrefix: 'Journey Completed',
        headline: 'Thank You for Traveling Across Sri Lanka',
        intro:
          'It was our privilege to host you in Sri Lanka. Your completed travel dossier is archived below for your records.',
        audience: 'customer',
      };
    case 'new_taxi':
      return {
        subjectPrefix: 'Admin Alert: New Taxi Transfer',
        headline: 'New Chauffeur & Airport Transfer Request',
        intro: 'A new taxi or airport transfer dossier has been submitted online.',
        audience: 'admin',
      };
    case 'new_custom_tour':
      return {
        subjectPrefix: 'Admin Alert: New Custom Tour',
        headline: 'New Bespoke Multi-Stop Tour Inquiry',
        intro: 'A traveler submitted a customized destination itinerary.',
        audience: 'admin',
      };
    case 'new_activity':
      return {
        subjectPrefix: 'Admin Alert: New Activity Booking',
        headline: 'New Island Activity / Excursion Request',
        intro: 'A new safari, surfing, ocean, or cultural activity booking was received.',
        audience: 'admin',
      };
    case 'cancellation_requested':
      return {
        subjectPrefix: 'Admin Alert: Cancellation Request',
        headline: 'Traveler Requested Booking Cancellation',
        intro: 'A guest submitted a cancellation request via the public booking tracker.',
        audience: 'admin',
      };
    case 'modification_requested':
      return {
        subjectPrefix: 'Admin Alert: Modification Request',
        headline: 'Traveler Requested Booking Modification',
        intro: 'A guest requested dates, passenger, or route adjustments via the booking tracker.',
        audience: 'admin',
      };
    case 'new_booking':
    default:
      return {
        subjectPrefix: 'Admin Alert: New Booking',
        headline: 'New Ceylon Horizon Reservation Received',
        intro: 'A new reservation dossier has been recorded in Firestore.',
        audience: 'admin',
      };
  }
}

function buildBrandedEmailTemplate(payload: EmailTemplatePayload): {
  subject: string;
  html: string;
  text: string;
} {
  const meta = getEventCopy(payload.eventType);
  const ref = payload.referenceCode.trim() || 'CH-DOSSIER';
  const subject = `[${meta.subjectPrefix}] ${ref} — ${payload.packageName}`;

  const contactLine = [
    payload.companyEmail ? `Email: ${payload.companyEmail}` : '',
    payload.companyPhone ? `Tel: ${payload.companyPhone}` : '',
    payload.companyWhatsapp ? `WhatsApp: ${payload.companyWhatsapp}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const text = [
    meta.headline,
    '',
    meta.intro,
    '',
    `Reference: ${ref}`,
    `Package / Service: ${payload.packageName}`,
    `Guest: ${payload.customerName} (${payload.customerEmail})`,
    payload.customerPhone ? `Phone: ${payload.customerPhone}` : '',
    payload.travelDate ? `Travel Date: ${payload.travelDate}` : '',
    typeof payload.guests === 'number' ? `Guests: ${payload.guests}` : '',
    payload.statusLabel ? `Status: ${payload.statusLabel}` : '',
    payload.totalDisplay ? `Amount Summary: ${payload.totalDisplay}` : '',
    payload.priceBreakdown ? `Pricing Breakdown: ${payload.priceBreakdown}` : '',
    payload.summaryText ? `Details: ${payload.summaryText}` : '',
    '',
    contactLine ? `Ceylon Horizon Concierge — ${contactLine}` : 'Ceylon Horizon Sri Lanka',
  ]
    .filter(Boolean)
    .join('\n');

  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px;background-color:#040B1A;font-family:Arial,Helvetica,sans-serif;color:#E2E8F0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;margin:0 auto;background-color:#0A1632;border:1px solid #1E293B;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:24px 28px;background:linear-gradient(135deg,#040B1A 0%,#122854 100%);border-bottom:1px solid #1E3A8A;">
        <p style="margin:0;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#93C5FD;">Ceylon Horizon · Sri Lanka</p>
        <h1 style="margin:8px 0 0;font-size:22px;font-weight:600;color:#FFFFFF;">${escapeHtml(meta.headline)}</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:24px 28px;">
        <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#CBD5E1;">${escapeHtml(meta.intro)}</p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="8" style="background-color:#040B1A;border:1px solid #1E293B;border-radius:12px;font-size:13px;">
          <tr><td style="color:#94A3B8;width:36%;">Reference Code</td><td style="color:#FFFFFF;font-weight:600;">${escapeHtml(ref)}</td></tr>
          <tr><td style="color:#94A3B8;">Service / Package</td><td style="color:#FFFFFF;">${escapeHtml(payload.packageName)}</td></tr>
          <tr><td style="color:#94A3B8;">Traveler</td><td style="color:#FFFFFF;">${escapeHtml(payload.customerName)} (${escapeHtml(payload.customerEmail)})</td></tr>
          ${payload.customerPhone ? `<tr><td style="color:#94A3B8;">Phone</td><td style="color:#FFFFFF;">${escapeHtml(payload.customerPhone)}</td></tr>` : ''}
          ${payload.travelDate ? `<tr><td style="color:#94A3B8;">Travel Date</td><td style="color:#FFFFFF;">${escapeHtml(payload.travelDate)}</td></tr>` : ''}
          ${typeof payload.guests === 'number' ? `<tr><td style="color:#94A3B8;">Guests</td><td style="color:#FFFFFF;">${payload.guests}</td></tr>` : ''}
          ${payload.statusLabel ? `<tr><td style="color:#94A3B8;">Status</td><td style="color:#93C5FD;font-weight:600;">${escapeHtml(payload.statusLabel)}</td></tr>` : ''}
          ${payload.totalDisplay ? `<tr><td style="color:#94A3B8;">Amount Summary</td><td style="color:#FFFFFF;font-weight:600;">${escapeHtml(payload.totalDisplay)}</td></tr>` : ''}
        </table>
        ${payload.priceBreakdown ? `<p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:#CBD5E1;"><strong>Breakdown:</strong> ${escapeHtml(payload.priceBreakdown)}</p>` : ''}
        ${payload.summaryText ? `<p style="margin:12px 0 0;font-size:12px;line-height:1.6;color:#CBD5E1;"><strong>Notes:</strong> ${escapeHtml(payload.summaryText)}</p>` : ''}
      </td>
    </tr>
    <tr>
      <td style="padding:16px 28px;background-color:#040B1A;border-top:1px solid #1E293B;font-size:11px;color:#94A3B8;">
        ${contactLine ? escapeHtml(contactLine) : 'Ceylon Horizon Private Travel Concierge · Sri Lanka'}
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}

async function dispatchTransactionalEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<{
  sent: boolean;
  deliveryStatus: 'sent' | 'not_configured' | 'failed';
  providerId?: string;
  error?: string;
}> {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const fromEmail = (process.env.RESEND_FROM_EMAIL || '').trim();

  if (!apiKey) {
    return {
      sent: false,
      deliveryStatus: 'not_configured',
      error: 'RESEND_API_KEY is not configured in server environment variables.',
    };
  }

  if (!fromEmail) {
    return {
      sent: false,
      deliveryStatus: 'not_configured',
      error: 'RESEND_FROM_EMAIL is not configured in server environment variables.',
    };
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
      signal: AbortSignal.timeout(7000),
    });

    const data = (await response.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
      name?: string;
    };

    if (!response.ok) {
      return {
        sent: false,
        deliveryStatus: 'failed',
        error: data.message || `Email provider returned HTTP ${response.status}.`,
      };
    }

    return {
      sent: true,
      deliveryStatus: 'sent',
      providerId: data.id,
    };
  } catch (err) {
    return {
      sent: false,
      deliveryStatus: 'failed',
      error: err instanceof Error ? err.message : 'Network error sending email.',
    };
  }
}

// ---------------------------------------------------------------------------
// App Initialization
// ---------------------------------------------------------------------------
async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    next();
  });
  app.use(express.json({ limit: '6mb' }));

  // Serve legacy locally uploaded media cleanly (new uploads go to Firebase Storage)
  app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d' }));

  // Health probes
  app.get(['/api/health', '/healthz'], (_req: Request, res: Response) => {
    res.status(200).json({ ok: true, timestamp: new Date().toISOString() });
  });

  // SEO Robots & Dynamic XML Sitemap
  app.get('/robots.txt', (req: Request, res: Response) => {
    const baseUrl = (
      process.env.APP_URL ||
      `${req.protocol}://${req.get('host') || 'localhost:3000'}`
    ).replace(/\/+$/, '');
    res.type('text/plain');
    res.send(`User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${baseUrl}/sitemap.xml\n`);
  });

  app.get('/sitemap.xml', (req: Request, res: Response) => {
    const baseUrl = (
      process.env.APP_URL ||
      `${req.protocol}://${req.get('host') || 'localhost:3000'}`
    ).replace(/\/+$/, '');
    const routes = [
      '/',
      '/policies/privacy-policy',
      '/policies/terms-and-conditions',
      '/policies/booking-policy',
      '/policies/cancellation-policy',
      '/policies/refund-policy',
      '/policies/payment-policy',
      '/policies/cookie-policy',
    ];
    const nowDate = new Date().toISOString().slice(0, 10);
    const urls = routes
      .map(
        (route) =>
          `  <url>\n    <loc>${escapeHtml(`${baseUrl}${route}`)}</loc>\n    <lastmod>${nowDate}</lastmod>\n    <changefreq>${route === '/' ? 'weekly' : 'monthly'}</changefreq>\n    <priority>${route === '/' ? '1.0' : '0.5'}</priority>\n  </url>`,
      )
      .join('\n');
    res.type('application/xml');
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
    );
  });

  // Public Live Currency Exchange Rates (Server-Cached Proxy)
  app.get('/api/exchange-rates', async (_req: Request, res: Response) => {
    const payload = await fetchLiveExchangeRates();
    res.json({
      base: payload.base,
      rates: payload.rates,
      source: payload.source,
      updatedAt: payload.updatedAt,
      disclaimer:
        'Estimated conversion rates for display reference. Final settlement follows the confirmed invoice currency.',
    });
  });

  // Public Live Reviews Proxy (Google & Tripadvisor — Strictly Allowlisted, Rate-Limited)
  app.get(
    '/api/reviews/live',
    createRateLimiter({ windowMs: 5 * 60 * 1000, maxRequests: 35, keyPrefix: 'reviews' }),
    async (req: Request, res: Response) => {
      const googleUrl = typeof req.query.googleUrl === 'string' ? req.query.googleUrl.trim() : '';
      const googlePlaceId =
        typeof req.query.googlePlaceId === 'string' ? req.query.googlePlaceId.trim() : '';
      const tripadvisorUrl =
        typeof req.query.tripadvisorUrl === 'string' ? req.query.tripadvisorUrl.trim() : '';
      const forceRefresh = req.query.refresh === '1';

      try {
        const payload = await fetchLiveReviewsBundle({
          googleUrl,
          googlePlaceId,
          tripadvisorUrl,
          forceRefresh,
        });
        res.json(payload);
      } catch {
        res.status(500).json({ error: 'Unable to retrieve live reviews right now.' });
      }
    },
  );

  // Public Booking Precheck (Rate Limit + Duplicate Submission Guard + Optional Turnstile Verification)
  app.post(
    '/api/bookings/precheck',
    createRateLimiter({ windowMs: 5 * 60 * 1000, maxRequests: 15, keyPrefix: 'booking-precheck' }),
    async (req: Request, res: Response) => {
      const body = req.body as {
        customerEmail?: unknown;
        packageId?: unknown;
        travelDate?: unknown;
        turnstileToken?: unknown;
      };

      const email =
        typeof body.customerEmail === 'string' ? body.customerEmail.trim().toLowerCase() : '';
      const packageId = typeof body.packageId === 'string' ? body.packageId.trim() : '';
      const travelDate = typeof body.travelDate === 'string' ? body.travelDate.trim() : '';

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ allowed: false, error: 'Please provide a valid email address.' });
        return;
      }

      const turnstileSecret = (process.env.TURNSTILE_SECRET_KEY || '').trim();
      if (turnstileSecret) {
        const token = typeof body.turnstileToken === 'string' ? body.turnstileToken.trim() : '';
        if (!token) {
          res.status(400).json({
            allowed: false,
            error: 'Please complete the human verification challenge before submitting.',
          });
          return;
        }
        try {
          const verifyRes = await fetch(
            'https://challenges.cloudflare.com/turnstile/v0/siteverify',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams({
                secret: turnstileSecret,
                response: token,
                remoteip: req.ip || '',
              }),
              signal: AbortSignal.timeout(5000),
            },
          );
          const verifyJson = (await verifyRes.json()) as { success?: boolean };
          if (!verifyJson.success) {
            res.status(403).json({
              allowed: false,
              error: 'Verification check failed. Please retry.',
            });
            return;
          }
        } catch {
          res.status(503).json({
            allowed: false,
            error: 'Verification service temporarily unavailable.',
          });
          return;
        }
      }

      // Prevent rapid duplicate submissions (20 second window)
      const sig = `${email}|${packageId}|${travelDate}`;
      const now = Date.now();
      const prev = recentBookingSignatures.get(sig);
      if (prev && now - prev < 20_000) {
        res.status(429).json({
          allowed: false,
          error:
            'A matching booking request was just submitted. Please wait 20 seconds before resubmitting.',
        });
        return;
      }
      recentBookingSignatures.set(sig, now);
      if (recentBookingSignatures.size > 500) {
        for (const [k, ts] of recentBookingSignatures.entries()) {
          if (now - ts > 60_000) recentBookingSignatures.delete(k);
        }
      }

      res.json({
        allowed: true,
        captchaMode: turnstileSecret ? 'turnstile-verified' : 'unconfigured',
      });
    },
  );

  // Public / Admin Notification Configuration Status Check (never exposes secret values)
  app.get('/api/notifications/status', (_req: Request, res: Response) => {
    const emailConfigured = Boolean(
      (process.env.RESEND_API_KEY || '').trim() && (process.env.RESEND_FROM_EMAIL || '').trim(),
    );
    res.json({
      emailConfigured,
      provider: (process.env.RESEND_API_KEY || '').trim() ? 'resend' : 'none',
      senderConfigured: Boolean((process.env.RESEND_FROM_EMAIL || '').trim()),
      adminAlertEmailConfigured: Boolean((process.env.ADMIN_ALERT_EMAIL || '').trim()),
      turnstileConfigured: Boolean((process.env.TURNSTILE_SECRET_KEY || '').trim()),
      whatsappMode: 'click-to-chat-link',
    });
  });

  // Public Event-Restricted Transactional Dispatch (Customer Booking Received / Tracker Requests)
  app.post(
    '/api/notifications/public-dispatch',
    createRateLimiter({ windowMs: 5 * 60 * 1000, maxRequests: 12, keyPrefix: 'notif-public' }),
    async (req: Request, res: Response) => {
      const body = req.body as {
        customerEvent?: unknown;
        adminEvent?: unknown;
        referenceCode?: unknown;
        customerName?: unknown;
        customerEmail?: unknown;
        customerPhone?: unknown;
        packageName?: unknown;
        travelDate?: unknown;
        guests?: unknown;
        totalDisplay?: unknown;
        priceBreakdown?: unknown;
        summaryText?: unknown;
        companyEmail?: unknown;
        companyPhone?: unknown;
        companyWhatsapp?: unknown;
      };

      const allowedCustomerEvents: NotificationEventType[] = ['booking_received'];
      const allowedAdminEvents: NotificationEventType[] = [
        'new_booking',
        'new_taxi',
        'new_custom_tour',
        'new_activity',
        'cancellation_requested',
        'modification_requested',
      ];

      const customerEvent = allowedCustomerEvents.includes(
        body.customerEvent as NotificationEventType,
      )
        ? (body.customerEvent as NotificationEventType)
        : null;
      const adminEvent = allowedAdminEvents.includes(body.adminEvent as NotificationEventType)
        ? (body.adminEvent as NotificationEventType)
        : 'new_booking';

      const customerEmail =
        typeof body.customerEmail === 'string' ? body.customerEmail.trim().slice(0, 160) : '';
      const referenceCode =
        typeof body.referenceCode === 'string' ? body.referenceCode.trim().slice(0, 32) : '';

      if (!referenceCode || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
        res.status(400).json({ error: 'Valid referenceCode and customerEmail are required.' });
        return;
      }

      const basePayload: Omit<EmailTemplatePayload, 'eventType'> = {
        referenceCode,
        customerName:
          typeof body.customerName === 'string' ? body.customerName.trim().slice(0, 120) : 'Guest',
        customerEmail,
        customerPhone:
          typeof body.customerPhone === 'string' ? body.customerPhone.trim().slice(0, 40) : '',
        packageName:
          typeof body.packageName === 'string'
            ? body.packageName.trim().slice(0, 140)
            : 'Sri Lanka Journey',
        travelDate:
          typeof body.travelDate === 'string' ? body.travelDate.trim().slice(0, 40) : '',
        guests: typeof body.guests === 'number' && body.guests >= 1 ? body.guests : undefined,
        totalDisplay:
          typeof body.totalDisplay === 'string' ? body.totalDisplay.trim().slice(0, 80) : '',
        priceBreakdown:
          typeof body.priceBreakdown === 'string' ? body.priceBreakdown.trim().slice(0, 500) : '',
        summaryText:
          typeof body.summaryText === 'string' ? body.summaryText.trim().slice(0, 500) : '',
        companyEmail:
          typeof body.companyEmail === 'string' ? body.companyEmail.trim().slice(0, 140) : '',
        companyPhone:
          typeof body.companyPhone === 'string' ? body.companyPhone.trim().slice(0, 60) : '',
        companyWhatsapp:
          typeof body.companyWhatsapp === 'string' ? body.companyWhatsapp.trim().slice(0, 60) : '',
      };

      const adminRecipient = (process.env.ADMIN_ALERT_EMAIL || BOOTSTRAPPED_OWNER_EMAIL).trim();

      const customerResult = customerEvent
        ? await (() => {
            const tpl = buildBrandedEmailTemplate({ ...basePayload, eventType: customerEvent });
            return dispatchTransactionalEmail({
              to: customerEmail,
              subject: tpl.subject,
              html: tpl.html,
              text: tpl.text,
            });
          })()
        : { sent: false, deliveryStatus: 'not_configured' as const };

      const adminTpl = buildBrandedEmailTemplate({ ...basePayload, eventType: adminEvent });
      const adminResult = await dispatchTransactionalEmail({
        to: adminRecipient,
        subject: adminTpl.subject,
        html: adminTpl.html,
        text: adminTpl.text,
      });

      res.json({
        customerEmail: customerResult,
        adminEmail: adminResult,
        checkedAt: new Date().toISOString(),
      });
    },
  );

  // Protected Admin Session Verification Endpoint
  app.get('/api/admin/verify', requireAdminAuth, (req: AuthedRequest, res: Response) => {
    res.json({
      authorized: true,
      uid: req.adminUser?.uid,
      email: req.adminUser?.email,
    });
  });

  // Legacy Admin Local Media Upload Endpoint (Kept strictly for fallback compatibility; primary uploads use Firebase Storage)
  app.post(
    '/api/media/upload',
    createRateLimiter({ windowMs: 5 * 60 * 1000, maxRequests: 25, keyPrefix: 'media-upload' }),
    requireAdminAuth,
    (req: AuthedRequest, res: Response) => {
      try {
        const body = req.body as {
          fileName?: unknown;
          dataUrl?: unknown;
        };

        if (typeof body.dataUrl !== 'string' || typeof body.fileName !== 'string') {
          res.status(400).json({ error: 'Invalid upload payload.' });
          return;
        }

        const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
          body.dataUrl,
        );
        if (!match) {
          res.status(400).json({ error: 'Only JPEG, PNG, and WebP images are supported.' });
          return;
        }

        const mimeType = match[1];
        const buffer = Buffer.from(match[2], 'base64');
        if (buffer.length === 0 || buffer.length > 4 * 1024 * 1024) {
          res.status(400).json({ error: 'Image file must be under 4 MB.' });
          return;
        }

        // Verify image magic bytes
        const isJpeg = mimeType === 'image/jpeg' && buffer[0] === 0xff && buffer[1] === 0xd8;
        const isPng =
          mimeType === 'image/png' &&
          buffer[0] === 0x89 &&
          buffer[1] === 0x50 &&
          buffer[2] === 0x4e &&
          buffer[3] === 0x47;
        const isWebp =
          mimeType === 'image/webp' &&
          buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
          buffer.subarray(8, 12).toString('ascii') === 'WEBP';

        if (!isJpeg && !isPng && !isWebp) {
          res.status(400).json({ error: 'Image signature mismatch.' });
          return;
        }

        const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
        const safeStem =
          body.fileName
            .replace(/\.[^.]+$/, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 40) || 'media';
        const generatedName = `${safeStem}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
        const targetPath = path.resolve(UPLOADS_DIR, generatedName);

        if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
          res.status(400).json({ error: 'Invalid upload destination path.' });
          return;
        }

        fs.writeFileSync(targetPath, buffer);
        res.status(201).json({
          url: `/uploads/${generatedName}`,
          storagePath: `uploads/${generatedName}`,
          mimeType,
          sizeBytes: buffer.length,
        });
      } catch {
        res.status(500).json({ error: 'Unable to save image file.' });
      }
    },
  );

  // Protected Admin Real Email Dispatch + WhatsApp Link Builder
  app.post(
    '/api/notifications/send',
    createRateLimiter({ windowMs: 5 * 60 * 1000, maxRequests: 30, keyPrefix: 'notif-admin' }),
    requireAdminAuth,
    async (req: AuthedRequest, res: Response) => {
      const body = req.body as Partial<EmailTemplatePayload> & {
        channel?: unknown;
        recipient?: unknown;
        whatsappRecipient?: unknown;
      };

      const channel = body.channel === 'whatsapp' ? 'whatsapp' : 'email';
      const eventType: NotificationEventType =
        typeof body.eventType === 'string'
          ? (body.eventType as NotificationEventType)
          : 'booking_confirmed';
      const ref =
        typeof body.referenceCode === 'string' && body.referenceCode.trim()
          ? body.referenceCode.trim().slice(0, 32)
          : 'CH-DOSSIER';
      const customerEmail =
        typeof body.recipient === 'string'
          ? body.recipient.trim().slice(0, 160)
          : typeof body.customerEmail === 'string'
            ? body.customerEmail.trim().slice(0, 160)
            : '';

      const template = buildBrandedEmailTemplate({
        eventType,
        referenceCode: ref,
        customerName:
          typeof body.customerName === 'string' ? body.customerName.slice(0, 120) : 'Guest',
        customerEmail,
        customerPhone:
          typeof body.customerPhone === 'string' ? body.customerPhone.slice(0, 40) : '',
        packageName:
          typeof body.packageName === 'string' ? body.packageName.slice(0, 140) : 'Sri Lanka Itinerary',
        travelDate: typeof body.travelDate === 'string' ? body.travelDate.slice(0, 40) : '',
        guests: typeof body.guests === 'number' ? body.guests : undefined,
        priceBreakdown:
          typeof body.priceBreakdown === 'string' ? body.priceBreakdown.slice(0, 500) : '',
        totalDisplay: typeof body.totalDisplay === 'string' ? body.totalDisplay.slice(0, 80) : '',
        statusLabel: typeof body.statusLabel === 'string' ? body.statusLabel.slice(0, 60) : '',
        summaryText: typeof body.summaryText === 'string' ? body.summaryText.slice(0, 500) : '',
        companyEmail: typeof body.companyEmail === 'string' ? body.companyEmail.slice(0, 140) : '',
        companyPhone: typeof body.companyPhone === 'string' ? body.companyPhone.slice(0, 60) : '',
        companyWhatsapp:
          typeof body.companyWhatsapp === 'string' ? body.companyWhatsapp.slice(0, 60) : '',
      });

      const whatsappDigits = (
        typeof body.whatsappRecipient === 'string' ? body.whatsappRecipient : customerEmail
      ).replace(/[^0-9]/g, '');
      const whatsappUrl = whatsappDigits
        ? `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(template.text)}`
        : `https://wa.me/?text=${encodeURIComponent(template.text)}`;
      const mailtoUrl = `mailto:${encodeURIComponent(customerEmail)}?subject=${encodeURIComponent(
        template.subject,
      )}&body=${encodeURIComponent(template.text)}`;

      if (channel === 'whatsapp') {
        res.json({
          channel: 'whatsapp',
          sent: false,
          deliveryStatus: 'link_ready',
          subject: template.subject,
          formattedMessage: template.text,
          dispatchUrl: whatsappUrl,
          preparedBy: req.adminUser?.email,
          preparedAt: new Date().toISOString(),
        });
        return;
      }

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
        res.status(400).json({ error: 'Valid recipient email address is required.' });
        return;
      }

      const emailResult = await dispatchTransactionalEmail({
        to: customerEmail,
        subject: template.subject,
        html: template.html,
        text: template.text,
      });

      res.json({
        channel: 'email',
        ...emailResult,
        subject: template.subject,
        formattedMessage: template.text,
        dispatchUrl: mailtoUrl,
        whatsappUrl,
        preparedBy: req.adminUser?.email,
        preparedAt: new Date().toISOString(),
      });
    },
  );

  // Protected Admin Notification Dispatch Preview (Backwards-compatible link helper)
  app.post('/api/notifications/preview', requireAdminAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as {
      channel?: unknown;
      referenceCode?: unknown;
      customerName?: unknown;
      summaryText?: unknown;
      recipient?: unknown;
    };

    const channel = body.channel === 'whatsapp' ? 'whatsapp' : 'email';
    const ref = typeof body.referenceCode === 'string' ? body.referenceCode.slice(0, 32) : 'CH-PREVIEW';
    const name = typeof body.customerName === 'string' ? body.customerName.slice(0, 100) : 'Guest';
    const summary = typeof body.summaryText === 'string' ? body.summaryText.slice(0, 400) : '';
    const recipient = typeof body.recipient === 'string' ? body.recipient.slice(0, 120) : '';

    const message = `Ceylon Horizon Concierge (${ref}): Hello ${name}, your Sri Lankan itinerary dossier is ready. ${summary}`.trim();
    const digitsOnly = recipient.replace(/[^0-9]/g, '');
    const actionLink =
      channel === 'whatsapp'
        ? `https://wa.me/${digitsOnly}?text=${encodeURIComponent(message)}`
        : `mailto:${encodeURIComponent(recipient)}?subject=${encodeURIComponent(
            `Ceylon Horizon Itinerary ${ref}`,
          )}&body=${encodeURIComponent(message)}`;

    res.json({
      channel,
      formattedMessage: message,
      dispatchUrl: actionLink,
      preparedBy: req.adminUser?.email,
      preparedAt: new Date().toISOString(),
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(path.join(distDir, 'index.html'))) {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get('/', (_req: Request, res: Response) => {
      res.status(200).send('Ceylon Horizon server is running');
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Ceylon Horizon server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Ceylon Horizon server:', err);
  process.exit(1);
});
