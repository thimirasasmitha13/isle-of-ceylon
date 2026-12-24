import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Ban,
  Calculator,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Database,
  ExternalLink,
  FileDown,
  FileSpreadsheet,
  Inbox,
  Mail,
  MessageSquare,
  Play,
  Plus,
  Receipt,
  RotateCcw,
  Save,
  Search,
  Send,
  Trash2,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { CatalogConfig } from '../../config/catalogConfig';
import { useAuth } from '../../context/AuthContext';
import { useCatalog } from '../../context/CatalogContext';
import { FIREBASE_AUTH_ONLY } from '../../firebase';
import {
  SupportedCurrency,
  useCurrency,
} from '../../context/CurrencyContext';
import {
  AdminOperationalSettings,
  BookingCommunicationEntry,
  BookingNotificationEntry,
  BookingRecord,
  BookingRequestDoc,
  BookingStatus,
  BookingStatusHistoryEntry,
  CustomerRecord,
  PaymentMethod,
  PaymentStatus,
  deleteBookingAdmin,
  deleteCustomerAdmin,
  logAdminActivity,
  sanitizeId,
  saveCustomerAdmin,
  savePricingSiteConfig,
  seedDefaultCatalogToFirestore,
  updateBookingAdmin,
  updateBookingRequestAdmin,
} from '../../services/firestoreService';
import {
  buildMailtoUrl,
  buildWhatsappUrl,
} from '../../utils/conciergeLinks';
import { downloadBookingPdf, downloadInvoicePdf } from '../../utils/bookingPdf';
import { resolveActiveOccasionTheme } from '../../config/specialOccasions';
import { calculateCustomTourCost } from '../../utils/pricingEngine';

const ALL_BOOKING_STATUSES: BookingStatus[] = [
  'pending',
  'under_review',
  'confirmed',
  'driver_assigned',
  'in_progress',
  'completed',
  'cancelled',
];

const BOOKING_STATUS_META: Record<
  BookingStatus,
  {
    label: string;
    shortLabel: string;
    badgeClass: string;
    cardClass: string;
    accentText: string;
  }
> = {
  pending: {
    label: 'Pending Review',
    shortLabel: 'Pending',
    badgeClass: 'border-amber-400/35 bg-amber-500/15 text-amber-200',
    cardClass: 'border-amber-400/25 bg-amber-950/20 hover:border-amber-400/50',
    accentText: 'text-amber-300',
  },
  under_review: {
    label: 'Under Review',
    shortLabel: 'Under Review',
    badgeClass: 'border-sky-400/35 bg-sky-500/15 text-sky-200',
    cardClass: 'border-sky-400/25 bg-sky-950/20 hover:border-sky-400/50',
    accentText: 'text-sky-300',
  },
  confirmed: {
    label: 'Confirmed / Accepted',
    shortLabel: 'Confirmed',
    badgeClass: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200',
    cardClass: 'border-emerald-400/25 bg-emerald-950/20 hover:border-emerald-400/50',
    accentText: 'text-emerald-300',
  },
  driver_assigned: {
    label: 'Driver Assigned',
    shortLabel: 'Driver Assigned',
    badgeClass: 'border-indigo-400/35 bg-indigo-500/20 text-indigo-200',
    cardClass: 'border-indigo-400/25 bg-indigo-950/25 hover:border-indigo-400/50',
    accentText: 'text-indigo-300',
  },
  in_progress: {
    label: 'In Progress',
    shortLabel: 'In Progress',
    badgeClass: 'border-blue-400/35 bg-blue-500/20 text-blue-200',
    cardClass: 'border-blue-400/25 bg-blue-950/25 hover:border-blue-400/50',
    accentText: 'text-blue-300',
  },
  completed: {
    label: 'Completed',
    shortLabel: 'Completed',
    badgeClass: 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200',
    cardClass: 'border-cyan-400/25 bg-cyan-950/20 hover:border-cyan-400/50',
    accentText: 'text-cyan-300',
  },
  cancelled: {
    label: 'Cancelled',
    shortLabel: 'Cancelled',
    badgeClass: 'border-red-400/35 bg-red-500/15 text-red-200',
    cardClass: 'border-red-400/25 bg-red-950/20 hover:border-red-400/50',
    accentText: 'text-red-300',
  },
};

function resolveBookingDateIso(b: BookingRecord): string {
  if (b.travelDate && /^\d{4}-\d{2}-\d{2}/.test(b.travelDate)) {
    return b.travelDate.slice(0, 10);
  }
  const ts = b.createdAt;
  if (ts && typeof ts === 'object' && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toISOString().slice(0, 10);
  }
  if (ts && typeof ts === 'object' && 'seconds' in ts) {
    const secs = Number((ts as { seconds: unknown }).seconds);
    if (Number.isFinite(secs)) return new Date(secs * 1000).toISOString().slice(0, 10);
  }
  if (typeof ts === 'string' && /^\d{4}-\d{2}-\d{2}/.test(ts)) {
    return ts.slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  return `"${s.replace(/"/g, '""')}"`;
}

function escapeHtmlCell(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportBookingsCsv(rows: BookingRecord[]) {
  const headers = [
    'Reference',
    'Status',
    'Customer Name',
    'Email',
    'Phone',
    'Travel Date',
    'Guests',
    'Service Category',
    'Package / Edition',
    'Destinations',
    'Total USD',
    'Paid USD',
    'Balance USD',
    'Refund USD',
    'Payment Status',
    'Payment Method',
    'Assigned Driver',
  ];
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((b) => {
      const total = b.totalUsd || 0;
      const paid = b.amountPaidUsd || 0;
      const bal = Math.max(0, total - paid);
      return [
        b.referenceCode,
        b.status,
        b.customerName,
        b.customerEmail,
        b.customerPhone || '',
        b.travelDate || b.travelWindow || '',
        b.guests,
        b.serviceCategory || 'package',
        b.packageName,
        (b.destinations || []).join(' | '),
        total,
        paid,
        bal,
        b.refundAmountUsd || 0,
        b.paymentStatus || 'unpaid',
        b.paymentMethod || 'pending',
        b.assignedDriverName || '',
      ]
        .map(escapeCsvCell)
        .join(',');
    }),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, `ISLE-OF-CEYLON-Bookings-${new Date().toISOString().slice(0, 10)}.csv`);
}

function exportBookingsExcel(rows: BookingRecord[]) {
  const headers = [
    'Reference',
    'Status',
    'Guest Name',
    'Email',
    'Phone',
    'Travel Date',
    'Guests',
    'Edition / Service',
    'Destinations',
    'Total USD',
    'Paid USD',
    'Balance USD',
    'Payment Status',
    'Driver',
  ];
  const ths = headers.map((h) => `<th>${escapeHtmlCell(h)}</th>`).join('');
  const trs = rows
    .map((b) => {
      const total = b.totalUsd || 0;
      const paid = b.amountPaidUsd || 0;
      const bal = Math.max(0, total - paid);
      const cells = [
        b.referenceCode,
        b.status,
        b.customerName,
        b.customerEmail,
        b.customerPhone || '',
        b.travelDate || b.travelWindow || '',
        b.guests,
        b.packageName,
        (b.destinations || []).join(', '),
        total,
        paid,
        bal,
        b.paymentStatus || 'unpaid',
        b.assignedDriverName || '',
      ];
      return `<tr>${cells.map((c) => `<td>${escapeHtmlCell(c)}</td>`).join('')}</tr>`;
    })
    .join('');

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8" /></head><body><table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></body></html>`;
  const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  triggerBlobDownload(blob, `ISLE-OF-CEYLON-Bookings-${new Date().toISOString().slice(0, 10)}.xls`);
}

function BookingStatusBadge({ status }: { status: BookingStatus }) {
  const meta = BOOKING_STATUS_META[status] ?? BOOKING_STATUS_META.pending;
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${meta.badgeClass}`}
    >
      {meta.shortLabel}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Overview Module (Overall View + Instant Booking Triage)
// ---------------------------------------------------------------------------
export function AdminOverviewModule({
  bookings,
  customers,
  fleetCount,
  packagesCount,
  cityToursCount = 0,
  activitiesCount,
  destinationsCount,
  onNavigate,
  onInspectBooking,
  onQuickUpdateStatus,
  onReload,
  onStatus,
}: {
  bookings: BookingRecord[];
  customers: CustomerRecord[];
  fleetCount: number;
  packagesCount: number;
  cityToursCount?: number;
  activitiesCount: number;
  destinationsCount: number;
  onNavigate: (module: string) => void;
  onInspectBooking?: (
    bookingId: string | null,
    filter?: 'all' | BookingStatus,
  ) => void;
  onQuickUpdateStatus?: (
    booking: BookingRecord,
    nextStatus: BookingStatus,
  ) => Promise<void>;
  onReload: () => Promise<void>;
  onStatus: (msg: string) => void;
}) {
  const { user } = useAuth();
  const { catalogSource, siteContent, customThemesMap, refreshCatalog } = useCatalog();
  const { formatMoney, rates, rateSource } = useCurrency();
  const activeSeason = resolveActiveOccasionTheme({
    activeOccasionId: siteContent.activeOccasionId || siteContent.seasonalMode,
    customThemesMap,
  });
  const [seeding, setSeeding] = useState(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);

  const stats = useMemo(() => {
    const byStatus: Record<BookingStatus, { count: number; usd: number }> = {
      pending: { count: 0, usd: 0 },
      under_review: { count: 0, usd: 0 },
      confirmed: { count: 0, usd: 0 },
      driver_assigned: { count: 0, usd: 0 },
      in_progress: { count: 0, usd: 0 },
      completed: { count: 0, usd: 0 },
      cancelled: { count: 0, usd: 0 },
    };

    let totalGuests = 0;
    let transfersAttached = 0;
    let cityToursAttached = 0;
    let activitiesAttached = 0;
    const destinationCounts: Record<string, number> = {};
    const packageCounts: Record<string, number> = {};
    const activityCounts: Record<string, number> = {};
    const monthlyMap: Record<string, { month: string; count: number; usd: number }> = {};
    const todayIso = new Date().toISOString().slice(0, 10);
    const upcoming: BookingRecord[] = [];

    for (const b of bookings) {
      const st = byStatus[b.status] ? b.status : 'pending';
      byStatus[st].count += 1;
      byStatus[st].usd += b.totalUsd || 0;
      if (b.status !== 'cancelled') {
        totalGuests += Number(b.guests) || 0;
        const dateIso = resolveBookingDateIso(b);
        const ym = dateIso.slice(0, 7);
        if (!monthlyMap[ym]) monthlyMap[ym] = { month: ym, count: 0, usd: 0 };
        monthlyMap[ym].count += 1;
        monthlyMap[ym].usd += b.totalUsd || 0;

        if (b.travelDate && b.travelDate >= todayIso) {
          upcoming.push(b);
        }
      }
      if (b.transferSummary || (b.transferKm ?? 0) > 0) transfersAttached += 1;
      if (b.cityToursSummary) cityToursAttached += 1;
      if (b.activitiesSummary) {
        activitiesAttached += 1;
        for (const act of b.activitiesSummary.split(/[,·]+/)) {
          const k = act.trim();
          if (k) activityCounts[k] = (activityCounts[k] || 0) + 1;
        }
      }
      if (b.packageName) {
        packageCounts[b.packageName] = (packageCounts[b.packageName] || 0) + 1;
      }
      for (const dest of b.destinations || []) {
        const key = dest.trim();
        if (key) {
          destinationCounts[key] = (destinationCounts[key] || 0) + 1;
        }
      }
    }

    const confirmedRevenueUsd =
      byStatus.confirmed.usd +
      byStatus.driver_assigned.usd +
      byStatus.in_progress.usd +
      byStatus.completed.usd;
    const confirmedBookingsCount =
      byStatus.confirmed.count +
      byStatus.driver_assigned.count +
      byStatus.in_progress.count +
      byStatus.completed.count;
    const activePipelineUsd =
      confirmedRevenueUsd + byStatus.pending.usd + byStatus.under_review.usd;
    const topDestinations = Object.entries(destinationCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
    const topPackages = Object.entries(packageCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    const topActivities = Object.entries(activityCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    const monthlyRevenue = Object.values(monthlyMap)
      .sort((a, b) => b.month.localeCompare(a.month))
      .slice(0, 6);
    upcoming.sort((a, b) => (a.travelDate || '').localeCompare(b.travelDate || ''));

    return {
      byStatus,
      confirmedRevenueUsd,
      confirmedBookingsCount,
      activePipelineUsd,
      totalGuests,
      transfersAttached,
      cityToursAttached,
      activitiesAttached,
      topDestinations,
      topPackages,
      topActivities,
      monthlyRevenue,
      upcoming: upcoming.slice(0, 6),
    };
  }, [bookings]);

  const handleSeedCloud = async () => {
    setSeeding(true);
    try {
      await seedDefaultCatalogToFirestore();
      if (user) {
        await logAdminActivity({
          actorUid: user.uid,
          actorEmail: user.email || 'admin',
          action: 'seed_catalog_defaults',
          targetId: 'catalog',
          summary: FIREBASE_AUTH_ONLY
            ? 'Initialized default Sri Lanka fleet, packages, activities, and destinations in local browser storage.'
            : 'Synchronized default Sri Lanka fleet, packages, activities, and destinations to Firestore.',
        });
      }
      await refreshCatalog();
      await onReload();
      onStatus(
        FIREBASE_AUTH_ONLY
          ? 'Initialized all Sri Lanka fleet, tours, activities, and destinations in local browser storage.'
          : 'Published all Sri Lanka fleet, tours, activities, and destinations to Firestore.',
      );
    } finally {
      setSeeding(false);
    }
  };

  const handleQuickAction = async (
    booking: BookingRecord,
    nextStatus: BookingStatus,
  ) => {
    setMutatingId(booking.id);
    try {
      if (onQuickUpdateStatus) {
        await onQuickUpdateStatus(booking, nextStatus);
      } else {
        await updateBookingAdmin(booking.id, {
          status: nextStatus,
          referenceCode: booking.referenceCode,
        });
        await onReload();
        onStatus(
          `Booking ${booking.referenceCode} marked as ${BOOKING_STATUS_META[nextStatus].shortLabel}.`,
        );
      }
    } finally {
      setMutatingId(null);
    }
  };

  const openBookingsWith = (
    bookingId: string | null,
    filter: 'all' | BookingStatus = 'all',
  ) => {
    if (onInspectBooking) {
      onInspectBooking(bookingId, filter);
    } else {
      onNavigate('bookings');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-medium text-white">
            Executive Command Overview
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            Complete bird’s-eye view of reservations, revenue pipeline, service demand, and live catalog health.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => openBookingsWith(null, 'pending')}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3.5 py-2 text-xs font-medium text-amber-100 hover:bg-amber-500/25 whitespace-nowrap cursor-pointer"
          >
            <Clock className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
            <span>Pending Queue ({stats.byStatus.pending.count})</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSeedCloud()}
            disabled={seeding}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-blue-400/35 bg-blue-600/20 px-4 py-2 text-xs font-medium text-blue-100 hover:bg-blue-600/35 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Database className="h-4 w-4 text-blue-300" aria-hidden="true" />
            <span>
              {seeding
                ? 'Syncing Catalog...'
                : catalogSource === 'firestore'
                  ? 'Re-Sync Starter Defaults'
                  : 'Initialize Cloud Database'}
            </span>
          </button>
        </div>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="glass-panel rounded-2xl p-5">
          <p className="text-xs text-slate-400">Confirmed & Active Revenue</p>
          <p className="mt-2 font-mono text-2xl font-medium tabular-nums text-white">
            ${stats.confirmedRevenueUsd.toLocaleString()}
          </p>
          <p className="mt-1 font-mono text-xs tabular-nums text-emerald-300">
            {formatMoney(stats.confirmedRevenueUsd, 'LKR')} ·{' '}
            {stats.confirmedBookingsCount} accepted
          </p>
        </div>

        <div className="glass-panel rounded-2xl p-5">
          <p className="text-xs text-slate-400">Pending Approval Value</p>
          <p className="mt-2 font-mono text-2xl font-medium tabular-nums text-amber-200">
            ${stats.byStatus.pending.usd.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-slate-300">
            {stats.byStatus.pending.count} awaiting accept / cancel
          </p>
        </div>

        <div className="glass-panel rounded-2xl p-5">
          <p className="text-xs text-slate-400">Total Dossiers & Travelers</p>
          <p className="mt-2 font-mono text-2xl font-medium tabular-nums text-white">
            {bookings.length}{' '}
            <span className="text-sm font-normal text-slate-400">
              / {stats.totalGuests} guests
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-300">
            {customers.length} CRM traveler profiles · Active pipeline $
            {stats.activePipelineUsd.toLocaleString()}
          </p>
        </div>

        <div className="glass-panel rounded-2xl p-5">
          <p className="text-xs text-slate-400">Live FX Reference (1 USD)</p>
          <p className="mt-2 font-mono text-2xl font-medium tabular-nums text-white">
            LKR {rates.LKR?.toFixed(2)}
          </p>
          <p className="mt-1 font-mono text-xs tabular-nums text-blue-200">
            EUR {rates.EUR?.toFixed(2)} · GBP {rates.GBP?.toFixed(2)} ({rateSource})
          </p>
        </div>
      </div>

      {/* Interactive Status Breakdown Strip */}
      <div className="glass-panel rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Booking Pipeline by Status
            </h3>
            <p className="text-xs text-slate-400">
              Click any status stage to open and manage matching bookings.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openBookingsWith(null, 'all')}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-300 hover:text-white cursor-pointer"
          >
            <span>Manage All ({bookings.length})</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {ALL_BOOKING_STATUSES.map((statusKey) => {
            const meta = BOOKING_STATUS_META[statusKey];
            const bucket = stats.byStatus[statusKey];
            return (
              <button
                key={statusKey}
                type="button"
                onClick={() => openBookingsWith(null, statusKey)}
                className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${meta.cardClass}`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className={`text-[11px] font-medium ${meta.accentText}`}>
                    {meta.shortLabel}
                  </span>
                  <span className="font-mono text-lg font-semibold tabular-nums text-white">
                    {bucket.count}
                  </span>
                </div>
                <p className="mt-1.5 font-mono text-xs tabular-nums text-slate-300">
                  ${bucket.usd.toLocaleString()}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Monthly Revenue, Popular Packages/Activities & Upcoming Schedule */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="glass-surface rounded-2xl p-6 lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <h3 className="text-sm font-semibold text-white">Monthly Revenue</h3>
            <button
              type="button"
              onClick={() => onNavigate('finance')}
              className="text-xs text-blue-300 hover:text-white cursor-pointer"
            >
              Finance Ledger
            </button>
          </div>
          {stats.monthlyRevenue.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">No active monthly revenue figures yet.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {stats.monthlyRevenue.map((m) => (
                <div
                  key={m.month}
                  className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2"
                >
                  <span className="font-mono text-slate-200">{m.month}</span>
                  <span className="text-slate-400">{m.count} bookings</span>
                  <span className="font-mono font-medium text-white">${m.usd.toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-surface rounded-2xl p-6 lg:col-span-4 space-y-3">
          <h3 className="border-b border-white/10 pb-2.5 text-sm font-semibold text-white">
            Popular Tours &amp; Activities
          </h3>
          {stats.topPackages.length === 0 && stats.topActivities.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">Popularity metrics appear as bookings arrive.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {stats.topPackages.map(([pkg, count]) => (
                <div key={pkg} className="flex items-center justify-between gap-2 text-slate-200">
                  <span className="truncate">{pkg}</span>
                  <span className="font-mono text-blue-300 shrink-0">×{count}</span>
                </div>
              ))}
              {stats.topActivities.map(([act, count]) => (
                <div key={act} className="flex items-center justify-between gap-2 text-slate-300">
                  <span className="truncate">Activity: {act}</span>
                  <span className="font-mono text-cyan-300 shrink-0">×{count}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-surface rounded-2xl p-6 lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <h3 className="text-sm font-semibold text-white">Upcoming Scheduled</h3>
            <button
              type="button"
              onClick={() => openBookingsWith(null, 'all')}
              className="text-xs text-blue-300 hover:text-white cursor-pointer"
            >
              Calendar
            </button>
          </div>
          {stats.upcoming.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">No future dated departures currently scheduled.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {stats.upcoming.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => openBookingsWith(b.id, 'all')}
                  className="flex w-full items-center justify-between rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 text-left hover:bg-white/[0.06] cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] text-blue-300">{b.travelDate} · {b.referenceCode}</p>
                    <p className="truncate text-white">{b.customerName}</p>
                  </div>
                  <BookingStatusBadge status={b.status} />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Actionable Recent Bookings + Service Mix / Shortcuts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="glass-panel rounded-2xl p-6 lg:col-span-7">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div>
              <h3 className="font-display text-2xl font-medium text-white">
                Recent Bookings & Quick Triage
              </h3>
              <p className="text-xs text-slate-400">
                Accept or cancel pending inquiries directly, or inspect any dossier.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openBookingsWith(null, 'all')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-300 hover:text-white cursor-pointer"
            >
              <span>Open All</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {bookings.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-400">
              No traveler booking dossiers saved yet. Submit an online booking on the public site to
              review, accept, or cancel it here.
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-slate-400">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Ref & Guest</th>
                    <th className="py-2 pr-3 font-medium">Itinerary</th>
                    <th className="py-2 pr-3 font-medium text-right">Estimate</th>
                    <th className="py-2 pr-3 font-medium text-center">Status</th>
                    <th className="py-2 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/8">
                  {bookings.slice(0, 8).map((b) => {
                    const busy = mutatingId === b.id;
                    return (
                      <tr key={b.id} className="hover:bg-white/[0.03]">
                        <td className="py-3 pr-3">
                          <button
                            type="button"
                            onClick={() => openBookingsWith(b.id, 'all')}
                            className="text-left cursor-pointer group"
                          >
                            <p className="font-mono text-[11px] tabular-nums text-blue-300 group-hover:underline">
                              {b.referenceCode}
                            </p>
                            <p className="font-medium text-white">
                              {b.customerName}
                            </p>
                          </button>
                        </td>
                        <td className="py-3 pr-3 text-slate-300">
                          <p className="max-w-[170px] truncate text-white/90">
                            {b.packageName}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {b.guests} {b.guests === 1 ? 'guest' : 'guests'}
                            {b.travelWindow &&
                            b.travelWindow !== 'Flexible' &&
                            b.travelWindow !== 'Flexible / Upon Request'
                              ? ` · ${b.travelWindow}`
                              : ''}
                          </p>
                        </td>
                        <td className="py-3 pr-3 text-right font-mono tabular-nums text-white whitespace-nowrap">
                          {b.totalUsd > 0 ? (
                            `$${b.totalUsd.toLocaleString()}`
                          ) : (
                            <span className="text-[11px] font-sans text-amber-200">
                              Custom Quote
                            </span>
                          )}
                        </td>
                        <td className="py-3 pr-3 text-center">
                          <BookingStatusBadge status={b.status} />
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {b.status === 'pending' && (
                              <button
                                type="button"
                                disabled={busy}
                                title="Accept Booking"
                                onClick={() =>
                                  void handleQuickAction(b, 'confirmed')
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-medium text-emerald-100 hover:bg-emerald-500/35 disabled:opacity-50 cursor-pointer"
                              >
                                <Check className="h-3 w-3" aria-hidden="true" />
                                <span>Accept</span>
                              </button>
                            )}
                            {(b.status === 'pending' ||
                              b.status === 'confirmed') && (
                              <button
                                type="button"
                                disabled={busy}
                                title="Cancel Booking"
                                onClick={() =>
                                  void handleQuickAction(b, 'cancelled')
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-red-400/30 bg-red-950/35 px-2 py-1 text-[11px] font-medium text-red-200 hover:bg-red-950/60 disabled:opacity-50 cursor-pointer"
                              >
                                <Ban className="h-3 w-3" aria-hidden="true" />
                                <span>Cancel</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openBookingsWith(b.id, 'all')}
                              className="inline-flex items-center rounded-lg border border-white/15 bg-white/[0.04] px-2 py-1 text-[11px] text-slate-200 hover:bg-white/10 cursor-pointer"
                            >
                              Open
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Column: Service Mix, Destinations & Shortcuts */}
        <div className="space-y-6 lg:col-span-5">
          <div className="glass-surface rounded-2xl p-6">
            <h3 className="font-display text-2xl font-medium text-white">
              Service Mix & Island Coverage
            </h3>
            <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-slate-400">Taxi / Transfers</p>
                <p className="mt-1 font-mono text-lg font-medium text-white">
                  {stats.transfersAttached}{' '}
                  <span className="text-xs font-normal text-slate-400">
                    booked ({fleetCount} fleet)
                  </span>
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-slate-400">City Tours</p>
                <p className="mt-1 font-mono text-lg font-medium text-white">
                  {stats.cityToursAttached}{' '}
                  <span className="text-xs font-normal text-slate-400">
                    booked ({cityToursCount} active)
                  </span>
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-slate-400">Signature & Custom Tours</p>
                <p className="mt-1 font-mono text-lg font-medium text-white">
                  {packagesCount}{' '}
                  <span className="text-xs font-normal text-slate-400">
                    editions live
                  </span>
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-slate-400">Yala & Coast Activities</p>
                <p className="mt-1 font-mono text-lg font-medium text-white">
                  {stats.activitiesAttached}{' '}
                  <span className="text-xs font-normal text-slate-400">
                    booked ({activitiesCount} active)
                  </span>
                </p>
              </div>
            </div>

            <div className="mt-4 border-t border-white/10 pt-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">
                  Most Requested Destinations ({destinationsCount} published)
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('destinations')}
                  className="text-blue-300 hover:text-white cursor-pointer"
                >
                  Edit Regions
                </button>
              </div>
              {stats.topDestinations.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">
                  Destination demand stats will populate as travelers submit routes.
                </p>
              ) : (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {stats.topDestinations.map(([name, count]) => (
                    <span
                      key={name}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-400/25 bg-blue-950/35 px-2.5 py-1 text-xs text-blue-100"
                    >
                      <span>{name}</span>
                      <span className="font-mono text-[11px] text-blue-300">
                        ×{count}
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="glass-surface rounded-2xl p-6">
            <h3 className="font-display text-2xl font-medium text-white">
              Operational Shortcuts
            </h3>
            <div className="mt-4 space-y-2.5">
              {[
                {
                  id: 'taxi',
                  title: 'Edit Per-KM Taxi Tariffs',
                  sub: 'Update fleet rates & route KM preview',
                },
                {
                  id: 'tours',
                  title: 'Manage Tours & City Circuits',
                  sub: 'Signature packages & private city outings',
                },
                {
                  id: 'activities',
                  title: 'Update Yala & Coast Activities',
                  sub: 'Safari slots, surfing & whale charters',
                },
                {
                  id: 'pricing',
                  title: 'Tour Builder Pricing & Calculator',
                  sub: 'Daily logistics, villa tiers & FX quotes',
                },
                {
                  id: 'seasonal',
                  title: `Special Occasion Studio (${activeSeason.shortLabel})`,
                  sub: 'Vesak, Esala Perahera, Avurudu, Christmas, Diwali & custom themes',
                },
                {
                  id: 'content',
                  title: 'Change Website Logo & Copy',
                  sub: 'Upload a custom brand emblem, Hero & studio contact copy',
                },
                {
                  id: 'settings',
                  title: 'Security, Team & Notifications',
                  sub: 'Admin allowlist, WhatsApp & Email dispatch',
                },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-left transition-colors hover:border-blue-400/40 hover:bg-blue-950/35 cursor-pointer"
                >
                  <div>
                    <p className="text-sm font-medium text-white">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400">{item.sub}</p>
                  </div>
                  <ArrowRight
                    className="h-4 w-4 shrink-0 text-blue-300"
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bookings Module + Calendar + Modification Requests + Ledger + Email Dispatch
// ---------------------------------------------------------------------------
export function AdminBookingsModule({
  bookings,
  bookingRequests = [],
  settings,
  initialStatusFilter = 'all',
  initialBookingId = null,
  onReload,
  onStatus,
}: {
  bookings: BookingRecord[];
  bookingRequests?: BookingRequestDoc[];
  settings: AdminOperationalSettings;
  initialStatusFilter?: 'all' | BookingStatus;
  initialBookingId?: string | null;
  onReload: () => Promise<void>;
  onStatus: (msg: string) => void;
}) {
  const { user, getIdToken } = useAuth();
  const { siteContent } = useCatalog();
  const { formatMoney } = useCurrency();

  const [viewMode, setViewMode] = useState<'list' | 'calendar' | 'requests'>('list');
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | BookingStatus>(initialStatusFilter);
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const [selectedId, setSelectedId] = useState<string | null>(
    initialBookingId ?? bookings[0]?.id ?? null,
  );
  const [notesDraft, setNotesDraft] = useState<string>('');
  const [internalNotesDraft, setInternalNotesDraft] = useState<string>('');
  const [statusDraft, setStatusDraft] = useState<BookingStatus>('pending');
  const [totalDraftUsd, setTotalDraftUsd] = useState<number>(0);

  // Driver assignment & financial ledger drafts
  const [driverNameDraft, setDriverNameDraft] = useState('');
  const [driverPhoneDraft, setDriverPhoneDraft] = useState('');
  const [vehiclePlateDraft, setVehiclePlateDraft] = useState('');
  const [paymentStatusDraft, setPaymentStatusDraft] = useState<PaymentStatus>('unpaid');
  const [paymentMethodDraft, setPaymentMethodDraft] = useState<PaymentMethod>('pending');
  const [paymentRefDraft, setPaymentRefDraft] = useState('');
  const [amountPaidDraftUsd, setAmountPaidDraftUsd] = useState<number>(0);
  const [refundAmountDraftUsd, setRefundAmountDraftUsd] = useState<number>(0);
  const [refundNotesDraft, setRefundNotesDraft] = useState('');

  // Communication log add form
  const [commChannel, setCommChannel] = useState<'email' | 'whatsapp' | 'phone' | 'internal'>('whatsapp');
  const [commSummary, setCommSummary] = useState('');

  // Transactional email dispatch
  const [emailTemplateType, setEmailTemplateType] = useState<
    | 'booking_received'
    | 'booking_confirmed'
    | 'booking_modified'
    | 'booking_cancelled'
    | 'payment_confirmed'
    | 'booking_completed'
  >('booking_confirmed');
  const [emailConfigured, setEmailConfigured] = useState<boolean | null>(null);
  const [emailDispatchFeedback, setEmailDispatchFeedback] = useState<{
    deliveryStatus: string;
    message: string;
    dispatchUrl?: string;
  } | null>(null);

  // Requests queue state
  const [requestAdminNote, setRequestAdminNote] = useState<Record<string, string>>({});
  const [requestStatusDraft, setRequestStatusDraft] = useState<
    Record<string, BookingRequestDoc['status']>
  >({});

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setStatusFilter(initialStatusFilter);
  }, [initialStatusFilter]);

  useEffect(() => {
    if (initialBookingId) {
      setSelectedId(initialBookingId);
    }
  }, [initialBookingId]);

  useEffect(() => {
    fetch('/api/notifications/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { emailConfigured?: boolean } | null) => {
        if (data && typeof data.emailConfigured === 'boolean') {
          setEmailConfigured(data.emailConfigured);
        }
      })
      .catch(() => {
        // Ignore transient offline error
      });
  }, []);

  const statusCounts = useMemo(() => {
    const counts: Record<'all' | BookingStatus, number> = {
      all: bookings.length,
      pending: 0,
      under_review: 0,
      confirmed: 0,
      driver_assigned: 0,
      in_progress: 0,
      completed: 0,
      cancelled: 0,
    };
    for (const b of bookings) {
      if (counts[b.status] !== undefined) {
        counts[b.status] += 1;
      }
    }
    return counts;
  }, [bookings]);

  const openRequestsCount = useMemo(
    () => bookingRequests.filter((r) => r.status === 'open').length,
    [bookingRequests],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookings.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (paymentFilter !== 'all' && (b.paymentStatus || 'unpaid') !== paymentFilter) return false;
      if (categoryFilter !== 'all' && (b.serviceCategory || 'package') !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        b.referenceCode.toLowerCase().includes(q) ||
        b.customerName.toLowerCase().includes(q) ||
        b.customerEmail.toLowerCase().includes(q) ||
        (b.customerPhone ?? '').toLowerCase().includes(q) ||
        b.packageName.toLowerCase().includes(q) ||
        (b.assignedDriverName ?? '').toLowerCase().includes(q) ||
        b.destinations.join(' ').toLowerCase().includes(q)
      );
    });
  }, [bookings, search, statusFilter, paymentFilter, categoryFilter]);

  const selected = useMemo(
    () =>
      filtered.find((b) => b.id === selectedId) ??
      bookings.find((b) => b.id === selectedId) ??
      filtered[0] ??
      null,
    [bookings, filtered, selectedId],
  );

  useEffect(() => {
    if (selected) {
      setNotesDraft(selected.notes ?? '');
      setInternalNotesDraft(selected.internalNotes ?? '');
      setStatusDraft(selected.status);
      setTotalDraftUsd(selected.totalUsd ?? 0);
      setDriverNameDraft(selected.assignedDriverName ?? '');
      setDriverPhoneDraft(selected.assignedDriverPhone ?? '');
      setVehiclePlateDraft(selected.assignedVehiclePlate ?? '');
      setPaymentStatusDraft(selected.paymentStatus ?? 'unpaid');
      setPaymentMethodDraft(selected.paymentMethod ?? 'pending');
      setPaymentRefDraft(selected.paymentReference ?? '');
      setAmountPaidDraftUsd(selected.amountPaidUsd ?? 0);
      setRefundAmountDraftUsd(selected.refundAmountUsd ?? 0);
      setRefundNotesDraft(selected.refundNotes ?? '');
      setConfirmDeleteId(null);
      setEmailDispatchFeedback(null);
    }
  }, [selected?.id, selected?.status, selected?.notes, selected?.totalUsd]);

  const handleSelect = (b: BookingRecord) => {
    setSelectedId(b.id);
    setConfirmDeleteId(null);
    setEmailDispatchFeedback(null);
  };

  const applyBookingSave = async (
    target: BookingRecord,
    nextStatus: BookingStatus,
    includeInspectorFields = false,
  ) => {
    setSaving(true);
    try {
      const actorLabel = user?.email || 'admin@isleofceylon.lk';
      const prevHistory = target.statusHistory ?? [];
      const statusChanged = nextStatus !== target.status;
      const nextHistory: BookingStatusHistoryEntry[] = statusChanged
        ? [
            ...prevHistory,
            {
              status: nextStatus,
              changedAt: new Date().toISOString(),
              actor: actorLabel,
              note: `Updated to ${BOOKING_STATUS_META[nextStatus].shortLabel}`,
            },
          ]
        : prevHistory;

      await updateBookingAdmin(target.id, {
        status: nextStatus,
        referenceCode: target.referenceCode,
        notes: includeInspectorFields ? notesDraft : target.notes ?? '',
        internalNotes: includeInspectorFields ? internalNotesDraft : target.internalNotes ?? '',
        totalUsd: includeInspectorFields ? totalDraftUsd : target.totalUsd,
        paymentStatus: includeInspectorFields ? paymentStatusDraft : target.paymentStatus,
        paymentMethod: includeInspectorFields ? paymentMethodDraft : target.paymentMethod,
        paymentReference: includeInspectorFields ? paymentRefDraft : target.paymentReference,
        amountPaidUsd: includeInspectorFields ? amountPaidDraftUsd : target.amountPaidUsd,
        refundAmountUsd: includeInspectorFields ? refundAmountDraftUsd : target.refundAmountUsd,
        refundNotes: includeInspectorFields ? refundNotesDraft : target.refundNotes,
        assignedDriverName: includeInspectorFields ? driverNameDraft : target.assignedDriverName,
        assignedDriverPhone: includeInspectorFields ? driverPhoneDraft : target.assignedDriverPhone,
        assignedVehiclePlate: includeInspectorFields ? vehiclePlateDraft : target.assignedVehiclePlate,
        statusHistory: nextHistory,
      });

      if (user) {
        await logAdminActivity({
          actorUid: user.uid,
          actorEmail: actorLabel,
          action: statusChanged ? `booking_status_${nextStatus}` : 'update_booking_dossier',
          targetId: target.referenceCode,
          summary: `Updated dossier ${target.referenceCode} (${BOOKING_STATUS_META[nextStatus].shortLabel}, $${(includeInspectorFields ? totalDraftUsd : target.totalUsd).toLocaleString()}).`,
        });
      }

      setSelectedId(target.id);
      setStatusDraft(nextStatus);
      await onReload();
      onStatus(
        `Booking ${target.referenceCode} updated to ${BOOKING_STATUS_META[nextStatus].shortLabel}.`,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleAddCommunicationLog = async () => {
    if (!selected || !commSummary.trim()) return;
    setSaving(true);
    try {
      const nextEntry: BookingCommunicationEntry = {
        at: new Date().toISOString(),
        channel: commChannel,
        actor: user?.email || 'admin@isleofceylon.lk',
        summary: commSummary.trim(),
      };
      const updatedLogs = [...(selected.communicationLogs ?? []), nextEntry];
      await updateBookingAdmin(selected.id, {
        status: statusDraft,
        referenceCode: selected.referenceCode,
        communicationLogs: updatedLogs,
      });
      setCommSummary('');
      await onReload();
      onStatus(`Logged ${commChannel} communication note on ${selected.referenceCode}.`);
    } finally {
      setSaving(false);
    }
  };

  const handleSendRealEmail = async () => {
    if (!selected) return;
    setSaving(true);
    setEmailDispatchFeedback(null);
    try {
      const token = await getIdToken();
      if (!token) {
        setEmailDispatchFeedback({
          deliveryStatus: 'failed',
          message: 'Admin authentication token missing. Please re-sign in.',
        });
        return;
      }

      const activeTotal = totalDraftUsd || selected.totalUsd;
      const res = await fetch('/api/notifications/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          channel: 'email',
          eventType: emailTemplateType,
          referenceCode: selected.referenceCode,
          customerName: selected.customerName,
          recipient: selected.customerEmail,
          customerEmail: selected.customerEmail,
          customerPhone: selected.customerPhone || '',
          packageName: selected.packageName,
          travelDate: selected.travelDate || '',
          guests: selected.guests,
          totalDisplay:
            activeTotal > 0
              ? `$${activeTotal.toLocaleString()} USD (${formatMoney(activeTotal, selected.currencyCode || 'LKR')})`
              : 'Custom Quote Pending Concierge Review',
          priceBreakdown: [
            selected.transferSummary ? `Transfer: ${selected.transferSummary}` : '',
            selected.cityToursSummary ? `City Tours: ${selected.cityToursSummary}` : '',
            selected.activitiesSummary ? `Activities: ${selected.activitiesSummary}` : '',
          ]
            .filter(Boolean)
            .join(' | '),
          statusLabel: BOOKING_STATUS_META[statusDraft]?.label || statusDraft,
          summaryText: notesDraft || undefined,
          companyEmail: siteContent.conciergeEmail,
          companyPhone: siteContent.conciergePhone,
          companyWhatsapp: settings.whatsappBusinessNumber || siteContent.conciergeWhatsapp,
        }),
      });

      const json = (await res.json()) as {
        sent?: boolean;
        deliveryStatus?: BookingNotificationEntry['deliveryStatus'];
        error?: string;
        dispatchUrl?: string;
      };

      const deliveryStatus: BookingNotificationEntry['deliveryStatus'] = json.sent
        ? 'sent'
        : json.deliveryStatus === 'not_configured'
          ? 'not_configured'
          : 'failed';

      const newNotif: BookingNotificationEntry = {
        at: new Date().toISOString(),
        channel: 'email',
        eventType: emailTemplateType,
        deliveryStatus,
        recipient: selected.customerEmail,
        error: json.error,
      };
      const updatedNotifLogs = [...(selected.notificationLogs ?? []), newNotif];
      await updateBookingAdmin(selected.id, {
        status: statusDraft,
        referenceCode: selected.referenceCode,
        notificationLogs: updatedNotifLogs,
      });

      if (user) {
        await logAdminActivity({
          actorUid: user.uid,
          actorEmail: user.email || 'admin',
          action: `email_${emailTemplateType}`,
          targetId: selected.referenceCode,
          summary: `Attempted ${emailTemplateType} email to ${selected.customerEmail} -> ${deliveryStatus}.`,
        });
      }

      if (deliveryStatus === 'sent') {
        setEmailDispatchFeedback({
          deliveryStatus,
          message: `Email (${emailTemplateType}) delivered via server transport to ${selected.customerEmail}.`,
        });
      } else if (deliveryStatus === 'not_configured') {
        setEmailDispatchFeedback({
          deliveryStatus,
          message:
            'Resend server email credentials are not configured yet. No email was transmitted — open your mail client link below or configure RESEND_API_KEY.',
          dispatchUrl: json.dispatchUrl,
        });
      } else {
        setEmailDispatchFeedback({
          deliveryStatus,
          message: json.error || 'Email transmission failed. Use mail client link below as fallback.',
          dispatchUrl: json.dispatchUrl,
        });
      }

      await onReload();
    } finally {
      setSaving(false);
    }
  };

  const handlePromoteToCustomer = async (b: BookingRecord) => {
    setSaving(true);
    try {
      const custId = sanitizeId(`cust-${b.customerEmail.split('@')[0]}`);
      await saveCustomerAdmin({
        id: custId,
        fullName: b.customerName,
        email: b.customerEmail,
        phone: b.customerPhone ?? '',
        country: 'International',
        preferredCurrency: b.currencyCode || 'USD',
        vipTier: (totalDraftUsd || b.totalUsd) >= 7500 ? 'Sovereign' : 'Priority',
        bookingsCount: 1,
        lifetimeValueUsd: totalDraftUsd || b.totalUsd,
        notes: `Linked from dossier ${b.referenceCode}`,
      });
      await updateBookingAdmin(b.id, {
        status: statusDraft,
        referenceCode: b.referenceCode,
        notes: notesDraft,
        totalUsd: totalDraftUsd,
        customerId: custId,
      });
      if (user) {
        await logAdminActivity({
          actorUid: user.uid,
          actorEmail: user.email || 'admin',
          action: 'sync_booking_crm',
          targetId: custId,
          summary: `Synced traveler ${b.customerName} (${b.referenceCode}) into Customers CRM.`,
        });
      }
      await onReload();
      onStatus(`Synced "${b.customerName}" into Customers CRM.`);
    } finally {
      setSaving(false);
    }
  };

  const buildCustomerDispatchMessage = (b: BookingRecord) => {
    const statusText =
      b.status === 'confirmed'
        ? 'ACCEPTED & CONFIRMED'
        : b.status === 'cancelled'
          ? 'CANCELLED'
          : BOOKING_STATUS_META[b.status].label.toUpperCase();
    return [
      `Ayubowan ${b.customerName},`,
      `Your ISLE OF CEYLON booking (${b.referenceCode}) is now: ${statusText}.`,
      `Edition: ${b.packageName}`,
      b.travelDate ? `Scheduled Date: ${b.travelDate} · ${b.guests} guests` : `Party Size: ${b.guests} guests`,
      driverNameDraft ? `Assigned Chauffeur: ${driverNameDraft}${vehiclePlateDraft ? ` (${vehiclePlateDraft})` : ''}` : null,
      (totalDraftUsd || b.totalUsd) > 0
        ? `Agreed Total: $${(totalDraftUsd || b.totalUsd).toLocaleString()} USD (${formatMoney(totalDraftUsd || b.totalUsd, b.currencyCode || 'LKR')})`
        : 'Pricing: Custom Quote Under Concierge Review',
      notesDraft ? `Concierge Note: ${notesDraft}` : null,
    ]
      .filter(Boolean)
      .join('\n');
  };

  const directEmailUrl = selected
    ? buildMailtoUrl(
        selected.customerEmail,
        `ISLE OF CEYLON Booking ${selected.referenceCode} (${BOOKING_STATUS_META[selected.status].shortLabel})`,
        buildCustomerDispatchMessage(selected),
      )
    : '#';

  const directWhatsappUrl = selected
    ? buildWhatsappUrl(
        selected.customerPhone || settings.whatsappBusinessNumber,
        buildCustomerDispatchMessage(selected),
      )
    : '#';

  const handleDownloadPdf = (b: BookingRecord, useEditedInspector = false) => {
    const resolvedTotalUsd = useEditedInspector ? totalDraftUsd || b.totalUsd : b.totalUsd;
    const resolvedStatus = useEditedInspector ? statusDraft : b.status;
    const resolvedNotes = useEditedInspector ? notesDraft : b.notes;
    const localCode = b.currencyCode || 'LKR';
    downloadBookingPdf({
      referenceCode: b.referenceCode,
      status: resolvedStatus,
      customerName: b.customerName,
      customerEmail: b.customerEmail,
      customerPhone: b.customerPhone,
      packageName: b.packageName,
      travelDate: b.travelDate,
      guests: b.guests,
      destinations: b.destinations,
      isCustomQuote: b.packageId === 'custom' && resolvedTotalUsd <= 0,
      transferSummary: b.transferSummary,
      transferKm: b.transferKm,
      transferUsd: b.transferUsd,
      cityToursSummary: b.cityToursSummary,
      activitiesSummary: b.activitiesSummary,
      totalUsd: resolvedTotalUsd,
      formattedLocalTotal: formatMoney(resolvedTotalUsd, localCode),
      currencyCode: localCode,
      paymentStatus: useEditedInspector ? paymentStatusDraft : b.paymentStatus,
      paymentMethod: useEditedInspector ? paymentMethodDraft : b.paymentMethod,
      amountPaidUsd: useEditedInspector ? amountPaidDraftUsd : b.amountPaidUsd,
      assignedDriverName: useEditedInspector ? driverNameDraft : b.assignedDriverName,
      assignedVehiclePlate: useEditedInspector ? vehiclePlateDraft : b.assignedVehiclePlate,
      notes: resolvedNotes,
      conciergeEmail: siteContent.conciergeEmail,
      conciergePhone: siteContent.conciergePhone,
      conciergeWhatsapp: settings.whatsappBusinessNumber || siteContent.conciergeWhatsapp,
      officeAddress: siteContent.officeAddress,
      audience: 'admin',
    });
    onStatus(`Downloaded PDF dossier for ${b.referenceCode}.`);
  };

  const handleDownloadInvoice = (b: BookingRecord) => {
    const localCode = b.currencyCode || 'USD';
    const resolvedTotalUsd = totalDraftUsd || b.totalUsd;
    downloadInvoicePdf({
      referenceCode: b.referenceCode,
      customerName: b.customerName,
      customerEmail: b.customerEmail,
      customerPhone: b.customerPhone,
      packageName: b.packageName,
      travelDate: b.travelDate,
      guests: b.guests,
      status: statusDraft,
      paymentStatus: paymentStatusDraft,
      paymentMethod: paymentMethodDraft,
      paymentReference: paymentRefDraft,
      totalUsd: resolvedTotalUsd,
      amountPaidUsd: amountPaidDraftUsd,
      refundAmountUsd: refundAmountDraftUsd,
      currencyCode: localCode,
      formattedLocalTotal: formatMoney(resolvedTotalUsd, localCode),
      transferSummary: b.transferSummary,
      transferUsd: b.transferUsd,
      cityToursSummary: b.cityToursSummary,
      activitiesSummary: b.activitiesSummary,
      conciergeEmail: siteContent.conciergeEmail,
      conciergePhone: siteContent.conciergePhone,
      officeAddress: siteContent.officeAddress,
    });
    onStatus(`Generated commercial invoice PDF for ${b.referenceCode}.`);
  };

  // Calendar grid computation
  const calendarDays = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const byDay: Record<string, BookingRecord[]> = {};
    for (const b of filtered) {
      const iso = resolveBookingDateIso(b);
      if (!byDay[iso]) byDay[iso] = [];
      byDay[iso].push(b);
    }
    const cells: Array<{ day: number | null; iso: string; items: BookingRecord[] }> = [];
    for (let i = 0; i < firstWeekday; i += 1) {
      cells.push({ day: null, iso: `pad-${i}`, items: [] });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, iso, items: byDay[iso] || [] });
    }
    return cells;
  }, [calendarMonth, filtered]);

  const balanceDueUsd = Math.max(0, totalDraftUsd - amountPaidDraftUsd);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-medium text-white">
            Bookings, Dispatch &amp; Invoices
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            7-stage workflow, calendar planner, chauffeur assignment, payment ledger, real email dispatch, and CSV/Excel exports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              exportBookingsCsv(filtered);
              onStatus(`Exported ${filtered.length} bookings to CSV.`);
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() => {
              exportBookingsExcel(filtered);
              onStatus(`Exported ${filtered.length} bookings to Excel (.xls).`);
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />
            <span>Excel</span>
          </button>
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ref, guest, driver..."
              className="w-56 rounded-xl border border-white/15 bg-[#040B1A]/80 py-2 pr-3 pl-9 text-xs text-white focus:border-blue-400 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* View Mode Tabs + Extra Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
              viewMode === 'list'
                ? 'bg-blue-600 text-white'
                : 'border border-white/15 bg-white/[0.03] text-slate-300 hover:bg-white/10'
            }`}
          >
            <span>Table &amp; Inspector ({filtered.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('calendar')}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
              viewMode === 'calendar'
                ? 'bg-blue-600 text-white'
                : 'border border-white/15 bg-white/[0.03] text-slate-300 hover:bg-white/10'
            }`}
          >
            <CalendarIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Calendar View</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('requests')}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
              viewMode === 'requests'
                ? 'bg-blue-600 text-white'
                : 'border border-white/15 bg-white/[0.03] text-slate-300 hover:bg-white/10'
            }`}
          >
            <Inbox className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Guest Requests</span>
            {openRequestsCount > 0 && (
              <span className="rounded-md bg-amber-500/30 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                {openRequestsCount}
              </span>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-xl border border-white/15 bg-[#06122B] px-3 py-1.5 text-xs text-white"
          >
            <option value="all">All Service Types</option>
            <option value="package">Signature Packages</option>
            <option value="custom_tour">Custom Tours</option>
            <option value="taxi">Taxi &amp; Transfers</option>
            <option value="city_tour">City Tours</option>
            <option value="activity">Activities &amp; Safaris</option>
          </select>
          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value as 'all' | PaymentStatus)}
            className="rounded-xl border border-white/15 bg-[#06122B] px-3 py-1.5 text-xs text-white"
          >
            <option value="all">All Payment Statuses</option>
            <option value="unpaid">Unpaid</option>
            <option value="deposit_paid">Deposit Paid</option>
            <option value="paid">Paid in Full</option>
            <option value="partially_refunded">Partially Refunded</option>
            <option value="refunded">Refunded</option>
          </select>
        </div>
      </div>

      {/* Clickable 7-Status Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setStatusFilter('all')}
          className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
            statusFilter === 'all'
              ? 'border-blue-400/50 bg-blue-600 text-white'
              : 'border-white/12 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
          }`}
        >
          <span>All</span>
          <span className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px]">
            {statusCounts.all}
          </span>
        </button>
        {ALL_BOOKING_STATUSES.map((st) => {
          const active = statusFilter === st;
          const meta = BOOKING_STATUS_META[st];
          return (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'border-blue-400/50 bg-blue-600 text-white'
                  : 'border-white/12 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
              }`}
            >
              <span>{meta.shortLabel}</span>
              <span className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px]">
                {statusCounts[st]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Customer Modification & Cancellation Requests Queue */}
      {viewMode === 'requests' && (
        <div className="glass-panel rounded-2xl p-6 space-y-4">
          <div className="border-b border-white/10 pb-3">
            <h3 className="font-display text-2xl font-medium text-white">
              Customer Cancellation &amp; Modification Requests
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              Submitted via the public Booking Tracker. Public guests cannot alter booking statuses directly — review and apply approved updates here.
            </p>
          </div>
          {bookingRequests.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-400">
              No modification or cancellation requests submitted yet.
            </p>
          ) : (
            <div className="space-y-3">
              {bookingRequests.map((reqDoc) => {
                const draftSt = requestStatusDraft[reqDoc.id] || reqDoc.status;
                const draftNote = requestAdminNote[reqDoc.id] ?? reqDoc.adminNote ?? '';
                const matchedBooking = bookings.find(
                  (b) => b.referenceCode.toUpperCase() === reqDoc.referenceCode.toUpperCase(),
                );
                return (
                  <div
                    key={reqDoc.id}
                    className="rounded-xl border border-white/12 bg-white/[0.03] p-4 space-y-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-medium text-blue-300">
                          {reqDoc.referenceCode}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 font-medium capitalize ${
                            reqDoc.requestType === 'cancellation'
                              ? 'bg-red-950/60 text-red-200 border border-red-400/30'
                              : 'bg-amber-950/60 text-amber-200 border border-amber-400/30'
                          }`}
                        >
                          {reqDoc.requestType}
                        </span>
                        <span className="text-slate-300">{reqDoc.customerEmail}</span>
                      </div>
                      {matchedBooking && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedId(matchedBooking.id);
                            setViewMode('list');
                          }}
                          className="rounded-lg border border-blue-400/30 bg-blue-600/20 px-2.5 py-1 text-[11px] text-blue-100 hover:bg-blue-600/35 cursor-pointer"
                        >
                          Open Dossier
                        </button>
                      )}
                    </div>
                    <p className="text-slate-200">
                      <span className="text-slate-400">Reason:</span> {reqDoc.reason}
                    </p>
                    {reqDoc.requestedDetails && (
                      <p className="text-slate-300">
                        <span className="text-slate-400">Requested Changes:</span>{' '}
                        {reqDoc.requestedDetails}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <select
                        value={draftSt}
                        onChange={(e) =>
                          setRequestStatusDraft({
                            ...requestStatusDraft,
                            [reqDoc.id]: e.target.value as BookingRequestDoc['status'],
                          })
                        }
                        className="rounded-lg border border-white/15 bg-[#06122B] px-2.5 py-1.5 text-xs text-white"
                      >
                        <option value="open">Open</option>
                        <option value="reviewed">Reviewed</option>
                        <option value="applied">Applied to Booking</option>
                        <option value="declined">Declined</option>
                      </select>
                      <input
                        type="text"
                        value={draftNote}
                        onChange={(e) =>
                          setRequestAdminNote({
                            ...requestAdminNote,
                            [reqDoc.id]: e.target.value,
                          })
                        }
                        placeholder="Resolution note..."
                        className="flex-1 min-w-[200px] rounded-lg border border-white/15 bg-[#040B1A] px-3 py-1.5 text-xs text-white"
                      />
                      <button
                        type="button"
                        disabled={saving}
                        onClick={async () => {
                          setSaving(true);
                          try {
                            await updateBookingRequestAdmin(reqDoc.id, {
                              status: draftSt,
                              adminNote: draftNote,
                            });
                            if (user) {
                              await logAdminActivity({
                                actorUid: user.uid,
                                actorEmail: user.email || 'admin',
                                action: 'update_customer_request',
                                targetId: reqDoc.referenceCode,
                                summary: `Marked ${reqDoc.requestType} request for ${reqDoc.referenceCode} as ${draftSt}.`,
                              });
                            }
                            await onReload();
                            onStatus(`Updated customer request for ${reqDoc.referenceCode}.`);
                          } finally {
                            setSaving(false);
                          }
                        }}
                        className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
                      >
                        Save Decision
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Calendar View */}
      {viewMode === 'calendar' && (
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-2xl font-medium text-white">
              {calendarMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setCalendarMonth(
                    new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1),
                  )
                }
                aria-label="Previous month"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/[0.04] text-white hover:bg-white/10 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setCalendarMonth(new Date(now.getFullYear(), now.getMonth(), 1));
                }}
                className="rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1 text-xs text-slate-200 hover:bg-white/10 cursor-pointer"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() =>
                  setCalendarMonth(
                    new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1),
                  )
                }
                aria-label="Next month"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/[0.04] text-white hover:bg-white/10 cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-2 text-center text-[11px] font-medium text-slate-400">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-2">
            {calendarDays.map((cell) => (
              <div
                key={cell.iso}
                className={`min-h-[86px] rounded-xl border p-2 text-xs ${
                  cell.day
                    ? 'border-white/10 bg-white/[0.02]'
                    : 'border-transparent bg-transparent'
                }`}
              >
                {cell.day && (
                  <>
                    <p className="font-mono text-[11px] text-slate-400">{cell.day}</p>
                    <div className="mt-1 space-y-1">
                      {cell.items.slice(0, 3).map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => {
                            setSelectedId(b.id);
                            setViewMode('list');
                          }}
                          className={`block w-full truncate rounded px-1.5 py-0.5 text-left text-[10px] font-medium cursor-pointer ${
                            BOOKING_STATUS_META[b.status]?.badgeClass || ''
                          }`}
                        >
                          {b.referenceCode} · {b.customerName}
                        </button>
                      ))}
                      {cell.items.length > 3 && (
                        <p className="text-[10px] text-blue-300">
                          +{cell.items.length - 3} more
                        </p>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* List & Selected Dossier Inspector */}
      {viewMode === 'list' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="glass-panel overflow-hidden rounded-2xl lg:col-span-6">
            {filtered.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-400">
                No matching booking records found for this filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/10 bg-white/[0.02] text-slate-400">
                    <tr>
                      <th className="px-3.5 py-3 font-medium">Ref &amp; Guest</th>
                      <th className="px-3.5 py-3 font-medium">Itinerary</th>
                      <th className="px-3.5 py-3 font-medium text-right">Total</th>
                      <th className="px-3.5 py-3 font-medium text-center">Status</th>
                      <th className="px-3.5 py-3 font-medium text-right">PDF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/8">
                    {filtered.map((b) => {
                      const isSelected = selected?.id === b.id;
                      return (
                        <tr
                          key={b.id}
                          onClick={() => handleSelect(b)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-blue-900/35' : 'hover:bg-white/[0.03]'
                          }`}
                        >
                          <td className="px-3.5 py-3">
                            <p className="font-mono text-[11px] tabular-nums text-blue-200 whitespace-nowrap">
                              {b.referenceCode}
                            </p>
                            <p className="font-medium text-white">{b.customerName}</p>
                            <p className="text-[11px] text-slate-400">
                              {b.travelDate || 'Flexible date'}
                            </p>
                          </td>
                          <td className="px-3.5 py-3 text-slate-300">
                            <p className="max-w-[155px] truncate text-white/90">
                              {b.packageName}
                            </p>
                            <p className="text-[11px] text-slate-400">
                              {b.guests} {b.guests === 1 ? 'guest' : 'guests'}
                              {b.assignedDriverName ? ` · Driver: ${b.assignedDriverName}` : ''}
                            </p>
                          </td>
                          <td className="px-3.5 py-3 text-right font-mono tabular-nums text-white whitespace-nowrap">
                            {b.totalUsd > 0 ? (
                              `$${b.totalUsd.toLocaleString()}`
                            ) : (
                              <span className="text-[11px] font-sans text-amber-200">
                                Quote
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-3 text-center whitespace-nowrap">
                            <BookingStatusBadge status={b.status} />
                          </td>
                          <td
                            className="px-3.5 py-3 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              title="Download Booking PDF"
                              onClick={() => handleDownloadPdf(b, false)}
                              className="inline-flex items-center gap-1 rounded-lg border border-blue-400/30 bg-blue-600/15 px-2 py-1 text-[11px] font-medium text-blue-100 hover:bg-blue-600/30 cursor-pointer"
                            >
                              <FileDown className="h-3 w-3" aria-hidden="true" />
                              <span>PDF</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Selected Dossier Inspector */}
          <div className="glass-panel rounded-2xl p-6 lg:col-span-6">
            {!selected ? (
              <p className="py-12 text-center text-sm text-slate-400">
                Select a booking row to manage status, driver dispatch, payment ledger, invoices, and guest emails.
              </p>
            ) : (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-mono text-xs tabular-nums text-blue-300">
                        {selected.referenceCode}
                      </p>
                      <BookingStatusBadge status={selected.status} />
                    </div>
                    <h3 className="mt-1.5 font-display text-2xl font-medium text-white">
                      {selected.customerName}
                    </h3>
                    <p className="text-xs text-slate-300">{selected.customerEmail}</p>
                    {selected.customerPhone && (
                      <p className="text-xs text-slate-400">
                        Phone / WhatsApp: {selected.customerPhone}
                      </p>
                    )}
                  </div>
                  <div className="text-right">
                    {selected.totalUsd > 0 ? (
                      <>
                        <p className="font-mono text-xl font-medium tabular-nums text-white">
                          ${selected.totalUsd.toLocaleString()}
                        </p>
                        <p className="font-mono text-xs tabular-nums text-blue-200">
                          {formatMoney(selected.totalUsd, selected.currencyCode || 'LKR')}
                        </p>
                      </>
                    ) : (
                      <p className="font-mono text-sm font-medium text-amber-200">
                        Custom Quote Pending
                      </p>
                    )}
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {selected.guests} {selected.guests === 1 ? 'guest' : 'guests'}
                      {selected.travelDate ? ` · ${selected.travelDate}` : ''}
                    </p>
                  </div>
                </div>

                {/* Itinerary Details */}
                <div className="space-y-1.5 rounded-xl border border-white/10 bg-white/[0.02] p-3.5 text-xs text-slate-300">
                  <p>
                    <span className="text-slate-400">Edition:</span>{' '}
                    <span className="text-white">{selected.packageName}</span>
                  </p>
                  <p>
                    <span className="text-slate-400">Destinations:</span>{' '}
                    {selected.destinations.length > 0
                      ? selected.destinations.join(', ')
                      : 'Flexible'}
                  </p>
                  {selected.transferSummary && (
                    <p>
                      <span className="text-slate-400">Transfer:</span>{' '}
                      {selected.transferSummary} ({selected.transferKm ?? 0} km · $
                      {selected.transferUsd ?? 0})
                    </p>
                  )}
                  {selected.cityToursSummary && (
                    <p>
                      <span className="text-slate-400">City Tours:</span>{' '}
                      {selected.cityToursSummary}
                    </p>
                  )}
                  {selected.activitiesSummary && (
                    <p>
                      <span className="text-slate-400">Activities:</span>{' '}
                      {selected.activitiesSummary}
                    </p>
                  )}
                </div>

                {/* One-Click Decision Buttons */}
                <div className="flex flex-wrap gap-2">
                  {selected.status !== 'confirmed' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void applyBookingSave(selected, 'confirmed', true)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Confirm</span>
                    </button>
                  )}
                  {selected.status !== 'driver_assigned' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void applyBookingSave(selected, 'driver_assigned', true)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-indigo-400/35 bg-indigo-600/20 px-3 py-1.5 text-xs font-medium text-indigo-100 hover:bg-indigo-600/35 disabled:opacity-50 cursor-pointer"
                    >
                      <span>Assign Driver</span>
                    </button>
                  )}
                  {selected.status !== 'in_progress' && selected.status !== 'completed' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void applyBookingSave(selected, 'in_progress', true)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-blue-400/35 bg-blue-600/25 px-3 py-1.5 text-xs font-medium text-blue-100 hover:bg-blue-600/40 disabled:opacity-50 cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>In Progress</span>
                    </button>
                  )}
                  {selected.status !== 'completed' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void applyBookingSave(selected, 'completed', true)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-cyan-400/35 bg-cyan-600/20 px-3 py-1.5 text-xs font-medium text-cyan-100 hover:bg-cyan-600/35 disabled:opacity-50 cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Complete</span>
                    </button>
                  )}
                  {selected.status !== 'cancelled' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void applyBookingSave(selected, 'cancelled', true)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-red-400/35 bg-red-950/40 px-3 py-1.5 text-xs font-medium text-red-200 hover:bg-red-950/70 disabled:opacity-50 cursor-pointer"
                    >
                      <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Cancel</span>
                    </button>
                  )}
                </div>

                {/* Workflow, Driver Assignment & Payment Ledger */}
                <div className="space-y-4 border-t border-white/10 pt-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-300">
                        Workflow Status
                      </label>
                      <select
                        value={statusDraft}
                        onChange={(e) => setStatusDraft(e.target.value as BookingStatus)}
                        className="mt-1 w-full rounded-xl border border-white/15 bg-[#06122B] px-3 py-2 text-xs text-white"
                      >
                        {ALL_BOOKING_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {BOOKING_STATUS_META[st].label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300">
                        Agreed Total (USD)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={500000}
                        value={totalDraftUsd}
                        onChange={(e) => setTotalDraftUsd(Math.max(0, Number(e.target.value) || 0))}
                        className="mt-1 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3 py-2 font-mono text-xs text-white"
                      />
                    </div>
                  </div>

                  {/* Chauffeur Dispatch */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                    <div>
                      <label className="block text-[11px] text-slate-400">Assigned Driver</label>
                      <input
                        type="text"
                        value={driverNameDraft}
                        onChange={(e) => setDriverNameDraft(e.target.value)}
                        placeholder="Chauffeur name"
                        className="mt-1 w-full rounded-lg border border-white/15 bg-[#040B1A] px-2.5 py-1.5 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400">Driver Phone</label>
                      <input
                        type="text"
                        value={driverPhoneDraft}
                        onChange={(e) => setDriverPhoneDraft(e.target.value)}
                        placeholder="+94 77 ..."
                        className="mt-1 w-full rounded-lg border border-white/15 bg-[#040B1A] px-2.5 py-1.5 font-mono text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400">Vehicle Plate</label>
                      <input
                        type="text"
                        value={vehiclePlateDraft}
                        onChange={(e) => setVehiclePlateDraft(e.target.value)}
                        placeholder="WP CAB-XXXX"
                        className="mt-1 w-full rounded-lg border border-white/15 bg-[#040B1A] px-2.5 py-1.5 font-mono text-xs text-white"
                      />
                    </div>
                  </div>

                  {/* Payment & Refund Tracking */}
                  <div className="space-y-2.5 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-blue-200">Payment &amp; Refund Ledger</span>
                      <span className="font-mono text-slate-300">
                        Balance Due: ${balanceDueUsd.toLocaleString()}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <select
                        value={paymentStatusDraft}
                        onChange={(e) => setPaymentStatusDraft(e.target.value as PaymentStatus)}
                        className="rounded-lg border border-white/15 bg-[#06122B] px-2.5 py-1.5 text-xs text-white"
                      >
                        <option value="unpaid">Unpaid</option>
                        <option value="deposit_paid">Deposit Paid</option>
                        <option value="paid">Paid in Full</option>
                        <option value="partially_refunded">Partially Refunded</option>
                        <option value="refunded">Refunded</option>
                      </select>
                      <select
                        value={paymentMethodDraft}
                        onChange={(e) => setPaymentMethodDraft(e.target.value as PaymentMethod)}
                        className="rounded-lg border border-white/15 bg-[#06122B] px-2.5 py-1.5 text-xs text-white"
                      >
                        <option value="pending">Method: Pending</option>
                        <option value="bank_transfer">Bank Wire Transfer</option>
                        <option value="stripe_link">Card / Stripe Link</option>
                        <option value="payhere_link">PayHere Link</option>
                        <option value="card_terminal">POS Card Terminal</option>
                        <option value="cash">Cash on Arrival</option>
                      </select>
                      <input
                        type="text"
                        value={paymentRefDraft}
                        onChange={(e) => setPaymentRefDraft(e.target.value)}
                        placeholder="Txn / Receipt Ref"
                        className="rounded-lg border border-white/15 bg-[#040B1A] px-2.5 py-1.5 font-mono text-xs text-white"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div>
                        <label className="block text-[10px] text-slate-400">Paid USD</label>
                        <input
                          type="number"
                          min={0}
                          value={amountPaidDraftUsd}
                          onChange={(e) => setAmountPaidDraftUsd(Number(e.target.value) || 0)}
                          className="mt-0.5 w-full rounded-lg border border-white/15 bg-[#040B1A] px-2.5 py-1.5 font-mono text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400">Refund USD</label>
                        <input
                          type="number"
                          min={0}
                          value={refundAmountDraftUsd}
                          onChange={(e) => setRefundAmountDraftUsd(Number(e.target.value) || 0)}
                          className="mt-0.5 w-full rounded-lg border border-white/15 bg-[#040B1A] px-2.5 py-1.5 font-mono text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400">Refund Note</label>
                        <input
                          type="text"
                          value={refundNotesDraft}
                          onChange={(e) => setRefundNotesDraft(e.target.value)}
                          placeholder="Reason / batch"
                          className="mt-0.5 w-full rounded-lg border border-white/15 bg-[#040B1A] px-2.5 py-1.5 text-xs text-white"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Customer-visible vs Internal Notes */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-300">
                        Concierge Notes (Customer Dossier / PDF)
                      </label>
                      <textarea
                        rows={2}
                        value={notesDraft}
                        onChange={(e) => setNotesDraft(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-amber-200">
                        Private Internal Staff Notes (Admin Only)
                      </label>
                      <textarea
                        rows={2}
                        value={internalNotesDraft}
                        onChange={(e) => setInternalNotesDraft(e.target.value)}
                        placeholder="Supplier rates, driver commission, internal remarks..."
                        className="mt-1 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3 py-2 text-xs text-white"
                      />
                    </div>
                  </div>
                </div>

                {/* Primary Save, CRM, PDF, Invoice, Delete */}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void applyBookingSave(selected, statusDraft, true)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Save Changes</span>
                  </button>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handlePromoteToCustomer(selected)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10 disabled:opacity-50 cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />
                    <span>CRM Sync</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDownloadPdf(selected, true)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-400/35 bg-blue-600/20 px-3 py-2 text-xs font-medium text-blue-100 hover:bg-blue-600/35 cursor-pointer"
                  >
                    <FileDown className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />
                    <span>Dossier PDF</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDownloadInvoice(selected)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-600/20 px-3 py-2 text-xs font-medium text-emerald-100 hover:bg-emerald-600/35 cursor-pointer"
                  >
                    <Receipt className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                    <span>Invoice PDF</span>
                  </button>

                  {confirmDeleteId === selected.id ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={async () => {
                          setSaving(true);
                          try {
                            await deleteBookingAdmin(selected.id);
                            if (user) {
                              await logAdminActivity({
                                actorUid: user.uid,
                                actorEmail: user.email || 'admin',
                                action: 'delete_booking',
                                targetId: selected.referenceCode,
                                summary: `Deleted booking dossier ${selected.referenceCode} (${selected.customerName}).`,
                              });
                            }
                            setSelectedId(null);
                            setConfirmDeleteId(null);
                            await onReload();
                            onStatus(`Booking ${selected.referenceCode} removed.`);
                          } finally {
                            setSaving(false);
                          }
                        }}
                        className="inline-flex min-h-[38px] items-center rounded-xl bg-red-600 px-3 py-2 text-xs font-medium text-white hover:bg-red-500 cursor-pointer"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="inline-flex min-h-[38px] items-center rounded-xl border border-white/15 px-3 py-2 text-xs text-slate-300 hover:bg-white/10 cursor-pointer"
                      >
                        Keep
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setConfirmDeleteId(selected.id)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-red-400/25 bg-red-950/30 px-3 py-2 text-xs font-medium text-red-200 hover:bg-red-950/50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>

                {/* Real Transactional Email + WhatsApp Notification Dispatcher */}
                <div className="border-t border-white/10 pt-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium text-blue-200">
                      Customer Notifications (Server Email + WhatsApp)
                    </p>
                    {emailConfigured !== null && (
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${
                          emailConfigured
                            ? 'bg-emerald-950/50 text-emerald-200 border border-emerald-400/30'
                            : 'bg-amber-950/50 text-amber-200 border border-amber-400/30'
                        }`}
                      >
                        {emailConfigured ? 'Resend API Ready' : 'Server Email Key Unset'}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={emailTemplateType}
                      onChange={(e) =>
                        setEmailTemplateType(e.target.value as typeof emailTemplateType)
                      }
                      className="rounded-xl border border-white/15 bg-[#06122B] px-3 py-2 text-xs text-white"
                    >
                      <option value="booking_received">Booking Received</option>
                      <option value="booking_confirmed">Booking Confirmation</option>
                      <option value="booking_modified">Booking Modification</option>
                      <option value="booking_cancelled">Booking Cancellation</option>
                      <option value="payment_confirmed">Payment Confirmation</option>
                      <option value="booking_completed">Booking Completion</option>
                    </select>

                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSendRealEmail()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Send Transactional Email</span>
                    </button>

                    <a
                      href={directWhatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-100 hover:bg-emerald-500/25"
                    >
                      <MessageSquare className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                      <span>WhatsApp</span>
                      <ExternalLink className="h-3 w-3 opacity-75" aria-hidden="true" />
                    </a>

                    <a
                      href={directEmailUrl}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
                    >
                      <Mail className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />
                      <span>Mail App</span>
                    </a>
                  </div>

                  {emailDispatchFeedback && (
                    <div
                      className={`rounded-xl border p-3 text-xs ${
                        emailDispatchFeedback.deliveryStatus === 'sent'
                          ? 'border-emerald-400/30 bg-emerald-950/35 text-emerald-100'
                          : 'border-amber-400/30 bg-amber-950/35 text-amber-100'
                      }`}
                    >
                      <p>{emailDispatchFeedback.message}</p>
                      {emailDispatchFeedback.dispatchUrl && (
                        <a
                          href={emailDispatchFeedback.dispatchUrl}
                          className="mt-1.5 inline-flex items-center gap-1 underline"
                        >
                          <span>Open Fallback Mailto Draft</span>
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  )}

                  {(selected.notificationLogs ?? []).length > 0 && (
                    <div className="space-y-1 rounded-xl border border-white/10 bg-white/[0.02] p-3 text-[11px] text-slate-300">
                      <p className="font-medium text-slate-400">Recent Delivery History</p>
                      {(selected.notificationLogs ?? [])
                        .slice(-3)
                        .reverse()
                        .map((log, i) => (
                          <p key={`${log.at}-${i}`}>
                            {log.at.slice(0, 16).replace('T', ' ')} · {log.eventType} ·{' '}
                            <span
                              className={
                                log.deliveryStatus === 'sent'
                                  ? 'text-emerald-300'
                                  : 'text-amber-300'
                              }
                            >
                              {log.deliveryStatus}
                            </span>
                          </p>
                        ))}
                    </div>
                  )}
                </div>

                {/* Status History & Customer Communication Log */}
                <div className="border-t border-white/10 pt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
                  <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                    <p className="font-medium text-slate-200">Status History</p>
                    {(selected.statusHistory ?? []).length === 0 ? (
                      <p className="text-[11px] text-slate-400">No recorded transitions yet.</p>
                    ) : (
                      <div className="space-y-1.5 max-h-36 overflow-y-auto">
                        {(selected.statusHistory ?? []).slice(-6).reverse().map((h, i) => (
                          <div key={`${h.changedAt}-${i}`} className="text-[11px] text-slate-300">
                            <span className="font-medium text-white">{h.status}</span> ·{' '}
                            <span className="text-slate-400">
                              {h.changedAt.slice(0, 16).replace('T', ' ')}
                            </span>
                            <p className="text-[10px] text-slate-400">{h.actor}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                    <p className="font-medium text-slate-200">Communication Log</p>
                    <div className="flex gap-1.5">
                      <select
                        value={commChannel}
                        onChange={(e) =>
                          setCommChannel(e.target.value as typeof commChannel)
                        }
                        className="rounded-lg border border-white/15 bg-[#06122B] px-2 py-1 text-[11px] text-white"
                      >
                        <option value="whatsapp">WhatsApp</option>
                        <option value="email">Email</option>
                        <option value="phone">Phone</option>
                        <option value="internal">Internal</option>
                      </select>
                      <input
                        type="text"
                        value={commSummary}
                        onChange={(e) => setCommSummary(e.target.value)}
                        placeholder="Add call/chat note..."
                        className="flex-1 rounded-lg border border-white/15 bg-[#040B1A] px-2 py-1 text-[11px] text-white"
                      />
                      <button
                        type="button"
                        disabled={saving || !commSummary.trim()}
                        onClick={() => void handleAddCommunicationLog()}
                        className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-500 disabled:opacity-40 cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                    <div className="space-y-1 max-h-28 overflow-y-auto">
                      {(selected.communicationLogs ?? []).slice(-5).reverse().map((c, i) => (
                        <p key={`${c.at}-${i}`} className="text-[11px] text-slate-300">
                          <span className="uppercase text-blue-300">{c.channel}:</span> {c.summary}
                        </p>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Financial Management Module
// ---------------------------------------------------------------------------
export function AdminFinanceModule({
  bookings,
}: {
  bookings: BookingRecord[];
}) {
  const { formatMoney } = useCurrency();

  const metrics = useMemo(() => {
    let grossUsd = 0;
    let collectedUsd = 0;
    let refundedUsd = 0;
    const byMethod: Record<string, number> = {};
    const byMonth: Record<string, { month: string; gross: number; collected: number; refunded: number; count: number }> = {};

    for (const b of bookings) {
      if (b.status === 'cancelled' && (b.amountPaidUsd ?? 0) === 0 && (b.refundAmountUsd ?? 0) === 0) {
        continue;
      }
      const g = b.status === 'cancelled' ? 0 : b.totalUsd || 0;
      const p = b.amountPaidUsd || 0;
      const r = b.refundAmountUsd || 0;
      grossUsd += g;
      collectedUsd += p;
      refundedUsd += r;

      const mKey = b.paymentMethod || 'pending';
      byMethod[mKey] = (byMethod[mKey] || 0) + p;

      const ym = resolveBookingDateIso(b).slice(0, 7);
      if (!byMonth[ym]) byMonth[ym] = { month: ym, gross: 0, collected: 0, refunded: 0, count: 0 };
      byMonth[ym].gross += g;
      byMonth[ym].collected += p;
      byMonth[ym].refunded += r;
      byMonth[ym].count += 1;
    }

    const outstandingUsd = Math.max(0, grossUsd - collectedUsd);
    return {
      grossUsd,
      collectedUsd,
      outstandingUsd,
      refundedUsd,
      byMethod,
      monthly: Object.values(byMonth).sort((a, b) => b.month.localeCompare(a.month)),
    };
  }, [bookings]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-medium text-white">
            Financial Ledger &amp; Revenue Reports
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            Track gross itinerary value, collected deposits/payments, outstanding balances, refunds, and monthly statements.
          </p>
        </div>
        <button
          type="button"
          onClick={() => exportBookingsCsv(bookings)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
        >
          <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Export Financial CSV</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="glass-panel rounded-2xl p-5">
          <p className="text-xs text-slate-400">Active Gross Booked Value</p>
          <p className="mt-2 font-mono text-2xl font-medium text-white">
            ${metrics.grossUsd.toLocaleString()}
          </p>
          <p className="mt-1 font-mono text-xs text-blue-200">{formatMoney(metrics.grossUsd, 'LKR')}</p>
        </div>
        <div className="glass-panel rounded-2xl p-5">
          <p className="text-xs text-slate-400">Total Payments Collected</p>
          <p className="mt-2 font-mono text-2xl font-medium text-emerald-300">
            ${metrics.collectedUsd.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-slate-400">Recorded across bookings</p>
        </div>
        <div className="glass-panel rounded-2xl p-5">
          <p className="text-xs text-slate-400">Outstanding Receivables</p>
          <p className="mt-2 font-mono text-2xl font-medium text-amber-200">
            ${metrics.outstandingUsd.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-slate-400">Balance awaiting collection</p>
        </div>
        <div className="glass-panel rounded-2xl p-5">
          <p className="text-xs text-slate-400">Refunds Issued</p>
          <p className="mt-2 font-mono text-2xl font-medium text-red-300">
            ${metrics.refundedUsd.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-slate-400">Tracked customer refunds</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="glass-panel rounded-2xl p-6 lg:col-span-8">
          <h3 className="font-display text-2xl font-medium text-white mb-4">
            Monthly Revenue Summary
          </h3>
          {metrics.monthly.length === 0 ? (
            <p className="text-sm text-slate-400">No financial records yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-slate-400">
                  <tr>
                    <th className="py-2 pr-4">Month</th>
                    <th className="py-2 pr-4">Bookings</th>
                    <th className="py-2 pr-4 text-right">Booked USD</th>
                    <th className="py-2 pr-4 text-right">Collected USD</th>
                    <th className="py-2 text-right">Refunded USD</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/8">
                  {metrics.monthly.map((m) => (
                    <tr key={m.month}>
                      <td className="py-2.5 pr-4 font-mono text-white">{m.month}</td>
                      <td className="py-2.5 pr-4 text-slate-300">{m.count}</td>
                      <td className="py-2.5 pr-4 text-right font-mono text-white">
                        ${m.gross.toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono text-emerald-300">
                        ${m.collected.toLocaleString()}
                      </td>
                      <td className="py-2.5 text-right font-mono text-red-300">
                        ${m.refunded.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="glass-surface rounded-2xl p-6 lg:col-span-4 space-y-4">
          <div className="flex items-center gap-2 border-b border-white/10 pb-3">
            <Wallet className="h-4 w-4 text-blue-300" aria-hidden="true" />
            <h3 className="font-display text-2xl font-medium text-white">
              Collected by Channel
            </h3>
          </div>
          <div className="space-y-2.5 text-xs">
            {Object.entries(metrics.byMethod).map(([method, total]) => (
              <div
                key={method}
                className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2"
              >
                <span className="capitalize text-slate-300">
                  {method.replace(/_/g, ' ')}
                </span>
                <span className="font-mono font-medium text-white">
                  ${total.toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Customers CRM Module
// ---------------------------------------------------------------------------
export function AdminCustomersModule({
  customers,
  onReload,
  onStatus,
}: {
  customers: CustomerRecord[];
  onReload: () => Promise<void>;
  onStatus: (msg: string) => void;
}) {
  const { formatMoney } = useCurrency();
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<CustomerRecord>(
    customers[0] ?? {
      id: `cust-${Date.now()}`,
      fullName: '',
      email: '',
      phone: '',
      country: 'United Kingdom',
      preferredCurrency: 'USD',
      vipTier: 'Priority',
      bookingsCount: 1,
      lifetimeValueUsd: 4850,
      notes: '',
    },
  );
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter(
      (c) =>
        !q ||
        c.fullName.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        (c.country ?? '').toLowerCase().includes(q),
    );
  }, [customers, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-medium text-white">
            Customers CRM
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            Maintain private guest preferences, VIP tiers, currency profiles, and lifetime value.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter guests..."
            className="rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2 text-xs text-white focus:border-blue-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={() =>
              setDraft({
                id: `cust-${Date.now()}`,
                fullName: 'New Guest',
                email: 'guest@example.com',
                phone: '',
                country: 'Switzerland',
                preferredCurrency: 'USD',
                vipTier: 'Priority',
                bookingsCount: 0,
                lifetimeValueUsd: 0,
                notes: '',
              })
            }
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add Customer</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="glass-panel overflow-hidden rounded-2xl lg:col-span-7">
          {filtered.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-400">
              No customer records yet. Add a client profile or sync from Bookings.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 bg-white/[0.02] text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Client</th>
                    <th className="px-4 py-3 font-medium">Tier</th>
                    <th className="px-4 py-3 font-medium">Currency</th>
                    <th className="px-4 py-3 font-medium text-right">LTV</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/8">
                  {filtered.map((c) => (
                    <tr
                      key={c.id}
                      onClick={() => setDraft(c)}
                      className={`cursor-pointer ${
                        draft.id === c.id ? 'bg-blue-900/35' : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <td className="px-4 py-3">
                        <p className="font-medium text-white">{c.fullName}</p>
                        <p className="text-[11px] text-slate-400">{c.email}</p>
                      </td>
                      <td className="px-4 py-3 text-blue-200">{c.vipTier}</td>
                      <td className="px-4 py-3 font-mono text-slate-300">
                        {c.preferredCurrency}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-white">
                        ${c.lifetimeValueUsd.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="glass-panel rounded-2xl p-6 lg:col-span-5">
          <div className="flex items-center gap-2 border-b border-white/10 pb-3">
            <Users className="h-4 w-4 text-blue-300" aria-hidden="true" />
            <h3 className="font-display text-2xl font-medium text-white">
              {draft.fullName || 'Guest Profile'}
            </h3>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">Full Name</label>
              <input
                type="text"
                value={draft.fullName}
                onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3 py-2 text-sm text-white focus:border-blue-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">Email</label>
              <input
                type="email"
                value={draft.email}
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3 py-2 text-sm text-white focus:border-blue-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">VIP Tier</label>
              <select
                value={draft.vipTier}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    vipTier: e.target.value as CustomerRecord['vipTier'],
                  })
                }
                className="mt-1 w-full rounded-xl border border-white/15 bg-[#06122B] px-3 py-2 text-sm text-white focus:border-blue-400 focus:outline-none"
              >
                <option value="Standard">Standard</option>
                <option value="Priority">Priority</option>
                <option value="Sovereign">Sovereign</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Preferred Currency
              </label>
              <select
                value={draft.preferredCurrency}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    preferredCurrency: e.target.value as SupportedCurrency,
                  })
                }
                className="mt-1 w-full rounded-xl border border-white/15 bg-[#06122B] px-3 py-2 text-sm text-white focus:border-blue-400 focus:outline-none"
              >
                <option value="USD">USD</option>
                <option value="LKR">LKR</option>
                <option value="EUR">EUR</option>
                <option value="GBP">GBP</option>
                <option value="AUD">AUD</option>
                <option value="SGD">SGD</option>
                <option value="AED">AED</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Lifetime Spend (USD)
              </label>
              <input
                type="number"
                min={0}
                value={draft.lifetimeValueUsd}
                onChange={(e) =>
                  setDraft({ ...draft, lifetimeValueUsd: Number(e.target.value) || 0 })
                }
                className="mt-1 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3 py-2 font-mono text-sm tabular-nums text-white focus:border-blue-400 focus:outline-none"
              />
              <p className="mt-1 font-mono text-[11px] text-blue-200">
                {formatMoney(draft.lifetimeValueUsd, 'LKR')}
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">Country</label>
              <input
                type="text"
                value={draft.country ?? ''}
                onChange={(e) => setDraft({ ...draft, country: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3 py-2 text-sm text-white focus:border-blue-400 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-300">Notes</label>
              <textarea
                rows={2}
                value={draft.notes ?? ''}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3 py-2 text-xs text-white focus:border-blue-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-5 flex items-center justify-between border-t border-white/10 pt-4">
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await deleteCustomerAdmin(draft.id);
                  await onReload();
                  onStatus('Customer deleted.');
                } finally {
                  setSaving(false);
                }
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-red-400/25 bg-red-950/30 px-3.5 py-2 text-xs text-red-200 hover:bg-red-950/50 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Delete</span>
            </button>
            <button
              type="button"
              disabled={saving || !draft.fullName.trim() || !draft.email.includes('@')}
              onClick={async () => {
                setSaving(true);
                try {
                  await saveCustomerAdmin(draft);
                  await onReload();
                  onStatus(`Saved customer "${draft.fullName}".`);
                } finally {
                  setSaving(false);
                }
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{saving ? 'Saving...' : 'Save Customer'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pricing & Integrated Multi-Currency Tour Calculator
// ---------------------------------------------------------------------------
export function AdminPricingModule({
  onStatus,
}: {
  onStatus: (msg: string) => void;
}) {
  const { catalog, refreshCatalog } = useCatalog();
  const { formatMoney } = useCurrency();

  const [draft, setDraft] = useState<CatalogConfig>(catalog);
  const [saving, setSaving] = useState(false);

  // Simulator controls
  const [simStops, setSimStops] = useState<string[]>(['sigiriya', 'ella', 'galle']);
  const [simGuests, setSimGuests] = useState<number>(2);
  const [simTierIdx, setSimTierIdx] = useState<number>(1);
  const [simTransportIdx, setSimTransportIdx] = useState<number>(0);

  const simResult = useMemo(() => {
    const tier =
      draft.tourBuilder.accommodationTiers[simTierIdx] ??
      draft.tourBuilder.accommodationTiers[0];
    const transport =
      draft.tourBuilder.transportOptions[simTransportIdx] ??
      draft.tourBuilder.transportOptions[0];

    return calculateCustomTourCost({
      stopIds: simStops,
      nightsByStop: { sigiriya: 2, ella: 2, galle: 2, yala: 2, kandy: 2 },
      tier,
      transport,
      guests: simGuests,
      selectedActivityIds: ['yala-dawn-leopard-safari'],
      config: draft,
    });
  }, [draft, simStops, simGuests, simTierIdx, simTransportIdx]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await savePricingSiteConfig(draft);
      await refreshCatalog();
      onStatus('Global Custom Tour pricing matrix saved and synced.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-medium text-white">
            Pricing Architecture & Quote Calculator
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            Configure Tour Builder daily logistics, tier multipliers, transport add-ons, and test
            live multi-currency quotes.
          </p>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-600 px-6 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          <span>{saving ? 'Saving...' : 'Publish Pricing Rules'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Editable Pricing Controls */}
        <div className="glass-panel space-y-6 rounded-2xl p-6 lg:col-span-7">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Daily Concierge & Logistics (USD / night)
              </label>
              <input
                type="number"
                min={0}
                value={draft.tourBuilder.baseLogisticsPerDayUsd}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    tourBuilder: {
                      ...draft.tourBuilder,
                      baseLogisticsPerDayUsd: Number(e.target.value) || 0,
                    },
                  })
                }
                className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2.5 font-mono text-sm tabular-nums text-white focus:border-blue-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Extra Guest Surcharge (USD / guest / night)
              </label>
              <input
                type="number"
                min={0}
                value={draft.tourBuilder.additionalGuestPerNightUsd}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    tourBuilder: {
                      ...draft.tourBuilder,
                      additionalGuestPerNightUsd: Number(e.target.value) || 0,
                    },
                  })
                }
                className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3.5 py-2.5 font-mono text-sm tabular-nums text-white focus:border-blue-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="border-t border-white/10 pt-5">
            <h3 className="text-sm font-medium text-blue-200">
              Accommodation Tier Multipliers
            </h3>
            <div className="mt-3 space-y-3">
              {draft.tourBuilder.accommodationTiers.map((tier, idx) => (
                <div
                  key={tier.id}
                  className="grid grid-cols-1 items-center gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-3 sm:grid-cols-12"
                >
                  <div className="sm:col-span-7">
                    <input
                      type="text"
                      value={tier.name}
                      onChange={(e) => {
                        const next = [...draft.tourBuilder.accommodationTiers];
                        next[idx] = { ...tier, name: e.target.value };
                        setDraft({
                          ...draft,
                          tourBuilder: { ...draft.tourBuilder, accommodationTiers: next },
                        });
                      }}
                      className="w-full rounded-lg border border-white/10 bg-[#040B1A]/70 px-3 py-1.5 text-xs font-medium text-white"
                    />
                  </div>
                  <div className="sm:col-span-5 flex items-center gap-2">
                    <span className="text-xs text-slate-400">Multiplier</span>
                    <input
                      type="number"
                      step="0.05"
                      min="0.5"
                      max="5"
                      value={tier.multiplier}
                      onChange={(e) => {
                        const next = [...draft.tourBuilder.accommodationTiers];
                        next[idx] = { ...tier, multiplier: Number(e.target.value) || 1 };
                        setDraft({
                          ...draft,
                          tourBuilder: { ...draft.tourBuilder, accommodationTiers: next },
                        });
                      }}
                      className="w-24 rounded-lg border border-blue-400/30 bg-[#040B1A]/80 px-2.5 py-1.5 font-mono text-xs tabular-nums text-white"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-white/10 pt-5">
            <h3 className="text-sm font-medium text-blue-200">
              Island Transport Add-Ons (Flat USD)
            </h3>
            <div className="mt-3 space-y-3">
              {draft.tourBuilder.transportOptions.map((opt, idx) => (
                <div
                  key={opt.id}
                  className="grid grid-cols-1 items-center gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-3 sm:grid-cols-12"
                >
                  <div className="sm:col-span-7">
                    <input
                      type="text"
                      value={opt.name}
                      onChange={(e) => {
                        const next = [...draft.tourBuilder.transportOptions];
                        next[idx] = { ...opt, name: e.target.value };
                        setDraft({
                          ...draft,
                          tourBuilder: { ...draft.tourBuilder, transportOptions: next },
                        });
                      }}
                      className="w-full rounded-lg border border-white/10 bg-[#040B1A]/70 px-3 py-1.5 text-xs font-medium text-white"
                    />
                  </div>
                  <div className="sm:col-span-5 flex items-center gap-2">
                    <span className="text-xs text-slate-400">Flat USD</span>
                    <input
                      type="number"
                      step="50"
                      min="0"
                      value={opt.flatAddonUsd}
                      onChange={(e) => {
                        const next = [...draft.tourBuilder.transportOptions];
                        next[idx] = { ...opt, flatAddonUsd: Number(e.target.value) || 0 };
                        setDraft({
                          ...draft,
                          tourBuilder: { ...draft.tourBuilder, transportOptions: next },
                        });
                      }}
                      className="w-28 rounded-lg border border-blue-400/30 bg-[#040B1A]/80 px-2.5 py-1.5 font-mono text-xs tabular-nums text-white"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Multi-Currency Tour Quote Simulator */}
        <div className="glass-panel rounded-2xl p-6 lg:col-span-5">
          <div className="flex items-center gap-2 border-b border-white/10 pb-3">
            <Calculator className="h-4 w-4 text-blue-300" aria-hidden="true" />
            <h3 className="font-display text-2xl font-medium text-white">
              Live Quote Simulator
            </h3>
          </div>

          <div className="mt-4 space-y-4">
            <div>
              <p className="text-xs font-medium text-slate-300">Sample Regions</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {['sigiriya', 'ella', 'galle', 'yala', 'kandy'].map((stop) => {
                  const active = simStops.includes(stop);
                  return (
                    <button
                      key={stop}
                      type="button"
                      onClick={() =>
                        setSimStops((prev) =>
                          prev.includes(stop)
                            ? prev.filter((s) => s !== stop)
                            : [...prev, stop],
                        )
                      }
                      className={`rounded-lg border px-3 py-1 text-xs capitalize cursor-pointer ${
                        active
                          ? 'border-blue-400/50 bg-blue-600/30 text-white'
                          : 'border-white/12 text-slate-400'
                      }`}
                    >
                      {stop}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300">Guests</label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={simGuests}
                  onChange={(e) => setSimGuests(Math.max(1, Number(e.target.value) || 1))}
                  className="mt-1 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3 py-2 font-mono text-sm tabular-nums text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300">Tier</label>
                <select
                  value={simTierIdx}
                  onChange={(e) => setSimTierIdx(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-white/15 bg-[#06122B] px-3 py-2 text-xs text-white"
                >
                  {draft.tourBuilder.accommodationTiers.map((t, i) => (
                    <option key={t.id} value={i}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300">Transport Mode</label>
              <select
                value={simTransportIdx}
                onChange={(e) => setSimTransportIdx(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-white/15 bg-[#06122B] px-3 py-2 text-xs text-white"
              >
                {draft.tourBuilder.transportOptions.map((o, i) => (
                  <option key={o.id} value={i}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2 border-t border-white/10 pt-4 text-xs">
              <div className="flex justify-between text-slate-300">
                <span>Estates ({simResult.totalNights} nights)</span>
                <span className="font-mono tabular-nums text-white">
                  ${simResult.accommodationUsd.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Concierge & Logistics</span>
                <span className="font-mono tabular-nums text-white">
                  ${simResult.logisticsUsd.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Transport Mode</span>
                <span className="font-mono tabular-nums text-white">
                  ${simResult.transportUsd.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between border-t border-white/10 pt-3 text-sm font-medium text-white">
                <span>Total (USD)</span>
                <span className="font-mono text-xl tabular-nums text-white">
                  ${simResult.totalUsd.toLocaleString()}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-1.5 text-xs">
              <p className="font-medium text-blue-200">Live Multi-Currency Equivalents</p>
              <div className="grid grid-cols-2 gap-2 pt-1 font-mono tabular-nums text-slate-200">
                <span>LKR: {formatMoney(simResult.totalUsd, 'LKR')}</span>
                <span>EUR: {formatMoney(simResult.totalUsd, 'EUR')}</span>
                <span>GBP: {formatMoney(simResult.totalUsd, 'GBP')}</span>
                <span>AUD: {formatMoney(simResult.totalUsd, 'AUD')}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
