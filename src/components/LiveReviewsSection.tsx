import { useEffect, useState } from 'react';
import { ExternalLink, RefreshCw, Star } from 'lucide-react';
import {
  OccasionDisplayMode,
  resolveActiveOccasionTheme,
} from '../config/specialOccasions';
import { useCatalog } from '../context/CatalogContext';
import {
  getSafeExternalHref,
  LiveReviewEntry,
  LiveReviewsBundle,
  PlatformReviewsResult,
} from '../types/liveReviews';

function StarRow({ rating }: { rating: number }) {
  const filledCount = Math.round(Math.max(0, Math.min(5, rating)));
  return (
    <div className="flex items-center gap-0.5" aria-label={`${rating.toFixed(1)} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((idx) => (
        <Star
          key={idx}
          className={`h-3.5 w-3.5 ${
            idx <= filledCount
              ? 'fill-amber-300 text-amber-300'
              : 'text-slate-600'
          }`}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}

function PlatformSlotHeader({
  label,
  data,
  loading,
}: {
  label: string;
  data: PlatformReviewsResult | null;
  loading: boolean;
}) {
  const safeHref = data ? getSafeExternalHref(data.profileUrl) : null;

  return (
    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-5">
      <div>
        <p className="text-xs font-medium tracking-[0.14em] uppercase text-slate-400">
          {label}
        </p>
        <h3 className="mt-1.5 font-display text-2xl font-medium text-white">
          {data?.placeName || label}
        </h3>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        {loading && (
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-300">
            <RefreshCw className="h-3.5 w-3.5 animate-spin text-blue-300" aria-hidden="true" />
            <span>Syncing...</span>
          </span>
        )}

        {data?.rating !== null && data?.rating !== undefined && (
          <div className="flex items-center gap-2.5">
            <span className="font-display text-2xl font-medium tabular-nums text-white">
              {data.rating.toFixed(1)}
            </span>
            <div>
              <StarRow rating={data.rating} />
              {data.reviewCount !== null && (
                <p className="mt-0.5 text-xs tabular-nums text-slate-400">
                  {data.reviewCount.toLocaleString()} reviews
                </p>
              )}
            </div>
          </div>
        )}

        {safeHref && (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-white/10"
          >
            <span>Open {label}</span>
            <ExternalLink className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />
          </a>
        )}
      </div>
    </div>
  );
}

function BlankReservedSlot({
  platformTitle,
  subtitle,
}: {
  platformTitle: string;
  subtitle: string;
}) {
  return (
    <div className="flex min-h-[220px] flex-col justify-between rounded-2xl border border-dashed border-white/15 bg-white/[0.015] p-6 sm:p-8">
      <div>
        <p className="text-xs font-medium tracking-[0.14em] uppercase text-slate-400">
          {platformTitle}
        </p>
        <h3 className="mt-2 font-display text-2xl font-medium text-white/80">
          Reserved Review Showcase
        </h3>
      </div>

      <p className="mt-8 text-sm leading-relaxed text-slate-400">
        {subtitle}
      </p>
    </div>
  );
}

export function LiveReviewsSection({
  displayMode = 'full',
}: {
  displayMode?: OccasionDisplayMode;
}) {
  const { siteContent, customThemesMap, previewTheme } = useCatalog();
  const activeTheme = resolveActiveOccasionTheme({
    activeOccasionId: siteContent.activeOccasionId || siteContent.seasonalMode,
    customThemesMap,
    previewTheme,
  });
  const isFull = activeTheme.id !== 'default' && displayMode === 'full';

  const googleUrl = (siteContent.googleReviewsUrl || '').trim();
  const googlePlaceId = (siteContent.googlePlaceId || '').trim();
  const tripadvisorUrl = (siteContent.tripadvisorReviewsUrl || '').trim();

  const hasGoogleLink = Boolean(googleUrl || googlePlaceId);
  const hasTripadvisorLink = Boolean(tripadvisorUrl);
  const hasAnyLink = hasGoogleLink || hasTripadvisorLink;

  const [bundle, setBundle] = useState<LiveReviewsBundle | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [activeFeedTab, setActiveFeedTab] = useState<'all' | 'google' | 'tripadvisor'>('all');

  useEffect(() => {
    if (!hasAnyLink) {
      setBundle(null);
      setFetchError('');
      setLoading(false);
      return;
    }

    let cancelled = false;
    const loadLiveReviews = async () => {
      setLoading(true);
      setFetchError('');
      try {
        const qs = new URLSearchParams({
          googleUrl,
          googlePlaceId,
          tripadvisorUrl,
        });
        const res = await fetch(`/api/reviews/live?${qs.toString()}`);
        if (!res.ok) {
          throw new Error('Unable to load live review feed.');
        }
        const json = (await res.json()) as LiveReviewsBundle;
        if (!cancelled) {
          setBundle(json);
        }
      } catch (err) {
        if (!cancelled) {
          setFetchError(
            err instanceof Error ? err.message : 'Unable to sync live reviews right now.',
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadLiveReviews();
    return () => {
      cancelled = true;
    };
  }, [hasAnyLink, googleUrl, googlePlaceId, tripadvisorUrl]);

  const googleReviews: Array<{ source: 'Google'; entry: LiveReviewEntry }> =
    (bundle?.google.reviews ?? []).map((entry) => ({
      source: 'Google',
      entry,
    }));
  const tripadvisorReviews: Array<{ source: 'Tripadvisor'; entry: LiveReviewEntry }> =
    (bundle?.tripadvisor.reviews ?? []).map((entry) => ({
      source: 'Tripadvisor',
      entry,
    }));

  const combinedReviews =
    activeFeedTab === 'google'
      ? googleReviews
      : activeFeedTab === 'tripadvisor'
        ? tripadvisorReviews
        : [...googleReviews, ...tripadvisorReviews];

  return (
    <section
      id="reviews"
      style={
        isFull
          ? {
              backgroundImage: `linear-gradient(to bottom, ${activeTheme.palette.bgHex}, ${activeTheme.palette.secondaryBgHex}, ${activeTheme.palette.bgHex})`,
              borderColor: activeTheme.palette.panelBorder,
            }
          : undefined
      }
      className="relative border-t border-white/10 bg-gradient-to-b from-[#040B1A] via-[#06132B] to-[#040B1A] py-24 sm:py-28 transition-colors duration-500"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p
              style={isFull ? { color: activeTheme.palette.textHighlightHex } : undefined}
              className="text-sm font-medium text-blue-300/90"
            >
              Guest Reviews
            </p>
            <h2
              className="mt-2 font-display font-medium tracking-tight text-white"
              style={{ fontSize: 'clamp(2rem, 3.6vw, 3rem)', textWrap: 'balance' }}
            >
              Google & Tripadvisor Reviews
            </h2>
          </div>

          {hasGoogleLink && hasTripadvisorLink && (googleReviews.length > 0 || tripadvisorReviews.length > 0) && (
            <div
              role="tablist"
              aria-label="Filter live review source"
              className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-[#040B1A]/80 p-1"
            >
              {(
                [
                  { id: 'all', label: 'All Platforms' },
                  { id: 'google', label: 'Google' },
                  { id: 'tripadvisor', label: 'Tripadvisor' },
                ] as const
              ).map((tab) => {
                const selected = activeFeedTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveFeedTab(tab.id)}
                    className={`min-h-[36px] rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      selected
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-300 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Platform Summary / Blank Reserved Slots */}
        <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Google Slot */}
          {!hasGoogleLink ? (
            <BlankReservedSlot
              platformTitle="Google Reviews"
              subtitle="Reserved blank spot. Live Google ratings and guest reviews will appear here automatically once linked in Admin."
            />
          ) : (
            <div className="glass-surface rounded-2xl p-6 sm:p-7 space-y-4">
              <PlatformSlotHeader
                label="Google Reviews"
                data={bundle?.google ?? null}
                loading={loading}
              />
              {bundle?.google.statusNote && bundle.google.reviews.length === 0 && (
                <p className="text-sm leading-relaxed text-slate-300">
                  {bundle.google.statusNote}
                </p>
              )}
              {bundle?.google.reviews.length ? (
                <p className="text-xs text-slate-400">
                  Showing {bundle.google.reviews.length} synced reviews from your linked Google listing.
                </p>
              ) : null}
            </div>
          )}

          {/* Tripadvisor Slot */}
          {!hasTripadvisorLink ? (
            <BlankReservedSlot
              platformTitle="Tripadvisor"
              subtitle="Reserved blank spot. Live Tripadvisor ratings and guest reviews will appear here automatically once linked in Admin."
            />
          ) : (
            <div className="glass-surface rounded-2xl p-6 sm:p-7 space-y-4">
              <PlatformSlotHeader
                label="Tripadvisor"
                data={bundle?.tripadvisor ?? null}
                loading={loading}
              />
              {bundle?.tripadvisor.statusNote && bundle.tripadvisor.reviews.length === 0 && (
                <p className="text-sm leading-relaxed text-slate-300">
                  {bundle.tripadvisor.statusNote}
                </p>
              )}
              {bundle?.tripadvisor.reviews.length ? (
                <p className="text-xs text-slate-400">
                  Showing {bundle.tripadvisor.reviews.length} synced reviews from your linked Tripadvisor page.
                </p>
              ) : null}
            </div>
          )}
        </div>

        {fetchError && (
          <p className="mt-4 text-sm text-amber-200">{fetchError}</p>
        )}

        {/* Automatically Synced Live Review Cards */}
        {combinedReviews.length > 0 && (
          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {combinedReviews.map(({ source, entry }) => {
              const safeAuthorHref = entry.sourceUrl
                ? getSafeExternalHref(entry.sourceUrl)
                : null;
              return (
                <article
                  key={`${source}-${entry.id}`}
                  className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#06132B]/70 p-6"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {entry.authorAvatarUrl ? (
                          <img
                            src={entry.authorAvatarUrl}
                            alt={entry.authorName}
                            referrerPolicy="no-referrer"
                            className="h-9 w-9 rounded-full object-cover shrink-0 border border-white/15"
                          />
                        ) : null}
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-white">
                            {entry.authorName}
                          </p>
                          <p className="text-xs text-slate-400">
                            {source} · {entry.relativeTime}
                          </p>
                        </div>
                      </div>
                      <StarRow rating={entry.rating} />
                    </div>

                    {entry.title && (
                      <h4 className="mt-4 text-sm font-medium text-white">
                        {entry.title}
                      </h4>
                    )}
                    <p className="mt-3 text-sm leading-relaxed text-slate-300">
                      {entry.text}
                    </p>
                  </div>

                  {safeAuthorHref && (
                    <div className="mt-5 border-t border-white/10 pt-3">
                      <a
                        href={safeAuthorHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-300 hover:text-blue-200"
                      >
                        <span>View on {source}</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
