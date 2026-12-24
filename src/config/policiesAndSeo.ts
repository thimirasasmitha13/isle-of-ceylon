export interface SiteSeoConfig {
  seoTitle: string;
  seoDescription: string;
  canonicalBaseUrl: string;
  ogImageUrl: string;
  keywords: string;
  googleAnalyticsId: string;
  googleSearchConsoleMeta: string;
  businessName: string;
  businessLegalName: string;
  businessCountry: string;
}

export const DEFAULT_SITE_SEO: SiteSeoConfig = {
  seoTitle: 'ISLE OF CEYLON — Private Sri Lanka Tours, Chauffeur Transfers & Safaris',
  seoDescription:
    'Bespoke luxury travel across Sri Lanka: private chauffeur transfers, Sigiriya, Kandy, Ella tea estates, Galle Fort villas, and Yala leopard safaris.',
  canonicalBaseUrl: '',
  ogImageUrl: '/src/assets/images/hero_sigiriya_twilight_1796904502928.jpg',
  keywords:
    'Sri Lanka private tours, Colombo airport chauffeur, luxury Sri Lanka holidays, Yala safari private, Ella highlands itinerary, Galle Fort tours',
  googleAnalyticsId: '',
  googleSearchConsoleMeta: '',
  businessName: 'ISLE OF CEYLON',
  businessLegalName: 'ISLE OF CEYLON Private Travel Concierge',
  businessCountry: 'Sri Lanka',
};

export type PolicySlug =
  | 'privacy-policy'
  | 'terms-and-conditions'
  | 'booking-policy'
  | 'cancellation-policy'
  | 'refund-policy'
  | 'payment-policy'
  | 'cookie-policy';

export interface SitePoliciesConfig {
  privacyPolicy: string;
  termsConditions: string;
  bookingPolicy: string;
  cancellationPolicy: string;
  refundPolicy: string;
  paymentPolicy: string;
  cookiePolicy: string;
  policyUpdatedLabel: string;
}

export const POLICY_META: Array<{
  slug: PolicySlug;
  field: keyof Omit<SitePoliciesConfig, 'policyUpdatedLabel'>;
  title: string;
  shortTitle: string;
}> = [
  {
    slug: 'booking-policy',
    field: 'bookingPolicy',
    title: 'Booking & Reservation Policy',
    shortTitle: 'Booking Policy',
  },
  {
    slug: 'cancellation-policy',
    field: 'cancellationPolicy',
    title: 'Cancellation & Schedule Modification Policy',
    shortTitle: 'Cancellation Policy',
  },
  {
    slug: 'refund-policy',
    field: 'refundPolicy',
    title: 'Refund Processing Policy',
    shortTitle: 'Refund Policy',
  },
  {
    slug: 'payment-policy',
    field: 'paymentPolicy',
    title: 'Payment & Currency Settlement Policy',
    shortTitle: 'Payment Policy',
  },
  {
    slug: 'privacy-policy',
    field: 'privacyPolicy',
    title: 'Privacy & Traveler Data Protection Policy',
    shortTitle: 'Privacy Policy',
  },
  {
    slug: 'terms-and-conditions',
    field: 'termsConditions',
    title: 'Terms & Conditions of Service',
    shortTitle: 'Terms & Conditions',
  },
  {
    slug: 'cookie-policy',
    field: 'cookiePolicy',
    title: 'Cookie & Essential Storage Policy',
    shortTitle: 'Cookie Policy',
  },
];

export const DEFAULT_SITE_POLICIES: SitePoliciesConfig = {
  policyUpdatedLabel: 'Updated Draft · Editable in Admin Policies Module',
  bookingPolicy: `1. Reservation Submission: All online bookings, airport transfers, activities, and bespoke itinerary inquiries receive an official reference code (CH-XXXXXX) upon submission and enter Pending Concierge Review status.
2. Availability Confirmation: Final driver dispatch, boutique accommodation rooms, and specialized excursion permits (including Yala park entries and observation rail seats) are confirmed once an advisor completes manual supplier verification.
3. Accuracy of Details: Travelers are responsible for providing accurate flight numbers, arrival dates, passenger counts, and dietary or mobility notes.`,
  cancellationPolicy: `1. Transfer & Day-Tour Adjustments: Cancellations or schedule adjustments requested via your Booking Tracker or concierge desk at least 48 hours prior to scheduled pickup incur zero ISLE OF CEYLON administrative cancellation fees unless non-refundable third-party permits were already issued.
2. Multi-Day Tour Packages & Boutique Stays: Cancellations made 21+ days prior to arrival incur zero ISLE OF CEYLON service fees beyond third-party hotel/aviation deposits already committed. Cancellations 7–20 days prior may retain up to 50% of committed supplier costs, subject to partner estate terms.
3. Force Majeure & Aviation Delays: Verified flight rescheduling or severe weather advisories are accommodated flexibly whenever partner schedules permit.`,
  refundPolicy: `1. Eligible Refunds: Approved refunds are calculated in the originally agreed settlement currency and returned via the original payment channel or verified international bank transfer.
2. Processing Timeframe: Approved refunds are initiated within 7–10 business days following written cancellation confirmation from our Colombo finance desk.
3. Non-Refundable Permits: National park entry tickets, scenic rail tickets, or domestic seaplane charters already issued under guest names are subject strictly to the issuing authority's rules.`,
  paymentPolicy: `1. Currency Display vs. Final Settlement: Storefront pricing supports USD, LKR, EUR, GBP, AUD, SGD, and AED using live reference exchange rates for convenience. Final invoices confirm the exact settlement currency and amount.
2. Custom Tour Quotations: Customized multi-destination itineraries display an agent-assisted consultation notice and receive a tailored written quotation via Email or WhatsApp.
3. Accepted Settlement Channels: Once confirmed, reservations may be settled by verified bank wire transfer, approved card/payment links when enabled, or agreed arrival balance terms recorded on your official invoice PDF.`,
  privacyPolicy: `1. Data Collected: When you request an itinerary or transfer, we collect your name, email, phone/WhatsApp number, travel dates, passenger count, and journey preferences solely to coordinate your travel dossier.
2. Storage & Access Control: Booking records are stored securely inside Firestore with strict administrator-only access rules. Public tracking status lookups display non-PII summary fields verified by reference code and email hash.
3. Data Requests: Guests may request correction or deletion of contact records by contacting our concierge desk with their booking reference.`,
  termsConditions: `1. Scope of Service: ISLE OF CEYLON operates as a Sri Lankan travel curation and private chauffeur logistics provider coordinating transfers, excursions, and partner hospitality experiences.
2. Guest Responsibilities: Guests must carry valid passports, Sri Lanka ETA/visas, and travel insurance covering medical care and adventure activities.
3. Liability Boundaries: While every partner driver, guide, and hospitality estate is vetted locally, ISLE OF CEYLON acts as an agent for independent air, rail, marine, and hotel suppliers and applies reasonable care in supplier selection.`,
  cookiePolicy: `1. Essential Storage: ISLE OF CEYLON uses strictly necessary browser storage (Firebase Authentication session tokens for administrators and temporary UI selections such as active currency preference).
2. Analytics Opt-In: Optional site measurement (such as Google Analytics if enabled by the administrator) is loaded only when configured and disclosed in this policy.`,
};
