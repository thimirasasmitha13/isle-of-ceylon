import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Car,
  CheckCircle2,
  Compass,
  FileDown,
  Landmark,
  Mail,
  MapPin,
  MessageCircle,
  Minus,
  Phone,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { PolicySlug } from '../config/policiesAndSeo';
import { resolveActiveOccasionTheme } from '../config/specialOccasions';
import { useCatalog } from '../context/CatalogContext';
import {
  SupportedCurrency,
  useCurrency,
} from '../context/CurrencyContext';
import { submitPublicBooking } from '../services/firestoreService';
import {
  buildBookingSummaryText,
  buildMailtoUrl,
  buildWhatsappUrl,
} from '../utils/conciergeLinks';
import {
  downloadBookingPdf,
  downloadCustomItineraryPdf,
  downloadInvoicePdf,
} from '../utils/bookingPdf';
import { formatCurrency } from '../utils/pricingEngine';
import { BookedActivityEntry } from './ActivitiesBookingSection';
import { BookedCityTourEntry } from './CityToursSection';
import {
  CustomStopsPlannerList,
  CustomTourState,
  CustomTourStop,
  CustomTourVehiclePicker,
  DestinationSearchControl,
  formatStopActivitiesSummary,
  normalizeCustomTourState,
  resolveCustomTourVehicle,
  resolveCustomTourVehicles,
  syncTourStateWithStops,
} from './CustomTourBuilderSection';
import { ReservedTransfer } from './TransferBookingSection';

const ALL_CURRENCIES: SupportedCurrency[] = [
  'USD',
  'LKR',
  'EUR',
  'GBP',
  'AUD',
  'SGD',
  'AED',
];

const TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string) || '';

export function BookingSection({
  hasMapsKey = false,
  selectedPackageId,
  onChangePackageId,
  customTourState,
  onChangeCustomTourState,
  onToggleDestination,
  reservedTransfer,
  onClearTransfer,
  bookedActivities,
  onRemoveActivity,
  bookedCityTours,
  onRemoveCityTour,
  appliedPromoCode,
  onOpenTrackBooking,
  onOpenPolicyModal,
}: {
  hasMapsKey?: boolean;
  selectedPackageId: string;
  onChangePackageId: (id: string) => void;
  customTourState: CustomTourState;
  onChangeCustomTourState?: (next: CustomTourState) => void;
  onToggleDestination: (id: string) => void;
  reservedTransfer: ReservedTransfer | null;
  onClearTransfer: () => void;
  bookedActivities: BookedActivityEntry[];
  onRemoveActivity: (activityId: string) => void;
  bookedCityTours: BookedCityTourEntry[];
  onRemoveCityTour: (cityTourId: string) => void;
  appliedPromoCode?: string;
  onOpenTrackBooking?: (refCode?: string, email?: string) => void;
  onOpenPolicyModal?: (slug: PolicySlug) => void;
}) {
  const {
    catalog,
    packages,
    destinations,
    siteContent,
    customThemesMap,
    previewTheme,
  } = useCatalog();
  const { currency, setCurrency, formatMoney, disclaimer, updatedAt } = useCurrency();
  const activeSeason = resolveActiveOccasionTheme({
    activeOccasionId: siteContent.activeOccasionId || siteContent.seasonalMode,
    customThemesMap,
    previewTheme,
  });
  const isFull =
    activeSeason.id !== 'default' && (siteContent.occasionDisplayMode || 'full') === 'full';

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [travelDate, setTravelDate] = useState('');
  const [guests, setGuests] = useState(2);
  const [preferredChannel, setPreferredChannel] = useState<
    'Online & Email' | 'Online & WhatsApp' | 'WhatsApp & Email'
  >('Online & WhatsApp');
  const [notes, setNotes] = useState('');
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileRef = useRef<HTMLDivElement | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [emailDispatchStatus, setEmailDispatchStatus] = useState<{
    customerStatus: string;
    adminStatus: string;
    error?: string;
  } | null>(null);

  // Optional Cloudflare Turnstile widget setup when VITE_TURNSTILE_SITE_KEY is configured
  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || typeof window === 'undefined' || submittedRef) return;
    const w = window as unknown as {
      turnstile?: {
        render: (
          el: HTMLElement,
          opts: { sitekey: string; theme?: string; callback: (tok: string) => void },
        ) => string;
        remove?: (widgetId: string) => void;
      };
    };

    let widgetId: string | null = null;
    const renderWidget = () => {
      if (w.turnstile && turnstileRef.current) {
        turnstileRef.current.innerHTML = '';
        widgetId = w.turnstile.render(turnstileRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          theme: 'dark',
          callback: (tok: string) => setTurnstileToken(tok),
        });
      }
    };

    if (w.turnstile) {
      renderWidget();
    } else {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
      script.async = true;
      script.defer = true;
      script.onload = renderWidget;
      document.head.appendChild(script);
    }

    return () => {
      if (widgetId && w.turnstile?.remove) {
        try {
          w.turnstile.remove(widgetId);
        } catch {
          // Ignore cleanup warning
        }
      }
    };
  }, [submittedRef]);

  const selectedPackage = useMemo(
    () => packages.find((p) => p.id === selectedPackageId) ?? null,
    [packages, selectedPackageId],
  );
  const isCustomTour = !selectedPackage;

  const isPackageDateBlocked = Boolean(
    selectedPackage && travelDate && selectedPackage.blockedDates?.includes(travelDate),
  );
  const exceedsPackageCapacity = Boolean(
    selectedPackage?.maxGuests && guests > selectedPackage.maxGuests,
  );

  const resolvedCustomState = useMemo(
    () => normalizeCustomTourState(customTourState, destinations, catalog),
    [customTourState, destinations, catalog],
  );
  const customStops = resolvedCustomState.stops;
  const customVehicles = useMemo(() => resolveCustomTourVehicles(catalog), [catalog]);
  const activeCustomVehicle = useMemo(
    () => resolveCustomTourVehicle(resolvedCustomState, catalog),
    [resolvedCustomState, catalog],
  );
  const customVehicleSummary = isCustomTour
    ? `${activeCustomVehicle.name} (${activeCustomVehicle.seats} Seats · ${activeCustomVehicle.luggage} Bags)`
    : '';
  const totalCustomNights = useMemo(
    () => customStops.reduce((sum, s) => sum + s.nights, 0),
    [customStops],
  );

  const activitiesTotal = useMemo(
    () => bookedActivities.reduce((sum, item) => sum + item.totalUsd, 0),
    [bookedActivities],
  );

  const cityToursTotal = useMemo(
    () => bookedCityTours.reduce((sum, item) => sum + item.totalUsd, 0),
    [bookedCityTours],
  );

  const transferTotal = reservedTransfer ? reservedTransfer.totalUsd : 0;
  const baseTourTotal = selectedPackage ? selectedPackage.pricePerGuest * guests : 0;

  const grandTotal = selectedPackage
    ? baseTourTotal + transferTotal + activitiesTotal + cityToursTotal
    : 0;

  const serviceCategory: 'package' | 'custom_tour' | 'taxi' | 'city_tour' | 'activity' =
    isCustomTour
      ? reservedTransfer && customStops.length === 0
        ? 'taxi'
        : bookedActivities.length > 0 && customStops.length === 0 && !reservedTransfer
          ? 'activity'
          : bookedCityTours.length > 0 && customStops.length === 0 && !reservedTransfer
            ? 'city_tour'
            : 'custom_tour'
      : 'package';

  const selectedDestinationNames = useMemo(
    () =>
      isCustomTour
        ? customStops.map((s) => s.name)
        : destinations
            .filter((d) => customTourState.stopIds.includes(d.id))
            .map((d) => d.name),
    [isCustomTour, customStops, customTourState.stopIds, destinations],
  );

  const customStopsSummaryLines = useMemo(
    () =>
      customStops.map((s, idx) => {
        const acts = formatStopActivitiesSummary(s);
        return `${idx + 1}. ${s.name} (${s.nights} ${s.nights === 1 ? 'Night' : 'Nights'})${
          acts ? ` — ${acts}` : ''
        }`;
      }),
    [customStops],
  );

  const customGoogleStops = useMemo(
    () => customStops.filter((s) => s.isGooglePlace),
    [customStops],
  );

  const handleAddGoogleStop = (gStop: {
    placeId: string;
    name: string;
    address: string;
    lat?: number;
    lng?: number;
    googleMapsUrl?: string;
  }) => {
    if (!onChangeCustomTourState) return;
    const stopId = `gplace_${gStop.placeId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
    const alreadyExists = customStops.some(
      (s) =>
        s.id === stopId ||
        (s.placeId && s.placeId === gStop.placeId) ||
        s.name.toLowerCase() === gStop.name.toLowerCase(),
    );
    if (alreadyExists) return;

    const nextStop: CustomTourStop = {
      id: stopId,
      name: gStop.name,
      address: gStop.address,
      googleMapsUrl: gStop.googleMapsUrl,
      placeId: gStop.placeId,
      lat: gStop.lat,
      lng: gStop.lng,
      nights: 2,
      activitiesToDo: [],
      customPlanNote: '',
      isGooglePlace: true,
    };
    onChangeCustomTourState(syncTourStateWithStops(resolvedCustomState, [...customStops, nextStop]));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();

    if (trimmedName.length < 2) {
      setErrorMsg('Please enter your full name so our concierge can address your dossier.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmedEmail)) {
      setErrorMsg('Please provide a valid email address for itinerary delivery.');
      return;
    }

    if (isPackageDateBlocked) {
      setErrorMsg(
        `${selectedPackage?.name} is unavailable on ${travelDate}. Please select an alternate start date.`,
      );
      return;
    }

    if (exceedsPackageCapacity) {
      setErrorMsg(
        `${selectedPackage?.name} accepts up to ${selectedPackage?.maxGuests} guests per booking.`,
      );
      return;
    }

    if (!policyAccepted) {
      setErrorMsg(
        'Please accept our Booking, Cancellation, Refund, and Privacy Policies before submitting.',
      );
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    setEmailDispatchStatus(null);

    const effectiveTravelDate = travelDate || reservedTransfer?.pickupDate || '';

    try {
      // 1. Server-side validation, duplicate guard & optional Turnstile verification
      const precheckRes = await fetch('/api/bookings/precheck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerEmail: trimmedEmail,
          packageId: selectedPackage ? selectedPackage.id : 'custom',
          travelDate: effectiveTravelDate,
          turnstileToken,
        }),
      });
      const precheckData = (await precheckRes.json().catch(() => ({}))) as {
        allowed?: boolean;
        error?: string;
      };
      if (!precheckRes.ok || precheckData.allowed === false) {
        setErrorMsg(
          precheckData.error || 'Unable to verify reservation submission right now.',
        );
        setSubmitting(false);
        return;
      }

      const refNumber = `CH-${new Date().getFullYear()}-${String(
        Math.floor(1000 + Math.random() * 9000),
      )}`;

      const composedNotes = [
        `Confirmation Channel: ${preferredChannel}`,
        appliedPromoCode ? `Offer Code: ${appliedPromoCode}` : '',
        isCustomTour && customVehicleSummary
          ? `Tour Vehicle: ${customVehicleSummary}`
          : '',
        isCustomTour && customStopsSummaryLines.length > 0
          ? `Custom Itinerary: ${customStopsSummaryLines.join(' | ')}`
          : '',
        notes.trim(),
      ]
        .filter(Boolean)
        .join(' · ');

      const breakdownObj = {
        baseTourUsd: baseTourTotal,
        transferUsd: transferTotal,
        cityToursUsd: cityToursTotal,
        activitiesUsd: activitiesTotal,
        grandTotalUsd: isCustomTour ? 0 : grandTotal,
        customVehicle: isCustomTour ? activeCustomVehicle.name : undefined,
        currency,
      };

      // 2. Atomic Firestore write (/bookings + PII-free /bookingPublicStatus)
      await submitPublicBooking({
        referenceCode: refNumber,
        customerName: trimmedName,
        customerEmail: trimmedEmail,
        customerPhone: phone.trim(),
        packageId: selectedPackage ? selectedPackage.id : 'custom',
        packageName: selectedPackage ? selectedPackage.name : 'Custom Island Circuit',
        serviceCategory,
        travelWindow: effectiveTravelDate || 'Upon Request',
        travelDate: effectiveTravelDate,
        guests,
        destinations: isCustomTour
          ? customStops.map((s) => `${s.name} (${s.nights}N)`).slice(0, 12)
          : selectedDestinationNames,
        transferSummary: reservedTransfer
          ? `${reservedTransfer.pickupLabel} → ${reservedTransfer.dropoffLabel} (${reservedTransfer.vehicleName})`
          : '',
        transferKm: reservedTransfer?.distanceKm ?? 0,
        transferUsd: reservedTransfer?.totalUsd ?? 0,
        cityToursSummary: bookedCityTours
          .map((c) => `${c.title} (${c.date})`)
          .join(', '),
        activitiesSummary: bookedActivities
          .map((a) => `${a.title} (${a.date})`)
          .join(', '),
        totalUsd: isCustomTour ? 0 : grandTotal,
        currencyCode: currency,
        notes: composedNotes,
        policyAccepted: true,
        pricingBreakdownJson: JSON.stringify(breakdownObj),
      });

      // 3. Honest server transactional email dispatch (does not fake delivery if Resend unconfigured)
      try {
        const adminEvent =
          serviceCategory === 'taxi'
            ? 'new_taxi'
            : serviceCategory === 'custom_tour'
              ? 'new_custom_tour'
              : serviceCategory === 'activity'
                ? 'new_activity'
                : 'new_booking';

        const notifRes = await fetch('/api/notifications/public-dispatch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerEvent: 'booking_received',
            adminEvent,
            referenceCode: refNumber,
            customerName: trimmedName,
            customerEmail: trimmedEmail,
            customerPhone: phone.trim(),
            packageName: selectedPackage ? selectedPackage.name : 'Custom Island Circuit',
            travelDate: effectiveTravelDate,
            guests,
            totalDisplay: isCustomTour
              ? 'Custom Quote Upon Agent Review'
              : `${formatMoney(grandTotal)} (${formatCurrency(grandTotal)} USD)`,
            priceBreakdown: isCustomTour
              ? [
                  customVehicleSummary ? `Vehicle: ${customVehicleSummary}` : '',
                  ...customStopsSummaryLines,
                ]
                  .filter(Boolean)
                  .join(' | ')
              : `Package $${baseTourTotal}, Transfer $${transferTotal}, City Tours $${cityToursTotal}, Activities $${activitiesTotal}`,
            summaryText: composedNotes,
            companyEmail: siteContent.conciergeEmail,
            companyPhone: siteContent.conciergePhone,
            companyWhatsapp: siteContent.conciergeWhatsapp,
          }),
        });
        const notifData = (await notifRes.json().catch(() => ({}))) as {
          customerEmail?: { deliveryStatus?: string; error?: string };
          adminEmail?: { deliveryStatus?: string; error?: string };
        };
        setEmailDispatchStatus({
          customerStatus: notifData.customerEmail?.deliveryStatus || 'not_configured',
          adminStatus: notifData.adminEmail?.deliveryStatus || 'not_configured',
          error: notifData.customerEmail?.error || notifData.adminEmail?.error,
        });
      } catch {
        setEmailDispatchStatus({
          customerStatus: 'not_configured',
          adminStatus: 'not_configured',
        });
      }

      setSubmittedRef(refNumber);
    } catch {
      setErrorMsg(
        'Could not save booking dossier at the moment. Please verify your connection and retry.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const transferLine = reservedTransfer
    ? `${reservedTransfer.pickupLabel} -> ${reservedTransfer.dropoffLabel} (${reservedTransfer.vehicleName}, ${reservedTransfer.distanceKm} km)`
    : '';
  const cityToursLine = bookedCityTours
    .map((c) => `${c.title} (${c.date})`)
    .join(', ');
  const activitiesLine = bookedActivities
    .map((a) => `${a.title} (${a.date})`)
    .join(', ');

  const summaryText = buildBookingSummaryText({
    referenceCode: submittedRef,
    customerName: fullName.trim() || undefined,
    customerEmail: email.trim() || undefined,
    customerPhone: phone.trim() || undefined,
    preferredChannel,
    packageName: selectedPackage ? selectedPackage.name : 'Custom Island Circuit',
    guests,
    destinations: selectedDestinationNames,
    customStopsSummary: isCustomTour ? customStopsSummaryLines : undefined,
    customVehicleLine: isCustomTour ? customVehicleSummary : undefined,
    transferLine,
    cityToursLine,
    activitiesLine,
    isCustomQuote: isCustomTour,
    formattedTotal: isCustomTour
      ? undefined
      : `${formatMoney(grandTotal)} (${formatCurrency(grandTotal)} USD)`,
    notes: notes.trim() || undefined,
  });

  const hasWhatsapp = Boolean(
    (siteContent.conciergeWhatsapp || siteContent.conciergePhone).trim(),
  );
  const hasEmail = Boolean(siteContent.conciergeEmail.trim());
  const whatsappDispatchUrl = buildWhatsappUrl(
    siteContent.conciergeWhatsapp || siteContent.conciergePhone,
    summaryText,
  );
  const emailDispatchUrl = buildMailtoUrl(
    siteContent.conciergeEmail,
    submittedRef
      ? `Online Booking ${submittedRef} — Ceylon Horizon`
      : `Online Booking Inquiry — ${
          selectedPackage ? selectedPackage.name : 'Custom Island Circuit'
        }`,
    summaryText,
  );

  return (
    <section
      id="contact"
      style={
        isFull
          ? {
              backgroundColor: activeSeason.palette.bgHex,
              borderColor: activeSeason.palette.panelBorder,
            }
          : undefined
      }
      className="relative border-t border-white/10 bg-[#040B1A] py-24 sm:py-32 transition-colors duration-500"
    >
      <div aria-hidden="true" className="royal-ambient-glow pointer-events-none absolute inset-0" />

      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
        <div className="max-w-2xl">
          <p
            style={isFull ? { color: activeSeason.palette.textHighlightHex } : undefined}
            className="text-sm font-medium text-blue-300/90"
          >
            Unified Journey Dossier & Concierge
          </p>
          <h2
            className="mt-3 font-display font-medium tracking-tight text-white"
            style={{ fontSize: 'clamp(2rem, 3.6vw, 3.25rem)', textWrap: 'balance' }}
          >
            Finalize Your Sri Lankan Journey
          </h2>
          <p className="mt-4 text-base leading-relaxed text-slate-300">
            Review your custom route or signature package, attached airport transfer, and booked
            field activities. Submit your dossier for concierge confirmation within 24 hours.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
          {/* Left column: Unified Live Dossier */}
          <div className="space-y-6 lg:col-span-5">
            <div className="glass-panel rounded-3xl p-6 sm:p-8">
              <p className="text-xs font-medium text-blue-200/90">
                Unified Journey Dossier
              </p>
              <h3 className="mt-2 font-display text-2xl font-medium text-white">
                {selectedPackage ? selectedPackage.name : 'Custom Island Circuit'}
              </h3>

              <div className="mt-5 space-y-3 border-t border-white/10 pt-5 text-sm">
                <div className="flex items-center justify-between text-slate-300">
                  <span>Itinerary Format</span>
                  <span className="font-mono tabular-nums text-white">
                    {selectedPackage
                      ? selectedPackage.duration
                      : `${totalCustomNights} Nights · ${customStops.length} Stops`}
                  </span>
                </div>
                {travelDate && (
                  <div className="flex items-center justify-between text-slate-300">
                    <span>Scheduled Date</span>
                    <span className="font-mono tabular-nums text-white">{travelDate}</span>
                  </div>
                )}
                <div className="flex items-center justify-between text-slate-300">
                  <span>Travelers</span>
                  <span className="font-mono tabular-nums text-white">
                    {guests} {guests === 1 ? 'Guest' : 'Guests'}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-4 text-slate-300">
                  <span className="shrink-0">Destinations</span>
                  <span className="text-right text-white">
                    {selectedDestinationNames.length > 0
                      ? selectedDestinationNames.join(' · ')
                      : 'Flexible across Ceylon'}
                  </span>
                </div>
                {!isCustomTour ? (
                  <div className="flex items-center justify-between text-slate-300">
                    <span>Base Journey</span>
                    <span className="font-mono tabular-nums text-white">
                      {formatCurrency(baseTourTotal)}
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-4 text-slate-300">
                      <span className="shrink-0">Tour Vehicle</span>
                      <span className="text-right text-white">{activeCustomVehicle.name}</span>
                    </div>
                    <div className="flex items-center justify-between text-slate-300">
                      <span>Base Journey</span>
                      <span className="font-medium text-blue-200">
                        Custom Quote on Request
                      </span>
                    </div>
                  </>
                )}
              </div>

              {isCustomTour && customStops.length > 0 && (
                <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.025] p-4 text-xs">
                  <p className="font-medium text-blue-200">
                    Custom Route & Planned Activities
                  </p>
                  <ul className="mt-2.5 space-y-2">
                    {customStops.map((stop, idx) => {
                      const plan = formatStopActivitiesSummary(stop);
                      return (
                        <li
                          key={stop.id}
                          className="border-b border-white/8 pb-2 last:border-b-0 last:pb-0"
                        >
                          <div className="flex items-center justify-between gap-2 text-white">
                            <span className="font-medium">
                              {idx + 1}. {stop.name}
                            </span>
                            <span className="font-mono text-[11px] text-blue-200 shrink-0">
                              {stop.nights} {stop.nights === 1 ? 'Night' : 'Nights'}
                            </span>
                          </div>
                          {plan && (
                            <p className="mt-0.5 text-[11px] text-slate-400">
                              {plan}
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {/* Attached Transfer */}
              {reservedTransfer && (
                <div className="mt-5 rounded-2xl border border-blue-400/25 bg-blue-950/35 p-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-medium text-blue-200">
                      <Car className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Airport / Taxi Transfer</span>
                    </span>
                    <button
                      type="button"
                      onClick={onClearTransfer}
                      aria-label="Remove transfer"
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <p className="mt-1.5 text-slate-200">
                    {reservedTransfer.pickupLabel} →{' '}
                    {reservedTransfer.stopsLabels && reservedTransfer.stopsLabels.length > 0
                      ? `${reservedTransfer.stopsLabels.join(' → ')} → `
                      : ''}
                    {reservedTransfer.dropoffLabel} ({reservedTransfer.distanceKm} km)
                  </p>
                  <div className="mt-1 flex items-center justify-between text-slate-400">
                    <span>
                      {reservedTransfer.vehicleName} · {reservedTransfer.pickupDate}
                    </span>
                    <span className="font-mono tabular-nums text-white">
                      {formatCurrency(reservedTransfer.totalUsd)}
                    </span>
                  </div>
                </div>
              )}

              {/* Attached City Tours */}
              {bookedCityTours.length > 0 && (
                <div className="mt-4 rounded-2xl border border-blue-400/25 bg-blue-950/35 p-4 text-xs">
                  <p className="inline-flex items-center gap-1.5 font-medium text-blue-200">
                    <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reserved City Tours ({bookedCityTours.length})</span>
                  </p>
                  <ul className="mt-2 space-y-2">
                    {bookedCityTours.map((cityTour) => (
                      <li
                        key={cityTour.cityTourId}
                        className="flex items-start justify-between gap-2 text-slate-200"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-white">
                            {cityTour.title}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {cityTour.city} · {cityTour.date} · {cityTour.startTime} ·{' '}
                            {cityTour.guests}{' '}
                            {cityTour.guests === 1 ? 'guest' : 'guests'}
                            {cityTour.isPrivateVehicle ? ' · Chauffeur Sedan' : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono tabular-nums text-white">
                            {formatCurrency(cityTour.totalUsd)}
                          </span>
                          <button
                            type="button"
                            onClick={() => onRemoveCityTour(cityTour.cityTourId)}
                            aria-label={`Remove ${cityTour.title}`}
                            className="text-slate-400 hover:text-white cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Attached Activities */}
              {bookedActivities.length > 0 && (
                <div className="mt-4 rounded-2xl border border-blue-400/25 bg-blue-950/35 p-4 text-xs">
                  <p className="inline-flex items-center gap-1.5 font-medium text-blue-200">
                    <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reserved Experiences ({bookedActivities.length})</span>
                  </p>
                  <ul className="mt-2 space-y-2">
                    {bookedActivities.map((act) => (
                      <li
                        key={act.activityId}
                        className="flex items-start justify-between gap-2 text-slate-200"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-white">{act.title}</p>
                          <p className="text-[11px] text-slate-400">
                            {act.date} · {act.timeSlot} · {act.guests} guests
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono tabular-nums text-white">
                            {formatCurrency(act.totalUsd)}
                          </span>
                          <button
                            type="button"
                            onClick={() => onRemoveActivity(act.activityId)}
                            aria-label={`Remove ${act.title}`}
                            className="text-slate-400 hover:text-white cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {appliedPromoCode && (
                <div className="mt-4 rounded-2xl border border-emerald-400/25 bg-emerald-950/25 px-4 py-3 text-xs">
                  <p className="font-mono text-[11px] font-semibold text-emerald-300">
                    Offer Code Applied: {appliedPromoCode}
                  </p>
                </div>
              )}

              {isCustomTour ? (
                <div className="mt-6 border-t border-white/10 pt-5 space-y-3">
                  <div className="rounded-2xl border border-blue-400/30 bg-blue-950/35 p-4 text-xs leading-relaxed">
                    <p className="font-semibold text-blue-200">
                      Custom Tour Quotation — No Automatic Pricing
                    </p>
                    <p className="mt-1.5 text-slate-300">
                      We do not show automatic prices for custom tours. Book online, message us on
                      WhatsApp, or email us and our agent will contact you as soon as possible with
                      your tailored quote.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={customStops.length === 0}
                    onClick={() => {
                      const activeTier =
                        catalog.tourBuilder.accommodationTiers.find(
                          (t) => t.id === resolvedCustomState.tierId,
                        ) ?? catalog.tourBuilder.accommodationTiers[0];
                      const activeTransport =
                        catalog.tourBuilder.transportOptions.find(
                          (t) => t.id === resolvedCustomState.transportId,
                        ) ?? catalog.tourBuilder.transportOptions[0];
                      downloadCustomItineraryPdf({
                        guests,
                        stayTierName: activeTier?.name || 'Bespoke Stay Collection',
                        stayTierDescription: activeTier?.description,
                        transportName: activeTransport?.name || 'Private Chauffeur Vehicle',
                        transportDescription: activeTransport?.description,
                        vehicleName: customVehicleSummary,
                        vehicleDescription: activeCustomVehicle.description,
                        stops: customStops.map((s) => ({
                          name: s.name,
                          address: s.address,
                          googleMapsUrl: s.googleMapsUrl,
                          nights: s.nights,
                          activitiesToDo: s.activitiesToDo,
                          customPlanNote: s.customPlanNote,
                          isGooglePlace: s.isGooglePlace,
                        })),
                        conciergeEmail: siteContent.conciergeEmail,
                        conciergePhone: siteContent.conciergePhone,
                        conciergeWhatsapp: siteContent.conciergeWhatsapp,
                        officeAddress: siteContent.officeAddress,
                      });
                    }}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-amber-400/35 bg-amber-500/15 px-4 py-2 text-xs font-medium text-amber-100 transition-colors hover:bg-amber-500/25 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <FileDown className="h-4 w-4 text-amber-300" aria-hidden="true" />
                    <span>Export Custom Itinerary PDF</span>
                  </button>
                </div>
              ) : (
                <div className="mt-6 border-t border-white/10 pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-slate-400">
                      Combined Estimated Total
                    </span>
                    <div className="flex flex-wrap items-center gap-1 rounded-lg border border-white/12 bg-white/[0.03] p-0.5">
                      {ALL_CURRENCIES.map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => setCurrency(code)}
                          className={`rounded-md px-2 py-1 font-mono text-[10px] font-medium transition-colors cursor-pointer ${
                            currency === code
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          {code}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="mt-2 flex items-baseline justify-between gap-2">
                    <span className="font-mono text-xs tabular-nums text-blue-200/90">
                      {currency !== 'USD'
                        ? `Base: ${formatCurrency(grandTotal)} USD`
                        : 'Live FX ready'}
                    </span>
                    <span className="font-mono text-2xl font-medium tabular-nums text-white">
                      {formatMoney(grandTotal)}
                    </span>
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
                    {disclaimer}
                    {updatedAt ? ` (Rates synced ${updatedAt.slice(0, 10)})` : ''}
                  </p>
                </div>
              )}
            </div>

            {/* Direct Concierge Desk */}
            <div className="glass-surface rounded-3xl p-6 sm:p-8">
              <p className="text-xs font-medium text-blue-200/90">
                Direct Concierge Desk
              </p>
              <div className="mt-4 space-y-4 text-sm text-slate-300">
                {siteContent.officeAddress && (
                  <div className="flex items-start gap-3">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-blue-300" aria-hidden="true" />
                    <div>
                      <p className="font-medium text-white">Colombo & Galle Fort</p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {siteContent.officeAddress}
                      </p>
                    </div>
                  </div>
                )}
                {hasEmail && (
                  <div className="flex items-center gap-3">
                    <Mail className="h-4 w-4 shrink-0 text-blue-300" aria-hidden="true" />
                    <a
                      href={emailDispatchUrl}
                      className="transition-colors hover:text-white"
                    >
                      {siteContent.conciergeEmail}
                    </a>
                  </div>
                )}
                {siteContent.conciergePhone && (
                  <div className="flex items-center gap-3">
                    <Phone className="h-4 w-4 shrink-0 text-blue-300" aria-hidden="true" />
                    <span className="font-mono text-xs tabular-nums text-slate-200">
                      {siteContent.conciergePhone}
                    </span>
                  </div>
                )}
              </div>

              {(hasWhatsapp || hasEmail) && (
                <div className="mt-6 grid grid-cols-1 gap-2.5 border-t border-white/10 pt-5 sm:grid-cols-2">
                  {hasWhatsapp && (
                    <a
                      href={whatsappDispatchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-4 py-2 text-xs font-medium text-emerald-100 transition-colors hover:bg-emerald-500/25 whitespace-nowrap"
                    >
                      <MessageCircle className="h-4 w-4 text-emerald-300" aria-hidden="true" />
                      <span>WhatsApp Concierge</span>
                    </a>
                  )}
                  {hasEmail && (
                    <a
                      href={emailDispatchUrl}
                      className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-blue-400/35 bg-blue-600/20 px-4 py-2 text-xs font-medium text-blue-100 transition-colors hover:bg-blue-600/35 whitespace-nowrap"
                    >
                      <Mail className="h-4 w-4 text-blue-300" aria-hidden="true" />
                      <span>Email Concierge</span>
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right column: Booking Submission Form */}
          <div className="glass-panel rounded-3xl p-6 sm:p-8 lg:col-span-7">
            {submittedRef ? (
              <div className="py-4">
                <div className="flex items-center gap-3 text-blue-300">
                  <CheckCircle2 className="h-7 w-7 shrink-0" aria-hidden="true" />
                  <span className="font-mono text-sm tabular-nums">
                    Dossier {submittedRef} Registered
                  </span>
                </div>
                <h3 className="mt-4 font-display text-3xl font-medium text-white">
                  Thank you, {fullName.trim()}.
                </h3>
                <p className="mt-3 max-w-lg text-sm leading-relaxed text-slate-300">
                  Your Sri Lankan journey dossier has been registered for{' '}
                  <span className="text-white">
                    {guests} {guests === 1 ? 'guest' : 'guests'}
                  </span>
                  . Keep reference <strong className="font-mono text-blue-200">{submittedRef}</strong>{' '}
                  alongside <span className="text-white">{email.trim()}</span> to track or adjust
                  your booking online anytime.
                </p>

                {emailDispatchStatus && (
                  <div
                    className={`mt-4 rounded-xl border px-4 py-2.5 text-xs ${
                      emailDispatchStatus.customerStatus === 'sent'
                        ? 'border-emerald-400/35 bg-emerald-950/35 text-emerald-100'
                        : 'border-amber-400/30 bg-amber-950/30 text-amber-100'
                    }`}
                  >
                    {emailDispatchStatus.customerStatus === 'sent'
                      ? `Automated confirmation email dispatched to ${email.trim()}.`
                      : 'Your booking dossier is saved securely in our system. Automated server email is not enabled yet — use Download PDF or WhatsApp / Email below to share your instant copy.'}
                  </div>
                )}

                <div className="mt-6 space-y-2 rounded-2xl border border-white/10 bg-white/[0.04] p-5 text-sm text-slate-300">
                  <p className="font-medium text-white">
                    {selectedPackage ? selectedPackage.name : 'Custom Island Circuit'}
                  </p>
                  {travelDate && (
                    <p className="text-xs text-slate-400">Scheduled Date: {travelDate}</p>
                  )}
                  <p className="text-xs text-slate-400">
                    Destinations:{' '}
                    {selectedDestinationNames.length > 0
                      ? selectedDestinationNames.join(', ')
                      : 'Curated by advisor'}
                  </p>
                  {isCustomTour && (
                    <p className="text-xs text-slate-400">
                      Tour Vehicle: <span className="text-slate-200">{customVehicleSummary}</span>
                    </p>
                  )}
                  {isCustomTour && customStopsSummaryLines.length > 0 && (
                    <ul className="mt-2 space-y-1 border-t border-white/10 pt-2 text-xs text-slate-300">
                      {customStopsSummaryLines.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  )}
                  {reservedTransfer && (
                    <p className="text-xs text-blue-200">
                      Transfer: {reservedTransfer.pickupLabel} → {reservedTransfer.dropoffLabel} (
                      {reservedTransfer.vehicleName})
                    </p>
                  )}
                  {bookedCityTours.length > 0 && (
                    <p className="text-xs text-blue-200">
                      City Tours: {bookedCityTours.map((c) => c.title).join(', ')}
                    </p>
                  )}
                  {bookedActivities.length > 0 && (
                    <p className="text-xs text-blue-200">
                      Activities: {bookedActivities.map((a) => a.title).join(', ')}
                    </p>
                  )}
                  {isCustomTour ? (
                    <p className="pt-1 text-xs font-medium text-blue-200">
                      Pricing: Custom Quote — Our travel agent will contact you as soon as possible
                      via WhatsApp or Email.
                    </p>
                  ) : (
                    <p className="pt-1 font-mono text-sm tabular-nums text-white">
                      Combined Estimate: {formatCurrency(grandTotal)} ({formatMoney(grandTotal)})
                    </p>
                  )}
                </div>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      downloadBookingPdf({
                        referenceCode: submittedRef,
                        status: 'pending',
                        customerName: fullName.trim(),
                        customerEmail: email.trim(),
                        customerPhone: phone.trim(),
                        packageName: selectedPackage
                          ? selectedPackage.name
                          : 'Custom Island Circuit',
                        travelDate: travelDate || reservedTransfer?.pickupDate || undefined,
                        guests,
                        destinations: selectedDestinationNames,
                        customStops: isCustomTour
                          ? customStops.map((s) => ({
                              name: s.name,
                              address: s.address,
                              nights: s.nights,
                              activities: formatStopActivitiesSummary(s) || undefined,
                            }))
                          : undefined,
                        isCustomQuote: isCustomTour,
                        customVehicleSummary: isCustomTour ? customVehicleSummary : undefined,
                        transferSummary: reservedTransfer
                          ? `${reservedTransfer.pickupLabel} -> ${reservedTransfer.dropoffLabel} (${reservedTransfer.vehicleName})`
                          : undefined,
                        transferKm: reservedTransfer?.distanceKm,
                        transferUsd: reservedTransfer?.totalUsd,
                        cityToursSummary: cityToursLine || undefined,
                        activitiesSummary: activitiesLine || undefined,
                        totalUsd: isCustomTour ? 0 : grandTotal,
                        formattedLocalTotal: isCustomTour
                          ? undefined
                          : formatMoney(grandTotal),
                        currencyCode: currency,
                        notes: [
                          `Confirmation Channel: ${preferredChannel}`,
                          appliedPromoCode ? `Offer Code: ${appliedPromoCode}` : '',
                          notes.trim(),
                        ]
                          .filter(Boolean)
                          .join(' | '),
                        conciergeEmail: siteContent.conciergeEmail,
                        conciergePhone: siteContent.conciergePhone,
                        conciergeWhatsapp: siteContent.conciergeWhatsapp,
                        officeAddress: siteContent.officeAddress,
                        audience: 'customer',
                      })
                    }
                    style={
                      isFull ? { backgroundColor: activeSeason.palette.accentHex } : undefined
                    }
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-medium text-white shadow-[0_6px_22px_rgba(37,99,235,0.4)] transition-all hover:brightness-110 cursor-pointer"
                  >
                    <FileDown className="h-4 w-4" aria-hidden="true" />
                    <span>Download Booking PDF</span>
                  </button>

                  {!isCustomTour && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadInvoicePdf({
                          referenceCode: submittedRef,
                          customerName: fullName.trim(),
                          customerEmail: email.trim(),
                          customerPhone: phone.trim(),
                          packageName: selectedPackage
                            ? selectedPackage.name
                            : 'Custom Island Circuit',
                          travelDate: travelDate || reservedTransfer?.pickupDate || undefined,
                          guests,
                          status: 'pending',
                          paymentStatus: 'unpaid',
                          paymentMethod: 'pending',
                          totalUsd: grandTotal,
                          amountPaidUsd: 0,
                          currencyCode: currency,
                          formattedLocalTotal: formatMoney(grandTotal),
                          transferSummary: transferLine || undefined,
                          transferUsd: reservedTransfer?.totalUsd,
                          cityToursSummary: cityToursLine || undefined,
                          activitiesSummary: activitiesLine || undefined,
                          conciergeEmail: siteContent.conciergeEmail,
                          conciergePhone: siteContent.conciergePhone,
                          officeAddress: siteContent.officeAddress,
                        })
                      }
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/5 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/10 cursor-pointer"
                    >
                      <FileDown className="h-4 w-4" aria-hidden="true" />
                      <span>Invoice PDF</span>
                    </button>
                  )}

                  {onOpenTrackBooking && (
                    <button
                      type="button"
                      onClick={() => onOpenTrackBooking(submittedRef, email.trim())}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-blue-400/40 bg-blue-600/20 px-4 py-2.5 text-sm font-medium text-blue-100 transition-colors hover:bg-blue-600/35 cursor-pointer"
                    >
                      <Search className="h-4 w-4" aria-hidden="true" />
                      <span>Track Status</span>
                    </button>
                  )}

                  {hasWhatsapp && (
                    <a
                      href={whatsappDispatchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-600/25 px-5 py-2.5 text-sm font-medium text-emerald-100 transition-colors hover:bg-emerald-600/35"
                    >
                      <MessageCircle className="h-4 w-4 text-emerald-300" aria-hidden="true" />
                      <span>Send via WhatsApp</span>
                    </a>
                  )}
                  {hasEmail && (
                    <a
                      href={emailDispatchUrl}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-blue-400/40 bg-blue-600/25 px-5 py-2.5 text-sm font-medium text-blue-100 transition-colors hover:bg-blue-600/35"
                    >
                      <Mail className="h-4 w-4 text-blue-300" aria-hidden="true" />
                      <span>Email Copy</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setSubmittedRef(null)}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-white/20 bg-white/5 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/10 cursor-pointer"
                  >
                    Modify Booking
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="space-y-6">
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="booking-name"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Full Name
                    </label>
                    <input
                      id="booking-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Guest full name"
                      className="mt-2 w-full rounded-xl border border-white/15 bg-[#040B1A]/75 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="booking-email"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Email Address
                    </label>
                    <input
                      id="booking-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="mt-2 w-full rounded-xl border border-white/15 bg-[#040B1A]/75 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="booking-phone"
                      className="block text-xs font-medium text-slate-300"
                    >
                      WhatsApp / Phone
                    </label>
                    <input
                      id="booking-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+CountryCode Phone"
                      className="mt-2 w-full rounded-xl border border-white/15 bg-[#040B1A]/75 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="booking-date"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Preferred Start Date
                    </label>
                    <div className="relative mt-2">
                      <Calendar
                        className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-blue-300"
                        aria-hidden="true"
                      />
                      <input
                        id="booking-date"
                        type="date"
                        value={travelDate}
                        onChange={(e) => setTravelDate(e.target.value)}
                        className="w-full rounded-xl border border-white/15 bg-[#040B1A]/75 py-3 pr-3 pl-10 text-sm text-white focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                      />
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-medium text-slate-300">
                      Number of Guests
                    </span>
                    <div className="mt-2 flex h-[46px] items-center justify-between rounded-xl border border-white/15 bg-[#040B1A]/75 px-3">
                      <button
                        type="button"
                        onClick={() => setGuests((g) => Math.max(1, g - 1))}
                        aria-label="Decrease guests"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                      >
                        <Minus className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <span className="font-mono text-sm font-medium tabular-nums text-white">
                        {guests} {guests === 1 ? 'Guest' : 'Guests'}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setGuests((g) =>
                            Math.min(selectedPackage?.maxGuests ?? 20, g + 1),
                          )
                        }
                        aria-label="Increase guests"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>

                {(isPackageDateBlocked || exceedsPackageCapacity) && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-amber-400/35 bg-amber-950/40 px-4 py-2.5 text-xs text-amber-100"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                    <span>
                      {isPackageDateBlocked
                        ? `${selectedPackage?.name} is unavailable on ${travelDate}. Choose another date.`
                        : `Selected package allows up to ${selectedPackage?.maxGuests} guests.`}
                    </span>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="booking-package"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Tour Mode
                  </label>
                  <select
                    id="booking-package"
                    value={selectedPackageId}
                    onChange={(e) => onChangePackageId(e.target.value)}
                    className="mt-2 w-full rounded-xl border border-white/15 bg-[#06122B] px-4 py-3 text-sm text-white focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  >
                    <option value="custom">Custom Tour Builder Circuit</option>
                    {packages.map((pkg) => (
                      <option key={pkg.id} value={pkg.id}>
                        {pkg.name} ({pkg.duration})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Destination Search, Curated Picks, Nights & Activities per Stop */}
                {isCustomTour ? (
                  <div className="space-y-4 rounded-2xl border border-white/12 bg-white/[0.025] p-4 sm:p-5">
                    <DestinationSearchControl
                      hasMapsKey={hasMapsKey}
                      inputId="booking-destination-search"
                      label="Search & Select Destination or Google Location"
                      onAddGoogleStop={handleAddGoogleStop}
                      onSelectCuratedDestination={(dest) => {
                        if (!customStops.some((s) => s.id === dest.id)) {
                          onToggleDestination(dest.id);
                        }
                      }}
                    />

                    <div>
                      <span className="block text-xs font-medium text-slate-300">
                        Quick-Select Sri Lanka Destinations
                      </span>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {destinations.map((dest) => {
                          const active = customTourState.stopIds.includes(dest.id);
                          return (
                            <button
                              key={dest.id}
                              type="button"
                              onClick={() => onToggleDestination(dest.id)}
                              aria-pressed={active}
                              className={`min-h-[36px] rounded-lg border px-3 py-1.5 text-xs font-medium transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                                active
                                  ? 'border-blue-400/50 bg-blue-600/30 text-white'
                                  : 'border-white/12 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:text-white'
                              }`}
                            >
                              {dest.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {onChangeCustomTourState && (
                      <>
                        <div className="border-t border-white/10 pt-4 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-blue-200">
                              Selected Destinations — Nights & Planned Activities
                            </span>
                            <span className="font-mono text-[11px] tabular-nums text-slate-300">
                              {customStops.length} {customStops.length === 1 ? 'Stop' : 'Stops'} ·{' '}
                              {totalCustomNights} {totalCustomNights === 1 ? 'Night' : 'Nights'}
                            </span>
                          </div>
                          <CustomStopsPlannerList
                            compact
                            stops={customStops}
                            catalog={catalog}
                            onChangeStops={(nextStops) =>
                              onChangeCustomTourState(
                                syncTourStateWithStops(resolvedCustomState, nextStops),
                              )
                            }
                          />
                        </div>

                        <div className="border-t border-white/10 pt-4">
                          <CustomTourVehiclePicker
                            compact
                            vehicles={customVehicles}
                            selectedVehicleId={activeCustomVehicle.id}
                            guests={guests}
                            onSelectVehicle={(vehicleId) =>
                              onChangeCustomTourState({
                                ...resolvedCustomState,
                                vehicleId,
                              })
                            }
                          />
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <div>
                    <span className="block text-xs font-medium text-slate-300">
                      Destinations in Dossier
                    </span>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {destinations.map((dest) => {
                        const active = customTourState.stopIds.includes(dest.id);
                        return (
                          <button
                            key={dest.id}
                            type="button"
                            onClick={() => onToggleDestination(dest.id)}
                            aria-pressed={active}
                            className={`min-h-[38px] rounded-lg border px-3.5 py-1.5 text-xs font-medium transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                              active
                                ? 'border-blue-400/50 bg-blue-600/30 text-white'
                                : 'border-white/12 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:text-white'
                            }`}
                          >
                            {dest.name}
                          </button>
                        );
                      })}
                      {customGoogleStops.map((gStop) => (
                        <span
                          key={gStop.id}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-emerald-400/45 bg-emerald-600/20 px-3 py-1.5 text-xs font-medium text-emerald-100 whitespace-nowrap shrink-0"
                        >
                          <MapPin className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                          <span>
                            {gStop.name} ({gStop.nights}N)
                          </span>
                          {onChangeCustomTourState && (
                            <button
                              type="button"
                              onClick={() =>
                                onChangeCustomTourState(
                                  syncTourStateWithStops(
                                    resolvedCustomState,
                                    customStops.filter((s) => s.id !== gStop.id),
                                  ),
                                )
                              }
                              aria-label={`Remove ${gStop.name}`}
                              className="ml-0.5 text-emerald-200/80 hover:text-white cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Preferred Confirmation Channel */}
                <div>
                  <span className="block text-xs font-medium text-slate-300">
                    Confirmation & Dispatch Option
                  </span>
                  <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    {(
                      [
                        { id: 'Online & WhatsApp', label: 'Online + WhatsApp' },
                        { id: 'Online & Email', label: 'Online + Email' },
                        { id: 'WhatsApp & Email', label: 'Both WhatsApp & Email' },
                      ] as const
                    ).map((opt) => {
                      const active = preferredChannel === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPreferredChannel(opt.id)}
                          aria-pressed={active}
                          className={`min-h-[40px] rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                            active
                              ? 'border-blue-400/55 bg-blue-600/30 text-white'
                              : 'border-white/12 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="booking-notes"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Private Requests & Pace Notes
                  </label>
                  <textarea
                    id="booking-notes"
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Seaplane preferences, dietary notes, surf skill level, or celebration milestones..."
                    className="mt-2 w-full rounded-xl border border-white/15 bg-[#040B1A]/75 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  />
                </div>

                {/* Policy Acceptance */}
                <label className="flex items-start gap-3 rounded-xl border border-white/12 bg-white/[0.025] p-3.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={policyAccepted}
                    onChange={(e) => setPolicyAccepted(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-white/25 bg-[#040B1A] accent-blue-600"
                  />
                  <span>
                    I acknowledge and accept Ceylon Horizon&apos;s{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        onOpenPolicyModal?.('booking-policy');
                      }}
                      className="text-blue-300 underline hover:text-blue-200 cursor-pointer"
                    >
                      Booking
                    </button>
                    ,{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        onOpenPolicyModal?.('cancellation-policy');
                      }}
                      className="text-blue-300 underline hover:text-blue-200 cursor-pointer"
                    >
                      Cancellation
                    </button>
                    ,{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        onOpenPolicyModal?.('refund-policy');
                      }}
                      className="text-blue-300 underline hover:text-blue-200 cursor-pointer"
                    >
                      Refund
                    </button>
                    ,{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        onOpenPolicyModal?.('payment-policy');
                      }}
                      className="text-blue-300 underline hover:text-blue-200 cursor-pointer"
                    >
                      Payment
                    </button>{' '}
                    &{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        onOpenPolicyModal?.('privacy-policy');
                      }}
                      className="text-blue-300 underline hover:text-blue-200 cursor-pointer"
                    >
                      Privacy Policies
                    </button>
                    .
                  </span>
                </label>

                {TURNSTILE_SITE_KEY && (
                  <div ref={turnstileRef} className="pt-1" />
                )}

                {errorMsg && (
                  <p
                    role="alert"
                    className="rounded-xl border border-red-400/30 bg-red-950/40 px-4 py-2.5 text-xs font-medium text-red-200"
                  >
                    {errorMsg}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
                  <div className="flex flex-wrap items-center gap-2">
                    {hasWhatsapp && (
                      <a
                        href={whatsappDispatchUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-4 py-2 text-xs font-medium text-emerald-100 transition-colors hover:bg-emerald-500/25 whitespace-nowrap"
                      >
                        <MessageCircle className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                        <span>Book on WhatsApp</span>
                      </a>
                    )}
                    {hasEmail && (
                      <a
                        href={emailDispatchUrl}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap"
                      >
                        <Mail className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />
                        <span>Book via Email</span>
                      </a>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || isPackageDateBlocked || exceedsPackageCapacity}
                    style={
                      isFull ? { backgroundColor: activeSeason.palette.accentHex } : undefined
                    }
                    className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-blue-600 px-7 py-3 text-sm font-medium text-white shadow-[0_8px_28px_rgba(37,99,235,0.45)] transition-all duration-150 hover:brightness-110 active:scale-[0.99] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
                  >
                    {submitting ? 'Confirming Booking...' : 'Confirm Online Booking'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
