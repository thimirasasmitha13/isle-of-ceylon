export interface LiveReviewEntry {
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

export interface PlatformReviewsResult {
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

export interface LiveReviewsBundle {
  google: PlatformReviewsResult;
  tripadvisor: PlatformReviewsResult;
  cached: boolean;
  updatedAt: string;
}

export function getSafeExternalHref(rawUrl: string): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
