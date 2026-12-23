import { FormEvent, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Mail,
  MessageCircle,
  Search,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useCatalog } from '../context/CatalogContext';
import { useCurrency } from '../context/CurrencyContext';
import {
  BookingPublicStatus,
  lookupPublicBookingStatus,
  submitCustomerBookingRequest,
} from '../services/firestoreService';
import { formatBookingStatusLabel } from '../utils/bookingPdf';
import { buildMailtoUrl, buildWhatsappUrl } from '../utils/conciergeLinks';
import { formatCurrency } from '../utils/pricingEngine';

export function TrackBookingModal({
  isOpen,
  initialReferenceCode = '',
  initialEmail = '',
  onClose,
}: {
  isOpen: boolean;
  initialReferenceCode?: string;
  initialEmail?: string;
  onClose: () => void;
}) {
  const { siteContent } = useCatalog();
  const { formatMoney } = useCurrency();

  const [refInput, setRefInput] = useState(initialReferenceCode);
  const [emailInput, setEmailInput] = useState(initialEmail);
  const [searching, setSearching] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [booking, setBooking] = useState<BookingPublicStatus | null>(null);

  const [requestType, setRequestType] = useState<'modification' | 'cancellation'>('modification');
  const [requestReason, setRequestReason] = useState('');
  const [requestDetails, setRequestDetails] = useState('');
  const [submittingReq, setSubmittingReq] = useState(false);
  const [reqFeedback, setReqFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      if (initialReferenceCode) setRefInput(initialReferenceCode);
      if (initialEmail) setEmailInput(initialEmail);
      setReqFeedback(null);
      setLookupError(null);
    }
  }, [isOpen, initialReferenceCode, initialEmail]);

  if (!isOpen) return null;

  const handleLookup = async (e: FormEvent) => {
    e.preventDefault();
    const cleanRef = refInput.trim().toUpperCase();
    const cleanEmail = emailInput.trim().toLowerCase();
    if (cleanRef.length < 6 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setLookupError('Enter your booking reference (e.g. CH-2026-1234) and matching email address.');
      setBooking(null);
      return;
    }

    setSearching(true);
    setLookupError(null);
    setReqFeedback(null);
    try {
      const found = await lookupPublicBookingStatus(cleanRef, cleanEmail);
      if (!found) {
        setBooking(null);
        setLookupError(
          'No matching booking dossier was found for that reference code and email combination.',
        );
      } else {
        setBooking(found);
      }
    } finally {
      setSearching(false);
    }
  };

  const handleSendRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!booking) return;
    const reason = requestReason.trim();
    if (reason.length < 5) {
      setReqFeedback({
        ok: false,
        message: 'Please provide a brief reason or requested change (minimum 5 characters).',
      });
      return;
    }

    setSubmittingReq(true);
    setReqFeedback(null);
    try {
      const reqId = await submitCustomerBookingRequest({
        referenceCode: booking.referenceCode,
        customerEmail: emailInput.trim(),
        requestType,
        reason,
        requestedDetails: requestDetails.trim(),
      });

      let emailNotice = 'Saved to concierge review queue.';
      try {
        const res = await fetch('/api/notifications/public-dispatch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            adminEvent:
              requestType === 'cancellation'
                ? 'cancellation_requested'
                : 'modification_requested',
            referenceCode: booking.referenceCode,
            customerEmail: emailInput.trim(),
            packageName: booking.packageName,
            travelDate: booking.travelDate || '',
            guests: booking.guests,
            summaryText: `[${requestType.toUpperCase()} · ${reqId}] ${reason}${
              requestDetails.trim() ? ` | Details: ${requestDetails.trim()}` : ''
            }`,
            companyEmail: siteContent.conciergeEmail,
            companyPhone: siteContent.conciergePhone,
            companyWhatsapp: siteContent.conciergeWhatsapp,
          }),
        });
        const data = (await res.json()) as {
          adminEmail?: { deliveryStatus?: string };
        };
        if (data.adminEmail?.deliveryStatus === 'sent') {
          emailNotice = 'Recorded and instant alert email dispatched to our Colombo concierge desk.';
        } else {
          emailNotice =
            'Recorded in our admin review queue. Email server alerts are optional — you may also message WhatsApp or Email below for immediate handling.';
        }
      } catch {
        // Request already persisted in Firestore even if email notify endpoint offline
      }

      setReqFeedback({
        ok: true,
        message: `${requestType === 'cancellation' ? 'Cancellation' : 'Modification'} request (${reqId}) submitted. ${emailNotice}`,
      });
      setRequestReason('');
      setRequestDetails('');
    } catch {
      setReqFeedback({
        ok: false,
        message: 'Unable to submit request right now. Please contact our concierge directly.',
      });
    } finally {
      setSubmittingReq(false);
    }
  };

  const whatsappDirectUrl = booking
    ? buildWhatsappUrl(
        siteContent.conciergeWhatsapp || siteContent.conciergePhone,
        `Ayubowan Ceylon Horizon, regarding booking ${booking.referenceCode} (${booking.packageName}): ${requestReason || 'Checking status / requesting an update.'}`,
      )
    : '#';
  const emailDirectUrl = booking
    ? buildMailtoUrl(
        siteContent.conciergeEmail,
        `Booking Request — ${booking.referenceCode}`,
        `Reference: ${booking.referenceCode}\nPackage: ${booking.packageName}\nRequest Type: ${requestType}\nNotes: ${requestReason} ${requestDetails}`,
      )
    : '#';

  const balanceUsd = booking
    ? Math.max(0, (booking.totalUsd ?? 0) - (booking.amountPaidUsd ?? 0))
    : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Track and Manage Booking"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
    >
      <div className="glass-panel max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-white/15 bg-[#06122B]/95 p-6 shadow-2xl sm:p-8">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <p className="text-xs font-medium text-blue-300">
              Verified Reservation Lookup
            </p>
            <h2 className="mt-1 font-display text-2xl font-medium text-white">
              Track & Manage Your Booking
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking tracker"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleLookup} className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-5">
            <label htmlFor="track-ref" className="block text-xs font-medium text-slate-300">
              Booking Reference
            </label>
            <input
              id="track-ref"
              type="text"
              value={refInput}
              onChange={(e) => setRefInput(e.target.value)}
              placeholder="CH-2026-XXXX"
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A] px-3.5 py-2.5 font-mono text-xs text-white uppercase placeholder:normal-case placeholder:text-slate-500 focus:border-blue-400 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-5">
            <label htmlFor="track-email" className="block text-xs font-medium text-slate-300">
              Booking Email
            </label>
            <input
              id="track-email"
              type="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="Email used during booking"
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A] px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-blue-400 focus:outline-none"
            />
          </div>
          <div className="flex items-end sm:col-span-2">
            <button
              type="submit"
              disabled={searching}
              className="inline-flex h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{searching ? '...' : 'Lookup'}</span>
            </button>
          </div>
        </form>

        {lookupError && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-xl border border-red-400/30 bg-red-950/40 px-4 py-3 text-xs text-red-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{lookupError}</span>
          </div>
        )}

        {booking && (
          <div className="mt-6 space-y-5">
            <div className="rounded-2xl border border-blue-400/25 bg-blue-950/30 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-mono text-xs text-blue-300">{booking.referenceCode}</p>
                  <h3 className="mt-0.5 font-display text-xl font-medium text-white">
                    {booking.packageName}
                  </h3>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-blue-400/40 bg-blue-600/25 px-3 py-1 font-mono text-[11px] font-medium text-blue-100">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  {formatBookingStatusLabel(booking.status)}
                </span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/10 pt-4 text-xs sm:grid-cols-4">
                <div>
                  <p className="text-slate-400">Travelers</p>
                  <p className="mt-0.5 font-mono text-white">
                    {booking.guests} {booking.guests === 1 ? 'Guest' : 'Guests'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Travel Date</p>
                  <p className="mt-0.5 font-mono text-white">
                    {booking.travelDate || 'To be finalized'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Quote / Total</p>
                  <p className="mt-0.5 font-mono text-white">
                    {booking.totalUsd > 0
                      ? `${formatCurrency(booking.totalUsd)} (${formatMoney(booking.totalUsd)})`
                      : 'Custom Quote'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Payment</p>
                  <p className="mt-0.5 font-mono text-emerald-200">
                    {(booking.paymentStatus || 'unpaid').replace(/_/g, ' ')}
                    {booking.totalUsd > 0 && balanceUsd > 0
                      ? ` · Bal ${formatCurrency(balanceUsd)}`
                      : ''}
                  </p>
                </div>
              </div>

              {booking.assignedDriverLabel && (
                <p className="mt-3 rounded-xl border border-emerald-400/25 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-100">
                  Assigned Chauffeur: {booking.assignedDriverLabel}
                </p>
              )}

              {booking.statusHistory && booking.statusHistory.length > 0 && (
                <div className="mt-4 border-t border-white/10 pt-3">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                    Status Timeline
                  </p>
                  <ul className="mt-2 space-y-1.5 text-xs text-slate-300">
                    {booking.statusHistory.slice(-5).map((entry, idx) => (
                      <li key={idx} className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3 w-3 text-blue-300" aria-hidden="true" />
                          <strong className="font-medium text-white">
                            {formatBookingStatusLabel(entry.status)}
                          </strong>
                          {entry.note ? ` — ${entry.note}` : ''}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400 shrink-0">
                          {entry.changedAt.slice(0, 10)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Modification / Cancellation Request Form */}
            {booking.status !== 'cancelled' && booking.status !== 'completed' && (
              <form
                onSubmit={handleSendRequest}
                className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3"
              >
                <p className="text-xs font-medium text-white">
                  Request Schedule Modification or Cancellation
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setRequestType('modification')}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                      requestType === 'modification'
                        ? 'border-blue-400/50 bg-blue-600/30 text-white'
                        : 'border-white/15 bg-white/[0.03] text-slate-300'
                    }`}
                  >
                    Request Modification
                  </button>
                  <button
                    type="button"
                    onClick={() => setRequestType('cancellation')}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                      requestType === 'cancellation'
                        ? 'border-red-400/50 bg-red-600/25 text-red-100'
                        : 'border-white/15 bg-white/[0.03] text-slate-300'
                    }`}
                  >
                    Request Cancellation
                  </button>
                </div>

                <input
                  type="text"
                  value={requestReason}
                  onChange={(e) => setRequestReason(e.target.value)}
                  placeholder={
                    requestType === 'cancellation'
                      ? 'Reason for cancellation request...'
                      : 'Brief summary (e.g. Move pickup date to next day)...'
                  }
                  className="w-full rounded-xl border border-white/15 bg-[#040B1A] px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-blue-400 focus:outline-none"
                />

                <textarea
                  rows={2}
                  value={requestDetails}
                  onChange={(e) => setRequestDetails(e.target.value)}
                  placeholder="Optional updated flight number, guest count, or hotel details..."
                  className="w-full rounded-xl border border-white/15 bg-[#040B1A] px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-blue-400 focus:outline-none"
                />

                {reqFeedback && (
                  <p
                    className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                      reqFeedback.ok
                        ? 'border-emerald-400/35 bg-emerald-950/35 text-emerald-100'
                        : 'border-red-400/35 bg-red-950/35 text-red-100'
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{reqFeedback.message}</span>
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={whatsappDirectUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-100 hover:bg-emerald-500/25"
                    >
                      <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>WhatsApp Desk</span>
                    </a>
                    <a
                      href={emailDirectUrl}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
                    >
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Email Desk</span>
                    </a>
                  </div>

                  <button
                    type="submit"
                    disabled={submittingReq}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{submittingReq ? 'Sending...' : 'Submit Request'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
