import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Crosshair,
  Database,
  Loader2,
  Minus,
  Plane,
  Plus,
  Radar,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import type { Airport, Flight } from '../db/models';
import {
  type OpenSkyAircraftState,
  type OpenSkyAuthStatus,
  type OpenSkyDataSource,
  type OpenSkyDiagnosticsSummary,
  type OpenSkyStatesResponse,
  createDemoFallbackStates,
  fetchOpenSkyAuthStatus,
  fetchOpenSkyStates,
  runOpenSkyDiagnostics,
} from '../lib/openskyApi';
import { formatUtcShort } from '../lib/format';

interface LiveFlightMapProps {
  airports: Airport[];
  flights: Flight[];
  autoRefreshIntervalMs?: number;
}

type MapCorridorId = 'global' | 'europe' | 'zurich' | 'london' | 'mumbai';
type OperationalCategory = 'NORMAL' | 'DELAYED' | 'DISRUPTED' | 'UNMATCHED';

interface CorridorPreset {
  id: MapCorridorId;
  label: string;
  bounds: { lamin: number; lomin: number; lamax: number; lomax: number };
  query?: { lamin: string; lomin: string; lamax: string; lomax: string };
}

const CORRIDOR_PRESETS: CorridorPreset[] = [
  {
    id: 'global',
    label: 'Global Network',
    bounds: { lamin: -55, lomin: -135, lamax: 72, lomax: 155 },
  },
  {
    id: 'europe',
    label: 'Europe Corridor',
    bounds: { lamin: 36, lomin: -12, lamax: 60, lomax: 26 },
    query: { lamin: '36.0', lomin: '-12.0', lamax: '60.0', lomax: '26.0' },
  },
  {
    id: 'zurich',
    label: 'Zurich (ZRH)',
    bounds: { lamin: 45.8, lomin: 5.9, lamax: 47.9, lomax: 10.6 },
    query: { lamin: '45.8389', lomin: '5.9962', lamax: '47.8229', lomax: '10.5226' },
  },
  {
    id: 'london',
    label: 'London (LHR)',
    bounds: { lamin: 50.8, lomin: -1.4, lamax: 52.2, lomax: 0.8 },
    query: { lamin: '51.0', lomin: '-1.2', lamax: '52.0', lomax: '0.6' },
  },
  {
    id: 'mumbai',
    label: 'Mumbai (BOM)',
    bounds: { lamin: 18.2, lomin: 72.0, lamax: 19.9, lomax: 73.8 },
    query: { lamin: '18.5', lomin: '72.3', lamax: '19.7', lomax: '73.5' },
  },
];

// Known coordinates for seeded AeroNexus airports (used strictly as static map pins).
const AIRPORT_COORDS: Record<string, { lat: number; lon: number }> = {
  JFK: { lat: 40.6413, lon: -73.7781 },
  LHR: { lat: 51.47, lon: -0.4543 },
  FRA: { lat: 50.0379, lon: 8.5622 },
  DXB: { lat: 25.2532, lon: 55.3657 },
  SIN: { lat: 1.3644, lon: 103.9915 },
  BOM: { lat: 19.0896, lon: 72.8656 },
  ZRH: { lat: 47.4647, lon: 8.5492 },
  CDG: { lat: 49.0097, lon: 2.5479 },
  AMS: { lat: 52.3105, lon: 4.7683 },
  LAX: { lat: 33.9416, lon: -118.4085 },
  ORD: { lat: 41.9742, lon: -87.9073 },
  HND: { lat: 35.5494, lon: 139.7798 },
};

// Simplified continental silhouettes in lon/lat degrees for clean offline vector map rendering.
const WORLD_POLYGONS: Array<Array<[number, number]>> = [
  // North America
  [
    [-168, 66], [-140, 70], [-125, 70], [-110, 68], [-95, 68], [-82, 62],
    [-64, 60], [-56, 51], [-66, 44], [-71, 41], [-76, 35], [-81, 25],
    [-83, 29], [-90, 29], [-97, 26], [-96, 19], [-87, 21], [-83, 10],
    [-78, 8], [-85, 11], [-92, 15], [-105, 20], [-112, 28], [-117, 33],
    [-124, 41], [-125, 49], [-134, 58], [-148, 61], [-162, 58], [-168, 66],
  ],
  // Greenland
  [
    [-53, 61], [-44, 60], [-32, 68], [-18, 74], [-22, 81], [-42, 83],
    [-62, 80], [-70, 76], [-56, 68], [-53, 61],
  ],
  // South America
  [
    [-78, 9], [-68, 11], [-58, 7], [-50, 1], [-35, -6], [-39, -15],
    [-42, -23], [-48, -28], [-53, -35], [-60, -40], [-65, -46], [-68, -54],
    [-74, -52], [-73, -40], [-71, -28], [-71, -18], [-81, -5], [-78, 9],
  ],
  // Europe
  [
    [-9, 37], [-9, 43], [-2, 43], [-4, 48], [2, 51], [8, 54],
    [10, 58], [5, 61], [12, 66], [22, 70], [32, 69], [38, 64],
    [34, 55], [30, 46], [26, 41], [19, 40], [14, 45], [12, 41],
    [6, 43], [1, 39], [-5, 36], [-9, 37],
  ],
  // Africa
  [
    [-17, 15], [-16, 21], [-10, 31], [-5, 35], [10, 37], [15, 32],
    [25, 31], [32, 31], [40, 20], [43, 12], [51, 11], [48, 4],
    [41, -3], [40, -14], [35, -24], [28, -33], [18, -34], [15, -26],
    [12, -16], [12, -6], [8, 4], [2, 6], [-8, 5], [-14, 9], [-17, 15],
  ],
  // Asia
  [
    [30, 46], [38, 64], [52, 68], [72, 72], [95, 75], [125, 73],
    [152, 70], [174, 66], [164, 57], [150, 58], [141, 52], [132, 42],
    [122, 40], [121, 31], [116, 22], [109, 20], [105, 11], [100, 14],
    [103, 1], [98, 8], [94, 17], [88, 22], [80, 14], [76, 8],
    [72, 20], [66, 25], [56, 26], [52, 16], [43, 13], [36, 28],
    [35, 36], [27, 40], [30, 46],
  ],
  // UK & Ireland
  [
    [-6, 50], [-5, 58], [-1, 59], [2, 52], [0, 50], [-6, 50],
  ],
  // Japan
  [
    [130, 32], [135, 35], [141, 39], [144, 44], [142, 45], [138, 38],
    [133, 33], [130, 32],
  ],
  // Australia
  [
    [114, -22], [122, -17], [131, -12], [142, -11], [150, -21], [153, -28],
    [149, -37], [141, -38], [132, -32], [120, -34], [114, -28], [114, -22],
  ],
];

const SVG_WIDTH = 960;
const SVG_HEIGHT = 480;

function projectPoint(
  lon: number,
  lat: number,
  bounds: { lamin: number; lomin: number; lamax: number; lomax: number }
): { x: number; y: number } {
  const x = ((lon - bounds.lomin) / (bounds.lomax - bounds.lomin)) * SVG_WIDTH;
  const y = ((bounds.lamax - lat) / (bounds.lamax - bounds.lamin)) * SVG_HEIGHT;
  return { x, y };
}

function classifyAircraft(
  ac: OpenSkyAircraftState,
  flights: Flight[]
): { category: OperationalCategory; matchedFlight: Flight | null } {
  const callsign = (ac.callsign ?? '').trim().toUpperCase();
  const matched = callsign
    ? flights.find((f) => f.flightNumber.trim().toUpperCase() === callsign) ?? null
    : null;

  if (!matched) {
    return { category: 'UNMATCHED', matchedFlight: null };
  }
  if (matched.status === 'CANCELLED' || matched.status === 'DIVERTED') {
    return { category: 'DISRUPTED', matchedFlight: matched };
  }
  if (matched.status === 'DELAYED') {
    return { category: 'DELAYED', matchedFlight: matched };
  }
  return { category: 'NORMAL', matchedFlight: matched };
}

function markerPalette(category: OperationalCategory, isDemo: boolean): {
  fill: string;
  stroke: string;
  label: string;
  textClass: string;
} {
  if (category === 'DISRUPTED') {
    return {
      fill: '#dc2626',
      stroke: '#ffffff',
      label: 'Disrupted',
      textClass: 'text-red-700',
    };
  }
  if (category === 'DELAYED') {
    return {
      fill: '#d97706',
      stroke: '#ffffff',
      label: 'Delayed',
      textClass: 'text-amber-700',
    };
  }
  if (category === 'NORMAL') {
    return {
      fill: '#16a34a',
      stroke: '#ffffff',
      label: 'Normal',
      textClass: 'text-emerald-700',
    };
  }
  if (isDemo) {
    return {
      fill: '#64748b',
      stroke: '#ffffff',
      label: 'Demo Track',
      textClass: 'text-slate-600',
    };
  }
  return {
    fill: '#1d4ed8',
    stroke: '#ffffff',
    label: 'Tracked',
    textClass: 'text-blue-700',
  };
}

function formatAltitude(meters: number | null): string {
  if (meters === null || !Number.isFinite(meters)) return 'Unavailable';
  const feet = Math.round(meters * 3.28084);
  return `${Math.round(meters).toLocaleString()} m (${feet.toLocaleString()} ft)`;
}

function formatSpeed(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return 'Unavailable';
  const knots = Math.round(ms * 1.94384);
  const kmh = Math.round(ms * 3.6);
  return `${knots} kt (${kmh} km/h)`;
}

function formatHeading(deg: number | null): string {
  if (deg === null || !Number.isFinite(deg)) return 'Unavailable';
  return `${Math.round(deg)}°`;
}

const DEMO_BADGE_TEXT = 'DEMO FALLBACK ACTIVE – NOT LIVE';
const DRAG_THRESHOLD_PX = 5;

interface DemoFlightMeta {
  flightNumber: string;
  departureIata: string;
  departureLabel: string;
  arrivalIata: string;
  arrivalLabel: string;
  status: string;
  statusLabel: string;
  category: OperationalCategory;
  originCoords: { lat: number; lon: number };
  destCoords: { lat: number; lon: number };
  estimatedDepartureTime: string | null;
}

interface StaticDemoRoute {
  icao24: string;
  flightNumber: string;
  departureIata: string;
  departureLabel: string;
  arrivalIata: string;
  arrivalLabel: string;
  status: string;
  statusLabel: string;
  category: OperationalCategory;
  progress: number;
  altitudeM: number;
  velocityMs: number;
  onGround: boolean;
}

const FALLBACK_DEMO_ROUTES: StaticDemoRoute[] = [
  {
    icao24: 'demo-an101',
    flightNumber: 'AN101',
    departureIata: 'JFK',
    departureLabel: 'New York (JFK)',
    arrivalIata: 'LHR',
    arrivalLabel: 'London (LHR)',
    status: 'IN_AIR',
    statusLabel: 'In Air (Demo)',
    category: 'NORMAL',
    progress: 0.56,
    altitudeM: 10970,
    velocityMs: 244,
    onGround: false,
  },
  {
    icao24: 'demo-an204',
    flightNumber: 'AN204',
    departureIata: 'FRA',
    departureLabel: 'Frankfurt (FRA)',
    arrivalIata: 'DXB',
    arrivalLabel: 'Dubai (DXB)',
    status: 'DELAYED',
    statusLabel: 'Delayed (Demo)',
    category: 'DELAYED',
    progress: 0.36,
    altitudeM: 8950,
    velocityMs: 215,
    onGround: false,
  },
  {
    icao24: 'demo-an312',
    flightNumber: 'AN312',
    departureIata: 'LHR',
    departureLabel: 'London (LHR)',
    arrivalIata: 'ZRH',
    arrivalLabel: 'Zurich (ZRH)',
    status: 'DIVERTED',
    statusLabel: 'Diverted (Demo)',
    category: 'DISRUPTED',
    progress: 0.62,
    altitudeM: 6420,
    velocityMs: 192,
    onGround: false,
  },
  {
    icao24: 'demo-an418',
    flightNumber: 'AN418',
    departureIata: 'SIN',
    departureLabel: 'Singapore (SIN)',
    arrivalIata: 'DXB',
    arrivalLabel: 'Dubai (DXB)',
    status: 'IN_AIR',
    statusLabel: 'In Air (Demo)',
    category: 'NORMAL',
    progress: 0.44,
    altitudeM: 11280,
    velocityMs: 248,
    onGround: false,
  },
  {
    icao24: 'demo-an520',
    flightNumber: 'AN520',
    departureIata: 'BOM',
    departureLabel: 'Mumbai (BOM)',
    arrivalIata: 'LHR',
    arrivalLabel: 'London (LHR)',
    status: 'DELAYED',
    statusLabel: 'Delayed (Demo)',
    category: 'DELAYED',
    progress: 0.28,
    altitudeM: 9420,
    velocityMs: 224,
    onGround: false,
  },
  {
    icao24: 'demo-an609',
    flightNumber: 'AN609',
    departureIata: 'ZRH',
    departureLabel: 'Zurich (ZRH)',
    arrivalIata: 'JFK',
    arrivalLabel: 'New York (JFK)',
    status: 'CANCELLED',
    statusLabel: 'Cancelled (Demo)',
    category: 'DISRUPTED',
    progress: 0.06,
    altitudeM: 0,
    velocityMs: 0,
    onGround: true,
  },
];

function computeBearingDeg(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = Math.PI / 180;
  const phi1 = lat1 * toRad;
  const phi2 = lat2 * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function formatFlightStatusLabel(status: string): string {
  return status
    .toLowerCase()
    .split('_')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

function buildDemoFallbackBundle(
  flights: Flight[],
  airports: Airport[],
  reason: string
): { response: OpenSkyStatesResponse; metaMap: Record<string, DemoFlightMeta> } {
  const base = createDemoFallbackStates(reason);
  const sampleEpoch = Math.floor(Date.now() / 1000);
  const sampleIso = new Date(sampleEpoch * 1000).toISOString();
  const metaMap: Record<string, DemoFlightMeta> = {};
  const states: OpenSkyAircraftState[] = [];

  const airportById = new Map(airports.map((a) => [a.id, a]));
  const occupiedKeys = new Map<string, number>();

  const spreadIfClose = (lat: number, lon: number): { lat: number; lon: number } => {
    const key = `${Math.round(lat / 2)}_${Math.round(lon / 2)}`;
    const count = occupiedKeys.get(key) ?? 0;
    occupiedKeys.set(key, count + 1);
    if (count === 0) return { lat, lon };
    const angle = count * 1.1;
    return {
      lat: lat + Math.sin(angle) * 2.2,
      lon: lon + Math.cos(angle) * 2.8,
    };
  };

  // Prefer illustrative tracks aligned to existing AeroNexus flights and airports so every
  // demo marker displays meaningful route/status details while remaining clearly marked non-live.
  const routableFlights = flights
    .map((fl) => {
      const orig = airportById.get(fl.originAirportId);
      const dest = airportById.get(fl.destinationAirportId);
      if (!orig || !dest) return null;
      const c1 = AIRPORT_COORDS[orig.iataCode.toUpperCase()];
      const c2 = AIRPORT_COORDS[dest.iataCode.toUpperCase()];
      if (!c1 || !c2) return null;
      return { fl, orig, dest, c1, c2 };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .slice(0, 10);

  if (routableFlights.length > 0) {
    routableFlights.forEach(({ fl, orig, dest, c1, c2 }, idx) => {
      const category: OperationalCategory =
        fl.status === 'CANCELLED' || fl.status === 'DIVERTED'
          ? 'DISRUPTED'
          : fl.status === 'DELAYED'
          ? 'DELAYED'
          : 'NORMAL';

      let progress = 0.45 + ((idx % 4) - 1) * 0.1;
      let onGround = false;
      let altitudeM = 10400 + (idx % 3) * 420;
      let velocityMs = 232 + (idx % 4) * 7;

      if (fl.status === 'CANCELLED') {
        progress = 0.05;
        onGround = true;
        altitudeM = 0;
        velocityMs = 0;
      } else if (fl.status === 'SCHEDULED' || fl.status === 'BOARDING') {
        progress = 0.1;
        onGround = true;
        altitudeM = 0;
        velocityMs = 5.5;
      } else if (fl.status === 'ARRIVED') {
        progress = 0.93;
        onGround = true;
        altitudeM = 0;
        velocityMs = 8.2;
      } else if (fl.status === 'DELAYED') {
        progress = 0.34;
        altitudeM = 8700;
        velocityMs = 212;
      } else if (fl.status === 'DIVERTED') {
        progress = 0.58;
        altitudeM = 7150;
        velocityMs = 196;
      }

      const rawLat = c1.lat + (c2.lat - c1.lat) * progress;
      const rawLon = c1.lon + (c2.lon - c1.lon) * progress;
      const pos = spreadIfClose(rawLat, rawLon);
      const heading = computeBearingDeg(c1.lat, c1.lon, c2.lat, c2.lon);
      const icao24 = `demo-${fl.id.toLowerCase().replace(/[^a-z0-9]/g, '')}`;

      metaMap[icao24] = {
        flightNumber: fl.flightNumber,
        departureIata: orig.iataCode,
        departureLabel: `${orig.city} (${orig.iataCode})`,
        arrivalIata: dest.iataCode,
        arrivalLabel: `${dest.city} (${dest.iataCode})`,
        status: fl.status,
        statusLabel: `${formatFlightStatusLabel(fl.status)} (Demo)`,
        category,
        originCoords: c1,
        destCoords: c2,
        estimatedDepartureTime: fl.estimatedDepartureTime,
      };

      states.push({
        icao24,
        callsign: fl.flightNumber,
        originCountry: 'Demo Data (Not Live)',
        timePosition: sampleEpoch,
        lastContact: sampleEpoch,
        longitude: Number(pos.lon.toFixed(4)),
        latitude: Number(pos.lat.toFixed(4)),
        baroAltitude: altitudeM,
        onGround,
        velocity: velocityMs,
        trueTrack: Number(heading.toFixed(1)),
        verticalRate: onGround ? 0 : idx % 2 === 0 ? 1.8 : -1.2,
        geoAltitude: onGround ? 0 : altitudeM + 120,
        squawk: '0000',
      });
    });
  } else {
    FALLBACK_DEMO_ROUTES.forEach((route) => {
      const c1 = AIRPORT_COORDS[route.departureIata];
      const c2 = AIRPORT_COORDS[route.arrivalIata];
      if (!c1 || !c2) return;
      const rawLat = c1.lat + (c2.lat - c1.lat) * route.progress;
      const rawLon = c1.lon + (c2.lon - c1.lon) * route.progress;
      const pos = spreadIfClose(rawLat, rawLon);
      const heading = computeBearingDeg(c1.lat, c1.lon, c2.lat, c2.lon);

      metaMap[route.icao24] = {
        flightNumber: route.flightNumber,
        departureIata: route.departureIata,
        departureLabel: route.departureLabel,
        arrivalIata: route.arrivalIata,
        arrivalLabel: route.arrivalLabel,
        status: route.status,
        statusLabel: route.statusLabel,
        category: route.category,
        originCoords: c1,
        destCoords: c2,
        estimatedDepartureTime: null,
      };

      states.push({
        icao24: route.icao24,
        callsign: route.flightNumber,
        originCountry: 'Demo Data (Not Live)',
        timePosition: sampleEpoch,
        lastContact: sampleEpoch,
        longitude: Number(pos.lon.toFixed(4)),
        latitude: Number(pos.lat.toFixed(4)),
        baroAltitude: route.altitudeM,
        onGround: route.onGround,
        velocity: route.velocityMs,
        trueTrack: Number(heading.toFixed(1)),
        verticalRate: route.onGround ? 0 : 1.4,
        geoAltitude: route.onGround ? 0 : route.altitudeM + 100,
        squawk: '0000',
      });
    });
  }

  return {
    response: {
      ...base,
      time: sampleEpoch,
      timestampIso: sampleIso,
      cachedAtIso: sampleIso,
      totalStates: states.length,
      returnedCount: states.length,
      truncated: false,
      states,
    },
    metaMap,
  };
}

export function LiveFlightMap({
  airports,
  flights,
  autoRefreshIntervalMs = 30000,
}: LiveFlightMapProps) {
  const [corridorId, setCorridorId] = useState<MapCorridorId>('europe');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<OpenSkyStatesResponse | null>(null);
  const [errorState, setErrorState] = useState<{ code: string; message: string } | null>(null);
  const [demoModeActive, setDemoModeActive] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);
  const [demoMetaMap, setDemoMetaMap] = useState<Record<string, DemoFlightMeta>>({});
  const [liveCheckNotice, setLiveCheckNotice] = useState<{
    code: string;
    message: string;
    checkedAtIso: string;
  } | null>(null);
  const [lastUpdatedIso, setLastUpdatedIso] = useState<string | null>(null);
  const [selectedIcao24, setSelectedIcao24] = useState<string | null>(null);
  const [focusedIcao24, setFocusedIcao24] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<OpenSkyAuthStatus | null>(null);
  const [diagnostics, setDiagnostics] = useState<OpenSkyDiagnosticsSummary | null>(null);
  const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
  const [diagnosticsError, setDiagnosticsError] = useState<string | null>(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  // Zoom & Pan state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointerDownRef = useRef(false);
  const isDraggingRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const inFlightRef = useRef(false);
  const demoModeRef = useRef(false);
  const retryAfterUntilRef = useRef<number>(0);
  const flightsRef = useRef<Flight[]>(flights);
  const airportsRef = useRef<Airport[]>(airports);

  useEffect(() => {
    flightsRef.current = flights;
    airportsRef.current = airports;
  }, [airports, flights]);

  const activeCorridor = useMemo(
    () => CORRIDOR_PRESETS.find((c) => c.id === corridorId) ?? CORRIDOR_PRESETS[0],
    [corridorId]
  );

  const clampPan = useCallback((x: number, y: number, currentZoom: number) => {
    const maxX = Math.max(80, (SVG_WIDTH * (currentZoom - 1)) / 2 + 120);
    const maxY = Math.max(60, (SVG_HEIGHT * (currentZoom - 1)) / 2 + 90);
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  }, []);

  const activateDemoFallback = useCallback((reason: string, preserveNotice = false) => {
    try {
      const bundle = buildDemoFallbackBundle(flightsRef.current, airportsRef.current, reason);
      if (bundle.response.states.length === 0) {
        throw new Error('No illustrative demo aircraft records could be generated.');
      }
      demoModeRef.current = true;
      setDemoModeActive(true);
      setDemoError(null);
      setErrorState(null);
      if (!preserveNotice) {
        setLiveCheckNotice(null);
      }
      setDemoMetaMap(bundle.metaMap);
      setResponse(bundle.response);
      setLastUpdatedIso(bundle.response.timestampIso);
      setSelectedIcao24(null);
      setCorridorId('global');
      setZoom(1);
      setPan({ x: 0, y: 0 });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unexpected error while initializing demo fallback data.';
      setDemoError(`Unable to load demo fallback map data: ${message}`);
    }
  }, []);

  const loadTelemetry = useCallback(
    async (options: { allowCached?: boolean; silent?: boolean; forceLive?: boolean } = {}) => {
      if (demoModeRef.current && !options.forceLive) return;
      if (options.silent && Date.now() < retryAfterUntilRef.current) return;
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      if (!options.silent) setLoading(true);
      if (options.forceLive) {
        retryAfterUntilRef.current = 0;
        setDemoError(null);
        setLiveCheckNotice(null);
      }
      setErrorState(null);

      try {
        const res = await fetchOpenSkyStates(activeCorridor.query ?? {}, {
          allowFallback: options.allowCached ?? true,
        });
        // Ignore stale background responses if operator switched into Demo Fallback mid-request.
        if (demoModeRef.current && !options.forceLive) return;
        if (!res.ok) {
          if (res.code === 'RATE_LIMITED' && res.retryAfterSeconds) {
            retryAfterUntilRef.current = Date.now() + res.retryAfterSeconds * 1000;
          }
          if (res.diagnostics) setDiagnostics(res.diagnostics);

          // Automatically activate clearly labelled Demo Fallback when server OpenSky credentials are unavailable.
          if (res.code === 'NOT_CONFIGURED') {
            setLiveCheckNotice({
              code: res.code,
              message: options.forceLive
                ? `Retry Live Feed checked: ${res.error} Remaining in Demo Fallback.`
                : `${res.error} Displaying clearly labelled illustrative demo aircraft instead of live telemetry.`,
              checkedAtIso: new Date().toISOString(),
            });
            if (!demoModeRef.current) {
              activateDemoFallback(
                'OpenSky credentials (OPENSKY_CLIENT_ID / OPENSKY_CLIENT_SECRET) are not configured on the server. Displaying illustrative demo aircraft — not live telemetry.',
                true
              );
            }
            return;
          }

          // If operator retried live feed while already in Demo Fallback and it still failed, stay safely in Demo Fallback.
          if (options.forceLive && demoModeRef.current) {
            setLiveCheckNotice({
              code: res.code,
              message: `Retry Live Feed failed (${res.code}): ${res.error} Remaining in Demo Fallback.`,
              checkedAtIso: new Date().toISOString(),
            });
            return;
          }

          setErrorState({ code: res.code, message: res.error });
          // Never mask other live failures with fabricated aircraft unless user explicitly clicks Load Demo Fallback.
          setResponse((prev) => (prev?.dataSource === 'demo' ? prev : null));
        } else {
          demoModeRef.current = false;
          setDemoModeActive(false);
          setLiveCheckNotice(null);
          retryAfterUntilRef.current = 0;
          setDemoMetaMap({});
          setResponse(res.data);
          if (res.data.diagnostics) setDiagnostics(res.data.diagnostics);
          setLastUpdatedIso(res.data.timestampIso ?? new Date().toISOString());
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unexpected error reaching /api/opensky/states.';
        if (options.forceLive && demoModeRef.current) {
          setLiveCheckNotice({
            code: 'NETWORK_ERROR',
            message: `Retry Live Feed failed: ${message} Remaining in Demo Fallback.`,
            checkedAtIso: new Date().toISOString(),
          });
        } else {
          setErrorState({ code: 'NETWORK_ERROR', message });
        }
      } finally {
        setLoading(false);
        inFlightRef.current = false;
      }
    },
    [activeCorridor, activateDemoFallback]
  );

  const handleRunDiagnostics = useCallback(async () => {
    setShowDiagnostics(true);
    setDiagnosticsLoading(true);
    setDiagnosticsError(null);
    try {
      const [statusRes, diagRes] = await Promise.all([
        fetchOpenSkyAuthStatus(),
        runOpenSkyDiagnostics(),
      ]);
      if (statusRes.ok) {
        setAuthStatus(statusRes.data.status);
      }
      if (diagRes.ok) {
        setDiagnostics(diagRes.data.diagnostics);
      } else {
        setDiagnosticsError(diagRes.error);
      }
      if (!statusRes.ok && !diagRes.ok) {
        setDiagnosticsError(statusRes.error || diagRes.error);
      }
    } catch (err) {
      setDiagnosticsError(
        err instanceof Error ? err.message : 'Unable to run OpenSky connectivity diagnostics.'
      );
    } finally {
      setDiagnosticsLoading(false);
    }
  }, []);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    // Keep Demo Fallback active when operator switches corridors to inspect demo tracks.
    if (demoModeRef.current) return;
    void loadTelemetry({ allowCached: true });
  }, [loadTelemetry]);

  const isConfigBlocked =
    !demoModeActive &&
    (errorState?.code === 'NOT_CONFIGURED' || errorState?.code === 'INVALID_CREDENTIALS');

  useEffect(() => {
    // Pause background live OpenSky polling while Demo Fallback is active or credentials are missing/invalid.
    if (!autoRefresh || demoModeActive || isConfigBlocked) return;
    const timer = window.setInterval(() => {
      void loadTelemetry({ allowCached: true, silent: true });
    }, autoRefreshIntervalMs);
    return () => window.clearInterval(timer);
  }, [autoRefresh, autoRefreshIntervalMs, demoModeActive, isConfigBlocked, loadTelemetry]);

  const handleLoadDemoFallback = useCallback(() => {
    activateDemoFallback(
      'Operator-selected demo fallback aircraft. These positions are illustrative only and are not live OpenSky telemetry.'
    );
  }, [activateDemoFallback]);

  const handleRetryLiveFeed = useCallback(() => {
    setSelectedIcao24(null);
    void loadTelemetry({ allowCached: false, forceLive: true });
  }, [loadTelemetry]);

  const isDemoActive = demoModeActive && response?.dataSource === 'demo';

  const mappedAircraft = useMemo(() => {
    const states = response?.states ?? [];
    return states
      .filter(
        (ac) =>
          ac.latitude !== null &&
          ac.longitude !== null &&
          Number.isFinite(ac.latitude) &&
          Number.isFinite(ac.longitude)
      )
      .slice(0, 120)
      .map((ac) => {
        const pt = projectPoint(ac.longitude as number, ac.latitude as number, activeCorridor.bounds);
        const demoMeta = demoMetaMap[ac.icao24] ?? null;
        const classified = classifyAircraft(ac, flights);
        const category = demoMeta ? demoMeta.category : classified.category;
        const matchedFlight = classified.matchedFlight;
        return { ac, pt, category, matchedFlight, demoMeta };
      });
  }, [response, activeCorridor.bounds, flights, demoMetaMap]);

  const selectedEntry = useMemo(
    () => mappedAircraft.find((item) => item.ac.icao24 === selectedIcao24) ?? null,
    [mappedAircraft, selectedIcao24]
  );

  const selectedFlightDetails = useMemo(() => {
    if (!selectedEntry) return null;
    const { ac, matchedFlight, demoMeta, category } = selectedEntry;
    const origApt = matchedFlight
      ? airports.find((a) => a.id === matchedFlight.originAirportId) ?? null
      : null;
    const destApt = matchedFlight
      ? airports.find((a) => a.id === matchedFlight.destinationAirportId) ?? null
      : null;

    const flightNumber =
      demoMeta?.flightNumber ||
      matchedFlight?.flightNumber ||
      ac.callsign?.trim() ||
      ac.icao24.toUpperCase();
    const hasRoute = Boolean(demoMeta || (origApt && destApt));
    const departureAirport =
      demoMeta?.departureLabel ||
      (origApt ? `${origApt.city} (${origApt.iataCode})` : 'Unavailable (ADS-B)');
    const arrivalAirport =
      demoMeta?.arrivalLabel ||
      (destApt ? `${destApt.city} (${destApt.iataCode})` : 'Unavailable (ADS-B)');
    const departureIata = demoMeta?.departureIata || origApt?.iataCode || null;
    const arrivalIata = demoMeta?.arrivalIata || destApt?.iataCode || null;
    const statusLabel =
      demoMeta?.statusLabel ||
      (matchedFlight
        ? formatFlightStatusLabel(matchedFlight.status)
        : ac.onGround === true
        ? 'On Ground'
        : ac.onGround === false
        ? 'Airborne'
        : markerPalette(category, isDemoActive).label);

    return {
      flightNumber,
      hasRoute,
      departureAirport,
      arrivalAirport,
      departureIata,
      arrivalIata,
      statusLabel,
      estimatedDepartureTime: demoMeta?.estimatedDepartureTime ?? matchedFlight?.estimatedDepartureTime ?? null,
    };
  }, [selectedEntry, airports, isDemoActive]);

  const visibleAirports = useMemo(() => {
    const baseAirports =
      airports.length > 0
        ? airports
        : Object.keys(AIRPORT_COORDS).map((iata) => ({
            id: `static-${iata}`,
            iataCode: iata,
            name: iata,
            city: iata,
            country: '',
          }));

    return baseAirports
      .map((apt) => {
        const coords = AIRPORT_COORDS[apt.iataCode.toUpperCase()];
        if (!coords) return null;
        const pt = projectPoint(coords.lon, coords.lat, activeCorridor.bounds);
        const inView =
          pt.x >= -24 && pt.x <= SVG_WIDTH + 24 && pt.y >= -24 && pt.y <= SVG_HEIGHT + 24;
        if (!inView) return null;
        return { apt, coords, pt };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [airports, activeCorridor.bounds]);

  const source: OpenSkyDataSource | 'error' | 'idle' = isDemoActive
    ? 'demo'
    : errorState
    ? 'error'
    : response?.dataSource ?? 'idle';

  const sourceMeta = useMemo(() => {
    switch (source) {
      case 'live':
        return {
          label: 'Live OpenSky Telemetry',
          className: 'text-emerald-700',
        };
      case 'cached':
        return {
          label: 'Cached OpenSky Snapshot',
          className: 'text-amber-700',
        };
      case 'demo':
        return {
          label: DEMO_BADGE_TEXT,
          className: 'text-amber-900',
        };
      case 'error':
        return {
          label: 'Telemetry Unavailable',
          className: 'text-red-700',
        };
      default:
        return {
          label: 'Connecting to OpenSky',
          className: 'text-slate-600',
        };
    }
  }, [source]);

  const handleZoomIn = () => setZoom((z) => Math.min(4, Number((z * 1.35).toFixed(2))));
  const handleZoomOut = () => {
    setZoom((z) => {
      const next = Math.max(1, Number((z / 1.35).toFixed(2)));
      if (next === 1) {
        setPan({ x: 0, y: 0 });
      } else {
        setPan((prev) => clampPan(prev.x, prev.y, next));
      }
      return next;
    });
  };
  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    // Never capture pointer events started on an aircraft marker so click/tap fires reliably.
    const target = e.target as Element | null;
    if (target?.closest('[data-aircraft-marker="true"]')) {
      return;
    }
    pointerDownRef.current = true;
    isDraggingRef.current = false;
    activePointerIdRef.current = e.pointerId;
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!pointerDownRef.current) return;
    const rawDx = e.clientX - dragStartRef.current.x;
    const rawDy = e.clientY - dragStartRef.current.y;

    if (!isDraggingRef.current) {
      if (Math.hypot(rawDx, rawDy) < DRAG_THRESHOLD_PX) return;
      isDraggingRef.current = true;
      if (activePointerIdRef.current !== null) {
        try {
          e.currentTarget.setPointerCapture(activePointerIdRef.current);
        } catch {
          // Ignore environments where pointer capture is unavailable.
        }
      }
    }

    const rect = svgRef.current?.getBoundingClientRect();
    const scaleX = rect && rect.width > 0 ? SVG_WIDTH / rect.width : 1;
    const scaleY = rect && rect.height > 0 ? SVG_HEIGHT / rect.height : 1;
    const nextPan = clampPan(
      dragStartRef.current.panX + rawDx * scaleX,
      dragStartRef.current.panY + rawDy * scaleY,
      zoom
    );
    setPan(nextPan);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isDraggingRef.current && activePointerIdRef.current !== null) {
      try {
        e.currentTarget.releasePointerCapture(activePointerIdRef.current);
      } catch {
        // Ignore release errors if pointer capture was already cleared.
      }
    }
    pointerDownRef.current = false;
    isDraggingRef.current = false;
    activePointerIdRef.current = null;
  };

  const gridLats = useMemo(() => {
    const step = activeCorridor.id === 'global' ? 30 : activeCorridor.id === 'europe' ? 5 : 0.5;
    const lines: number[] = [];
    const start = Math.ceil(activeCorridor.bounds.lamin / step) * step;
    for (let lat = start; lat <= activeCorridor.bounds.lamax; lat += step) {
      lines.push(Number(lat.toFixed(2)));
    }
    return lines;
  }, [activeCorridor]);

  const gridLons = useMemo(() => {
    const step = activeCorridor.id === 'global' ? 30 : activeCorridor.id === 'europe' ? 5 : 1;
    const lines: number[] = [];
    const start = Math.ceil(activeCorridor.bounds.lomin / step) * step;
    for (let lon = start; lon <= activeCorridor.bounds.lomax; lon += step) {
      lines.push(Number(lon.toFixed(2)));
    }
    return lines;
  }, [activeCorridor]);

  const routeArcs = useMemo(() => {
    if (isDemoActive && Object.keys(demoMetaMap).length > 0) {
      return Object.entries(demoMetaMap).map(([icao24, meta]) => {
        const p1 = projectPoint(meta.originCoords.lon, meta.originCoords.lat, activeCorridor.bounds);
        const p2 = projectPoint(meta.destCoords.lon, meta.destCoords.lat, activeCorridor.bounds);
        const stroke =
          meta.category === 'DISRUPTED'
            ? '#dc2626'
            : meta.category === 'DELAYED'
            ? '#d97706'
            : '#475569';
        const isSelected = selectedIcao24 === icao24;
        return { key: icao24, p1, p2, stroke, isSelected };
      });
    }

    return flights
      .map((fl) => {
        const origApt = airports.find((a) => a.id === fl.originAirportId);
        const destApt = airports.find((a) => a.id === fl.destinationAirportId);
        if (!origApt || !destApt) return null;
        const c1 = AIRPORT_COORDS[origApt.iataCode.toUpperCase()];
        const c2 = AIRPORT_COORDS[destApt.iataCode.toUpperCase()];
        if (!c1 || !c2) return null;
        const p1 = projectPoint(c1.lon, c1.lat, activeCorridor.bounds);
        const p2 = projectPoint(c2.lon, c2.lat, activeCorridor.bounds);
        const stroke =
          fl.status === 'CANCELLED' || fl.status === 'DIVERTED'
            ? '#dc2626'
            : fl.status === 'DELAYED'
            ? '#d97706'
            : '#64748b';
        const isSelected =
          selectedEntry?.matchedFlight?.id === fl.id;
        return { key: fl.id, p1, p2, stroke, isSelected };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [isDemoActive, demoMetaMap, flights, airports, activeCorridor.bounds, selectedIcao24, selectedEntry]);

  return (
    <section
      className="rounded-lg border border-slate-200 bg-white"
      aria-label="Live Flight Map"
    >
      {/* Header & Controls */}
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <Radar className="h-4 w-4 shrink-0 text-blue-700" />
            <h2 className="text-sm font-semibold text-slate-900">Live Flight Map</h2>
            <span className="text-slate-300" aria-hidden="true">·</span>
            {source === 'demo' ? (
              <span
                data-testid="demo-fallback-badge"
                className="inline-flex items-center gap-1 rounded border border-amber-400 bg-amber-100 px-2 py-0.5 text-[11px] font-bold tracking-wide text-amber-950"
              >
                <AlertTriangle className="h-3 w-3 shrink-0 text-amber-800" />
                {DEMO_BADGE_TEXT}
              </span>
            ) : (
              <span className={`text-xs font-semibold ${sourceMeta.className}`}>
                {sourceMeta.label}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {lastUpdatedIso ? `Updated ${formatUtcShort(lastUpdatedIso)}` : 'Awaiting telemetry'}
            <span className="mx-1.5" aria-hidden="true">·</span>
            {mappedAircraft.length} {source === 'demo' ? 'demo aircraft shown (not live)' : 'aircraft shown'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="map-corridor-select">
            Map Corridor
          </label>
          <select
            id="map-corridor-select"
            value={corridorId}
            onChange={(e) => setCorridorId(e.target.value as MapCorridorId)}
            className="min-h-[40px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:min-h-[34px]"
          >
            {CORRIDOR_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setAutoRefresh((prev) => !prev)}
            disabled={source === 'demo' || isConfigBlocked}
            title={
              source === 'demo'
                ? 'Paused while Demo Fallback is active'
                : isConfigBlocked
                ? 'Paused until valid OpenSky credentials are configured on the server'
                : undefined
            }
            className={`min-h-[40px] rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[34px] ${
              autoRefresh && source !== 'demo' && !isConfigBlocked
                ? 'border-blue-600 bg-blue-50 text-blue-700'
                : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {source === 'demo' || isConfigBlocked
              ? 'Auto-refresh: Paused'
              : autoRefresh
              ? 'Auto-refresh: On'
              : 'Auto-refresh: Off'}
          </button>

          <button
            type="button"
            onClick={() => void handleRunDiagnostics()}
            disabled={diagnosticsLoading}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap sm:min-h-[34px]"
          >
            <Activity className={`h-3.5 w-3.5 ${diagnosticsLoading ? 'animate-pulse text-blue-700' : 'text-slate-500'}`} />
            {diagnosticsLoading ? 'Checking...' : 'Check Connectivity'}
          </button>

          <button
            type="button"
            onClick={handleRetryLiveFeed}
            disabled={loading}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap sm:min-h-[34px]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {source === 'demo' ? 'Try Live Feed' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Cached OpenSky Snapshot Banner (honest labeling — never masked as live) */}
      {source === 'cached' && response && (
        <div
          role="status"
          className="flex flex-col gap-2 border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-xs text-amber-950 sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700" />
            <span>
              <strong>Cached OpenSky Snapshot</strong>
              {response.cachedAtIso ? ` (${formatUtcShort(response.cachedAtIso)})` : ''}
              {response.fallbackReason ? `: ${response.fallbackReason}` : ' — live refresh temporarily unavailable.'}
            </span>
          </span>
          <button
            type="button"
            onClick={handleRetryLiveFeed}
            className="min-h-[34px] self-start rounded border border-amber-400 bg-white px-2.5 py-1 text-xs font-semibold text-amber-950 hover:bg-amber-100 sm:min-h-[30px] sm:self-auto whitespace-nowrap"
          >
            Retry Live Feed
          </button>
        </div>
      )}

      {/* Demo Fallback Active Banner */}
      {source === 'demo' && (
        <div
          role="status"
          className="flex flex-col gap-2 border-b border-amber-300 bg-amber-50 px-5 py-2.5 text-xs text-amber-950 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2 font-medium">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
            <div>
              <span>
                <strong>{DEMO_BADGE_TEXT}.</strong> Displayed aircraft are illustrative sample routes with labels and clickable details — not live OpenSky telemetry.
              </span>
              {liveCheckNotice && (
                <p className="mt-1 text-[11px] font-normal text-amber-900">
                  {liveCheckNotice.message} ({formatUtcShort(liveCheckNotice.checkedAtIso)})
                </p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLoadDemoFallback}
              className="min-h-[36px] rounded border border-amber-400 bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-950 hover:bg-amber-200 sm:min-h-[30px] whitespace-nowrap"
            >
              Load Demo Fallback
            </button>
            <button
              type="button"
              onClick={handleRetryLiveFeed}
              disabled={loading}
              className="min-h-[36px] rounded border border-amber-400 bg-white px-2.5 py-1 text-xs font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50 sm:min-h-[30px] whitespace-nowrap"
            >
              {loading ? 'Checking...' : 'Retry Live Feed'}
            </button>
          </div>
        </div>
      )}

      {/* Demo Fallback Error Banner */}
      {demoError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 border-b border-red-200 bg-red-50 px-5 py-2.5 text-xs text-red-800"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-600" />
            {demoError}
          </span>
          <button
            type="button"
            onClick={() => setDemoError(null)}
            aria-label="Dismiss demo error"
            className="rounded p-1 text-red-700 hover:bg-red-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Live OpenSky Error Notice Banner */}
      {errorState && source !== 'demo' && (
        <div
          role="alert"
          className="flex flex-col gap-2 border-b border-red-200 bg-red-50 px-5 py-3 text-xs text-red-800 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
            <div>
              <span className="font-semibold">OpenSky live telemetry unavailable ({errorState.code}):</span>{' '}
              <span>{errorState.message}</span>
              {errorState.code === 'NOT_CONFIGURED' && (
                <p className="mt-1 text-[11px] text-red-700">
                  Add <code className="font-mono font-semibold">OPENSKY_CLIENT_ID</code> and{' '}
                  <code className="font-mono font-semibold">OPENSKY_CLIENT_SECRET</code> in server secrets (AI Studio Settings → Secrets, or <code className="font-mono">backend/.env</code> for local Flask). Never enter credentials in the browser UI.
                </p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRetryLiveFeed}
              className="min-h-[38px] rounded border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 whitespace-nowrap sm:min-h-[32px]"
            >
              Retry Live
            </button>
            <button
              type="button"
              onClick={handleLoadDemoFallback}
              className="min-h-[38px] rounded border border-amber-400 bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-200 whitespace-nowrap sm:min-h-[32px]"
            >
              Load Demo Fallback
            </button>
          </div>
        </div>
      )}

      {/* Non-sensitive OpenSky Connectivity & Server Configuration Diagnostics */}
      {showDiagnostics && (
        <div
          role="region"
          aria-label="OpenSky connectivity diagnostics"
          className="border-b border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-700"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-900">OpenSky Server Connectivity Diagnostics</span>
              {diagnostics && (
                <span className="font-mono text-[11px] text-slate-500">
                  Root cause: {diagnostics.rootCauseCategory} · {diagnostics.totalElapsedMs} ms
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowDiagnostics(false)}
              aria-label="Close connectivity diagnostics"
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
            >
              <X className="h-3.5 w-3.5" />
              Hide
            </button>
          </div>

          {diagnosticsLoading && (
            <p className="mt-2 flex items-center gap-2 text-slate-600">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700" />
              Checking server credentials, DNS, proxy egress, and OpenSky endpoint...
            </p>
          )}

          {diagnosticsError && (
            <p className="mt-2 text-red-700">{diagnosticsError}</p>
          )}

          {!diagnosticsLoading && authStatus && (
            <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-[11px]">
              <span className="inline-flex items-center gap-1">
                {authStatus.clientIdConfigured ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 text-red-600" />
                )}
                <code className="font-mono">OPENSKY_CLIENT_ID</code>:{' '}
                <strong>{authStatus.clientIdConfigured ? 'Configured' : 'Missing'}</strong>
              </span>
              <span className="inline-flex items-center gap-1">
                {authStatus.clientSecretConfigured ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 text-red-600" />
                )}
                <code className="font-mono">OPENSKY_CLIENT_SECRET</code>:{' '}
                <strong>{authStatus.clientSecretConfigured ? 'Configured' : 'Missing'}</strong>
              </span>
              <span className="text-slate-600">
                Token Cache: <strong>{authStatus.tokenValid ? 'Valid' : 'Empty'}</strong>
              </span>
              <span className="text-slate-600">
                Proxy Detected: <strong>{authStatus.proxyConfigured ? 'Yes' : 'No'}</strong>
              </span>
            </div>
          )}

          {!diagnosticsLoading && diagnostics && (
            <ul className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {diagnostics.stages.map((stage) => (
                <li
                  key={stage.id}
                  className="rounded border border-slate-200 bg-white px-2.5 py-2 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900">{stage.label}</span>
                    <span
                      className={`font-mono text-[10px] font-bold ${
                        stage.status === 'PASS'
                          ? 'text-emerald-700'
                          : stage.status === 'FAIL'
                          ? 'text-red-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {stage.status}
                    </span>
                  </div>
                  <p className="mt-0.5 text-slate-600">{stage.detail}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Map Viewport + Details Panel */}
      <div className="relative grid grid-cols-1 lg:grid-cols-12">
        <div className={`relative overflow-hidden bg-slate-100 ${selectedEntry ? 'lg:col-span-8' : 'lg:col-span-12'}`}>
          {/* Zoom & Pan Floating Controls */}
          <div className="absolute right-3 top-3 z-10 flex flex-col gap-1.5">
            <button
              type="button"
              onClick={handleZoomIn}
              aria-label="Zoom in map"
              className="flex h-10 w-10 items-center justify-center rounded-md border border-slate-300 bg-white/95 text-slate-700 shadow-sm hover:bg-slate-50 sm:h-9 sm:w-9"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleZoomOut}
              aria-label="Zoom out map"
              className="flex h-10 w-10 items-center justify-center rounded-md border border-slate-300 bg-white/95 text-slate-700 shadow-sm hover:bg-slate-50 sm:h-9 sm:w-9"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleResetView}
              aria-label="Reset map view"
              className="flex h-10 w-10 items-center justify-center rounded-md border border-slate-300 bg-white/95 text-slate-700 shadow-sm hover:bg-slate-50 sm:h-9 sm:w-9"
            >
              <Crosshair className="h-4 w-4" />
            </button>
          </div>

          {loading && !response && source !== 'demo' && (
            <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-white/75 text-xs font-medium text-slate-700">
              <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
              Fetching flight telemetry from /api/opensky/states...
            </div>
          )}

          {!loading && !errorState && mappedAircraft.length === 0 && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white/75 px-4 text-center">
              <Database className="h-5 w-5 text-slate-400" />
              <p className="text-xs font-medium text-slate-700">
                No aircraft state vectors returned for {activeCorridor.label}.
              </p>
              <button
                type="button"
                onClick={handleLoadDemoFallback}
                className="min-h-[38px] rounded-md border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100"
              >
                Load Demo Fallback
              </button>
            </div>
          )}

          <svg
            ref={svgRef}
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            className="block h-[280px] w-full touch-none cursor-grab select-none bg-[#eaf0f6] active:cursor-grabbing sm:h-[380px] lg:h-[440px]"
            role="img"
            aria-label={`Interactive flight radar map for ${activeCorridor.label}${source === 'demo' ? ' (demo fallback active, not live)' : ''}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={handlePointerUp}
          >
            <g
              transform={`translate(${SVG_WIDTH / 2 + pan.x} ${SVG_HEIGHT / 2 + pan.y}) scale(${zoom}) translate(${-SVG_WIDTH / 2} ${-SVG_HEIGHT / 2})`}
            >
              {/* Coordinate graticule */}
              {gridLats.map((lat) => {
                const { y } = projectPoint(activeCorridor.bounds.lomin, lat, activeCorridor.bounds);
                return (
                  <g key={`lat-${lat}`} className="pointer-events-none">
                    <line x1={0} y1={y} x2={SVG_WIDTH} y2={y} stroke="#cbd5e1" strokeWidth={0.6 / Math.sqrt(zoom)} />
                    <text x={8} y={y - 3} fontSize={9 / Math.sqrt(zoom)} fill="#64748b" fontFamily="IBM Plex Mono, monospace">
                      {lat}°
                    </text>
                  </g>
                );
              })}
              {gridLons.map((lon) => {
                const { x } = projectPoint(lon, activeCorridor.bounds.lamax, activeCorridor.bounds);
                return (
                  <g key={`lon-${lon}`} className="pointer-events-none">
                    <line x1={x} y1={0} x2={x} y2={SVG_HEIGHT} stroke="#cbd5e1" strokeWidth={0.6 / Math.sqrt(zoom)} />
                    <text x={x + 4} y={SVG_HEIGHT - 8} fontSize={9 / Math.sqrt(zoom)} fill="#64748b" fontFamily="IBM Plex Mono, monospace">
                      {lon}°
                    </text>
                  </g>
                );
              })}

              {/* Simplified landmass polygons */}
              {WORLD_POLYGONS.map((poly, idx) => {
                const d =
                  poly
                    .map(([lon, lat], i) => {
                      const p = projectPoint(lon, lat, activeCorridor.bounds);
                      return `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                    })
                    .join(' ') + ' Z';
                return (
                  <path
                    key={idx}
                    d={d}
                    fill="#f8fafc"
                    stroke="#cbd5e1"
                    strokeWidth={0.9 / Math.sqrt(zoom)}
                    className="pointer-events-none"
                  />
                );
              })}

              {/* Flight route reference lines */}
              {routeArcs.map(({ key, p1, p2, stroke, isSelected }) => (
                <line
                  key={key}
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={isSelected ? '#1d4ed8' : stroke}
                  strokeOpacity={isSelected ? 0.9 : 0.4}
                  strokeDasharray={isSelected ? '6 3' : '4 4'}
                  strokeWidth={(isSelected ? 2.4 : 1.15) / Math.sqrt(zoom)}
                  className="pointer-events-none"
                />
              ))}

              {/* Distinct square airport hub markers (rendered below aircraft) */}
              {visibleAirports.map(({ apt, pt }) => {
                const s = 1 / Math.sqrt(zoom);
                const size = 7.5 * s;
                return (
                  <g key={apt.id} transform={`translate(${pt.x}, ${pt.y})`} className="pointer-events-none">
                    <rect
                      x={-size / 2}
                      y={-size / 2}
                      width={size}
                      height={size}
                      rx={1.5 * s}
                      fill="#0f172a"
                      stroke="#ffffff"
                      strokeWidth={1.4 * s}
                    />
                    <circle r={1.4 * s} fill="#ffffff" />
                    <text
                      x={7.5 * s}
                      y={3 * s}
                      fontSize={9.5 * s}
                      fontWeight="700"
                      fill="#334155"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {apt.iataCode}
                    </text>
                  </g>
                );
              })}

              {/* Clickable aircraft telemetry markers */}
              {mappedAircraft.map(({ ac, pt, category }) => {
                const palette = markerPalette(category, isDemoActive);
                const isSelected = selectedIcao24 === ac.icao24;
                const isFocused = focusedIcao24 === ac.icao24;
                const heading = ac.trueTrack !== null && Number.isFinite(ac.trueTrack) ? ac.trueTrack : 0;
                const scale = (isSelected ? 1.38 : 1.12) / Math.sqrt(zoom);
                const label = ac.callsign?.trim() || ac.icao24.toUpperCase();
                return (
                  <g
                    key={ac.icao24}
                    transform={`translate(${pt.x}, ${pt.y})`}
                    role="button"
                    tabIndex={0}
                    data-aircraft-marker="true"
                    data-aircraft-id={ac.icao24}
                    aria-label={`Select ${isDemoActive ? 'demo ' : ''}aircraft ${label}`}
                    aria-pressed={isSelected}
                    className="cursor-pointer focus:outline-none"
                    onFocus={() => setFocusedIcao24(ac.icao24)}
                    onBlur={() => setFocusedIcao24((prev) => (prev === ac.icao24 ? null : prev))}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedIcao24(ac.icao24);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedIcao24(ac.icao24);
                      }
                    }}
                  >
                    {/* Generous transparent hit target for desktop click and mobile tap */}
                    <circle r={20 * scale} fill="transparent" />

                    {/* Dashed halo distinguishes demo tracks from live OpenSky markers */}
                    {isDemoActive && (
                      <circle
                        r={12.5 * scale}
                        fill={palette.fill}
                        fillOpacity={0.12}
                        stroke={palette.fill}
                        strokeWidth={1.2 * scale}
                        strokeDasharray={`${3 * scale} ${2 * scale}`}
                      />
                    )}

                    {(isSelected || isFocused) && (
                      <circle
                        r={17 * scale}
                        fill="#1d4ed8"
                        fillOpacity={isSelected ? 0.1 : 0.04}
                        stroke="#1d4ed8"
                        strokeWidth={(isSelected ? 2.2 : 1.6) * scale}
                        strokeDasharray={isSelected ? undefined : `${3 * scale} ${2 * scale}`}
                      />
                    )}

                    <g transform={`rotate(${heading}) scale(${scale})`}>
                      <path
                        d="M0,-9 L2.5,-2 L9,2 L9,4.5 L2.5,2.5 L2.5,7 L5,9 L5,10.5 L0,9 L-5,10.5 L-5,9 L-2.5,7 L-2.5,2.5 L-9,4.5 L-9,2 L-2.5,-2 Z"
                        fill={palette.fill}
                        stroke={palette.stroke}
                        strokeWidth={1.1}
                      />
                    </g>

                    {(isSelected || mappedAircraft.length <= 25) && (
                      <g transform={`translate(${12 * scale}, ${-7 * scale})`}>
                        <rect
                          x={-2 * scale}
                          y={-2 * scale}
                          width={(label.length * 6.2 + 5) * scale}
                          height={12 * scale}
                          rx={2 * scale}
                          fill="#ffffff"
                          fillOpacity={0.88}
                          stroke={isSelected ? '#1d4ed8' : '#cbd5e1'}
                          strokeWidth={0.7 * scale}
                        />
                        <text
                          x={1 * scale}
                          y={7 * scale}
                          fontSize={9 * scale}
                          fontWeight="700"
                          fill="#0f172a"
                          fontFamily="IBM Plex Mono, monospace"
                        >
                          {label}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </g>
          </svg>

          {/* Compact Legend Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="inline-flex items-center gap-1.5">
                <Plane className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                Normal
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Plane className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                Delayed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Plane className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
                Disrupted
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Plane className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                Live Track
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full border border-dashed border-slate-600 bg-slate-100" aria-hidden="true" />
                Demo Track
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-flex h-3 w-3 items-center justify-center rounded-[2px] bg-slate-900" aria-hidden="true">
                  <span className="h-1 w-1 rounded-full bg-white" />
                </span>
                Airport
              </span>
            </div>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
              Zoom {zoom.toFixed(1)}× · Drag to pan · Click aircraft for details
            </span>
          </div>
        </div>

        {/* Selected Flight Details Panel */}
        {selectedEntry && selectedFlightDetails && (
          <aside
            role="region"
            aria-label={`Details for flight ${selectedFlightDetails.flightNumber}`}
            data-testid="aircraft-details-panel"
            className="border-t border-slate-200 bg-white p-5 lg:col-span-4 lg:border-l lg:border-t-0"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Plane className="h-4 w-4 shrink-0 text-blue-700" />
                  <h3 className="truncate font-mono text-base font-semibold text-slate-900">
                    {selectedFlightDetails.flightNumber}
                  </h3>
                  {isDemoActive ? (
                    <span className="rounded border border-amber-400 bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">
                      DEMO
                    </span>
                  ) : source === 'cached' ? (
                    <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                      CACHED
                    </span>
                  ) : source === 'live' ? (
                    <span className="rounded border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                      LIVE
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  ICAO24: <span className="font-mono">{selectedEntry.ac.icao24.toUpperCase()}</span>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span className={`font-semibold ${markerPalette(selectedEntry.category, isDemoActive).textClass}`}>
                    {selectedFlightDetails.statusLabel}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedIcao24(null)}
                aria-label="Close aircraft details"
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-3.5 w-3.5" />
                Close
              </button>
            </div>

            {/* Route summary strip (honest ADS-B distinction for unmatched live tracks) */}
            {selectedFlightDetails.hasRoute ? (
              <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                      Departure Airport
                    </div>
                    <div className="mt-0.5 truncate font-semibold text-slate-900">
                      {selectedFlightDetails.departureAirport}
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                  <div className="min-w-0 text-right">
                    <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                      Arrival Airport
                    </div>
                    <div className="mt-0.5 truncate font-semibold text-slate-900">
                      {selectedFlightDetails.arrivalAirport}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                Origin country of registration:{' '}
                <strong className="text-slate-900">{selectedEntry.ac.originCountry || 'Unknown'}</strong>.
                Departure and arrival airports are not included in OpenSky <code className="font-mono">/states/all</code> ADS-B vectors.
              </div>
            )}

            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
              <div>
                <dt className="text-slate-500">Flight / Callsign</dt>
                <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                  {selectedFlightDetails.flightNumber}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Current Status</dt>
                <dd className={`mt-0.5 font-semibold ${markerPalette(selectedEntry.category, isDemoActive).textClass}`}>
                  {selectedFlightDetails.statusLabel}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Altitude (Baro)</dt>
                <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                  {formatAltitude(selectedEntry.ac.baroAltitude)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Ground Speed</dt>
                <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                  {formatSpeed(selectedEntry.ac.velocity)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Heading</dt>
                <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                  {formatHeading(selectedEntry.ac.trueTrack)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Phase</dt>
                <dd className="mt-0.5 font-medium text-slate-900">
                  {selectedEntry.ac.onGround === true
                    ? 'On Ground'
                    : selectedEntry.ac.onGround === false
                    ? 'Airborne'
                    : 'Unknown'}
                </dd>
              </div>
              {selectedEntry.ac.geoAltitude !== null && Number.isFinite(selectedEntry.ac.geoAltitude) && (
                <div>
                  <dt className="text-slate-500">Altitude (Geo)</dt>
                  <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                    {formatAltitude(selectedEntry.ac.geoAltitude)}
                  </dd>
                </div>
              )}
              {selectedEntry.ac.verticalRate !== null && Number.isFinite(selectedEntry.ac.verticalRate) && (
                <div>
                  <dt className="text-slate-500">Vertical Rate</dt>
                  <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                    {selectedEntry.ac.verticalRate > 0 ? '+' : ''}
                    {selectedEntry.ac.verticalRate.toFixed(1)} m/s
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-slate-500">Squawk</dt>
                <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                  {selectedEntry.ac.squawk || 'Unavailable'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Origin Country</dt>
                <dd className="mt-0.5 font-medium text-slate-900">
                  {selectedEntry.ac.originCountry || 'Unknown'}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-slate-500">Coordinates (Lat / Lon)</dt>
                <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                  {selectedEntry.ac.latitude?.toFixed(4)}, {selectedEntry.ac.longitude?.toFixed(4)}
                </dd>
              </div>
              {selectedEntry.ac.lastContact !== null && Number.isFinite(selectedEntry.ac.lastContact) && (
                <div className="col-span-2">
                  <dt className="text-slate-500">Last ADS-B Contact (UTC)</dt>
                  <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                    {formatUtcShort(new Date(selectedEntry.ac.lastContact * 1000).toISOString())}
                  </dd>
                </div>
              )}
              {selectedFlightDetails.estimatedDepartureTime && (
                <div className="col-span-2 border-t border-slate-200 pt-3">
                  <dt className="text-slate-500">Estimated Departure (UTC)</dt>
                  <dd className="mt-0.5 font-mono font-medium text-slate-900">
                    {formatUtcShort(selectedFlightDetails.estimatedDepartureTime)}
                  </dd>
                </div>
              )}
            </dl>

            {isDemoActive && (
              <p className="mt-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-950">
                {DEMO_BADGE_TEXT}. Illustrative marker data only — not live OpenSky aircraft telemetry.
              </p>
            )}
          </aside>
        )}
      </div>
    </section>
  );
}
