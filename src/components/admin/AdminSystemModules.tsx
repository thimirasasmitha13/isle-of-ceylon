import { ChangeEvent, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Coins,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  Link2,
  Mail,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Scale,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  DEFAULT_SITE_POLICIES,
  DEFAULT_SITE_SEO,
  POLICY_META,
  PolicySlug,
  SitePoliciesConfig,
  SiteSeoConfig,
} from '../../config/policiesAndSeo';
import { AdminProfile, useAuth } from '../../context/AuthContext';
import { useCatalog } from '../../context/CatalogContext';
import {
  CURRENCY_META,
  SupportedCurrency,
  useCurrency,
} from '../../context/CurrencyContext';
import {
  AdminActivityLogRecord,
  AdminOperationalSettings,
  DEFAULT_BRAND_LOGO,
  deleteMediaAsset,
  logAdminActivity,
  MediaAssetRecord,
  removeAdminTeamMember,
  sanitizeId,
  saveAdminOperationalSettings,
  saveAdminTeamMember,
  saveContentSiteConfig,
  saveMediaAsset,
  savePoliciesSiteConfig,
  saveSeoSiteConfig,
  SiteContentConfig,
  updateMediaAsset,
} from '../../services/firestoreService';
import { getSafeExternalHref, LiveReviewsBundle } from '../../types/liveReviews';
import {
  MediaUploadCategory,
  safeDeleteFirebaseStorageMedia,
  uploadMediaToFirebaseStorage,
} from '../../utils/storageUpload';
import { SafeImage } from '../SafeImage';

// ---------------------------------------------------------------------------
// Module: Image Storage & Media Registry
// ---------------------------------------------------------------------------
export function AdminMediaModule({
  mediaAssets,
  onReload,
  onStatus,
}: {
  mediaAssets: MediaAssetRecord[];
  onReload: () => Promise<void>;
  onStatus: (msg: string) => void;
}) {
  const { user } = useAuth();
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<MediaUploadCategory>('Destination');
  const [filterCategory, setFilterCategory] = useState<'All' | MediaUploadCategory>('All');
  const [altText, setAltText] = useState('');
  const [manualUrl, setManualUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadError, setUploadError] = useState<string>('');
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredAssets = useMemo(
    () =>
      filterCategory === 'All'
        ? mediaAssets
        : mediaAssets.filter((m) => m.category === filterCategory),
    [mediaAssets, filterCategory],
  );

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const objectPreview = URL.createObjectURL(file);
    setPreviewUrl(objectPreview);
    setUploadError('');
    setUploadProgress(0);
    setUploading(true);

    try {
      const uploaded = await uploadMediaToFirebaseStorage({
        file,
        category,
        onProgress: (pct) => setUploadProgress(pct),
      });

      const cleanTitle = title.trim() || file.name.replace(/\.[^.]+$/, '');
      const assetId = sanitizeId(`media-${cleanTitle}-${Date.now()}`);
      await saveMediaAsset({
        id: assetId,
        title: cleanTitle,
        category,
        url: uploaded.url,
        storagePath: uploaded.storagePath,
        altText: altText.trim() || `${cleanTitle} Sri Lanka travel photography`,
        mimeType: uploaded.mimeType,
        sizeBytes: uploaded.sizeBytes,
        uploadedBy: user?.uid || 'admin',
      });

      if (user) {
        void logAdminActivity({
          actorUid: user.uid,
          actorEmail: user.email || 'admin@ceylonhorizon.lk',
          action: 'media_uploaded',
          targetId: assetId,
          summary: `Uploaded "${cleanTitle}" (${category}) to Firebase Storage (${uploaded.storagePath})`,
        });
      }

      setTitle('');
      setAltText('');
      await onReload();
      onStatus(`Uploaded "${cleanTitle}" to Firebase Storage.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Firebase Storage upload failed.';
      setUploadError(message);
      onStatus(message);
    } finally {
      URL.revokeObjectURL(objectPreview);
      setPreviewUrl('');
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleReplaceAssetFile = async (
    asset: MediaAssetRecord,
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setReplacingId(asset.id);
    setUploadError('');
    setUploadProgress(0);

    try {
      const uploaded = await uploadMediaToFirebaseStorage({
        file,
        category: (asset.category as MediaUploadCategory) || 'Destination',
        onProgress: (pct) => setUploadProgress(pct),
      });

      await updateMediaAsset(asset.id, {
        url: uploaded.url,
        storagePath: uploaded.storagePath,
        mimeType: uploaded.mimeType,
        sizeBytes: uploaded.sizeBytes,
      });

      // Only remove previous Firebase Storage object if it was managed under media/
      await safeDeleteFirebaseStorageMedia(asset.storagePath);

      if (user) {
        void logAdminActivity({
          actorUid: user.uid,
          actorEmail: user.email || 'admin@ceylonhorizon.lk',
          action: 'media_replaced',
          targetId: asset.id,
          summary: `Replaced asset "${asset.title}" in Firebase Storage`,
        });
      }

      await onReload();
      onStatus(`Replaced image for "${asset.title}".`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to replace image.';
      setUploadError(msg);
      onStatus(msg);
    } finally {
      setReplacingId(null);
      e.target.value = '';
    }
  };

  const handleRegisterUrl = async () => {
    const cleanUrl = manualUrl.trim();
    if (!cleanUrl || !title.trim()) return;
    if (!/^https:\/\/.+/i.test(cleanUrl) && !cleanUrl.startsWith('/')) {
      setUploadError('Image reference must start with https:// or a local / path.');
      return;
    }
    setUploadError('');
    setUploading(true);
    try {
      const assetId = sanitizeId(`media-${title}-${Date.now()}`);
      await saveMediaAsset({
        id: assetId,
        title: title.trim(),
        category,
        url: cleanUrl,
        storagePath: 'external-reference',
        altText: altText.trim() || title.trim(),
        mimeType: 'image/jpeg',
        sizeBytes: 0,
        uploadedBy: user?.uid || 'admin',
      });
      if (user) {
        void logAdminActivity({
          actorUid: user.uid,
          actorEmail: user.email || 'admin@ceylonhorizon.lk',
          action: 'media_registered',
          targetId: assetId,
          summary: `Registered external media "${title.trim()}" (${category})`,
        });
      }
      setTitle('');
      setAltText('');
      setManualUrl('');
      await onReload();
      onStatus('Media URL registered in asset library.');
    } finally {
      setUploading(false);
    }
  };

  const handleCopy = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      onStatus(`Path: ${url}`);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-3xl font-medium text-white">
          Firebase Media Storage Library
        </h2>
        <p className="mt-1 text-sm text-slate-300">
          Upload permanent JPEG, PNG, and WebP images (up to 5 MB) directly to Firebase Storage
          organized by category. Existing legacy paths and built-in photography remain preserved.
        </p>
      </div>

      <div className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-slate-300">Asset Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Nine Arch Morning Mist"
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2.5 text-sm text-white focus:border-blue-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">Folder / Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as MediaUploadCategory)}
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#06122B] px-3.5 py-2.5 text-sm text-white focus:border-blue-400 focus:outline-none"
            >
              <option value="Destination">Destination</option>
              <option value="Tour">Tour</option>
              <option value="Activity">Activity</option>
              <option value="Fleet">Fleet</option>
              <option value="Hero">Hero</option>
              <option value="Occasion">Occasion / Celebration</option>
              <option value="Brand">Brand / Logo</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">Alt Text</label>
            <input
              type="text"
              value={altText}
              onChange={(e) => setAltText(e.target.value)}
              placeholder="Descriptive accessibility caption"
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2.5 text-sm text-white focus:border-blue-400 focus:outline-none"
            />
          </div>
        </div>

        {(uploading || replacingId) && (
          <div className="rounded-xl border border-blue-400/30 bg-blue-950/35 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs text-blue-100">
              <span>Uploading to Firebase Storage (`media/{category.toLowerCase()}/...`)</span>
              <span className="font-mono tabular-nums">{uploadProgress}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-blue-500 transition-all duration-200"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
            {previewUrl && (
              <img
                src={previewUrl}
                alt="Upload preview"
                className="mt-2 h-20 w-32 rounded-lg border border-white/15 object-cover"
              />
            )}
          </div>
        )}

        {uploadError && (
          <div
            role="alert"
            className="rounded-xl border border-red-400/35 bg-red-950/45 px-4 py-3 text-xs text-red-200"
          >
            {uploadError}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-4 border-t border-white/10 pt-5">
          <label className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer">
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>
              {uploading ? `Uploading (${uploadProgress}%)...` : 'Upload JPEG / PNG / WebP'}
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              disabled={uploading || Boolean(replacingId)}
              className="sr-only"
            />
          </label>

          <div className="flex flex-1 min-w-[240px] items-center gap-2">
            <input
              type="url"
              value={manualUrl}
              onChange={(e) => setManualUrl(e.target.value)}
              placeholder="Or register HTTPS image URL..."
              className="w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2 text-xs text-white focus:border-blue-400 focus:outline-none"
            />
            <button
              type="button"
              disabled={uploading || !manualUrl.trim() || !title.trim()}
              onClick={() => void handleRegisterUrl()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-medium text-white hover:bg-white/10 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Register URL</span>
            </button>
          </div>
        </div>
      </div>

      {/* Category Filter */}
      <div className="flex flex-wrap gap-2">
        {(
          ['All', 'Destination', 'Tour', 'Activity', 'Fleet', 'Hero', 'Occasion', 'Brand'] as const
        ).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setFilterCategory(cat)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-medium cursor-pointer ${
              filterCategory === cat
                ? 'border-blue-400/50 bg-blue-600 text-white'
                : 'border-white/12 bg-white/[0.03] text-slate-300 hover:text-white'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {filteredAssets.length === 0 ? (
        <div className="glass-surface rounded-2xl p-10 text-center text-sm text-slate-400">
          <ImageIcon className="mx-auto h-7 w-7 text-blue-300/60" aria-hidden="true" />
          <p className="mt-3">
            No media assets in this folder yet. Built-in Sri Lankan photography remains active across
            all storefront modules.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredAssets.map((asset) => {
            const isFirebaseStored = asset.storagePath?.startsWith('media/');
            const isLegacyLocal = asset.url.startsWith('/uploads/');
            return (
              <article
                key={asset.id}
                className="glass-panel flex flex-col overflow-hidden rounded-2xl"
              >
                <div className="aspect-[16/10] w-full overflow-hidden bg-[#06122B]">
                  <SafeImage
                    src={asset.url}
                    alt={asset.altText}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-blue-200">{asset.category}</span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {isFirebaseStored
                          ? 'Firebase Storage'
                          : isLegacyLocal
                            ? 'Legacy /uploads'
                            : 'External URL'}
                      </span>
                    </div>
                    <h4 className="mt-1 truncate text-sm font-medium text-white">
                      {asset.title}
                    </h4>
                    <p className="mt-1 truncate font-mono text-[11px] text-slate-400">
                      {asset.storagePath && asset.storagePath !== 'external-reference'
                        ? asset.storagePath
                        : asset.url}
                    </p>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
                    <button
                      type="button"
                      onClick={() => void handleCopy(asset.id, asset.url)}
                      className="inline-flex items-center gap-1.5 text-xs text-blue-200 hover:text-white cursor-pointer"
                    >
                      {copiedId === asset.id ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copied URL</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copy URL</span>
                        </>
                      )}
                    </button>

                    <div className="flex items-center gap-3">
                      <label className="text-xs text-slate-200 hover:text-white cursor-pointer">
                        <span>{replacingId === asset.id ? 'Replacing...' : 'Replace'}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          disabled={Boolean(replacingId) || uploading}
                          onChange={(e) => void handleReplaceAssetFile(asset, e)}
                          className="sr-only"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={async () => {
                          await safeDeleteFirebaseStorageMedia(asset.storagePath);
                          await deleteMediaAsset(asset.id);
                          if (user) {
                            void logAdminActivity({
                              actorUid: user.uid,
                              actorEmail: user.email || 'admin@ceylonhorizon.lk',
                              action: 'media_deleted',
                              targetId: asset.id,
                              summary: `Removed media asset "${asset.title}"`,
                            });
                          }
                          await onReload();
                          onStatus('Removed media asset cleanly.');
                        }}
                        className="text-xs text-red-300 hover:text-red-200 cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Module: Live Currencies (USD, LKR, EUR, GBP, AUD)
// ---------------------------------------------------------------------------
export function AdminCurrenciesModule({
  settings,
  onReload,
  onStatus,
}: {
  settings: AdminOperationalSettings;
  onReload: () => Promise<void>;
  onStatus: (msg: string) => void;
}) {
  const { user, isSuperAdmin } = useAuth();
  const {
    rates,
    rateSource,
    updatedAt,
    disclaimer,
    loadingRates,
    refreshRates,
    markupPercent,
    setMarkupPercent,
    formatMoney,
  } = useCurrency();

  const [sampleUsd, setSampleUsd] = useState<number>(1000);
  const [defaultCurrency, setDefaultCurrency] = useState<SupportedCurrency>(
    settings.defaultCurrency,
  );
  const [saving, setSaving] = useState(false);

  const handleSaveCurrencyPolicy = async () => {
    if (!isSuperAdmin) return;
    setSaving(true);
    try {
      await saveAdminOperationalSettings({
        ...settings,
        defaultCurrency,
        exchangeMarkupPercent: markupPercent,
      });
      if (user) {
        void logAdminActivity({
          actorUid: user.uid,
          actorEmail: user.email || 'admin@ceylonhorizon.lk',
          action: 'currency_policy_updated',
          targetId: 'operations',
          summary: `Updated default currency to ${defaultCurrency} and FX margin to ${markupPercent}%`,
        });
      }
      await onReload();
      onStatus('Saved default currency & exchange margin settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-medium text-white">
            Live Currency Engine (7 Supported Currencies)
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            Powered by server-cached exchange-rate proxy. Source: {rateSource}{' '}
            {updatedAt ? `· Updated ${new Date(updatedAt).toLocaleTimeString()}` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refreshRates()}
          disabled={loadingRates}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-medium text-white hover:bg-white/10 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loadingRates ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Refresh Live FX</span>
        </button>
      </div>

      {disclaimer && (
        <div className="rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3 text-xs text-slate-300">
          {disclaimer}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {(['LKR', 'EUR', 'GBP', 'AUD', 'SGD', 'AED', 'USD'] as SupportedCurrency[]).map((code) => {
          const base = rates[code] ?? 1;
          const adjusted = code === 'USD' ? 1 : base * (1 + markupPercent / 100);
          return (
            <div key={code} className="glass-panel rounded-2xl p-5">
              <p className="text-xs text-slate-400">
                1 USD → {CURRENCY_META[code].label} ({code})
              </p>
              <p className="mt-2 font-mono text-2xl font-medium tabular-nums text-white">
                {code === 'USD' ? '1.0000' : adjusted.toFixed(code === 'LKR' ? 2 : 4)}
              </p>
              <p className="mt-1 font-mono text-xs tabular-nums text-blue-200">
                ${sampleUsd.toLocaleString()} = {formatMoney(sampleUsd, code)}
              </p>
            </div>
          );
        })}
      </div>

      <div className="glass-panel rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
          <div className="flex items-center gap-2">
            <Coins className="h-4 w-4 text-blue-300" aria-hidden="true" />
            <h3 className="font-display text-2xl font-medium text-white">
              Conversion Policy & Sample Calculator
            </h3>
          </div>
          {!isSuperAdmin && (
            <span className="rounded-lg border border-amber-400/35 bg-amber-500/15 px-2.5 py-1 text-[11px] text-amber-200">
              Owner / Super Admin required to publish changes
            </span>
          )}
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-slate-300">
              Test Quote Amount (USD)
            </label>
            <input
              type="number"
              min={1}
              value={sampleUsd}
              onChange={(e) => setSampleUsd(Math.max(1, Number(e.target.value) || 0))}
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2.5 font-mono text-sm tabular-nums text-white focus:border-blue-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              FX Conversion Spread / Buffer (%)
            </label>
            <input
              type="number"
              min={0}
              max={15}
              step={0.25}
              value={markupPercent}
              onChange={(e) =>
                setMarkupPercent(Math.max(0, Math.min(15, Number(e.target.value) || 0)))
              }
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2.5 font-mono text-sm tabular-nums text-white focus:border-blue-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Default Dossier Currency
            </label>
            <select
              value={defaultCurrency}
              onChange={(e) => setDefaultCurrency(e.target.value as SupportedCurrency)}
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#06122B] px-3.5 py-2.5 text-sm text-white focus:border-blue-400 focus:outline-none"
            >
              <option value="USD">USD ($)</option>
              <option value="LKR">LKR (Sri Lankan Rupee)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
              <option value="AUD">AUD (A$)</option>
              <option value="SGD">SGD (S$)</option>
              <option value="AED">AED (د.إ)</option>
            </select>
          </div>
        </div>

        <div className="mt-6 flex justify-end border-t border-white/10 pt-4">
          <button
            type="button"
            disabled={saving || !isSuperAdmin}
            onClick={() => void handleSaveCurrencyPolicy()}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-600 px-6 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-45 cursor-pointer"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>{saving ? 'Saving...' : 'Save Currency Settings'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Module: Website Brand Logo & Editorial Content Editor
// ---------------------------------------------------------------------------
export function AdminContentModule({
  mediaAssets = [],
  onReload,
  onStatus,
}: {
  mediaAssets?: MediaAssetRecord[];
  onReload?: () => Promise<void>;
  onStatus: (msg: string) => void;
}) {
  const { user } = useAuth();
  const { siteContent, refreshCatalog } = useCatalog();
  const [draft, setDraft] = useState<SiteContentConfig>(siteContent);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoProgress, setLogoProgress] = useState(0);
  const [testingReviews, setTestingReviews] = useState(false);
  const [reviewPreview, setReviewPreview] = useState<LiveReviewsBundle | null>(null);
  const [reviewError, setReviewError] = useState<string>('');

  useEffect(() => {
    setDraft(siteContent);
  }, [siteContent]);

  const persistContent = async (next: SiteContentConfig, successMsg: string) => {
    setSaving(true);
    try {
      await saveContentSiteConfig(next);
      if (user) {
        void logAdminActivity({
          actorUid: user.uid,
          actorEmail: user.email || 'admin@ceylonhorizon.lk',
          action: 'site_content_updated',
          targetId: 'siteConfig/content',
          summary: successMsg,
        });
      }
      await refreshCatalog();
      if (onReload) await onReload();
      onStatus(successMsg);
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    await persistContent(
      draft,
      'Published updated website logo, homepage copy, concierge details, and live review links.',
    );
  };

  const handleTestLiveReviews = async (override?: SiteContentConfig) => {
    const target = override ?? draft;
    setTestingReviews(true);
    setReviewError('');
    try {
      const qs = new URLSearchParams({
        googleUrl: target.googleReviewsUrl.trim(),
        googlePlaceId: target.googlePlaceId.trim(),
        tripadvisorUrl: target.tripadvisorReviewsUrl.trim(),
        refresh: '1',
      });
      const res = await fetch(`/api/reviews/live?${qs.toString()}`);
      if (!res.ok) {
        throw new Error(`Sync check returned status ${res.status}`);
      }
      const data = (await res.json()) as LiveReviewsBundle;
      setReviewPreview(data);
    } catch (err) {
      setReviewError(
        err instanceof Error ? err.message : 'Unable to reach live review endpoint.',
      );
    } finally {
      setTestingReviews(false);
    }
  };

  const handleLogoFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingLogo(true);
    setLogoProgress(0);
    try {
      const uploaded = await uploadMediaToFirebaseStorage({
        file,
        category: 'Brand',
        onProgress: (pct) => setLogoProgress(pct),
      });

      await saveMediaAsset({
        id: sanitizeId(`logo-${Date.now()}`),
        title: `Website Logo (${file.name.replace(/\.[^.]+$/, '')})`,
        category: 'Brand',
        url: uploaded.url,
        storagePath: uploaded.storagePath,
        altText: 'Ceylon Horizon brand logo',
        mimeType: uploaded.mimeType,
        sizeBytes: uploaded.sizeBytes,
        uploadedBy: user?.uid || 'admin',
      });

      const updated = { ...draft, brandLogoUrl: uploaded.url };
      setDraft(updated);
      await persistContent(
        updated,
        'Uploaded new brand logo to Firebase Storage and published live.',
      );
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Logo upload failed.');
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  const activeLogoPreview = draft.brandLogoUrl || DEFAULT_BRAND_LOGO;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-medium text-white">
            Brand Logo & Website Content
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            Change the active Ceylon Horizon website logo, Hero headlines, and concierge studio
            details live.
          </p>
        </div>

        <button
          type="button"
          disabled={saving || uploadingLogo}
          onClick={() => void handleSave()}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-600 px-6 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          <span>{saving ? 'Publishing...' : 'Publish Logo & Copy'}</span>
        </button>
      </div>

      {/* Brand Logo Manager */}
      <div className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-blue-300" aria-hidden="true" />
            <h3 className="font-display text-2xl font-medium text-white">
              Website Brand Logo
            </h3>
          </div>
          {draft.brandLogoUrl !== DEFAULT_BRAND_LOGO && (
            <button
              type="button"
              disabled={saving || uploadingLogo}
              onClick={() => {
                const updated = { ...draft, brandLogoUrl: DEFAULT_BRAND_LOGO };
                setDraft(updated);
                void persistContent(
                  updated,
                  'Restored the default Ceylon Horizon brand logo.',
                );
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />
              <span>Restore Default Logo</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Live Logo Preview */}
          <div className="flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#040B1A]/75 p-5 lg:col-span-4">
            <img
              src={activeLogoPreview}
              alt="Active Ceylon Horizon brand logo preview"
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.src = DEFAULT_BRAND_LOGO;
              }}
              className="h-24 w-24 rounded-2xl border border-blue-400/35 object-cover shadow-[0_10px_30px_rgba(37,99,235,0.3)]"
            />
            <p className="mt-3 text-xs font-medium text-white">
              Navbar, Footer & Admin Preview
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Square 1:1 PNG, JPEG, or WebP works best
            </p>
          </div>

          {/* Upload / URL / Library Selection */}
          <div className="space-y-4 lg:col-span-8">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer">
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>
                  {uploadingLogo
                    ? `Uploading Logo (${logoProgress}%)...`
                    : 'Upload New Logo Image'}
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleLogoFileUpload}
                  disabled={uploadingLogo || saving}
                  className="sr-only"
                />
              </label>

              <span className="text-xs text-slate-400">
                Updates live across Navbar, Footer, Admin Desk & Browser Tab
              </span>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Or Paste Logo Image URL / Path
              </label>
              <div className="mt-1.5 flex flex-wrap gap-2">
                <input
                  type="text"
                  value={draft.brandLogoUrl}
                  onChange={(e) =>
                    setDraft({ ...draft, brandLogoUrl: e.target.value })
                  }
                  placeholder="/uploads/... or https://..."
                  className="flex-1 min-w-[220px] rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={saving || !draft.brandLogoUrl.trim()}
                  onClick={() =>
                    void persistContent(
                      draft,
                      'Saved custom logo URL across the website.',
                    )
                  }
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-400/35 bg-blue-600/20 px-4 py-2 text-xs font-medium text-blue-100 hover:bg-blue-600/35 disabled:opacity-50 cursor-pointer"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Apply Logo</span>
                </button>
              </div>
            </div>

            {mediaAssets.length > 0 && (
              <div>
                <p className="text-xs font-medium text-slate-300">
                  Or Pick from Uploaded Media Library
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {mediaAssets.slice(0, 8).map((asset) => {
                    const selected = draft.brandLogoUrl === asset.url;
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => {
                          const updated = { ...draft, brandLogoUrl: asset.url };
                          setDraft(updated);
                          void persistContent(
                            updated,
                            `Set "${asset.title}" as the website logo.`,
                          );
                        }}
                        title={asset.title}
                        className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                          selected
                            ? 'border-blue-400 bg-blue-600/25 text-white'
                            : 'border-white/12 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:text-white'
                        }`}
                      >
                        <img
                          src={asset.url}
                          alt={asset.altText}
                          referrerPolicy="no-referrer"
                          className="h-6 w-6 rounded-md object-cover shrink-0"
                        />
                        <span className="max-w-[120px] truncate">{asset.title}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-2 border-b border-white/10 pb-3">
          <FileText className="h-4 w-4 text-blue-300" aria-hidden="true" />
          <h3 className="font-display text-2xl font-medium text-white">
            Hero & Studio Copy
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-300">Hero Eyebrow</label>
            <input
              type="text"
              value={draft.heroEyebrow}
              onChange={(e) => setDraft({ ...draft, heroEyebrow: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2.5 text-sm text-white focus:border-blue-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">Hero Headline</label>
            <input
              type="text"
              value={draft.heroTitle}
              onChange={(e) => setDraft({ ...draft, heroTitle: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2.5 text-sm text-white focus:border-blue-400 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-300">Hero Subtitle</label>
            <textarea
              rows={2}
              value={draft.heroSubtitle}
              onChange={(e) => setDraft({ ...draft, heroSubtitle: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2.5 text-sm text-white focus:border-blue-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Concierge Email
            </label>
            <input
              type="email"
              value={draft.conciergeEmail}
              onChange={(e) => setDraft({ ...draft, conciergeEmail: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2.5 text-sm text-white focus:border-blue-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">
              Concierge Phone
            </label>
            <input
              type="text"
              value={draft.conciergePhone}
              onChange={(e) => setDraft({ ...draft, conciergePhone: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2.5 text-sm text-white focus:border-blue-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">
              WhatsApp Booking Number
            </label>
            <input
              type="text"
              value={draft.conciergeWhatsapp}
              onChange={(e) => setDraft({ ...draft, conciergeWhatsapp: e.target.value })}
              placeholder="+94 77 123 4567"
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2.5 font-mono text-sm text-white focus:border-blue-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">
              Studio Addresses
            </label>
            <input
              type="text"
              value={draft.officeAddress}
              onChange={(e) => setDraft({ ...draft, officeAddress: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2.5 text-sm text-white focus:border-blue-400 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Live Review Accounts (Google & Tripadvisor) */}
      <div className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-blue-300" aria-hidden="true" />
              <h3 className="font-display text-2xl font-medium text-white">
                Live Review Accounts (Google & Tripadvisor)
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-300">
              Leave blank to keep reserved empty slots on the website. Once you paste and save an
              account URL, the storefront automatically pulls live ratings and reviews.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={testingReviews || saving}
              onClick={() => void handleTestLiveReviews()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-400/35 bg-blue-600/20 px-4 py-1.5 text-xs font-medium text-blue-100 hover:bg-blue-600/35 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${testingReviews ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{testingReviews ? 'Syncing...' : 'Test & Sync Live Reviews'}</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                await persistContent(
                  draft,
                  'Saved live Google & Tripadvisor review links to the website.',
                );
                void handleTestLiveReviews(draft);
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save & Link Accounts</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Google Reviews Account */}
          <div className="rounded-2xl border border-white/10 bg-[#040B1A]/65 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-medium text-white">Google Business / Maps Reviews</h4>
                <p className="mt-0.5 text-xs text-slate-400">
                  {draft.googleReviewsUrl.trim() || draft.googlePlaceId.trim()
                    ? 'Account link configured'
                    : 'Blank slot — not linked yet'}
                </p>
              </div>
              {(draft.googleReviewsUrl || draft.googlePlaceId) && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    const updated = { ...draft, googleReviewsUrl: '', googlePlaceId: '' };
                    setDraft(updated);
                    void persistContent(
                      updated,
                      'Unlinked Google Reviews account — website slot reverted to blank.',
                    );
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-400/25 bg-red-950/30 px-2.5 py-1 text-[11px] text-red-200 hover:bg-red-950/50 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  <span>Unlink</span>
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Google Maps or Review Page URL
              </label>
              <input
                type="url"
                value={draft.googleReviewsUrl}
                onChange={(e) =>
                  setDraft({ ...draft, googleReviewsUrl: e.target.value })
                }
                placeholder="https://www.google.com/maps/place/... or https://g.page/r/..."
                className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/90 px-3.5 py-2.5 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Google Place ID (Optional — recommended for instant API sync)
              </label>
              <input
                type="text"
                value={draft.googlePlaceId}
                onChange={(e) => setDraft({ ...draft, googlePlaceId: e.target.value })}
                placeholder="ChIJ..."
                className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/90 px-3.5 py-2.5 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
              />
            </div>

            {reviewPreview?.google && (
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-white">
                    {reviewPreview.google.placeName || 'Google Status'}
                  </span>
                  {reviewPreview.google.rating !== null && (
                    <span className="inline-flex items-center gap-1 font-medium text-amber-300 tabular-nums">
                      <Star className="h-3.5 w-3.5 fill-amber-300" aria-hidden="true" />
                      {reviewPreview.google.rating.toFixed(1)}
                      {reviewPreview.google.reviewCount !== null
                        ? ` (${reviewPreview.google.reviewCount})`
                        : ''}
                    </span>
                  )}
                </div>
                <p className="text-slate-300">{reviewPreview.google.statusNote}</p>
                {reviewPreview.google.reviews.length > 0 && (
                  <p className="text-emerald-300">
                    Loaded {reviewPreview.google.reviews.length} live Google reviews.
                  </p>
                )}
                {getSafeExternalHref(reviewPreview.google.profileUrl) && (
                  <a
                    href={getSafeExternalHref(reviewPreview.google.profileUrl) ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-blue-300 hover:text-blue-200 underline"
                  >
                    <span>Open linked Google profile</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Tripadvisor Account */}
          <div className="rounded-2xl border border-white/10 bg-[#040B1A]/65 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-medium text-white">Tripadvisor Listing & Reviews</h4>
                <p className="mt-0.5 text-xs text-slate-400">
                  {draft.tripadvisorReviewsUrl.trim()
                    ? 'Account link configured'
                    : 'Blank slot — not linked yet'}
                </p>
              </div>
              {draft.tripadvisorReviewsUrl && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    const updated = { ...draft, tripadvisorReviewsUrl: '' };
                    setDraft(updated);
                    void persistContent(
                      updated,
                      'Unlinked Tripadvisor account — website slot reverted to blank.',
                    );
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-400/25 bg-red-950/30 px-2.5 py-1 text-[11px] text-red-200 hover:bg-red-950/50 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  <span>Unlink</span>
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Tripadvisor Business / Attraction URL
              </label>
              <input
                type="url"
                value={draft.tripadvisorReviewsUrl}
                onChange={(e) =>
                  setDraft({ ...draft, tripadvisorReviewsUrl: e.target.value })
                }
                placeholder="https://www.tripadvisor.com/Attraction_Review-..."
                className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/90 px-3.5 py-2.5 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
              />
            </div>

            {reviewPreview?.tripadvisor && (
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-white">
                    {reviewPreview.tripadvisor.placeName || 'Tripadvisor Status'}
                  </span>
                  {reviewPreview.tripadvisor.rating !== null && (
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-300 tabular-nums">
                      <Star className="h-3.5 w-3.5 fill-emerald-300" aria-hidden="true" />
                      {reviewPreview.tripadvisor.rating.toFixed(1)}
                      {reviewPreview.tripadvisor.reviewCount !== null
                        ? ` (${reviewPreview.tripadvisor.reviewCount})`
                        : ''}
                    </span>
                  )}
                </div>
                <p className="text-slate-300">{reviewPreview.tripadvisor.statusNote}</p>
                {reviewPreview.tripadvisor.reviews.length > 0 && (
                  <p className="text-emerald-300">
                    Loaded {reviewPreview.tripadvisor.reviews.length} live Tripadvisor reviews.
                  </p>
                )}
                {getSafeExternalHref(reviewPreview.tripadvisor.profileUrl) && (
                  <a
                    href={getSafeExternalHref(reviewPreview.tripadvisor.profileUrl) ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-300 hover:text-emerald-200 underline"
                  >
                    <span>Open linked Tripadvisor page</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        {reviewError && (
          <p className="text-xs text-red-300">{reviewError}</p>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Module: SEO & Search Visibility Controls
// ---------------------------------------------------------------------------
export function AdminSeoModule({
  onStatus,
}: {
  onStatus: (msg: string) => void;
}) {
  const { user } = useAuth();
  const { seoConfig, refreshCatalog } = useCatalog();
  const [draft, setDraft] = useState<SiteSeoConfig>(seoConfig);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(seoConfig);
  }, [seoConfig]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveSeoSiteConfig(draft);
      await refreshCatalog();
      if (user) {
        await logAdminActivity({
          actorUid: user.uid,
          actorEmail: user.email || 'admin',
          action: 'update_seo_config',
          targetId: 'siteConfig/seo',
          summary: `Updated SEO title "${draft.seoTitle.slice(0, 60)}" and search metadata.`,
        });
      }
      onStatus('Saved SEO title, meta description, OpenGraph, and business schema settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-medium text-white">
            SEO &amp; Search Visibility
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            Manage meta tags, canonical domain, OpenGraph share card, and Google Search Console / GA4 hooks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/sitemap.xml"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/10"
          >
            <Globe className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />
            <span>View Sitemap XML</span>
            <ExternalLink className="h-3 w-3 opacity-70" aria-hidden="true" />
          </a>
          <a
            href="/robots.txt"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/10"
          >
            <span>robots.txt</span>
            <ExternalLink className="h-3 w-3 opacity-70" aria-hidden="true" />
          </a>
          <button
            type="button"
            onClick={() => setDraft(DEFAULT_SITE_SEO)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Defaults</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{saving ? 'Saving...' : 'Save SEO Settings'}</span>
          </button>
        </div>
      </div>

      {/* Live Google SERP Preview */}
      <div className="glass-surface rounded-2xl border border-blue-400/25 p-5">
        <p className="text-[11px] font-medium uppercase tracking-wider text-blue-300">
          Search Engine Snippet Preview
        </p>
        <p className="mt-2 text-xs text-emerald-300 font-mono truncate">
          {draft.canonicalBaseUrl || 'https://your-ceylon-horizon-domain.com'}
        </p>
        <p className="mt-0.5 text-lg font-medium text-blue-200 truncate">
          {draft.seoTitle || DEFAULT_SITE_SEO.seoTitle}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-slate-300 line-clamp-2">
          {draft.seoDescription || DEFAULT_SITE_SEO.seoDescription}
        </p>
      </div>

      <div className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-300">
              Page Title (&lt;title&gt; &amp; OpenGraph Title)
            </label>
            <input
              type="text"
              value={draft.seoTitle}
              onChange={(e) => setDraft({ ...draft, seoTitle: e.target.value })}
              maxLength={160}
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2.5 text-xs text-white focus:border-blue-400 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-300">
              Meta Description ({draft.seoDescription.length}/360)
            </label>
            <textarea
              rows={2}
              value={draft.seoDescription}
              onChange={(e) => setDraft({ ...draft, seoDescription: e.target.value })}
              maxLength={360}
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2 text-xs text-white focus:border-blue-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Canonical Production Domain URL
            </label>
            <input
              type="url"
              value={draft.canonicalBaseUrl}
              onChange={(e) => setDraft({ ...draft, canonicalBaseUrl: e.target.value })}
              placeholder="https://www.ceylonhorizon.lk"
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Social Share OG Image URL
            </label>
            <input
              type="text"
              value={draft.ogImageUrl}
              onChange={(e) => setDraft({ ...draft, ogImageUrl: e.target.value })}
              placeholder="https://... or /src/assets/..."
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-300">
              Target Keywords (comma separated)
            </label>
            <input
              type="text"
              value={draft.keywords}
              onChange={(e) => setDraft({ ...draft, keywords: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2 text-xs text-white focus:border-blue-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Google Analytics Measurement ID (Optional)
            </label>
            <input
              type="text"
              value={draft.googleAnalyticsId}
              onChange={(e) => setDraft({ ...draft, googleAnalyticsId: e.target.value })}
              placeholder="G-XXXXXXXXXX"
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Google Search Console Verification Content
            </label>
            <input
              type="text"
              value={draft.googleSearchConsoleMeta}
              onChange={(e) =>
                setDraft({ ...draft, googleSearchConsoleMeta: e.target.value })
              }
              placeholder="Paste content token from Search Console meta tag"
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Public Brand Name (Schema.org)
            </label>
            <input
              type="text"
              value={draft.businessName}
              onChange={(e) => setDraft({ ...draft, businessName: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2 text-xs text-white focus:border-blue-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Legal Entity Name (Schema.org)
            </label>
            <input
              type="text"
              value={draft.businessLegalName}
              onChange={(e) => setDraft({ ...draft, businessLegalName: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2 text-xs text-white focus:border-blue-400 focus:outline-none"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Module: Legal Policies & Booking Terms Editor
// ---------------------------------------------------------------------------
export function AdminPoliciesModule({
  onStatus,
}: {
  onStatus: (msg: string) => void;
}) {
  const { user } = useAuth();
  const { policiesConfig, refreshCatalog } = useCatalog();
  const [draft, setDraft] = useState<SitePoliciesConfig>(policiesConfig);
  const [activeSlug, setActiveSlug] = useState<PolicySlug>('booking-policy');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(policiesConfig);
  }, [policiesConfig]);

  const activeMeta = useMemo(
    () => POLICY_META.find((p) => p.slug === activeSlug) ?? POLICY_META[0],
    [activeSlug],
  );

  const handleSave = async () => {
    setSaving(true);
    try {
      await savePoliciesSiteConfig(draft);
      await refreshCatalog();
      if (user) {
        await logAdminActivity({
          actorUid: user.uid,
          actorEmail: user.email || 'admin',
          action: 'update_legal_policies',
          targetId: 'siteConfig/policies',
          summary: `Published legal policies (active section: ${activeMeta.shortTitle}).`,
        });
      }
      onStatus('Published all 7 legal and booking policy documents to live website.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-medium text-white">
            Legal &amp; Booking Policies
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            Review and customize the 7 tourism compliance documents linked in the footer and booking agreement.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/policies/${activeMeta.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/10"
          >
            <Scale className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />
            <span>Preview Public Route</span>
            <ExternalLink className="h-3 w-3 opacity-70" aria-hidden="true" />
          </a>
          <button
            type="button"
            onClick={() => setDraft(DEFAULT_SITE_POLICIES)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset Templates</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{saving ? 'Publishing...' : 'Publish Policies'}</span>
          </button>
        </div>
      </div>

      <div className="glass-surface rounded-2xl border border-amber-400/25 px-4 py-3 text-xs text-amber-100">
        Note: Default drafts are structured operational templates. Have your legal advisor review and update wording before commercial launch.
      </div>

      <div className="flex flex-wrap gap-2">
        {POLICY_META.map((item) => (
          <button
            key={item.slug}
            type="button"
            onClick={() => setActiveSlug(item.slug)}
            className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
              activeSlug === item.slug
                ? 'border-blue-400/60 bg-blue-600 text-white'
                : 'border-white/12 bg-white/[0.03] text-slate-300 hover:bg-white/[0.08]'
            }`}
          >
            {item.shortTitle}
          </button>
        ))}
      </div>

      <div className="glass-panel rounded-2xl p-6 space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <p className="text-sm font-medium text-white">{activeMeta.title}</p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-400">
              Public URL: /policies/{activeMeta.slug}
            </p>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">
              Effective / Version Label (shown on all policy pages)
            </label>
            <input
              type="text"
              value={draft.policyUpdatedLabel}
              onChange={(e) =>
                setDraft({ ...draft, policyUpdatedLabel: e.target.value })
              }
              className="mt-1 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3 py-2 text-xs text-white focus:border-blue-400 focus:outline-none"
            />
          </div>
        </div>

        <textarea
          rows={11}
          value={draft[activeMeta.field]}
          onChange={(e) =>
            setDraft({
              ...draft,
              [activeMeta.field]: e.target.value,
            })
          }
          className="w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-4 py-3 text-xs leading-relaxed text-white focus:border-blue-400 focus:outline-none"
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Module: Admin Activity & Audit Logs
// ---------------------------------------------------------------------------
export function AdminLogsModule({
  logs,
  onReload,
}: {
  logs: AdminActivityLogRecord[];
  onReload: () => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.actorEmail.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q) ||
        (l.targetId || '').toLowerCase().includes(q),
    );
  }, [logs, search]);

  const formatTimestamp = (ts: unknown): string => {
    if (!ts) return 'Recent';
    if (typeof ts === 'string') return ts.slice(0, 19).replace('T', ' ');
    if (
      typeof ts === 'object' &&
      ts !== null &&
      'toDate' in ts &&
      typeof (ts as { toDate: () => Date }).toDate === 'function'
    ) {
      return (ts as { toDate: () => Date }).toDate().toISOString().slice(0, 19).replace('T', ' ');
    }
    if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
      const secs = Number((ts as { seconds: unknown }).seconds);
      if (Number.isFinite(secs)) {
        return new Date(secs * 1000).toISOString().slice(0, 19).replace('T', ' ');
      }
    }
    return 'Recorded';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-medium text-white">
            Administrator Activity Logs
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            Immutable audit trail of logins, booking updates, pricing rules, media assets, and team permissions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter actor, action, dossier..."
              className="w-64 rounded-xl border border-white/15 bg-[#040B1A]/80 py-2 pr-3 pl-9 text-xs text-white focus:border-blue-400 focus:outline-none"
            />
          </div>
          <button
            type="button"
            disabled={refreshing}
            onClick={async () => {
              setRefreshing(true);
              try {
                await onReload();
              } finally {
                setRefreshing(false);
              }
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/10 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh Logs</span>
          </button>
        </div>
      </div>

      <div className="glass-panel overflow-hidden rounded-2xl">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            No activity log entries recorded yet. Admin actions are captured automatically as you manage operations.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 bg-white/[0.02] text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Timestamp (UTC)</th>
                  <th className="px-4 py-3 font-medium">Administrator</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8">
                {filtered.map((entry) => (
                  <tr key={entry.id} className="hover:bg-white/[0.03]">
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                      {formatTimestamp(entry.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-blue-200 whitespace-nowrap">
                      {entry.actorEmail}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] text-white">
                        <Activity className="h-3 w-3 text-blue-300" aria-hidden="true" />
                        <span>{entry.action}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-200">
                      <p>{entry.summary}</p>
                      {entry.targetId && (
                        <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                          Target: {entry.targetId}
                        </p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Module: Secure Admin Settings, RBAC Team & Notification Channels
// ---------------------------------------------------------------------------
export function AdminSettingsModule({
  settings,
  team,
  onReload,
  onStatus,
}: {
  settings: AdminOperationalSettings;
  team: AdminProfile[];
  onReload: () => Promise<void>;
  onStatus: (msg: string) => void;
}) {
  const { user, isSuperAdmin, getIdToken } = useAuth();
  const [draft, setDraft] = useState<AdminOperationalSettings>(settings);
  const [newUid, setNewUid] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<'manager' | 'super_admin'>('manager');
  const [backendCheck, setBackendCheck] = useState<string>('Checking...');
  const [notifHealth, setNotifHealth] = useState<{
    emailConfigured: boolean;
    provider: string;
    senderConfigured: boolean;
    adminAlertEmailConfigured: boolean;
    turnstileConfigured: boolean;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    fetch('/api/notifications/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setNotifHealth(data);
      })
      .catch(() => {
        // Ignore transient offline error
      });
  }, []);

  const verifyServerSession = async () => {
    const token = await getIdToken();
    if (!token) {
      setBackendCheck('Not signed in');
      return;
    }
    const res = await fetch('/api/admin/verify', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const json = (await res.json()) as { email?: string };
      setBackendCheck(`Verified by server (${json.email})`);
    } else {
      setBackendCheck(`Denied (${res.status})`);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-medium text-white">
            Security, Notifications &amp; Admin Team
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            Role-based Firestore authorization, server email transport diagnostics, and RBAC team management.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void verifyServerSession()}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-blue-400/35 bg-blue-600/20 px-4 py-2 text-xs font-medium text-blue-100 hover:bg-blue-600/35 cursor-pointer"
        >
          <ShieldCheck className="h-4 w-4 text-blue-300" aria-hidden="true" />
          <span>Verify Backend Auth</span>
        </button>
      </div>

      {backendCheck !== 'Checking...' && (
        <div className="glass-surface rounded-xl px-4 py-3 text-xs text-blue-200">
          Backend Session Status: <span className="font-mono text-white">{backendCheck}</span>
        </div>
      )}

      {/* Server Email Service & Security Transport Status */}
      {notifHealth && (
        <div
          className={`rounded-2xl border p-4 text-xs ${
            notifHealth.emailConfigured
              ? 'border-emerald-400/30 bg-emerald-950/25 text-emerald-100'
              : 'border-amber-400/30 bg-amber-950/25 text-amber-100'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-medium">
              <Mail className="h-4 w-4" aria-hidden="true" />
              <span>
                Transactional Email Service:{' '}
                {notifHealth.emailConfigured
                  ? 'Connected (Resend Server API Ready)'
                  : 'Not Configured on Server — Falling Back to Mailto / WhatsApp Links'}
              </span>
            </div>
            <span className="font-mono text-[11px] opacity-90">
              Turnstile Captcha: {notifHealth.turnstileConfigured ? 'Active' : 'Optional / Off'}
            </span>
          </div>
          {!notifHealth.emailConfigured && (
            <p className="mt-1.5 text-[11px] text-amber-200/90">
              Set <span className="font-mono">RESEND_API_KEY</span>,{' '}
              <span className="font-mono">RESEND_FROM_EMAIL</span>, and{' '}
              <span className="font-mono">ADMIN_ALERT_EMAIL</span> in your server environment to send automatic HTML confirmation emails without leaving the dashboard.
            </p>
          )}
        </div>
      )}

      {/* Email & WhatsApp Alert Settings (Owner-Only Write Protection) */}
      <div className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-2xl font-medium text-white">
            Email &amp; WhatsApp Dispatch Configuration
          </h3>
          {!isSuperAdmin && (
            <span className="rounded-lg border border-amber-400/30 bg-amber-950/35 px-2.5 py-1 text-[11px] text-amber-200">
              Super Admin required to modify settings
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <label className="flex items-center justify-between text-sm font-medium text-white cursor-pointer">
              <span>Email Inquiry Alerts</span>
              <input
                type="checkbox"
                disabled={!isSuperAdmin}
                checked={draft.emailNotificationsEnabled}
                onChange={(e) =>
                  setDraft({ ...draft, emailNotificationsEnabled: e.target.checked })
                }
                className="h-4 w-4 accent-blue-600"
              />
            </label>
            <input
              type="email"
              disabled={!isSuperAdmin}
              value={draft.alertRecipientEmail}
              onChange={(e) => setDraft({ ...draft, alertRecipientEmail: e.target.value })}
              placeholder="concierge@ceylonhorizon.lk"
              className="w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2 text-xs text-white focus:border-blue-400 focus:outline-none disabled:opacity-60"
            />
          </div>

          <div className="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <label className="flex items-center justify-between text-sm font-medium text-white cursor-pointer">
              <span>WhatsApp Concierge Alerts</span>
              <input
                type="checkbox"
                disabled={!isSuperAdmin}
                checked={draft.whatsappNotificationsEnabled}
                onChange={(e) =>
                  setDraft({ ...draft, whatsappNotificationsEnabled: e.target.checked })
                }
                className="h-4 w-4 accent-blue-600"
              />
            </label>
            <input
              type="text"
              disabled={!isSuperAdmin}
              value={draft.whatsappBusinessNumber}
              onChange={(e) =>
                setDraft({ ...draft, whatsappBusinessNumber: e.target.value })
              }
              placeholder="+94771234567"
              className="w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2 font-mono text-xs text-white focus:border-blue-400 focus:outline-none disabled:opacity-60"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300">
            Default Concierge Auto-Reply Message
          </label>
          <textarea
            rows={2}
            disabled={!isSuperAdmin}
            value={draft.autoReplyTemplate}
            onChange={(e) => setDraft({ ...draft, autoReplyTemplate: e.target.value })}
            className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2.5 text-xs text-white focus:border-blue-400 focus:outline-none disabled:opacity-60"
          />
        </div>

        <div className="flex justify-end border-t border-white/10 pt-4">
          <button
            type="button"
            disabled={saving || !isSuperAdmin}
            onClick={async () => {
              setSaving(true);
              try {
                await saveAdminOperationalSettings(draft);
                if (user) {
                  await logAdminActivity({
                    actorUid: user.uid,
                    actorEmail: user.email || 'admin',
                    action: 'update_operational_settings',
                    targetId: 'adminSettings/operations',
                    summary: `Updated alert channels (Email: ${draft.alertRecipientEmail}, WhatsApp: ${draft.whatsappBusinessNumber}).`,
                  });
                }
                await onReload();
                onStatus('Saved notification and operational settings.');
              } finally {
                setSaving(false);
              }
            }}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-600 px-6 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-45 cursor-pointer"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>Save Notification Settings</span>
          </button>
        </div>
      </div>

      {/* Admin RBAC Team Allowlist */}
      <div className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="border-b border-white/10 pb-3">
          <h3 className="font-display text-2xl font-medium text-white">
            Authorized Administrators (RBAC Allowlist)
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            Only verified Google accounts listed as Active in Firestore /admins can access this
            dashboard or mutate pricing and bookings. Sensitive financial/system controls require Super Admin.
          </p>
        </div>

        <div className="space-y-2">
          {team.map((member) => (
            <div
              key={member.uid}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3 text-xs"
            >
              <div>
                <p className="font-medium text-white">
                  {member.displayName}{' '}
                  <span className="font-mono text-slate-400">({member.email})</span>
                </p>
                <p className="mt-0.5 text-slate-400">
                  Role: {member.role} · Status: {member.status} · UID:{' '}
                  <span className="font-mono">{member.uid}</span>
                </p>
              </div>

              {isSuperAdmin && member.uid !== user?.uid && (
                <button
                  type="button"
                  onClick={async () => {
                    await removeAdminTeamMember(member.uid);
                    if (user) {
                      await logAdminActivity({
                        actorUid: user.uid,
                        actorEmail: user.email || 'admin',
                        action: 'revoke_admin_access',
                        targetId: member.uid,
                        summary: `Revoked administrator permissions for ${member.email}.`,
                      });
                    }
                    await onReload();
                    onStatus(`Revoked admin access for ${member.email}.`);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-400/25 bg-red-950/30 px-3 py-1.5 text-red-200 hover:bg-red-950/50 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Revoke</span>
                </button>
              )}
            </div>
          ))}
        </div>

        {isSuperAdmin && (
          <div className="grid grid-cols-1 gap-3 border-t border-white/10 pt-4 sm:grid-cols-12">
            <input
              type="text"
              value={newUid}
              onChange={(e) => setNewUid(e.target.value)}
              placeholder="Firebase User UID"
              className="rounded-xl border border-white/15 bg-[#040B1A]/80 px-3 py-2 font-mono text-xs text-white sm:col-span-3"
            />
            <input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Verified Google Email"
              className="rounded-xl border border-white/15 bg-[#040B1A]/80 px-3 py-2 text-xs text-white sm:col-span-3"
            />
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Staff Name"
              className="rounded-xl border border-white/15 bg-[#040B1A]/80 px-3 py-2 text-xs text-white sm:col-span-2"
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as 'manager' | 'super_admin')}
              className="rounded-xl border border-white/15 bg-[#06122B] px-3 py-2 text-xs text-white sm:col-span-2"
            >
              <option value="manager">Manager</option>
              <option value="super_admin">Super Admin</option>
            </select>
            <button
              type="button"
              disabled={!newUid.trim() || !newEmail.includes('@') || !newName.trim()}
              onClick={async () => {
                await saveAdminTeamMember({
                  uid: newUid.trim(),
                  email: newEmail.trim(),
                  displayName: newName.trim(),
                  role: newRole,
                  status: 'active',
                });
                if (user) {
                  await logAdminActivity({
                    actorUid: user.uid,
                    actorEmail: user.email || 'admin',
                    action: 'grant_admin_access',
                    targetId: newUid.trim(),
                    summary: `Granted ${newRole} access to ${newEmail.trim()}.`,
                  });
                }
                setNewUid('');
                setNewEmail('');
                setNewName('');
                await onReload();
                onStatus('Added authorized administrator to Firestore allowlist.');
              }}
              className="inline-flex min-h-[38px] items-center justify-center rounded-xl bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40 sm:col-span-2 cursor-pointer"
            >
              Grant Access
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

