/// <reference types="google.maps" />
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  ArrowUpDown,
  Car,
  CheckCircle2,
  Clock,
  Minus,
  Moon,
  Navigation,
  PlaneLanding,
  Plus,
  Route,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { DEFAULT_CATALOG_CONFIG } from '../config/catalogConfig';
import { useCatalog } from '../context/CatalogContext';
import { useCurrency } from '../context/CurrencyContext';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import { calculateTransferFare, formatCurrency } from '../utils/pricingEngine';

function getTomorrowIso(): string {
  const d = new Date(Date.now() + 86_400_000);
  return d.toISOString().slice(0, 10);
}

export interface TransferPoint {
  label: string;
  shortName: string;
  lat: number;
  lng: number;
  isAirport?: boolean;
}

export interface ReservedTransfer {
  pickupLabel: string;
  dropoffLabel: string;
  stopsLabels?: string[];
  vehicleName: string;
  passengers?: number;
  distanceKm: number;
  durationMinutes: number;
  isRoundTrip: boolean;
  isAirportMeetGreet: boolean;
  flightNumber: string;
  pickupDate: string;
  totalUsd: number;
  breakdownSummary?: string;
}

type ComputeRoutesPromise = ReturnType<
  typeof google.maps.routes.Route.computeRoutes
>;

function notifyIfQuotaError(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT')
  ) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
}

function formatDurationMinutes(totalMinutes: number): string {
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

function haversineKm(a: TransferPoint, b: TransferPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function estimateRouteMetrics(
  origin: TransferPoint,
  destination: TransferPoint,
  waypoints: TransferPoint[] = [],
): { distanceKm: number; durationMinutes: number } {
  const chain = [origin, ...waypoints, destination];
  let totalStraightKm = 0;
  for (let i = 0; i < chain.length - 1; i += 1) {
    totalStraightKm += haversineKm(chain[i], chain[i + 1]);
  }
  const roadFactor = 1.32;
  const distanceKm = Math.max(5, Math.round(totalStraightKm * roadFactor * 10) / 10);
  const durationMinutes = Math.max(15, Math.round((distanceKm / 50) * 60));
  return { distanceKm, durationMinutes };
}

/**
 * Headless Routes API calculator (no live map rendered, no map tiles billed).
 * Computes driving distance & duration via Route.computeRoutes().
 */
function RouteMetricsCalculator({
  origin,
  destination,
  waypoints,
  onRouteComputed,
  onRouteStatusChange,
}: {
  origin: TransferPoint;
  destination: TransferPoint;
  waypoints: TransferPoint[];
  onRouteComputed: (details: { distanceKm: number; durationMinutes: number }) => void;
  onRouteStatusChange: (status: { loading: boolean; error: string | null }) => void;
}) {
  const routesLib = useMapsLibrary('routes');
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{
    key: string;
    promise: ComputeRoutesPromise;
  } | null>(null);

  const onRouteComputedRef = useRef(onRouteComputed);
  const onRouteStatusChangeRef = useRef(onRouteStatusChange);

  useEffect(() => {
    onRouteComputedRef.current = onRouteComputed;
    onRouteStatusChangeRef.current = onRouteStatusChange;
  });

  const originLat = origin.lat;
  const originLng = origin.lng;
  const destLat = destination.lat;
  const destLng = destination.lng;
  const waypointsSignature = useMemo(
    () =>
      waypoints
        .map((w) => `${w.lat.toFixed(5)},${w.lng.toFixed(5)}`)
        .join('|'),
    [waypoints],
  );

  useEffect(() => {
    if (!routesLib) return;

    const requestKey = `${originLat.toFixed(5)},${originLng.toFixed(5)}->[${waypointsSignature}]->${destLat.toFixed(5)},${destLng.toFixed(5)}:DRIVING`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: ComputeRoutesPromise;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      const intermediates =
        waypointsSignature.length > 0
          ? waypointsSignature.split('|').map((pair) => {
              const [latStr, lngStr] = pair.split(',');
              return { location: { lat: Number(latStr), lng: Number(lngStr) } };
            })
          : undefined;

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: originLat, lng: originLng },
        destination: { lat: destLat, lng: destLng },
        ...(intermediates ? { intermediates } : {}),
        travelMode: 'DRIVING',
        fields: ['distanceMeters', 'durationMillis'],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onRouteStatusChangeRef.current({ loading: true, error: null });

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;

        const primaryRoute = routes?.[0];
        if (!primaryRoute) {
          onRouteStatusChangeRef.current({
            loading: false,
            error: 'Using estimated road distance.',
          });
          return;
        }

        const distanceKm =
          Math.round(((primaryRoute.distanceMeters ?? 0) / 1000) * 10) / 10;
        const durationMinutes = Math.max(
          10,
          Math.round((primaryRoute.durationMillis ?? 0) / 60000),
        );

        onRouteComputedRef.current({ distanceKm, durationMinutes });
        onRouteStatusChangeRef.current({ loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        notifyIfQuotaError(err);
        console.error('Transfer route computation failed:', err);
        onRouteStatusChangeRef.current({
          loading: false,
          error: 'Using estimated road distance.',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, originLat, originLng, destLat, destLng, waypointsSignature]);

  return null;
}

interface LocalLocationSuggestion {
  id: string;
  title: string;
  subtitle: string;
  lat: number;
  lng: number;
  isAirport?: boolean;
}

function buildLocalLocationCatalog(
  hubs: Array<{
    id: string;
    label: string;
    shortName: string;
    type: string;
    lat: number;
    lng: number;
  }>,
  destinations: Array<{
    id: string;
    name: string;
    region: string;
    category: string;
  }>,
  destinationPricing: Record<string, { lat: number; lng: number }>,
): LocalLocationSuggestion[] {
  const list: LocalLocationSuggestion[] = hubs.map((h) => ({
    id: `hub-${h.id}`,
    title: h.shortName,
    subtitle: h.label,
    lat: h.lat,
    lng: h.lng,
    isAirport: h.type === 'airport',
  }));

  for (const dest of destinations) {
    const exists = list.some(
      (item) => item.title.toLowerCase() === dest.name.toLowerCase(),
    );
    if (exists) continue;
    const coords = destinationPricing[dest.id];
    if (!coords) continue;
    list.push({
      id: `dest-${dest.id}`,
      title: dest.name,
      subtitle: `${dest.name}, ${dest.region} · ${dest.category}`,
      lat: coords.lat,
      lng: coords.lng,
      isAirport: false,
    });
  }

  return list;
}

function matchLocalSuggestions(
  catalogItems: LocalLocationSuggestion[],
  query: string,
): LocalLocationSuggestion[] {
  const q = query.trim().toLowerCase();
  if (!q) return catalogItems.slice(0, 8);
  return catalogItems
    .filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q),
    )
    .slice(0, 10);
}

function buildCustomPointFromText(
  text: string,
  fallbackCoords?: { lat: number; lng: number },
): TransferPoint {
  const cleaned = text.trim();
  const isAirport = cleaned.toLowerCase().includes('airport') || /\b(cmb|hri)\b/i.test(cleaned);
  return {
    label: cleaned,
    shortName: cleaned.split(',')[0].slice(0, 32),
    lat: fallbackCoords?.lat ?? 6.9271,
    lng: fallbackCoords?.lng ?? 79.8612,
    isAirport,
  };
}

function GooglePlaceSearchInner({
  id,
  label,
  placeholder,
  value,
  onChangeText,
  onSelectPoint,
  localItems,
}: {
  id: string;
  label: string;
  placeholder: string;
  value?: string;
  onChangeText?: (text: string) => void;
  onSelectPoint: (pt: TransferPoint) => void;
  localItems: LocalLocationSuggestion[];
}) {
  const placesLib = useMapsLibrary('places');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [internalQuery, setInternalQuery] = useState('');
  const [open, setOpen] = useState(false);

  const isControlled = typeof value === 'string';
  const query = isControlled ? value : internalQuery;

  const { suggestions, isLoading, error, retry, resetSession } =
    useAutocompleteSuggestions(query, ['lk']);

  const localMatches = useMemo(
    () => matchLocalSuggestions(localItems, query),
    [localItems, query],
  );

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const updateQuery = (next: string) => {
    if (isControlled) {
      onChangeText?.(next);
    } else {
      setInternalQuery(next);
    }
  };

  const applySelectedPoint = useCallback(
    (pt: TransferPoint, displayValue: string) => {
      onSelectPoint(pt);
      if (isControlled) {
        onChangeText?.(displayValue);
      } else {
        setInternalQuery('');
      }
      setOpen(false);
      resetSession();
    },
    [onSelectPoint, isControlled, onChangeText, resetSession],
  );

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      const place = suggestion.placePrediction.toPlace();
      try {
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location'],
        });
        if (place.location) {
          const lat = place.location.lat();
          const lng = place.location.lng();
          const title =
            place.displayName ||
            suggestion.placePrediction.text.text ||
            'Custom Sri Lanka Location';
          const formatted = place.formattedAddress || title;
          applySelectedPoint(
            {
              label: formatted,
              shortName: title.split(',')[0],
              lat,
              lng,
              isAirport: title.toLowerCase().includes('airport'),
            },
            title,
          );
        }
      } catch (err: unknown) {
        notifyIfQuotaError(err);
        console.error('Place fetchFields halted:', err);
      }
    },
    [placesLib, applySelectedPoint],
  );

  const showFallbackCatalog = !placesLib || Boolean(error) || (!isLoading && suggestions.length === 0);

  return (
    <div ref={containerRef} className="relative">
      <label htmlFor={id} className="block text-xs font-medium text-slate-300">
        {label}
      </label>
      <div className="relative mt-1.5">
        <Search
          className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-blue-300/80"
          aria-hidden="true"
        />
        <input
          id={id}
          type="text"
          value={query}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            updateQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && query.trim().length >= 2) {
              e.preventDefault();
              if (localMatches.length > 0 && showFallbackCatalog) {
                const top = localMatches[0];
                applySelectedPoint(
                  {
                    label: top.subtitle,
                    shortName: top.title,
                    lat: top.lat,
                    lng: top.lng,
                    isAirport: top.isAirport,
                  },
                  top.subtitle,
                );
              } else {
                applySelectedPoint(buildCustomPointFromText(query), query.trim());
              }
            }
          }}
          placeholder={placeholder}
          className="w-full rounded-xl border border-white/15 bg-[#040B1A]/80 py-2.5 pr-9 pl-10 text-sm text-white placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              updateQuery('');
              resetSession();
            }}
            aria-label={`Clear ${label}`}
            className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {open && (query.trim().length >= 1 || localMatches.length > 0) && (
        <div className="glass-panel absolute right-0 left-0 z-30 mt-1.5 max-h-60 overflow-y-auto rounded-xl border border-white/15 bg-[#06122B] p-1.5 shadow-2xl">
          {query.trim().length >= 2 && isLoading && (
            <p className="px-3 py-2 text-xs text-slate-300">Searching Google Maps places...</p>
          )}
          {query.trim().length >= 2 && error && (
            <div className="flex items-center justify-between border-b border-white/10 px-3 py-2 text-[11px] text-amber-200">
              <span>Live Google search unavailable — showing quick Sri Lanka locations.</span>
              <button
                type="button"
                onClick={retry}
                className="font-medium text-blue-300 underline cursor-pointer shrink-0 ml-2"
              >
                Retry
              </button>
            </div>
          )}
          {suggestions.map((suggestion) => {
            const pred = suggestion.placePrediction;
            if (!pred) return null;
            return (
              <button
                key={pred.placeId || pred.text.text}
                type="button"
                onClick={() => void handleSelectSuggestion(suggestion)}
                className="flex w-full items-start rounded-lg px-3 py-2 text-left text-xs text-slate-200 transition-colors hover:bg-blue-600/30 hover:text-white cursor-pointer"
              >
                {pred.text.text}
              </button>
            );
          })}
          {showFallbackCatalog &&
            localMatches.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  applySelectedPoint(
                    {
                      label: item.subtitle,
                      shortName: item.title,
                      lat: item.lat,
                      lng: item.lng,
                      isAirport: item.isAirport,
                    },
                    item.subtitle,
                  )
                }
                className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs text-slate-200 transition-colors hover:bg-blue-600/30 hover:text-white cursor-pointer"
              >
                <span className="truncate font-medium text-white">{item.title}</span>
                <span className="truncate text-[11px] text-slate-400">{item.subtitle}</span>
              </button>
            ))}
          {query.trim().length >= 2 && (
            <button
              type="button"
              onClick={() => applySelectedPoint(buildCustomPointFromText(query), query.trim())}
              className="mt-1 flex w-full items-center gap-1.5 rounded-lg border-t border-white/10 px-3 py-2 text-left text-xs font-medium text-blue-200 hover:bg-blue-600/25 cursor-pointer"
            >
              <Navigation className="h-3.5 w-3.5 shrink-0 text-blue-300" aria-hidden="true" />
              <span>Use “{query.trim()}”</span>
            </button>
          )}
          {!isLoading && !error && suggestions.length > 0 && (
            <p className="px-3 pt-1.5 pb-1 text-right text-[10px] text-slate-400">
              Powered by Google
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function LocalPlaceSearchInput({
  id,
  label,
  placeholder,
  value,
  onChangeText,
  onSelectPoint,
  localItems,
}: {
  id: string;
  label: string;
  placeholder: string;
  value?: string;
  onChangeText?: (text: string) => void;
  onSelectPoint: (pt: TransferPoint) => void;
  localItems: LocalLocationSuggestion[];
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [internalQuery, setInternalQuery] = useState('');
  const [open, setOpen] = useState(false);

  const isControlled = typeof value === 'string';
  const query = isControlled ? value : internalQuery;

  const matches = useMemo(
    () => matchLocalSuggestions(localItems, query),
    [localItems, query],
  );

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const updateQuery = (next: string) => {
    if (isControlled) {
      onChangeText?.(next);
    } else {
      setInternalQuery(next);
    }
  };

  const applySelection = (pt: TransferPoint, displayValue: string) => {
    onSelectPoint(pt);
    if (isControlled) {
      onChangeText?.(displayValue);
    } else {
      setInternalQuery('');
    }
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <label htmlFor={id} className="block text-xs font-medium text-slate-300">
        {label}
      </label>
      <div className="relative mt-1.5">
        <Search
          className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-blue-300/80"
          aria-hidden="true"
        />
        <input
          id={id}
          type="text"
          value={query}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            updateQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && query.trim().length >= 2) {
              e.preventDefault();
              if (matches.length > 0) {
                const top = matches[0];
                applySelection(
                  {
                    label: top.subtitle,
                    shortName: top.title,
                    lat: top.lat,
                    lng: top.lng,
                    isAirport: top.isAirport,
                  },
                  top.subtitle,
                );
              } else {
                applySelection(buildCustomPointFromText(query), query.trim());
              }
            }
          }}
          placeholder={placeholder}
          className="w-full rounded-xl border border-white/15 bg-[#040B1A]/80 py-2.5 pr-9 pl-10 text-sm text-white placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
        />
        {query && (
          <button
            type="button"
            onClick={() => updateQuery('')}
            aria-label={`Clear ${label}`}
            className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {open && (
        <div className="glass-panel absolute right-0 left-0 z-30 mt-1.5 max-h-60 overflow-y-auto rounded-xl border border-white/15 bg-[#06122B] p-1.5 shadow-2xl">
          {matches.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                applySelection(
                  {
                    label: item.subtitle,
                    shortName: item.title,
                    lat: item.lat,
                    lng: item.lng,
                    isAirport: item.isAirport,
                  },
                  item.subtitle,
                )
              }
              className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs text-slate-200 transition-colors hover:bg-blue-600/30 hover:text-white cursor-pointer"
            >
              <span className="truncate font-medium text-white">{item.title}</span>
              <span className="truncate text-[11px] text-slate-400">{item.subtitle}</span>
            </button>
          ))}
          {query.trim().length >= 2 && (
            <button
              type="button"
              onClick={() => applySelection(buildCustomPointFromText(query), query.trim())}
              className="mt-1 flex w-full items-center gap-1.5 rounded-lg border-t border-white/10 px-3 py-2 text-left text-xs font-medium text-blue-200 hover:bg-blue-600/25 cursor-pointer"
            >
              <Navigation className="h-3.5 w-3.5 shrink-0 text-blue-300" aria-hidden="true" />
              <span>Use “{query.trim()}”</span>
            </button>
          )}
          {matches.length === 0 && query.trim().length < 2 && (
            <p className="px-3 py-2 text-xs text-slate-400">
              Start typing a Sri Lanka city, airport, or hotel name.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Always-visible location finder input (no live map).
 * Uses live Google Places Autocomplete (New) when Maps API key is active,
 * and seamlessly searches the app's configured Sri Lanka locations otherwise.
 */
export function GooglePlaceSearchInput({
  id,
  label,
  placeholder,
  hasMapsKey,
  value,
  onChangeText,
  onSelectPoint,
}: {
  id: string;
  label: string;
  placeholder: string;
  hasMapsKey: boolean;
  value?: string;
  onChangeText?: (text: string) => void;
  onSelectPoint: (pt: TransferPoint) => void;
}) {
  const { catalog, destinations } = useCatalog();
  const localItems = useMemo(
    () =>
      buildLocalLocationCatalog(
        catalog.transfer.presetHubs.length > 0
          ? catalog.transfer.presetHubs
          : DEFAULT_CATALOG_CONFIG.transfer.presetHubs,
        destinations,
        catalog.tourBuilder.destinationPricing,
      ),
    [catalog.transfer.presetHubs, catalog.tourBuilder.destinationPricing, destinations],
  );

  if (hasMapsKey) {
    return (
      <GooglePlaceSearchInner
        id={id}
        label={label}
        placeholder={placeholder}
        value={value}
        onChangeText={onChangeText}
        onSelectPoint={onSelectPoint}
        localItems={localItems}
      />
    );
  }

  return (
    <LocalPlaceSearchInput
      id={id}
      label={label}
      placeholder={placeholder}
      value={value}
      onChangeText={onChangeText}
      onSelectPoint={onSelectPoint}
      localItems={localItems}
    />
  );
}

export function TransferBookingSection({
  embedded = false,
  hasMapsKey,
  onReserveTransfer,
  onBookTransferOnline,
  reservedTransfer,
}: {
  embedded?: boolean;
  hasMapsKey: boolean;
  onReserveTransfer: (transfer: ReservedTransfer) => void;
  onBookTransferOnline?: (transfer: ReservedTransfer) => void;
  reservedTransfer: ReservedTransfer | null;
}) {
  const { catalog } = useCatalog();
  const { currency, formatMoney } = useCurrency();
  const hubs =
    catalog.transfer.presetHubs.length >= 4
      ? catalog.transfer.presetHubs
      : DEFAULT_CATALOG_CONFIG.transfer.presetHubs;
  const vehicles =
    catalog.transfer.vehicles.length > 0
      ? catalog.transfer.vehicles
      : DEFAULT_CATALOG_CONFIG.transfer.vehicles;

  const [origin, setOrigin] = useState<TransferPoint>(() => ({
    label: hubs[0].label,
    shortName: hubs[0].shortName,
    lat: hubs[0].lat,
    lng: hubs[0].lng,
    isAirport: hubs[0].type === 'airport',
  }));

  const [destination, setDestination] = useState<TransferPoint>(() => ({
    label: hubs[3].label,
    shortName: hubs[3].shortName,
    lat: hubs[3].lat,
    lng: hubs[3].lng,
    isAirport: hubs[3].type === 'airport',
  }));

  const [waypoints, setWaypoints] = useState<TransferPoint[]>([]);
  const [vehicleId, setVehicleId] = useState<string>(vehicles[1]?.id ?? vehicles[0].id);
  const [passengers, setPassengers] = useState<number>(2);
  const [isAirportMeetGreet, setIsAirportMeetGreet] = useState<boolean>(true);
  const [isRoundTrip, setIsRoundTrip] = useState<boolean>(false);
  const [isNightTransfer, setIsNightTransfer] = useState<boolean>(false);
  const [includeTolls, setIncludeTolls] = useState<boolean>(false);
  const [waitingHours, setWaitingHours] = useState<number>(0);
  const [flightNumber, setFlightNumber] = useState<string>('');
  const [pickupDate, setPickupDate] = useState<string>(() => getTomorrowIso());

  const [routeMetrics, setRouteMetrics] = useState<{
    distanceKm: number;
    durationMinutes: number;
  }>(() => estimateRouteMetrics(origin, destination, []));
  const [routeStatus, setRouteStatus] = useState<{
    loading: boolean;
    error: string | null;
  }>({
    loading: false,
    error: null,
  });

  // Immediately update estimated distance/time whenever pickup, drop-off, or stops change
  useEffect(() => {
    setRouteMetrics(estimateRouteMetrics(origin, destination, waypoints));
  }, [origin, destination, waypoints]);

  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.id === vehicleId) ?? vehicles[0],
    [vehicles, vehicleId],
  );

  const isDateBlocked = Boolean(
    pickupDate && selectedVehicle.blockedDates?.includes(pickupDate),
  );
  const exceedsCapacity = passengers > selectedVehicle.seats;

  const fare = useMemo(
    () =>
      calculateTransferFare({
        distanceKm: routeMetrics.distanceKm,
        vehicle: selectedVehicle,
        isAirportPickup: isAirportMeetGreet,
        isRoundTrip,
        roundTripDiscountRate: catalog.transfer.roundTripDiscountRate,
        extraStopsCount: waypoints.length,
        waitingHours,
        isNightTransfer,
        includeTolls,
      }),
    [
      routeMetrics.distanceKm,
      selectedVehicle,
      isAirportMeetGreet,
      isRoundTrip,
      catalog.transfer.roundTripDiscountRate,
      waypoints.length,
      waitingHours,
      isNightTransfer,
      includeTolls,
    ],
  );

  const handleSwapEndpoints = () => {
    const prevOrigin = origin;
    setOrigin(destination);
    setDestination(prevOrigin);
  };

  const handleHubSelect = (target: 'origin' | 'destination', hubId: string) => {
    const hub = hubs.find((h) => h.id === hubId);
    if (!hub) return;
    const pt: TransferPoint = {
      label: hub.label,
      shortName: hub.shortName,
      lat: hub.lat,
      lng: hub.lng,
      isAirport: hub.type === 'airport',
    };
    if (target === 'origin') {
      setOrigin(pt);
      if (hub.type === 'airport') setIsAirportMeetGreet(true);
    } else {
      setDestination(pt);
    }
  };

  const handleAddWaypoint = (pt: TransferPoint) => {
    setWaypoints((prev) => {
      if (prev.length >= 4) return prev;
      if (prev.some((w) => w.shortName === pt.shortName)) return prev;
      return [...prev, pt];
    });
  };

  const buildTransferPayload = (): ReservedTransfer => {
    const breakdownParts = [
      `Base $${fare.baseFareUsd}`,
      `Distance ${fare.distanceKm}km $${fare.distanceChargeUsd}`,
      fare.extraStopsUsd > 0 ? `Stops $${fare.extraStopsUsd}` : '',
      fare.waitingChargeUsd > 0 ? `Waiting $${fare.waitingChargeUsd}` : '',
      fare.tollFeeUsd > 0 ? `Tolls $${fare.tollFeeUsd}` : '',
      fare.nightSurchargeUsd > 0 ? `Night $${fare.nightSurchargeUsd}` : '',
      fare.airportMeetGreetUsd > 0 ? `Meet & Greet $${fare.airportMeetGreetUsd}` : '',
      fare.roundTripDiscountUsd > 0 ? `Return -$${fare.roundTripDiscountUsd}` : '',
    ].filter(Boolean);

    return {
      pickupLabel: origin.shortName,
      dropoffLabel: destination.shortName,
      stopsLabels: waypoints.map((w) => w.shortName),
      vehicleName: selectedVehicle.name,
      passengers,
      distanceKm: fare.distanceKm,
      durationMinutes: routeMetrics.durationMinutes,
      isRoundTrip,
      isAirportMeetGreet,
      flightNumber: flightNumber.trim() || 'Private Arrival',
      pickupDate,
      totalUsd: fare.totalUsd,
      breakdownSummary: breakdownParts.join(' · '),
    };
  };

  const handleConfirmTransfer = () => {
    if (isDateBlocked || exceedsCapacity) return;
    onReserveTransfer(buildTransferPayload());
  };

  const handleBookOnline = () => {
    if (isDateBlocked || exceedsCapacity) return;
    const payload = buildTransferPayload();
    if (onBookTransferOnline) {
      onBookTransferOnline(payload);
    } else {
      onReserveTransfer(payload);
    }
  };

  const innerContent = (
    <>
      {!embedded ? (
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-blue-300/90">
              Private Chauffeur & Airport Transfers
            </p>
            <h2
              className="mt-3 font-display font-medium tracking-tight text-white"
              style={{ fontSize: 'clamp(2rem, 3.6vw, 3.25rem)', textWrap: 'balance' }}
            >
              Direct Airport & Inter-City Dispatch
            </h2>
            <p className="mt-4 text-base leading-relaxed text-slate-300">
              Select a Sri Lankan airport or coastal hub—or search any hotel address and add scenic
              en-route stops—to compute real road distance in kilometers, travel duration, and an
              instant chauffeur fare.
            </p>
          </div>

          <div className="glass-surface flex items-center gap-6 rounded-2xl px-5 py-3.5 text-xs text-slate-300">
            <div>
              <p className="text-slate-400">Live Distance</p>
              <p className="mt-0.5 font-mono text-base font-medium tabular-nums text-white">
                {fare.distanceKm.toFixed(1)} km
              </p>
            </div>
            <div className="h-8 w-px bg-white/10" aria-hidden="true" />
            <div>
              <p className="text-slate-400">Est. Drive</p>
              <p className="mt-0.5 font-mono text-base font-medium tabular-nums text-white">
                {formatDurationMinutes(routeMetrics.durationMinutes)}
              </p>
            </div>
            <div className="h-8 w-px bg-white/10" aria-hidden="true" />
            <div>
              <p className="text-slate-400">Estimated Fare</p>
              <p className="mt-0.5 font-mono text-base font-medium tabular-nums text-blue-300">
                {currency === 'USD' ? formatCurrency(fare.totalUsd) : formatMoney(fare.totalUsd)}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h3 className="font-display text-2xl font-medium text-white sm:text-3xl">
              Airport & Inter-City Transfer Dispatch
            </h3>
            <p className="mt-1 text-sm text-slate-300">
              Select pickup, optional stops, and drop-off points to compute estimated road KM &amp; fare.
            </p>
          </div>

          <div className="glass-surface flex items-center gap-5 self-start rounded-2xl px-5 py-3 text-xs text-slate-300 sm:self-auto">
            <div>
              <p className="text-slate-400">Distance</p>
              <p className="mt-0.5 font-mono text-sm font-medium tabular-nums text-white">
                {fare.distanceKm.toFixed(1)} km
              </p>
            </div>
            <div className="h-7 w-px bg-white/10" aria-hidden="true" />
            <div>
              <p className="text-slate-400">Drive</p>
              <p className="mt-0.5 font-mono text-sm font-medium tabular-nums text-white">
                {formatDurationMinutes(routeMetrics.durationMinutes)}
              </p>
            </div>
            <div className="h-7 w-px bg-white/10" aria-hidden="true" />
            <div>
              <p className="text-slate-400">Est. Fare</p>
              <p className="mt-0.5 font-mono text-sm font-medium tabular-nums text-blue-300">
                {currency === 'USD' ? formatCurrency(fare.totalUsd) : formatMoney(fare.totalUsd)}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className={`${embedded ? 'mt-6' : 'mt-12'} grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12`}>
        {/* Left Panel: Route & Vehicle Controls */}
        <div className="glass-panel flex flex-col justify-between rounded-3xl p-6 sm:p-7 lg:col-span-5">
          <div className="space-y-5">
            {/* Origin selector */}
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-blue-200/90">
                  Quick Pickup Hubs
                </span>
                <button
                  type="button"
                  onClick={handleSwapEndpoints}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 transition-colors hover:text-white cursor-pointer"
                >
                  <ArrowUpDown className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />
                  <span>Swap</span>
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {hubs.slice(0, 5).map((hub) => {
                  const active = origin.shortName === hub.shortName;
                  return (
                    <button
                      key={`orig-${hub.id}`}
                      type="button"
                      onClick={() => handleHubSelect('origin', hub.id)}
                      className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'border-blue-400/50 bg-blue-600/35 text-white'
                          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      {hub.shortName}
                    </button>
                  );
                })}
              </div>
              <div className="mt-3">
                <GooglePlaceSearchInput
                  id="transfer-origin-search"
                  label={
                    hasMapsKey
                      ? 'Search pickup location (Google Maps)'
                      : 'Search or type pickup location'
                  }
                  placeholder={`Current: ${origin.shortName} — search airport, city, or hotel...`}
                  hasMapsKey={hasMapsKey}
                  onSelectPoint={(pt) => {
                    setOrigin(pt);
                    if (pt.isAirport) setIsAirportMeetGreet(true);
                  }}
                />
              </div>
            </div>

            {/* Destination selector */}
            <div className="border-t border-white/10 pt-4">
              <span className="text-xs font-medium text-blue-200/90">
                Quick Drop-off Regions
              </span>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {hubs.slice(2, 10).map((hub) => {
                  const active = destination.shortName === hub.shortName;
                  return (
                    <button
                      key={`dest-${hub.id}`}
                      type="button"
                      onClick={() => handleHubSelect('destination', hub.id)}
                      className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'border-blue-400/50 bg-blue-600/35 text-white'
                          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      {hub.shortName}
                    </button>
                  );
                })}
              </div>
              <div className="mt-3">
                <GooglePlaceSearchInput
                  id="transfer-dest-search"
                  label={
                    hasMapsKey
                      ? 'Search drop-off location (Google Maps)'
                      : 'Search or type drop-off location'
                  }
                  placeholder={`Current: ${destination.shortName} — search hotel, city, or coast...`}
                  hasMapsKey={hasMapsKey}
                  onSelectPoint={setDestination}
                />
              </div>
            </div>

            {/* Optional Multi-Stop Waypoints */}
            <div className="border-t border-white/10 pt-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-200/90">
                  <Route className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>En-Route Stops (Optional · max 4)</span>
                </span>
                {selectedVehicle.extraStopFeeUsd ? (
                  <span className="font-mono text-[11px] text-slate-400">
                    +${selectedVehicle.extraStopFeeUsd}/stop
                  </span>
                ) : null}
              </div>

              {waypoints.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {waypoints.map((wp, idx) => (
                    <span
                      key={`${wp.shortName}-${idx}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-400/40 bg-blue-600/20 px-2.5 py-1 text-xs text-blue-100"
                    >
                      <span className="font-mono text-[10px] text-blue-300">#{idx + 1}</span>
                      <span>{wp.shortName}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setWaypoints((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={`Remove stop ${wp.shortName}`}
                        className="text-blue-200 hover:text-white cursor-pointer"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {waypoints.length < 4 && (
                <div className="mt-2 space-y-2">
                  <GooglePlaceSearchInput
                    id="transfer-waypoint-search"
                    label={
                      hasMapsKey
                        ? 'Add en-route stop (Google Maps)'
                        : 'Add en-route stop'
                    }
                    placeholder="Search stop (e.g. Kandy, Sigiriya, Ella)..."
                    hasMapsKey={hasMapsKey}
                    onSelectPoint={handleAddWaypoint}
                  />
                  <div className="flex flex-wrap gap-1">
                    {hubs.slice(1, 6).map((hub) => (
                      <button
                        key={`wp-${hub.id}`}
                        type="button"
                        onClick={() =>
                          handleAddWaypoint({
                            label: hub.label,
                            shortName: hub.shortName,
                            lat: hub.lat,
                            lng: hub.lng,
                          })
                        }
                        className="rounded-md border border-white/10 bg-white/[0.02] px-2 py-1 text-[11px] text-slate-300 hover:border-blue-400/40 hover:text-white cursor-pointer"
                      >
                        + {hub.shortName}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Vehicle selection */}
            <div className="border-t border-white/10 pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-blue-200/90">
                  Fleet Class
                </span>
                <div className="flex items-center gap-2">
                  <Users className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  <span className="text-xs text-slate-300">Passengers:</span>
                  <div className="flex items-center gap-1 rounded-lg border border-white/15 bg-[#040B1A] px-1.5 py-0.5">
                    <button
                      type="button"
                      onClick={() => setPassengers((p) => Math.max(1, p - 1))}
                      aria-label="Decrease transfer passengers"
                      className="text-slate-300 hover:text-white cursor-pointer"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-5 text-center font-mono text-xs text-white">
                      {passengers}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPassengers((p) => Math.min(20, p + 1))}
                      aria-label="Increase transfer passengers"
                      className="text-slate-300 hover:text-white cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="mt-2.5 space-y-2">
                {vehicles.map((veh) => {
                  const active = veh.id === selectedVehicle.id;
                  const tooSmall = passengers > veh.seats;
                  return (
                    <button
                      key={veh.id}
                      type="button"
                      onClick={() => setVehicleId(veh.id)}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-all duration-150 cursor-pointer ${
                        active
                          ? 'border-blue-400/50 bg-blue-900/40'
                          : 'border-white/10 bg-white/[0.03] hover:border-white/20'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Car className="h-4 w-4 shrink-0 text-blue-300" aria-hidden="true" />
                          <span className="text-sm font-medium text-white">
                            {veh.name}
                          </span>
                          {tooSmall && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-200">
                              Max {veh.seats} pax
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-400">
                          {veh.category} · {veh.seats} seats · {veh.luggage} suitcases
                        </p>
                      </div>
                      <span className="font-mono text-xs tabular-nums text-blue-200 shrink-0">
                        ${veh.perKmUsd.toFixed(2)}/km
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Date, Flight & Waiting Hours */}
            <div className="grid grid-cols-1 gap-3 border-t border-white/10 pt-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="transfer-date"
                  className="block text-xs font-medium text-slate-300"
                >
                  Pickup Date
                </label>
                <input
                  id="transfer-date"
                  type="date"
                  value={pickupDate}
                  onChange={(e) => setPickupDate(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3 py-2 text-xs text-white focus:border-blue-400 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="transfer-flight"
                  className="block text-xs font-medium text-slate-300"
                >
                  Flight / Notes
                </label>
                <input
                  id="transfer-flight"
                  type="text"
                  value={flightNumber}
                  onChange={(e) => setFlightNumber(e.target.value)}
                  placeholder="Flight no. (optional)"
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-blue-400 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="transfer-wait"
                  className="block text-xs font-medium text-slate-300"
                >
                  Extra Waiting (hrs)
                </label>
                <input
                  id="transfer-wait"
                  type="number"
                  min={0}
                  max={12}
                  step={0.5}
                  value={waitingHours}
                  onChange={(e) => setWaitingHours(Math.max(0, Number(e.target.value) || 0))}
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#040B1A]/80 px-3 py-2 text-xs text-white focus:border-blue-400 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setIsAirportMeetGreet((v) => !v)}
                aria-pressed={isAirportMeetGreet}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  isAirportMeetGreet
                    ? 'border-blue-400/50 bg-blue-600/30 text-white'
                    : 'border-white/15 bg-white/[0.03] text-slate-300'
                }`}
              >
                <PlaneLanding className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />
                <span>Meet & Greet (+${selectedVehicle.airportMeetGreetUsd})</span>
              </button>

              <button
                type="button"
                onClick={() => setIsRoundTrip((v) => !v)}
                aria-pressed={isRoundTrip}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  isRoundTrip
                    ? 'border-blue-400/50 bg-blue-600/30 text-white'
                    : 'border-white/15 bg-white/[0.03] text-slate-300'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />
                <span>
                  Return (-{Math.round(catalog.transfer.roundTripDiscountRate * 100)}%)
                </span>
              </button>

              <button
                type="button"
                onClick={() => setIsNightTransfer((v) => !v)}
                aria-pressed={isNightTransfer}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  isNightTransfer
                    ? 'border-blue-400/50 bg-blue-600/30 text-white'
                    : 'border-white/15 bg-white/[0.03] text-slate-300'
                }`}
              >
                <Moon className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />
                <span>Night 10PM–5AM (+{selectedVehicle.nightSurchargePercent ?? 15}%)</span>
              </button>

              <button
                type="button"
                onClick={() => setIncludeTolls((v) => !v)}
                aria-pressed={includeTolls}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  includeTolls
                    ? 'border-blue-400/50 bg-blue-600/30 text-white'
                    : 'border-white/15 bg-white/[0.03] text-slate-300'
                }`}
              >
                <span>Expressway Tolls (+${selectedVehicle.tollFeeUsd ?? 10})</span>
              </button>
            </div>

            {(isDateBlocked || exceedsCapacity) && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-amber-400/35 bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-100"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
                <span>
                  {isDateBlocked
                    ? `${selectedVehicle.name} is unavailable on ${pickupDate}. Select another fleet vehicle or date.`
                    : `${selectedVehicle.name} accommodates up to ${selectedVehicle.seats} passengers. Select a larger vehicle class.`}
                </span>
              </div>
            )}
          </div>

          {/* Fare Summary & CTA */}
          <div className="mt-6 border-t border-white/10 pt-5">
            <div className="space-y-1.5 text-xs text-slate-300">
              <div className="flex justify-between">
                <span>Base Dispatch ({isRoundTrip ? 'Round-Trip' : 'One-Way'})</span>
                <span className="font-mono tabular-nums text-slate-100">
                  {formatCurrency(fare.baseFareUsd)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>
                  Distance Charge ({fare.distanceKm} km × ${selectedVehicle.perKmUsd.toFixed(2)})
                </span>
                <span className="font-mono tabular-nums text-slate-100">
                  {formatCurrency(fare.distanceChargeUsd)}
                </span>
              </div>
              {fare.extraStopsUsd > 0 && (
                <div className="flex justify-between">
                  <span>Extra Route Stops ({waypoints.length})</span>
                  <span className="font-mono tabular-nums text-slate-100">
                    {formatCurrency(fare.extraStopsUsd)}
                  </span>
                </div>
              )}
              {fare.waitingChargeUsd > 0 && (
                <div className="flex justify-between">
                  <span>Waiting Hours ({waitingHours} hrs)</span>
                  <span className="font-mono tabular-nums text-slate-100">
                    {formatCurrency(fare.waitingChargeUsd)}
                  </span>
                </div>
              )}
              {fare.tollFeeUsd > 0 && (
                <div className="flex justify-between">
                  <span>Expressway Toll Provision</span>
                  <span className="font-mono tabular-nums text-slate-100">
                    {formatCurrency(fare.tollFeeUsd)}
                  </span>
                </div>
              )}
              {fare.airportMeetGreetUsd > 0 && (
                <div className="flex justify-between">
                  <span>Airport Terminal Concierge</span>
                  <span className="font-mono tabular-nums text-slate-100">
                    {formatCurrency(fare.airportMeetGreetUsd)}
                  </span>
                </div>
              )}
              {fare.nightSurchargeUsd > 0 && (
                <div className="flex justify-between">
                  <span>Night Surcharge ({selectedVehicle.nightSurchargePercent ?? 15}%)</span>
                  <span className="font-mono tabular-nums text-slate-100">
                    {formatCurrency(fare.nightSurchargeUsd)}
                  </span>
                </div>
              )}
              {fare.minFareApplied && (
                <div className="flex justify-between text-blue-200">
                  <span>Minimum Fleet Dispatch Applied</span>
                  <span className="font-mono tabular-nums">
                    ${selectedVehicle.minFareUsd ?? 0}
                  </span>
                </div>
              )}
              {fare.roundTripDiscountUsd > 0 && (
                <div className="flex justify-between text-blue-300">
                  <span>Return Transfer Privilege</span>
                  <span className="font-mono tabular-nums">
                    -{formatCurrency(fare.roundTripDiscountUsd)}
                  </span>
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] text-slate-400">Guaranteed Fixed Fare</p>
                <p className="font-mono text-2xl font-medium tabular-nums text-white">
                  {formatCurrency(fare.totalUsd)}
                  {currency !== 'USD' && (
                    <span className="ml-2 text-xs text-blue-200">
                      (≈ {formatMoney(fare.totalUsd)})
                    </span>
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isDateBlocked || exceedsCapacity}
                  onClick={handleConfirmTransfer}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                >
                  {reservedTransfer ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />
                      <span>Update Dossier</span>
                    </>
                  ) : (
                    <span>Attach to Trip</span>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isDateBlocked || exceedsCapacity}
                  onClick={handleBookOnline}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-medium text-white shadow-[0_6px_22px_rgba(37,99,235,0.45)] transition-all duration-150 hover:bg-blue-500 active:scale-[0.99] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                >
                  <span>Book Transfer Online</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right Panel: Route Summary, Timeline & Vehicle Dossier */}
        <div className="glass-panel flex flex-col justify-between overflow-hidden rounded-3xl lg:col-span-7">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-6 py-4 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-slate-200">
                <Navigation className="h-4 w-4 text-blue-300" aria-hidden="true" />
                <span className="font-medium text-white">{origin.shortName}</span>
                {waypoints.map((wp, idx) => (
                  <span key={`${wp.shortName}-${idx}`} className="inline-flex items-center gap-1.5">
                    <span className="text-blue-400">→</span>
                    <span className="text-blue-200">{wp.shortName}</span>
                  </span>
                ))}
                <span className="text-blue-400">→</span>
                <span className="font-medium text-white">{destination.shortName}</span>
              </div>
              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-blue-200">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                {routeStatus.loading
                  ? 'Calculating road KM...'
                  : `${fare.distanceKm} km · ${formatDurationMinutes(routeMetrics.durationMinutes)}`}
              </span>
            </div>
            {hasMapsKey && (
              <RouteMetricsCalculator
                origin={origin}
                destination={destination}
                waypoints={waypoints}
                onRouteComputed={setRouteMetrics}
                onRouteStatusChange={setRouteStatus}
              />
            )}

            <div className="space-y-6 p-6 sm:p-7">
              {/* Route Timeline */}
              <div>
                <p className="text-xs font-medium text-blue-200/90">Transfer Route Itinerary</p>
                <ol className="mt-4 space-y-4">
                  <li className="flex items-start gap-3.5">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white">
                      A
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs text-slate-400">Pickup Point</p>
                      <p className="text-sm font-medium text-white">{origin.label}</p>
                    </div>
                  </li>
                  {waypoints.map((wp, idx) => (
                    <li key={`tl-${wp.shortName}-${idx}`} className="flex items-start gap-3.5">
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-500/90 text-xs font-semibold text-[#040B1A]">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs text-amber-200/80">En-Route Stop {idx + 1}</p>
                        <p className="text-sm font-medium text-slate-100">{wp.label}</p>
                      </div>
                    </li>
                  ))}
                  <li className="flex items-start gap-3.5">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-blue-400/50 bg-[#0F172A] text-xs font-semibold text-blue-200">
                      B
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs text-slate-400">Drop-off Point</p>
                      <p className="text-sm font-medium text-white">{destination.label}</p>
                    </div>
                  </li>
                </ol>
              </div>

              {/* Key Journey Metrics */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                  <p className="text-[11px] text-slate-400">Estimated Distance</p>
                  <p className="mt-1 font-mono text-xl font-medium tabular-nums text-white">
                    {fare.distanceKm.toFixed(1)} km
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {isRoundTrip ? 'Round-trip total' : 'Direct one-way'}
                  </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                  <p className="text-[11px] text-slate-400">Estimated Drive</p>
                  <p className="mt-1 font-mono text-xl font-medium tabular-nums text-white">
                    {formatDurationMinutes(routeMetrics.durationMinutes)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Private chauffeur pace
                  </p>
                </div>
                <div className="rounded-2xl border border-blue-400/25 bg-blue-950/30 p-4">
                  <p className="text-[11px] text-blue-200/80">Fixed Fare Estimate</p>
                  <p className="mt-1 font-mono text-xl font-medium tabular-nums text-white">
                    {formatCurrency(fare.totalUsd)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-blue-200/75">
                    {selectedVehicle.name}
                  </p>
                </div>
              </div>

              {/* Selected Vehicle & Amenities */}
              <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-blue-200/90">Selected Vehicle Class</p>
                    <p className="mt-0.5 text-base font-medium text-white">
                      {selectedVehicle.name}
                    </p>
                  </div>
                  <span className="font-mono text-xs text-slate-300">
                    Up to {selectedVehicle.seats} seats · {selectedVehicle.luggage} bags
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-300">
                  {selectedVehicle.description}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {selectedVehicle.amenities.map((amenity) => (
                    <span
                      key={amenity}
                      className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-slate-200"
                    >
                      {amenity}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {reservedTransfer && (
            <div className="border-t border-blue-400/25 bg-blue-950/40 px-6 py-3.5 text-xs text-blue-100 flex flex-wrap items-center justify-between gap-2">
              <span>
                Transfer attached: <strong>{reservedTransfer.pickupLabel}</strong> to{' '}
                <strong>{reservedTransfer.dropoffLabel}</strong> ({reservedTransfer.vehicleName})
              </span>
              <span className="font-mono tabular-nums text-blue-200">
                {formatCurrency(reservedTransfer.totalUsd)}
              </span>
            </div>
          )}
        </div>
      </div>
    </>
  );

  if (embedded) {
    return <div id="transfers">{innerContent}</div>;
  }

  return (
    <section
      id="transfers"
      className="relative border-t border-white/10 bg-gradient-to-b from-[#040B1A] via-[#06142E] to-[#040B1A] py-24 sm:py-32"
    >
      <div aria-hidden="true" className="royal-ambient-glow pointer-events-none absolute inset-0" />
      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">{innerContent}</div>
    </section>
  );
}
