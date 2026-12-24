import { ArrowLeft, FileText, ShieldCheck, X } from 'lucide-react';
import { POLICY_META, PolicySlug } from '../config/policiesAndSeo';
import { useCatalog } from '../context/CatalogContext';

export function LegalPolicyModal({
  isOpen,
  activeSlug,
  onSelectSlug,
  onClose,
  pageMode = false,
}: {
  isOpen: boolean;
  activeSlug: PolicySlug;
  onSelectSlug: (slug: PolicySlug) => void;
  onClose: () => void;
  pageMode?: boolean;
}) {
  const { policiesConfig, siteContent } = useCatalog();

  if (!pageMode && !isOpen) return null;

  const activeMeta =
    POLICY_META.find((p) => p.slug === activeSlug) ?? POLICY_META[0];
  const bodyText = policiesConfig[activeMeta.field] || '';
  const paragraphs = bodyText
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const innerCard = (
    <div className="glass-panel w-full max-w-4xl overflow-hidden rounded-3xl border border-white/15 bg-[#06122B]/95 shadow-2xl">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 bg-[#040B1A] px-6 py-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-blue-400/30 bg-blue-600/20 text-blue-300">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-blue-300/90">
              ISLE OF CEYLON Governance & Guest Policies
            </p>
            <h1 className="font-display text-2xl font-medium text-white">
              {activeMeta.title}
            </h1>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
        >
          {pageMode ? (
            <>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Return to Storefront</span>
            </>
          ) : (
            <>
              <X className="h-4 w-4" aria-hidden="true" />
              <span>Close</span>
            </>
          )}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12">
        <nav
          aria-label="Policy Documents"
          className="border-b border-white/10 bg-[#040B1A]/60 p-4 md:col-span-4 md:border-r md:border-b-0"
        >
          <p className="mb-2.5 px-2 text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Legal & Operational Policies
          </p>
          <div className="flex flex-row gap-1.5 overflow-x-auto md:flex-col">
            {POLICY_META.map((item) => {
              const active = item.slug === activeMeta.slug;
              return (
                <button
                  key={item.slug}
                  type="button"
                  onClick={() => onSelectSlug(item.slug)}
                  className={`flex min-h-[38px] items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap md:whitespace-normal cursor-pointer ${
                    active
                      ? 'border border-blue-400/40 bg-blue-600/25 text-white'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5 shrink-0 text-blue-300" aria-hidden="true" />
                  <span>{item.shortTitle}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="max-h-[68vh] overflow-y-auto p-6 sm:p-8 md:col-span-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3 text-[11px] text-slate-400">
            <span>Status: {policiesConfig.policyUpdatedLabel}</span>
            {siteContent.conciergeEmail && (
              <span>Contact: {siteContent.conciergeEmail}</span>
            )}
          </div>

          <div className="space-y-4 text-sm leading-relaxed text-slate-200">
            {paragraphs.map((para, idx) => (
              <p key={idx}>{para}</p>
            ))}
          </div>

          <div className="mt-8 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-xs text-slate-400">
            Note: Policy wording above is maintained by ISLE OF CEYLON in the Admin Governance panel
            and serves as standard operational guidance. Final jurisdiction-specific legal review is
            recommended prior to commercial launch.
          </div>
        </div>
      </div>
    </div>
  );

  if (pageMode) {
    return (
      <div className="min-h-screen bg-[#040B1A] px-4 py-12 sm:px-6">
        <div className="mx-auto flex max-w-4xl justify-center">{innerCard}</div>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={activeMeta.title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
    >
      {innerCard}
    </div>
  );
}
