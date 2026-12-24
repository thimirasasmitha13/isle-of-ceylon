import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  Compass,
  FileDown,
  Landmark,
  Mail,
  MapPin,
  MessageCircle,
  Minus,
  Package,
  Phone,
  PlaneLanding,
  Plus,
  Route,
  Search,
  X,
} from 'lucide-react';
import { CityTourItem, DEFAULT_CATALOG_CONFIG } from '../config/catalogConfig';
import { PolicySlug } from '../config/policiesAndSeo';
import { resolveActiveOccasionTheme } from '../config/specialOccasions';
import { useCatalog } from '../context/CatalogContext';
import {
  SupportedCurrency,
  useCurrency,
} from '../context/CurrencyContext';
import { submitPublicBooking } from '../services/firestoreService';
import {
  downloadBookingPdf,
  downloadCustomItineraryPdf,
  downloadInvoicePdf,
} from '../utils/bookingPdf';
import {
  buildBookingSummaryText,
  buildMailtoUrl,
  buildWhatsappUrl,
} from '../utils/conciergeLinks';
import { calculateCityTourCost, formatCurrency } from '../utils/pricingEngine';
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
import type { DashboardTab } from './JourneyDashboard';
import type { ToursSubTab } from './ToursWorkspace';
import {
  GooglePlaceSearchInput,
  ReservedTransfer,
} from './TransferBookingSection';

export type BookingDeskMode =
  | 'taxi'
  | 'custom_tour'
  | 'city_tour'
  | 'package'
  | 'activity';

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

const QUICK_TAXI_VEHICLES = [
  'Executive Sedan (1–3 pax)',
  'Luxury SUV (1–4 pax)',
  'Touring Van (1–8 pax)',
  'VIP Mini Coach (9–15 pax)',
];

const DESK_COPY: Record<
  BookingDeskMode,
  {
    eyebrow: string;
    title: string;
    subtitle: string;
    submitLabel: string;
    dossierTitle: string;
  }
> = {
  taxi: {
    eyebrow: 'Taxi & Airport Transfer — Book Online',
    title: 'Book Your Private Taxi Online',
    subtitle:
      'Dedicated online booking for airport pickups, point-to-point transfers, and round-trip private chauffeur rides across Sri Lanka.',
    submitLabel: 'Confirm Taxi Booking',
    dossierTitle: 'Taxi Transfer Summary',
  },
  custom_tour: {
    eyebrow: 'Custom Tour — Book Online',
    title: 'Book Your Custom Sri Lanka Tour',
    subtitle:
      'Design your stops, nights, vehicle, and experiences. We do not show automatic prices for custom tours — our agent will contact you with a tailored quote.',
    submitLabel: 'Request Custom Tour Booking',
    dossierTitle: 'Custom Tour Dossier',
  },
  city_tour: {
    eyebrow: 'City Tours — Book Online',
    title: 'Book Guided City Tours Online',
    subtitle:
      'Reserve half-day and full-day cultural city tours across Colombo, Kandy, Galle Fort, and Jaffna with instant currency conversion.',
    submitLabel: 'Confirm City Tour Booking',
    dossierTitle: 'City Tours Summary',
  },
  package: {
    eyebrow: 'Available Tours — Book Online',
    title: 'Book an Available Tour Package',
    subtitle:
      'Choose one of our curated Sri Lankan tour packages with transparent per-guest pricing and instant online reservation.',
    submitLabel: 'Confirm Tour Package Booking',
    dossierTitle: 'Available Tour Summary',
  },
  activity: {
    eyebrow: 'Experiences & Activities — Book Online',
    title: 'Book Your Reserved Activities Online',
    subtitle:
      'Finalize your selected wildlife safaris, train journeys, coastal excursions, and island experiences with our concierge team.',
    submitLabel: 'Confirm Activity Booking',
    dossierTitle: 'Activities Summary',
  },
};

export function BookingSection({
  hasMapsKey = false,
  activeBookingMode,
  onChangeBookingMode,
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
  onAddCityTour,
  onRemoveCityTour,
  appliedPromoCode,
  onOpenDashboardTab,
  onOpenTrackBooking,
  onOpenPolicyModal,
}: {
  hasMapsKey?: boolean;
  activeBookingMode: BookingDeskMode;
  onChangeBookingMode: (mode: BookingDeskMode) => void;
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
  onAddCityTour?: (entry: BookedCityTourEntry) => void;
  onRemoveCityTour: (cityTourId: string) => void;
  appliedPromoCode?: string;
  onOpenDashboardTab?: (tab: DashboardTab, subTab?: ToursSubTab) => void;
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

  const cityToursCatalog: CityTourItem[] =
    catalog.cityTours.length > 0 ? catalog.cityTours : DEFAULT_CATALOG_CONFIG.cityTours;

  // Shared passenger details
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

  // Quick Taxi manual request fields (used when no calculated transfer is attached)
  const [taxiPickup, setTaxiPickup] = useState('');
  const [taxiDropoff, setTaxiDropoff] = useState('');
  const [taxiFlightNumber, setTaxiFlightNumber] = useState('');
  const [taxiVehicleChoice, setTaxiVehicleChoice] = useState(QUICK_TAXI_VEHICLES[0]);
  const [taxiRoundTrip, setTaxiRoundTrip] = useState(false);

  // Quick City Tour inline picker fields
  const [quickCityTourId, setQuickCityTourId] = useState<string>(
    () => cityToursCatalog[0]?.id ?? '',
  );
  const [quickCityTourDate, setQuickCityTourDate] = useState<string>(() =>
    new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
  );
  const [quickCityTourPrivate, setQuickCityTourPrivate] = useState(true);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [emailDispatchStatus, setEmailDispatchStatus] = useState<{
    customerStatus: string;
    adminStatus: string;
    error?: string;
  } | null>(null);

  // Ensure a valid available tour package is highlighted when entering Available Tours desk
  useEffect(() => {
    if (
      activeBookingMode === 'package' &&
      packages.length > 0 &&
      !packages.some((p) => p.id === selectedPackageId)
    ) {
      onChangePackageId(packages[0].id);
    }
  }, [activeBookingMode, packages, selectedPackageId, onChangePackageId]);

  // Keep quick city tour picker synchronized if catalog loads later
  useEffect(() => {
    if (
      cityToursCatalog.length > 0 &&
      !cityToursCatalog.some((c) => c.id === quickCityTourId)
    ) {
      setQuickCityTourId(cityToursCatalog[0].id);
    }
  }, [cityToursCatalog, quickCityTourId]);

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
  }, [submittedRef, activeBookingMode]);

  const handleSwitchMode = (nextMode: BookingDeskMode) => {
    if (nextMode === activeBookingMode) return;
    setErrorMsg(null);
    setSubmittedRef(null);
    setEmailDispatchStatus(null);
    onChangeBookingMode(nextMode);
  };

  // Mode flags
  const isTaxiMode = activeBookingMode === 'taxi';
  const isCustomTourMode = activeBookingMode === 'custom_tour';
  const isCityTourMode = activeBookingMode === 'city_tour';
  const isPackageMode = activeBookingMode === 'package';
  const isActivityMode = activeBookingMode === 'activity';

  // Selected package (only active in 'package' mode)
  const selectedPackage = useMemo(() => {
    const exact = packages.find((p) => p.id === selectedPackageId);
    if (exact) return exact;
    return isPackageMode ? (packages[0] ?? null) : null;
  }, [packages, selectedPackageId, isPackageMode]);

  const isPackageDateBlocked = Boolean(
    isPackageMode &&
      selectedPackage &&
      travelDate &&
      selectedPackage.blockedDates?.includes(travelDate),
  );
  const exceedsPackageCapacity = Boolean(
    isPackageMode && selectedPackage?.maxGuests && guests > selectedPackage.maxGuests,
  );

  // Custom Tour state (only active in 'custom_tour' mode)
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
  const customVehicleSummary = `${activeCustomVehicle.name} (${activeCustomVehicle.seats} Seats · ${activeCustomVehicle.luggage} Bags)`;
  const totalCustomNights = useMemo(
    () => customStops.reduce((sum, s) => sum + s.nights, 0),
    [customStops],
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

  // Totals scoped STRICTLY to the active Book Online desk
  const transferTotal = isTaxiMode && reservedTransfer ? reservedTransfer.totalUsd : 0;
  const cityToursTotal = isCityTourMode
    ? bookedCityTours.reduce((sum, item) => sum + item.totalUsd, 0)
    : 0;
  const activitiesTotal = isActivityMode
    ? bookedActivities.reduce((sum, item) => sum + item.totalUsd, 0)
    : 0;
  const baseTourTotal =
    isPackageMode && selectedPackage ? selectedPackage.pricePerGuest * guests : 0;

  const isQuoteOnly =
    isCustomTourMode || (isTaxiMode && !reservedTransfer);

  const activeTotalUsd = isTaxiMode
    ? transferTotal
    : isCustomTourMode
      ? 0
      : isCityTourMode
        ? cityToursTotal
        : isActivityMode
          ? activitiesTotal
          : baseTourTotal;

  const activePackageId = isTaxiMode
    ? 'taxi'
    : isCustomTourMode
      ? 'custom'
      : isCityTourMode
        ? 'city_tour'
        : isActivityMode
          ? 'activity'
          : selectedPackage?.id ?? 'package';

  const activePackageName = isTaxiMode
    ? reservedTransfer
      ? `Taxi Transfer: ${reservedTransfer.pickupLabel} → ${reservedTransfer.dropoffLabel}`
      : 'Private Taxi / Airport Transfer'
    : isCustomTourMode
      ? 'Custom Island Circuit'
      : isCityTourMode
        ? bookedCityTours.length === 1
          ? bookedCityTours[0].title
          : `Curated City Tours (${bookedCityTours.length || 0})`
        : isActivityMode
          ? bookedActivities.length === 1
            ? bookedActivities[0].title
            : `Reserved Activities (${bookedActivities.length || 0})`
          : selectedPackage?.name ?? 'Available Tour Package';

  const activeDestinations = useMemo(() => {
    if (isTaxiMode) {
      if (reservedTransfer) {
        return [
          reservedTransfer.pickupLabel,
          ...(reservedTransfer.stopsLabels ?? []),
          reservedTransfer.dropoffLabel,
        ].slice(0, 12);
      }
      return [taxiPickup.trim(), taxiDropoff.trim()].filter(Boolean);
    }
    if (isCustomTourMode) {
      return customStops.map((s) => `${s.name} (${s.nights}N)`).slice(0, 12);
    }
    if (isCityTourMode) {
      return Array.from(new Set(bookedCityTours.map((c) => c.city))).slice(0, 12);
    }
    if (isActivityMode) {
      return Array.from(new Set(bookedActivities.map((a) => a.title))).slice(0, 12);
    }
    if (selectedPackage) {
      return destinations
        .filter((d) => selectedPackage.destinationIds.includes(d.id))
        .map((d) => d.name);
    }
    return [];
  }, [
    isTaxiMode,
    reservedTransfer,
    taxiPickup,
    taxiDropoff,
    isCustomTourMode,
    customStops,
    isCityTourMode,
    bookedCityTours,
    isActivityMode,
    bookedActivities,
    selectedPackage,
    destinations,
  ]);

  const effectiveTransferLine = isTaxiMode
    ? reservedTransfer
      ? `${reservedTransfer.pickupLabel} → ${reservedTransfer.dropoffLabel} (${reservedTransfer.vehicleName}${reservedTransfer.distanceKm ? `, ${reservedTransfer.distanceKm} km` : ''})`
      : taxiPickup.trim() && taxiDropoff.trim()
        ? `${taxiPickup.trim()} → ${taxiDropoff.trim()} (${taxiVehicleChoice}${taxiRoundTrip ? ', Round Trip' : ''})`
        : ''
    : '';

  const effectiveCityToursLine = isCityTourMode
    ? bookedCityTours.map((c) => `${c.title} (${c.date} · ${c.guests} guests)`).join(', ')
    : '';

  const effectiveActivitiesLine = isActivityMode
    ? bookedActivities.map((a) => `${a.title} (${a.date} · ${a.guests} guests)`).join(', ')
    : '';

  const quickCityTourObj = useMemo(
    () => cityToursCatalog.find((c) => c.id === quickCityTourId) ?? cityToursCatalog[0],
    [cityToursCatalog, quickCityTourId],
  );
  const quickCityTourAlreadyAdded = Boolean(
    quickCityTourObj &&
      bookedCityTours.some((b) => b.cityTourId === quickCityTourObj.id),
  );
  const quickCityTourPrice = quickCityTourObj
    ? calculateCityTourCost({
        cityTour: quickCityTourObj,
        guests,
        isPrivateVehicle: quickCityTourPrivate,
      })
    : 0;

  const handleAddQuickCityTour = () => {
    if (!quickCityTourObj || !onAddCityTour) return;
    onAddCityTour({
      cityTourId: quickCityTourObj.id,
      city: quickCityTourObj.city,
      title: quickCityTourObj.title,
      date: quickCityTourDate || travelDate || new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
      startTime: quickCityTourObj.startTimes[0] ?? '09:00 AM',
      guests,
      isPrivateVehicle: quickCityTourPrivate,
      totalUsd: quickCityTourPrice,
    });
  };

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
      setErrorMsg('Please enter your full name so our concierge can address your booking.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmedEmail)) {
      setErrorMsg('Please provide a valid email address for booking confirmation.');
      return;
    }

    if (isTaxiMode && !reservedTransfer && (!taxiPickup.trim() || !taxiDropoff.trim())) {
      setErrorMsg(
        'Please enter both pickup and drop-off locations, or calculate a transfer in the Taxi tab first.',
      );
      return;
    }

    if (isCustomTourMode && customStops.length === 0) {
      setErrorMsg('Please add at least one Sri Lanka destination to your custom tour itinerary.');
      return;
    }

    if (isCityTourMode && bookedCityTours.length === 0) {
      setErrorMsg('Please add at least one city tour before confirming your booking.');
      return;
    }

    if (isActivityMode && bookedActivities.length === 0) {
      setErrorMsg('Please select at least one activity to reserve online.');
      return;
    }

    if (isPackageMode && !selectedPackage) {
      setErrorMsg('Please select an available tour package.');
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

    const effectiveTravelDate =
      travelDate ||
      (isTaxiMode ? reservedTransfer?.pickupDate : '') ||
      (isCityTourMode ? bookedCityTours[0]?.date : '') ||
      (isActivityMode ? bookedActivities[0]?.date : '') ||
      '';

    try {
      // 1. Server-side validation, duplicate guard & optional Turnstile verification
      const precheckRes = await fetch('/api/bookings/precheck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerEmail: trimmedEmail,
          packageId: activePackageId,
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

      const flightNote = isTaxiMode
        ? (reservedTransfer?.flightNumber || taxiFlightNumber.trim())
        : '';

      const composedNotes = [
        `Booking Desk: ${DESK_COPY[activeBookingMode].eyebrow}`,
        `Confirmation Channel: ${preferredChannel}`,
        appliedPromoCode ? `Offer Code: ${appliedPromoCode}` : '',
        flightNote ? `Flight Number: ${flightNote}` : '',
        isTaxiMode && !reservedTransfer && taxiRoundTrip ? 'Trip Type: Round Trip' : '',
        isCustomTourMode && customVehicleSummary
          ? `Tour Vehicle: ${customVehicleSummary}`
          : '',
        isCustomTourMode && customStopsSummaryLines.length > 0
          ? `Custom Itinerary: ${customStopsSummaryLines.join(' | ')}`
          : '',
        notes.trim(),
      ]
        .filter(Boolean)
        .join(' · ');

      const breakdownObj = {
        bookingDesk: activeBookingMode,
        baseTourUsd: baseTourTotal,
        transferUsd: transferTotal,
        cityToursUsd: cityToursTotal,
        activitiesUsd: activitiesTotal,
        grandTotalUsd: activeTotalUsd,
        customVehicle: isCustomTourMode ? activeCustomVehicle.name : undefined,
        currency,
      };

      // 2. Atomic Firestore write (/bookings + PII-free /bookingPublicStatus)
      await submitPublicBooking({
        referenceCode: refNumber,
        customerName: trimmedName,
        customerEmail: trimmedEmail,
        customerPhone: phone.trim(),
        packageId: activePackageId,
        packageName: activePackageName,
        serviceCategory: activeBookingMode,
        travelWindow: effectiveTravelDate || 'Upon Request',
        travelDate: effectiveTravelDate,
        guests,
        destinations: activeDestinations,
        transferSummary: effectiveTransferLine,
        transferKm: isTaxiMode ? (reservedTransfer?.distanceKm ?? 0) : 0,
        transferUsd: isTaxiMode ? (reservedTransfer?.totalUsd ?? 0) : 0,
        cityToursSummary: effectiveCityToursLine,
        activitiesSummary: effectiveActivitiesLine,
        totalUsd: activeTotalUsd,
        currencyCode: currency,
        notes: composedNotes,
        policyAccepted: true,
        pricingBreakdownJson: JSON.stringify(breakdownObj),
      });

      // 3. Honest server transactional email dispatch (does not fake delivery if Resend unconfigured)
      try {
        const adminEvent =
          activeBookingMode === 'taxi'
            ? 'new_taxi'
            : activeBookingMode === 'custom_tour'
              ? 'new_custom_tour'
              : activeBookingMode === 'activity'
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
            packageName: activePackageName,
            travelDate: effectiveTravelDate,
            guests,
            totalDisplay: isQuoteOnly
              ? isTaxiMode
                ? 'Fixed Taxi Quote Upon Dispatch Review'
                : 'Custom Quote Upon Agent Review'
              : `${formatMoney(activeTotalUsd)} (${formatCurrency(activeTotalUsd)} USD)`,
            priceBreakdown: isCustomTourMode
              ? [
                  customVehicleSummary ? `Vehicle: ${customVehicleSummary}` : '',
                  ...customStopsSummaryLines,
                ]
                  .filter(Boolean)
                  .join(' | ')
              : isTaxiMode
                ? `Taxi Transfer: ${effectiveTransferLine || 'Custom route'} — ${reservedTransfer ? `$${transferTotal}` : 'Quote Requested'}`
                : isCityTourMode
                  ? `City Tours: ${effectiveCityToursLine} — $${cityToursTotal}`
                  : isActivityMode
                    ? `Activities: ${effectiveActivitiesLine} — $${activitiesTotal}`
                    : `Package ${selectedPackage?.name ?? ''}: $${baseTourTotal} (${guests} guests)`,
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

  const summaryText = buildBookingSummaryText({
    referenceCode: submittedRef,
    customerName: fullName.trim() || undefined,
    customerEmail: email.trim() || undefined,
    customerPhone: phone.trim() || undefined,
    preferredChannel,
    packageName: activePackageName,
    guests,
    destinations: activeDestinations,
    customStopsSummary: isCustomTourMode ? customStopsSummaryLines : undefined,
    customVehicleLine: isCustomTourMode ? customVehicleSummary : undefined,
    transferLine: effectiveTransferLine || undefined,
    cityToursLine: effectiveCityToursLine || undefined,
    activitiesLine: effectiveActivitiesLine || undefined,
    isCustomQuote: isQuoteOnly,
    formattedTotal: isQuoteOnly
      ? undefined
      : `${formatMoney(activeTotalUsd)} (${formatCurrency(activeTotalUsd)} USD)`,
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
      ? `Online Booking ${submittedRef} — ISLE OF CEYLON`
      : `${DESK_COPY[activeBookingMode].eyebrow} — ${activePackageName}`,
    summaryText,
  );

  const deskCopy = DESK_COPY[activeBookingMode];

  const deskTabs: Array<{
    id: BookingDeskMode;
    label: string;
    shortSub: string;
    icon: typeof Car;
  }> = [
    {
      id: 'taxi',
      label: 'Taxi',
      shortSub: reservedTransfer
        ? formatCurrency(reservedTransfer.totalUsd)
        : 'Airport & Routes',
      icon: Car,
    },
    {
      id: 'custom_tour',
      label: 'Custom Tour',
      shortSub:
        customStops.length > 0
          ? `${customStops.length} ${customStops.length === 1 ? 'stop' : 'stops'} · ${totalCustomNights}N`
          : 'Tailored Quote',
      icon: Route,
    },
    {
      id: 'city_tour',
      label: 'City Tours',
      shortSub:
        bookedCityTours.length > 0
          ? `${bookedCityTours.length} selected`
          : `${cityToursCatalog.length} available`,
      icon: Landmark,
    },
    {
      id: 'package',
      label: 'Available Tours',
      shortSub: `${packages.length} packages`,
      icon: Package,
    },
  ];

  const showActivityTab = isActivityMode || bookedActivities.length > 0;
  if (showActivityTab) {
    deskTabs.push({
      id: 'activity',
      label: 'Activities',
      shortSub: `${bookedActivities.length} reserved`,
      icon: Compass,
    });
  }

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
            {deskCopy.eyebrow}
          </p>
          <h2
            className="mt-3 font-display font-medium tracking-tight text-white"
            style={{ fontSize: 'clamp(2rem, 3.6vw, 3.25rem)', textWrap: 'balance' }}
          >
            {deskCopy.title}
          </h2>
          <p className="mt-4 text-base leading-relaxed text-slate-300">
            {deskCopy.subtitle}
          </p>
        </div>

        {/* Dedicated Separate Book Online Desk Selector */}
        <div
          role="tablist"
          aria-label="Choose online booking service"
          className={`mt-10 grid grid-cols-2 gap-3 ${
            showActivityTab ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
          }`}
        >
          {deskTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeBookingMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSwitchMode(tab.id)}
                style={
                  active && isFull
                    ? {
                        borderColor: activeSeason.palette.accentHex,
                        backgroundColor: `${activeSeason.palette.accentHex}26`,
                      }
                    : undefined
                }
                className={`group flex items-center gap-3 rounded-2xl border px-4 py-3.5 text-left transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                  active
                    ? 'border-blue-400/60 bg-blue-600/20 shadow-[0_8px_28px_rgba(37,99,235,0.25)]'
                    : 'border-white/12 bg-white/[0.03] hover:border-white/25 hover:bg-white/[0.06]'
                }`}
              >
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                    active
                      ? 'border-blue-400/50 bg-blue-600/35 text-white'
                      : 'border-white/10 bg-white/[0.04] text-blue-300 group-hover:text-white'
                  }`}
                >
                  <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-white">
                    {tab.label}
                  </span>
                  <span className="block truncate font-mono text-[11px] tabular-nums text-blue-200/85">
                    {tab.shortSub}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-8 grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
          {/* Left column: Mode-Specific Booking Summary */}
          <div className="space-y-6 lg:col-span-5">
            <div className="glass-panel rounded-3xl p-6 sm:p-8">
              <p className="text-xs font-medium text-blue-200/90">
                {deskCopy.dossierTitle}
              </p>
              <h3 className="mt-2 font-display text-2xl font-medium text-white">
                {activePackageName}
              </h3>

              {/* TAXI SUMMARY */}
              {isTaxiMode && (
                <div className="mt-5 space-y-3 border-t border-white/10 pt-5 text-sm">
                  {reservedTransfer ? (
                    <>
                      <div className="rounded-2xl border border-blue-400/25 bg-blue-950/35 p-4 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-medium text-blue-200">
                            <Car className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Calculated Route Attached</span>
                          </span>
                          <button
                            type="button"
                            onClick={onClearTransfer}
                            aria-label="Remove attached transfer"
                            className="text-slate-400 hover:text-white cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                        <p className="mt-2 font-medium text-white">
                          {reservedTransfer.pickupLabel} →{' '}
                          {reservedTransfer.stopsLabels && reservedTransfer.stopsLabels.length > 0
                            ? `${reservedTransfer.stopsLabels.join(' → ')} → `
                            : ''}
                          {reservedTransfer.dropoffLabel}
                        </p>
                        <div className="mt-2 space-y-1 text-slate-300">
                          <p>Vehicle: {reservedTransfer.vehicleName}</p>
                          <p>
                            Distance: {reservedTransfer.distanceKm} km ·{' '}
                            {reservedTransfer.isRoundTrip ? 'Round Trip' : 'One Way'}
                          </p>
                          {reservedTransfer.pickupDate && (
                            <p>Pickup Date: {reservedTransfer.pickupDate}</p>
                          )}
                          {reservedTransfer.flightNumber && (
                            <p>Flight: {reservedTransfer.flightNumber}</p>
                          )}
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-slate-300">
                        <span>Pickup</span>
                        <span className="text-right text-white">
                          {taxiPickup.trim() || 'Enter in form'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-300">
                        <span>Drop-off</span>
                        <span className="text-right text-white">
                          {taxiDropoff.trim() || 'Enter in form'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-300">
                        <span>Vehicle</span>
                        <span className="text-right text-white">{taxiVehicleChoice}</span>
                      </div>
                      <div className="flex items-center justify-between text-slate-300">
                        <span>Trip Type</span>
                        <span className="text-white">
                          {taxiRoundTrip ? 'Round Trip' : 'One Way'}
                        </span>
                      </div>
                      {onOpenDashboardTab && (
                        <button
                          type="button"
                          onClick={() => onOpenDashboardTab('taxi')}
                          className="mt-2 inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-blue-400/35 bg-blue-600/15 px-4 py-2 text-xs font-medium text-blue-100 transition-colors hover:bg-blue-600/25 cursor-pointer"
                        >
                          <Car className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Open Taxi Fare Calculator</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* CUSTOM TOUR SUMMARY */}
              {isCustomTourMode && (
                <>
                  <div className="mt-5 space-y-3 border-t border-white/10 pt-5 text-sm">
                    <div className="flex items-center justify-between text-slate-300">
                      <span>Itinerary Length</span>
                      <span className="font-mono tabular-nums text-white">
                        {totalCustomNights} {totalCustomNights === 1 ? 'Night' : 'Nights'} ·{' '}
                        {customStops.length} {customStops.length === 1 ? 'Stop' : 'Stops'}
                      </span>
                    </div>
                    {travelDate && (
                      <div className="flex items-center justify-between text-slate-300">
                        <span>Start Date</span>
                        <span className="font-mono tabular-nums text-white">{travelDate}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-slate-300">
                      <span>Travelers</span>
                      <span className="font-mono tabular-nums text-white">
                        {guests} {guests === 1 ? 'Guest' : 'Guests'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4 text-slate-300">
                      <span className="shrink-0">Tour Vehicle</span>
                      <span className="text-right text-white">{activeCustomVehicle.name}</span>
                    </div>
                    <div className="flex items-center justify-between text-slate-300">
                      <span>Pricing</span>
                      <span className="font-medium text-blue-200">Custom Quote on Request</span>
                    </div>
                  </div>

                  {customStops.length > 0 && (
                    <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.025] p-4 text-xs">
                      <p className="font-medium text-blue-200">
                        Selected Route & Planned Activities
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
                                <p className="mt-0.5 text-[11px] text-slate-400">{plan}</p>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </>
              )}

              {/* CITY TOURS SUMMARY */}
              {isCityTourMode && (
                <div className="mt-5 space-y-3 border-t border-white/10 pt-5 text-sm">
                  <div className="flex items-center justify-between text-slate-300">
                    <span>Selected City Tours</span>
                    <span className="font-mono tabular-nums text-white">
                      {bookedCityTours.length}
                    </span>
                  </div>
                  {bookedCityTours.length > 0 ? (
                    <ul className="space-y-2 pt-1">
                      {bookedCityTours.map((cityTour) => (
                        <li
                          key={cityTour.cityTourId}
                          className="flex items-start justify-between gap-2 rounded-2xl border border-blue-400/25 bg-blue-950/35 p-3.5 text-xs text-slate-200"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-white">
                              {cityTour.title}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-400">
                              {cityTour.city} · {cityTour.date} · {cityTour.startTime} ·{' '}
                              {cityTour.guests}{' '}
                              {cityTour.guests === 1 ? 'guest' : 'guests'}
                              {cityTour.isPrivateVehicle ? ' · Private Vehicle' : ''}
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
                  ) : (
                    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-xs text-slate-300">
                      No city tours selected yet. Add one directly in the booking panel on the
                      right or browse our full gallery.
                    </div>
                  )}
                  {onOpenDashboardTab && (
                    <button
                      type="button"
                      onClick={() => onOpenDashboardTab('tours', 'city-tours')}
                      className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-blue-400/35 bg-blue-600/15 px-4 py-2 text-xs font-medium text-blue-100 transition-colors hover:bg-blue-600/25 cursor-pointer"
                    >
                      <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Browse All City Tours</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}

              {/* AVAILABLE TOURS (PACKAGE) SUMMARY */}
              {isPackageMode && (
                <div className="mt-5 space-y-3 border-t border-white/10 pt-5 text-sm">
                  {selectedPackage ? (
                    <>
                      <div className="flex items-center justify-between text-slate-300">
                        <span>Duration</span>
                        <span className="font-mono tabular-nums text-white">
                          {selectedPackage.duration}
                        </span>
                      </div>
                      {travelDate && (
                        <div className="flex items-center justify-between text-slate-300">
                          <span>Start Date</span>
                          <span className="font-mono tabular-nums text-white">{travelDate}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-slate-300">
                        <span>Guests</span>
                        <span className="font-mono tabular-nums text-white">
                          {guests} {guests === 1 ? 'Guest' : 'Guests'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-300">
                        <span>Per Guest Rate</span>
                        <span className="font-mono tabular-nums text-white">
                          {formatCurrency(selectedPackage.pricePerGuest)}
                        </span>
                      </div>
                      <div className="flex items-start justify-between gap-4 text-slate-300">
                        <span className="shrink-0">Route</span>
                        <span className="text-right text-white">
                          {activeDestinations.length > 0
                            ? activeDestinations.join(' · ')
                            : 'Signature island circuit'}
                        </span>
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-slate-300">
                      Select an available tour package from the booking panel.
                    </p>
                  )}
                  {onOpenDashboardTab && (
                    <button
                      type="button"
                      onClick={() => onOpenDashboardTab('tours', 'tours')}
                      className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-blue-400/35 bg-blue-600/15 px-4 py-2 text-xs font-medium text-blue-100 transition-colors hover:bg-blue-600/25 cursor-pointer"
                    >
                      <Package className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Compare All Available Tours</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}

              {/* ACTIVITIES SUMMARY */}
              {isActivityMode && (
                <div className="mt-5 space-y-3 border-t border-white/10 pt-5 text-sm">
                  {bookedActivities.length > 0 ? (
                    <ul className="space-y-2">
                      {bookedActivities.map((act) => (
                        <li
                          key={act.activityId}
                          className="flex items-start justify-between gap-2 rounded-2xl border border-blue-400/25 bg-blue-950/35 p-3.5 text-xs text-slate-200"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-white">{act.title}</p>
                            <p className="mt-0.5 text-[11px] text-slate-400">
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
                  ) : (
                    <p className="text-xs text-slate-300">
                      No activities reserved yet. Browse experiences to add one.
                    </p>
                  )}
                  {onOpenDashboardTab && (
                    <button
                      type="button"
                      onClick={() => onOpenDashboardTab('activities')}
                      className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-blue-400/35 bg-blue-600/15 px-4 py-2 text-xs font-medium text-blue-100 transition-colors hover:bg-blue-600/25 cursor-pointer"
                    >
                      <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Browse Activities</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}

              {appliedPromoCode && (
                <div className="mt-4 rounded-2xl border border-emerald-400/25 bg-emerald-950/25 px-4 py-3 text-xs">
                  <p className="font-mono text-[11px] font-semibold text-emerald-300">
                    Offer Code Applied: {appliedPromoCode}
                  </p>
                </div>
              )}

              {/* Pricing Footer */}
              {isCustomTourMode ? (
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
              ) : isTaxiMode && !reservedTransfer ? (
                <div className="mt-6 border-t border-white/10 pt-5">
                  <div className="rounded-2xl border border-blue-400/30 bg-blue-950/35 p-4 text-xs leading-relaxed">
                    <p className="font-semibold text-blue-200">
                      Fixed Fare Confirmed by Dispatch
                    </p>
                    <p className="mt-1.5 text-slate-300">
                      Use the Taxi Fare Calculator above for an instant KM rate, or submit your
                      pickup and drop-off here for a fixed chauffeur quote.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="mt-6 border-t border-white/10 pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-slate-400">
                      {isTaxiMode
                        ? 'Estimated Taxi Fare'
                        : isCityTourMode
                          ? 'City Tours Total'
                          : isActivityMode
                            ? 'Activities Total'
                            : 'Estimated Tour Total'}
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
                        ? `Base: ${formatCurrency(activeTotalUsd)} USD`
                        : 'Live FX ready'}
                    </span>
                    <span className="font-mono text-2xl font-medium tabular-nums text-white">
                      {formatMoney(activeTotalUsd)}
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

          {/* Right column: Mode-Specific Online Booking Form */}
          <div className="glass-panel rounded-3xl p-6 sm:p-8 lg:col-span-7">
            {submittedRef ? (
              <div className="py-4">
                <div className="flex items-center gap-3 text-blue-300">
                  <CheckCircle2 className="h-7 w-7 shrink-0" aria-hidden="true" />
                  <span className="font-mono text-sm tabular-nums">
                    Booking {submittedRef} Registered
                  </span>
                </div>
                <h3 className="mt-4 font-display text-3xl font-medium text-white">
                  Thank you, {fullName.trim()}.
                </h3>
                <p className="mt-3 max-w-lg text-sm leading-relaxed text-slate-300">
                  Your{' '}
                  <span className="text-white">
                    {deskTabs.find((t) => t.id === activeBookingMode)?.label ?? 'online'} booking
                  </span>{' '}
                  has been registered for{' '}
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
                      : 'Your booking is saved securely in our system. Automated server email is not enabled yet — use Download PDF or WhatsApp / Email below to share your instant copy.'}
                  </div>
                )}

                <div className="mt-6 space-y-2 rounded-2xl border border-white/10 bg-white/[0.04] p-5 text-sm text-slate-300">
                  <p className="font-medium text-white">{activePackageName}</p>
                  {travelDate && (
                    <p className="text-xs text-slate-400">Scheduled Date: {travelDate}</p>
                  )}
                  {effectiveTransferLine && (
                    <p className="text-xs text-blue-200">Transfer: {effectiveTransferLine}</p>
                  )}
                  {isCustomTourMode && (
                    <>
                      <p className="text-xs text-slate-400">
                        Tour Vehicle: <span className="text-slate-200">{customVehicleSummary}</span>
                      </p>
                      {customStopsSummaryLines.length > 0 && (
                        <ul className="mt-2 space-y-1 border-t border-white/10 pt-2 text-xs text-slate-300">
                          {customStopsSummaryLines.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                  {effectiveCityToursLine && (
                    <p className="text-xs text-blue-200">City Tours: {effectiveCityToursLine}</p>
                  )}
                  {effectiveActivitiesLine && (
                    <p className="text-xs text-blue-200">Activities: {effectiveActivitiesLine}</p>
                  )}
                  {isPackageMode && activeDestinations.length > 0 && (
                    <p className="text-xs text-slate-400">
                      Route: {activeDestinations.join(', ')}
                    </p>
                  )}
                  {isQuoteOnly ? (
                    <p className="pt-1 text-xs font-medium text-blue-200">
                      Pricing: {isTaxiMode ? 'Fixed Taxi Quote' : 'Custom Quote'} — Our team will
                      contact you as soon as possible via WhatsApp or Email.
                    </p>
                  ) : (
                    <p className="pt-1 font-mono text-sm tabular-nums text-white">
                      Estimated Total: {formatCurrency(activeTotalUsd)} ({formatMoney(activeTotalUsd)})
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
                        packageName: activePackageName,
                        travelDate:
                          travelDate ||
                          (isTaxiMode ? reservedTransfer?.pickupDate : undefined) ||
                          undefined,
                        guests,
                        destinations: activeDestinations,
                        customStops: isCustomTourMode
                          ? customStops.map((s) => ({
                              name: s.name,
                              address: s.address,
                              nights: s.nights,
                              activities: formatStopActivitiesSummary(s) || undefined,
                            }))
                          : undefined,
                        isCustomQuote: isQuoteOnly,
                        customVehicleSummary: isCustomTourMode ? customVehicleSummary : undefined,
                        transferSummary: effectiveTransferLine || undefined,
                        transferKm: isTaxiMode ? reservedTransfer?.distanceKm : undefined,
                        transferUsd: isTaxiMode ? reservedTransfer?.totalUsd : undefined,
                        cityToursSummary: effectiveCityToursLine || undefined,
                        activitiesSummary: effectiveActivitiesLine || undefined,
                        totalUsd: activeTotalUsd,
                        formattedLocalTotal: isQuoteOnly
                          ? undefined
                          : formatMoney(activeTotalUsd),
                        currencyCode: currency,
                        notes: [
                          `Booking Desk: ${deskCopy.eyebrow}`,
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

                  {!isQuoteOnly && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadInvoicePdf({
                          referenceCode: submittedRef,
                          customerName: fullName.trim(),
                          customerEmail: email.trim(),
                          customerPhone: phone.trim(),
                          packageName: activePackageName,
                          travelDate:
                            travelDate ||
                            (isTaxiMode ? reservedTransfer?.pickupDate : undefined) ||
                            undefined,
                          guests,
                          status: 'pending',
                          paymentStatus: 'unpaid',
                          paymentMethod: 'pending',
                          totalUsd: activeTotalUsd,
                          amountPaidUsd: 0,
                          currencyCode: currency,
                          formattedLocalTotal: formatMoney(activeTotalUsd),
                          transferSummary: effectiveTransferLine || undefined,
                          transferUsd: isTaxiMode ? reservedTransfer?.totalUsd : undefined,
                          cityToursSummary: effectiveCityToursLine || undefined,
                          activitiesSummary: effectiveActivitiesLine || undefined,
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
                    Make Another Booking
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="space-y-6">
                {/* Passenger Details */}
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
                      {isTaxiMode ? 'Pickup Date' : 'Preferred Start Date'}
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
                      {isTaxiMode ? 'Passengers' : 'Number of Guests'}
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
                        {guests} {isTaxiMode ? (guests === 1 ? 'Pax' : 'Pax') : guests === 1 ? 'Guest' : 'Guests'}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setGuests((g) =>
                            Math.min(
                              isPackageMode ? (selectedPackage?.maxGuests ?? 20) : 20,
                              g + 1,
                            ),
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

                {/* MODE-SPECIFIC CONTROLS */}

                {/* 1. TAXI BOOK ONLINE CONTROLS */}
                {isTaxiMode && (
                  <div className="space-y-4 rounded-2xl border border-white/12 bg-white/[0.025] p-4 sm:p-5">
                    {reservedTransfer ? (
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="text-xs text-slate-300">
                          <p className="font-medium text-white">
                            Route locked from Taxi Calculator
                          </p>
                          <p className="mt-0.5">
                            {reservedTransfer.pickupLabel} → {reservedTransfer.dropoffLabel} ·{' '}
                            {reservedTransfer.vehicleName} ({reservedTransfer.distanceKm} km)
                          </p>
                        </div>
                        {onOpenDashboardTab && (
                          <button
                            type="button"
                            onClick={() => onOpenDashboardTab('taxi')}
                            className="rounded-lg border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-blue-200 hover:bg-white/10 cursor-pointer"
                          >
                            Edit Route
                          </button>
                        )}
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <GooglePlaceSearchInput
                            id="taxi-pickup"
                            label={
                              hasMapsKey
                                ? 'Pickup Location (Google Maps Search)'
                                : 'Pickup Location'
                            }
                            placeholder="Search airport, hotel, or city..."
                            hasMapsKey={hasMapsKey}
                            value={taxiPickup}
                            onChangeText={setTaxiPickup}
                            onSelectPoint={(pt) => {
                              setTaxiPickup(pt.label);
                            }}
                          />
                          <GooglePlaceSearchInput
                            id="taxi-dropoff"
                            label={
                              hasMapsKey
                                ? 'Drop-off Location (Google Maps Search)'
                                : 'Drop-off Location'
                            }
                            placeholder="Search hotel, villa, or city..."
                            hasMapsKey={hasMapsKey}
                            value={taxiDropoff}
                            onChangeText={setTaxiDropoff}
                            onSelectPoint={(pt) => {
                              setTaxiDropoff(pt.label);
                            }}
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-slate-400 mr-1">Quick pickup:</span>
                          {(catalog.transfer.presetHubs.length > 0
                            ? catalog.transfer.presetHubs
                            : DEFAULT_CATALOG_CONFIG.transfer.presetHubs
                          )
                            .slice(0, 5)
                            .map((hub) => (
                              <button
                                key={`qt-pick-${hub.id}`}
                                type="button"
                                onClick={() => setTaxiPickup(hub.label)}
                                className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-300 hover:border-blue-400/40 hover:text-white cursor-pointer"
                              >
                                {hub.shortName}
                              </button>
                            ))}
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div>
                            <label
                              htmlFor="taxi-vehicle"
                              className="block text-xs font-medium text-slate-300"
                            >
                              Preferred Vehicle Class
                            </label>
                            <select
                              id="taxi-vehicle"
                              value={taxiVehicleChoice}
                              onChange={(e) => setTaxiVehicleChoice(e.target.value)}
                              className="mt-2 w-full rounded-xl border border-white/15 bg-[#06122B] px-4 py-2.5 text-sm text-white focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                            >
                              {QUICK_TAXI_VEHICLES.map((veh) => (
                                <option key={veh} value={veh}>
                                  {veh}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label
                              htmlFor="taxi-flight"
                              className="block text-xs font-medium text-slate-300"
                            >
                              Flight Number (Optional)
                            </label>
                            <div className="relative mt-2">
                              <PlaneLanding
                                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-blue-300"
                                aria-hidden="true"
                              />
                              <input
                                id="taxi-flight"
                                type="text"
                                value={taxiFlightNumber}
                                onChange={(e) => setTaxiFlightNumber(e.target.value)}
                                placeholder="e.g., UL 504"
                                className="w-full rounded-xl border border-white/15 bg-[#040B1A]/75 py-2.5 pr-4 pl-10 text-sm text-white placeholder:text-slate-500 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                              />
                            </div>
                          </div>
                        </div>

                        <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={taxiRoundTrip}
                            onChange={(e) => setTaxiRoundTrip(e.target.checked)}
                            className="h-4 w-4 rounded border-white/25 bg-[#040B1A] accent-blue-600"
                          />
                          <span>Include return journey (Round Trip)</span>
                        </label>
                      </>
                    )}
                    {reservedTransfer && (
                      <div>
                        <label
                          htmlFor="taxi-flight-attached"
                          className="block text-xs font-medium text-slate-300"
                        >
                          Flight Number (Optional)
                        </label>
                        <input
                          id="taxi-flight-attached"
                          type="text"
                          value={taxiFlightNumber}
                          onChange={(e) => setTaxiFlightNumber(e.target.value)}
                          placeholder={reservedTransfer.flightNumber || 'e.g., UL 504'}
                          className="mt-2 w-full rounded-xl border border-white/15 bg-[#040B1A]/75 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* 2. CUSTOM TOUR BOOK ONLINE CONTROLS */}
                {isCustomTourMode && (
                  <div className="space-y-4 rounded-2xl border border-white/12 bg-white/[0.025] p-4 sm:p-5">
                    <DestinationSearchControl
                      hasMapsKey={hasMapsKey}
                      inputId="booking-destination-search"
                      label="Search & Add Destination"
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
                )}

                {/* 3. CITY TOURS BOOK ONLINE CONTROLS */}
                {isCityTourMode && (
                  <div className="space-y-4 rounded-2xl border border-white/12 bg-white/[0.025] p-4 sm:p-5">
                    <div>
                      <p className="text-xs font-medium text-blue-200">
                        Add a Guided City Tour
                      </p>
                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="quick-city-tour"
                            className="block text-xs font-medium text-slate-300"
                          >
                            City Tour
                          </label>
                          <select
                            id="quick-city-tour"
                            value={quickCityTourId}
                            onChange={(e) => setQuickCityTourId(e.target.value)}
                            className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#06122B] px-3.5 py-2.5 text-sm text-white focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                          >
                            {cityToursCatalog.map((ct) => (
                              <option key={ct.id} value={ct.id}>
                                {ct.city} — {ct.title} ({formatCurrency(ct.pricePerGuestUsd)}/guest)
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label
                            htmlFor="quick-city-tour-date"
                            className="block text-xs font-medium text-slate-300"
                          >
                            Tour Date
                          </label>
                          <input
                            id="quick-city-tour-date"
                            type="date"
                            value={quickCityTourDate}
                            onChange={(e) => setQuickCityTourDate(e.target.value)}
                            className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/75 px-3.5 py-2.5 text-sm text-white focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                          />
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                        <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={quickCityTourPrivate}
                            onChange={(e) => setQuickCityTourPrivate(e.target.checked)}
                            className="h-4 w-4 rounded border-white/25 bg-[#040B1A] accent-blue-600"
                          />
                          <span>Private chauffeur vehicle</span>
                        </label>
                        {onAddCityTour && quickCityTourObj && (
                          <button
                            type="button"
                            onClick={handleAddQuickCityTour}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-400/45 bg-blue-600/25 px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-600/40 cursor-pointer"
                          >
                            {quickCityTourAlreadyAdded ? (
                              <>
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Update Tour ({formatCurrency(quickCityTourPrice)})</span>
                              </>
                            ) : (
                              <>
                                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Add Tour ({formatCurrency(quickCityTourPrice)})</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* 4. AVAILABLE TOURS (PACKAGE) BOOK ONLINE CONTROLS */}
                {isPackageMode && (
                  <div className="space-y-4 rounded-2xl border border-white/12 bg-white/[0.025] p-4 sm:p-5">
                    <div>
                      <label
                        htmlFor="booking-available-package"
                        className="block text-xs font-medium text-slate-300"
                      >
                        Select Available Tour Package
                      </label>
                      <select
                        id="booking-available-package"
                        value={selectedPackage?.id ?? ''}
                        onChange={(e) => onChangePackageId(e.target.value)}
                        className="mt-2 w-full rounded-xl border border-white/15 bg-[#06122B] px-4 py-3 text-sm text-white focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                      >
                        {packages.map((pkg) => (
                          <option key={pkg.id} value={pkg.id}>
                            {pkg.name} ({pkg.duration} · {formatCurrency(pkg.pricePerGuest)}/guest)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {packages.map((pkg) => {
                        const active = selectedPackage?.id === pkg.id;
                        return (
                          <button
                            key={pkg.id}
                            type="button"
                            onClick={() => onChangePackageId(pkg.id)}
                            aria-pressed={active}
                            className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                              active
                                ? 'border-blue-400/60 bg-blue-600/20'
                                : 'border-white/10 bg-white/[0.02] hover:border-white/25'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-medium text-white">{pkg.name}</span>
                              <span className="font-mono text-[11px] text-blue-200 shrink-0">
                                {formatCurrency(pkg.pricePerGuest)}
                              </span>
                            </div>
                            <p className="mt-1 text-[11px] text-slate-400">
                              {pkg.duration}
                              {pkg.maxGuests ? ` · Up to ${pkg.maxGuests} guests` : ''}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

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
                    {isTaxiMode
                      ? 'Pickup Notes & Luggage Details'
                      : 'Private Requests & Pace Notes'}
                  </label>
                  <textarea
                    id="booking-notes"
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={
                      isTaxiMode
                        ? 'Terminal arrival time, baby seat request, extra suitcases, or hotel lobby name...'
                        : 'Seaplane preferences, dietary notes, surf skill level, or celebration milestones...'
                    }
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
                    I acknowledge and accept ISLE OF CEYLON&apos;s{' '}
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

                {TURNSTILE_SITE_KEY && <div ref={turnstileRef} className="pt-1" />}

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
                    {submitting ? 'Confirming Booking...' : deskCopy.submitLabel}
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
