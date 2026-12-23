import { jsPDF } from 'jspdf';
import { BookingStatus, PaymentMethod, PaymentStatus } from '../services/firestoreService';

export interface BookingPdfCustomStop {
  name: string;
  address?: string;
  nights: number;
  activities?: string;
}

export interface BookingPdfPayload {
  referenceCode: string;
  status?: BookingStatus;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  packageName: string;
  travelDate?: string;
  guests: number;
  destinations: string[];
  customStops?: BookingPdfCustomStop[];
  isCustomQuote?: boolean;
  customVehicleSummary?: string;
  transferSummary?: string;
  transferKm?: number;
  transferUsd?: number;
  cityToursSummary?: string;
  activitiesSummary?: string;
  totalUsd: number;
  formattedLocalTotal?: string;
  currencyCode?: string;
  paymentStatus?: PaymentStatus;
  paymentMethod?: PaymentMethod;
  amountPaidUsd?: number;
  assignedDriverName?: string;
  assignedVehiclePlate?: string;
  notes?: string;
  conciergeEmail?: string;
  conciergePhone?: string;
  conciergeWhatsapp?: string;
  officeAddress?: string;
  audience: 'customer' | 'admin';
}

function cleanText(value?: string | null): string {
  if (!value) return '';
  return value
    .replace(/→/g, '->')
    .replace(/·/g, ' | ')
    .replace(/—/g, '-')
    .replace(/–/g, '-')
    .replace(/[^\x20-\x7E\n]/g, '')
    .trim();
}

function sanitizePdfNotes(raw?: string): string {
  if (!raw) return '';
  return raw
    .split(/\s*[·|]\s*/)
    .filter((segment) => {
      const s = segment.trim();
      if (!s) return false;
      return !/^(Occasion Edition|Season Edition|Seasonal Edition)\s*:/i.test(s);
    })
    .join(' | ')
    .trim();
}

export function formatBookingStatusLabel(status?: BookingStatus): string {
  switch (status) {
    case 'under_review':
      return 'UNDER REVIEW';
    case 'confirmed':
      return 'CONFIRMED';
    case 'driver_assigned':
      return 'DRIVER ASSIGNED';
    case 'in_progress':
      return 'IN PROGRESS';
    case 'completed':
      return 'COMPLETED';
    case 'cancelled':
      return 'CANCELLED';
    case 'pending':
    default:
      return 'PENDING CONCIERGE REVIEW';
  }
}

export function downloadBookingPdf(payload: BookingPdfPayload): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 16;
  const contentW = pageW - margin * 2;

  // Header Banner (Royal Ceylon Navy)
  doc.setFillColor(4, 11, 26);
  doc.rect(0, 0, pageW, 44, 'F');

  // Gold Accent Rule
  doc.setFillColor(217, 155, 38);
  doc.rect(0, 44, pageW, 1.4, 'F');

  doc.setTextColor(253, 230, 138);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(
    payload.audience === 'admin'
      ? 'CEYLON HORIZON  |  ADMIN OPERATIONS COPY'
      : 'CEYLON HORIZON  |  OFFICIAL BOOKING DOSSIER',
    margin,
    14,
  );

  doc.setTextColor(255, 255, 255);
  doc.setFont('times', 'bold');
  doc.setFontSize(22);
  doc.text('Private Sri Lanka Journey Dossier', margin, 25);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Reference: ${cleanText(payload.referenceCode)}   |   Status: ${formatBookingStatusLabel(payload.status)}`,
    margin,
    34,
  );

  const issuedDate = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  doc.setFontSize(8.5);
  doc.text(`Issued: ${issuedDate}`, pageW - margin, 34, { align: 'right' });

  let y = 55;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 26) {
      doc.addPage();
      y = 20;
    }
  };

  const drawSectionTitle = (title: string) => {
    ensureSpace(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(30, 64, 175);
    doc.text(title.toUpperCase(), margin, y);
    y += 2;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.4);
    doc.line(margin, y, pageW - margin, y);
    y += 6;
  };

  const drawRow = (label: string, value: string) => {
    const safeVal = cleanText(value) || '-';
    const wrapped = doc.splitTextToSize(safeVal, contentW - 48) as string[];
    ensureSpace(wrapped.length * 5 + 3);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(label, margin, y);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(wrapped, margin + 48, y);
    y += Math.max(6, wrapped.length * 4.8 + 2);
  };

  // Section 1: Traveler Details
  drawSectionTitle('Guest & Reservation Details');
  drawRow('Lead Traveler', payload.customerName);
  drawRow('Email Address', payload.customerEmail);
  drawRow('Phone / WhatsApp', payload.customerPhone || 'Not provided');
  if (payload.travelDate) {
    drawRow('Scheduled Date', payload.travelDate);
  }
  drawRow('Party Size', `${payload.guests} ${payload.guests === 1 ? 'Guest' : 'Guests'}`);
  if (payload.assignedDriverName) {
    drawRow(
      'Assigned Chauffeur',
      `${payload.assignedDriverName}${payload.assignedVehiclePlate ? ` (${payload.assignedVehiclePlate})` : ''}`,
    );
  }

  y += 4;

  // Section 2: Curated Itinerary Components
  drawSectionTitle('Itinerary & Booked Services');
  drawRow('Journey Edition', payload.packageName);
  drawRow(
    'Island Destinations',
    payload.destinations.length > 0
      ? payload.destinations.join(', ')
      : 'Curated flexibly with advisor',
  );
  if (payload.customVehicleSummary) {
    drawRow('Tour Vehicle', payload.customVehicleSummary);
  }
  if (payload.transferSummary) {
    const kmInfo = payload.transferKm ? ` (${payload.transferKm} km` : '';
    const usdInfo =
      typeof payload.transferUsd === 'number' && payload.transferUsd > 0
        ? `, $${payload.transferUsd.toLocaleString()} USD)`
        : kmInfo
          ? ')'
          : '';
    drawRow('Private Transfer', `${payload.transferSummary}${kmInfo}${usdInfo}`);
  }
  if (payload.cityToursSummary) {
    drawRow('Private City Tours', payload.cityToursSummary);
  }
  if (payload.activitiesSummary) {
    drawRow('Safaris & Activities', payload.activitiesSummary);
  }

  if (payload.customStops && payload.customStops.length > 0) {
    y += 2;
    drawSectionTitle('Custom Route, Stays & Planned Activities');
    payload.customStops.forEach((stop, idx) => {
      const titleLine = `${idx + 1}. ${cleanText(stop.name)} (${stop.nights} ${
        stop.nights === 1 ? 'Night' : 'Nights'
      })`;
      const detailParts = [
        stop.address ? cleanText(stop.address) : '',
        stop.activities ? `Activities: ${cleanText(stop.activities)}` : '',
      ].filter(Boolean);
      drawRow(titleLine, detailParts.join(' | ') || 'Curated with specialist');
    });
  }

  y += 4;

  // Section 3: Pricing Summary Card
  const showCustomQuoteNotice = Boolean(payload.isCustomQuote) || payload.totalUsd <= 0;
  ensureSpace(28);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentW, 22, 3, 3, 'FD');

  if (showCustomQuoteNotice) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 64, 175);
    doc.text('CUSTOM TOUR QUOTATION STATUS', margin + 5, y + 8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(4, 11, 26);
    doc.text('Custom Quote Upon Agent Review', margin + 5, y + 15.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      'Our travel agent will contact you ASAP via WhatsApp or Email.',
      pageW - margin - 5,
      y + 15.5,
      { align: 'right' },
    );
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text('ESTIMATED / AGREED JOURNEY INVESTMENT', margin + 5, y + 8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(4, 11, 26);
    doc.text(`$${payload.totalUsd.toLocaleString()} USD`, margin + 5, y + 16);

    if (payload.formattedLocalTotal && payload.currencyCode && payload.currencyCode !== 'USD') {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(30, 64, 175);
      doc.text(
        `Converted Estimate (${payload.currencyCode}): ${cleanText(payload.formattedLocalTotal)}`,
        pageW - margin - 5,
        y + 16,
        { align: 'right' },
      );
    }
  }

  y += 30;

  // Section 4: Notes
  const cleanedNotes = sanitizePdfNotes(payload.notes);
  if (cleanedNotes) {
    drawSectionTitle('Concierge Notes & Preferences');
    const noteLines = doc.splitTextToSize(cleanText(cleanedNotes), contentW) as string[];
    ensureSpace(noteLines.length * 5 + 6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);
    doc.text(noteLines, margin, y);
    y += noteLines.length * 5 + 6;
  }

  // Footer
  const footerY = pageH - 18;
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.4);
  doc.line(margin, footerY - 4, pageW - margin, footerY - 4);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Ceylon Horizon Private Concierge', margin, footerY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  const contactLine = [
    payload.officeAddress || '',
    payload.conciergeEmail || '',
    payload.conciergeWhatsapp || payload.conciergePhone || '',
  ]
    .filter(Boolean)
    .map(cleanText)
    .join('  |  ');
  if (contactLine) {
    doc.text(contactLine, margin, footerY + 4.5);
  }

  const safeRef = payload.referenceCode.replace(/[^a-zA-Z0-9_-]/g, '') || 'Dossier';
  const fileSuffix = payload.audience === 'admin' ? '-Admin' : '';
  doc.save(`Ceylon-Horizon-Booking-${safeRef}${fileSuffix}.pdf`);
}

export interface InvoicePdfPayload {
  referenceCode: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  packageName: string;
  travelDate?: string;
  guests: number;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  paymentReference?: string;
  totalUsd: number;
  amountPaidUsd: number;
  refundAmountUsd?: number;
  currencyCode?: string;
  formattedLocalTotal?: string;
  transferSummary?: string;
  transferUsd?: number;
  cityToursSummary?: string;
  activitiesSummary?: string;
  conciergeEmail?: string;
  conciergePhone?: string;
  officeAddress?: string;
}

export function downloadInvoicePdf(payload: InvoicePdfPayload): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 16;
  const contentW = pageW - margin * 2;

  doc.setFillColor(4, 11, 26);
  doc.rect(0, 0, pageW, 40, 'F');
  doc.setFillColor(217, 155, 38);
  doc.rect(0, 40, pageW, 1.4, 'F');

  doc.setTextColor(253, 230, 138);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('CEYLON HORIZON  |  COMMERCIAL INVOICE & PAYMENT SUMMARY', margin, 13);

  doc.setTextColor(255, 255, 255);
  doc.setFont('times', 'bold');
  doc.setFontSize(22);
  doc.text(`Invoice #${cleanText(payload.referenceCode)}`, margin, 24);

  const issuedDate = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(`Status: ${formatBookingStatusLabel(payload.status)}`, margin, 32);
  doc.text(`Issued: ${issuedDate}`, pageW - margin, 32, { align: 'right' });

  let y = 52;
  const lineRow = (label: string, value: string, boldVal = false) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(label, margin, y);
    doc.setFont('helvetica', boldVal ? 'bold' : 'normal');
    doc.setTextColor(15, 23, 42);
    const wrapped = doc.splitTextToSize(cleanText(value) || '-', contentW - 52) as string[];
    doc.text(wrapped, margin + 52, y);
    y += Math.max(6.2, wrapped.length * 4.8 + 2);
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(30, 64, 175);
  doc.text('BILL TO & RESERVATION DETAILS', margin, y);
  y += 3;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, pageW - margin, y);
  y += 6;

  lineRow('Client Name', payload.customerName);
  lineRow('Client Email', payload.customerEmail);
  lineRow('Phone / WhatsApp', payload.customerPhone || 'Not provided');
  lineRow('Itinerary / Service', payload.packageName);
  if (payload.travelDate) lineRow('Scheduled Date', payload.travelDate);
  lineRow('Party Size', `${payload.guests} ${payload.guests === 1 ? 'Guest' : 'Guests'}`);
  if (payload.transferSummary) lineRow('Transfer Component', payload.transferSummary);
  if (payload.cityToursSummary) lineRow('City Tour Component', payload.cityToursSummary);
  if (payload.activitiesSummary) lineRow('Activity Component', payload.activitiesSummary);

  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(30, 64, 175);
  doc.text('FINANCIAL LEDGER (USD SETTLEMENT)', margin, y);
  y += 3;
  doc.line(margin, y, pageW - margin, y);
  y += 7;

  const balanceUsd = Math.max(0, payload.totalUsd - payload.amountPaidUsd);
  lineRow('Gross Booking Total', `$${payload.totalUsd.toLocaleString('en-US')} USD`, true);
  lineRow('Amount Paid', `$${payload.amountPaidUsd.toLocaleString('en-US')} USD`);
  lineRow('Outstanding Balance', `$${balanceUsd.toLocaleString('en-US')} USD`, true);
  if ((payload.refundAmountUsd ?? 0) > 0) {
    lineRow('Refund Recorded', `$${(payload.refundAmountUsd ?? 0).toLocaleString('en-US')} USD`);
  }
  lineRow('Payment Status', payload.paymentStatus.replace(/_/g, ' ').toUpperCase());
  lineRow('Payment Method', payload.paymentMethod.replace(/_/g, ' ').toUpperCase());
  if (payload.paymentReference) lineRow('Payment Ref / Txn ID', payload.paymentReference);
  if (payload.formattedLocalTotal && payload.currencyCode && payload.currencyCode !== 'USD') {
    lineRow(
      `Reference Estimate (${payload.currencyCode})`,
      `${cleanText(payload.formattedLocalTotal)} (indicative FX only)`,
    );
  }

  const footerY = pageH - 18;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, footerY - 4, pageW - margin, footerY - 4);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Ceylon Horizon Private Travel Concierge', margin, footerY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  const contact = [payload.officeAddress || '', payload.conciergeEmail || '', payload.conciergePhone || '']
    .filter(Boolean)
    .map(cleanText)
    .join('  |  ');
  if (contact) doc.text(contact, margin, footerY + 4.5);

  const safeRef = payload.referenceCode.replace(/[^a-zA-Z0-9_-]/g, '') || 'Invoice';
  doc.save(`Ceylon-Horizon-Invoice-${safeRef}.pdf`);
}

export interface CustomItineraryPdfStop {
  name: string;
  address?: string;
  googleMapsUrl?: string;
  nights: number;
  activitiesToDo: string[];
  customPlanNote?: string;
  isGooglePlace?: boolean;
}

export interface CustomItineraryPdfPayload {
  guests: number;
  stayTierName: string;
  stayTierDescription?: string;
  transportName: string;
  transportDescription?: string;
  vehicleName?: string;
  vehicleDescription?: string;
  stops: CustomItineraryPdfStop[];
  conciergeEmail?: string;
  conciergePhone?: string;
  conciergeWhatsapp?: string;
  officeAddress?: string;
}

export function downloadCustomItineraryPdf(payload: CustomItineraryPdfPayload): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 16;
  const contentW = pageW - margin * 2;
  const totalNights = payload.stops.reduce((sum, s) => sum + Math.max(1, s.nights), 0);
  const totalDays = totalNights > 0 ? totalNights + 1 : 1;

  const drawFooter = () => {
    const footerY = pageH - 16;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.4);
    doc.line(margin, footerY - 4, pageW - margin, footerY - 4);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Ceylon Horizon Private Concierge', margin, footerY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    const contactLine = [
      payload.officeAddress || '',
      payload.conciergeEmail || '',
      payload.conciergeWhatsapp || payload.conciergePhone || '',
    ]
      .filter(Boolean)
      .map(cleanText)
      .join('  |  ');
    if (contactLine) {
      doc.text(contactLine, margin, footerY + 4.5);
    }
  };

  // Header Banner (Royal Ceylon Navy + Gold)
  doc.setFillColor(4, 11, 26);
  doc.rect(0, 0, pageW, 44, 'F');
  doc.setFillColor(217, 155, 38);
  doc.rect(0, 44, pageW, 1.4, 'F');

  doc.setTextColor(253, 230, 138);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('CEYLON HORIZON  |  CUSTOMIZED TOUR ITINERARY', margin, 14);

  doc.setTextColor(255, 255, 255);
  doc.setFont('times', 'bold');
  doc.setFontSize(22);
  doc.text('Bespoke Sri Lanka Journey Blueprint', margin, 25);

  const generatedDate = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `${payload.stops.length} ${payload.stops.length === 1 ? 'Destination' : 'Destinations'}  |  ${totalNights} ${
      totalNights === 1 ? 'Night' : 'Nights'
    } / ${totalDays} Days  |  ${payload.guests} ${payload.guests === 1 ? 'Guest' : 'Guests'}`,
    margin,
    34,
  );
  doc.setFontSize(8.5);
  doc.text(`Prepared: ${generatedDate}`, pageW - margin, 34, { align: 'right' });

  drawFooter();

  let y = 55;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 26) {
      doc.addPage();
      drawFooter();
      y = 20;
    }
  };

  const drawSectionTitle = (title: string) => {
    ensureSpace(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(30, 64, 175);
    doc.text(title.toUpperCase(), margin, y);
    y += 2;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.4);
    doc.line(margin, y, pageW - margin, y);
    y += 6;
  };

  // Section 1: Overview Preferences
  drawSectionTitle('Journey Preferences & Travel Style');

  const drawMetaLine = (label: string, value: string) => {
    const safeVal = cleanText(value) || '-';
    const wrapped = doc.splitTextToSize(safeVal, contentW - 46) as string[];
    ensureSpace(wrapped.length * 5 + 3);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(label, margin, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(wrapped, margin + 46, y);
    y += Math.max(6, wrapped.length * 4.8 + 2);
  };

  drawMetaLine('Party Size', `${payload.guests} ${payload.guests === 1 ? 'Guest' : 'Guests'}`);
  drawMetaLine(
    'Total Duration',
    `${totalNights} ${totalNights === 1 ? 'Night' : 'Nights'} / ${totalDays} Days`,
  );
  drawMetaLine(
    'Stay Collection',
    payload.stayTierDescription
      ? `${payload.stayTierName} - ${payload.stayTierDescription}`
      : payload.stayTierName,
  );
  drawMetaLine(
    'Island Mobility',
    payload.transportDescription
      ? `${payload.transportName} - ${payload.transportDescription}`
      : payload.transportName,
  );
  if (payload.vehicleName) {
    drawMetaLine(
      'Tour Vehicle',
      payload.vehicleDescription
        ? `${payload.vehicleName} - ${payload.vehicleDescription}`
        : payload.vehicleName,
    );
  }

  y += 4;

  // Section 2: Day-by-Day Route & Planned Experiences
  drawSectionTitle('Day-by-Day Destinations, Stays & Activities');

  if (payload.stops.length === 0) {
    drawMetaLine('Route', 'Flexible across Sri Lanka - open to specialist recommendations');
  } else {
    let currentDay = 1;
    payload.stops.forEach((stop, idx) => {
      const nights = Math.max(1, stop.nights);
      const endDay = currentDay + nights;
      const dayLabel = `Days ${currentDay}-${endDay}`;
      currentDay = endDay;

      const addressLine = stop.address ? cleanText(stop.address) : '';
      const mapLine = stop.googleMapsUrl ? cleanText(stop.googleMapsUrl) : '';
      const activitiesText =
        stop.activitiesToDo.length > 0
          ? cleanText(stop.activitiesToDo.join(', '))
          : 'Flexible exploration (curated highlights available on request)';
      const planText = stop.customPlanNote ? cleanText(stop.customPlanNote) : '';

      const actWrapped = doc.splitTextToSize(`Activities: ${activitiesText}`, contentW - 10) as string[];
      const planWrapped = planText
        ? (doc.splitTextToSize(`Notes: ${planText}`, contentW - 10) as string[])
        : [];
      const addrWrapped = addressLine
        ? (doc.splitTextToSize(`Location: ${addressLine}`, contentW - 10) as string[])
        : [];
      const mapWrapped = mapLine
        ? (doc.splitTextToSize(`Google Maps: ${mapLine}`, contentW - 10) as string[])
        : [];

      const cardHeight =
        14 +
        addrWrapped.length * 4.4 +
        mapWrapped.length * 4.4 +
        actWrapped.length * 4.5 +
        planWrapped.length * 4.5 +
        6;

      ensureSpace(cardHeight + 4);

      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(margin, y, contentW, cardHeight, 2.5, 2.5, 'FD');

      let cardY = y + 7;

      // Stop Header
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(4, 11, 26);
      const stopTitle = `${idx + 1}. ${cleanText(stop.name)}${
        stop.isGooglePlace ? '  [Google Location]' : ''
      }`;
      doc.text(stopTitle, margin + 5, cardY);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(30, 64, 175);
      doc.text(
        `${dayLabel}  |  ${nights} ${nights === 1 ? 'Night' : 'Nights'}`,
        pageW - margin - 5,
        cardY,
        { align: 'right' },
      );

      cardY += 5.5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);

      if (addrWrapped.length > 0) {
        doc.setTextColor(71, 85, 105);
        doc.text(addrWrapped, margin + 5, cardY);
        cardY += addrWrapped.length * 4.4 + 0.8;
      }

      if (mapWrapped.length > 0) {
        doc.setTextColor(37, 99, 235);
        doc.text(mapWrapped, margin + 5, cardY);
        cardY += mapWrapped.length * 4.4 + 0.8;
      }

      doc.setTextColor(15, 23, 42);
      doc.text(actWrapped, margin + 5, cardY);
      cardY += actWrapped.length * 4.5 + 0.8;

      if (planWrapped.length > 0) {
        doc.setTextColor(51, 65, 85);
        doc.text(planWrapped, margin + 5, cardY);
      }

      y += cardHeight + 4;
    });
  }

  y += 2;

  // Section 3: Concierge Quote Notice (No automatic prices)
  ensureSpace(26);
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(147, 197, 253);
  doc.roundedRect(margin, y, contentW, 22, 3, 3, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 64, 175);
  doc.text('TAILORED QUOTATION & NEXT STEPS', margin + 5, y + 7.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(30, 41, 59);
  const quoteMsg = doc.splitTextToSize(
    'Automatic pricing is not displayed for bespoke itineraries. Share this itinerary via Online Booking, WhatsApp, or Email and our specialist travel agent will contact you as soon as possible with availability and a personalized quote.',
    contentW - 10,
  ) as string[];
  doc.text(quoteMsg, margin + 5, y + 13);

  doc.save(
    `Ceylon-Horizon-Custom-Itinerary-${payload.stops.length}Stops-${totalNights}Nights.pdf`,
  );
}
