import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  Database,
  DoorOpen,
  LayoutGrid,
  Luggage,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plane,
  Ticket,
  UserCog,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import {
  aeroNexusDb,
  type Airport,
  type Baggage,
  type Booking,
  BookingStatus,
  type Crew,
  type Disruption,
  type Flight,
  type Gate,
  type OperationalHistory,
  type Passenger,
  type RecoveryPlan,
  RecoveryPriority,
  RecoveryStatus,
  TravelStatus,
  type ValidationIssue,
} from './db';
import { useAuth } from './auth/AuthContext';
import {
  backendApi,
  type AiRecommendedAction,
  type NotificationItem,
  type PipelinePrioritizedAction,
} from './lib/backendApi';
import { AccountMenu } from './components/AccountMenu';
import { AirportModal } from './components/AirportModal';
import { AirportsView } from './components/AirportsView';
import { AuthModal } from './components/AuthModal';
import { UsersAdminModal } from './components/UsersAdminModal';
import { BaggageModal } from './components/BaggageModal';
import { BaggageView } from './components/BaggageView';
import { BookingModal } from './components/BookingModal';
import { BookingsView } from './components/BookingsView';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CrewModal } from './components/CrewModal';
import { CrewView } from './components/CrewView';
import { DisruptionModal } from './components/DisruptionModal';
import { DisruptionsView } from './components/DisruptionsView';
import { DetectionEngineView } from './components/DetectionEngineView';
import { FlightModal } from './components/FlightModal';
import { FlightsView } from './components/FlightsView';
import { GateModal } from './components/GateModal';
import { GatesView } from './components/GatesView';
import { OperationalHistoryModal } from './components/OperationalHistoryModal';
import { OverviewView } from './components/OverviewView';
import {
  PassengerCommsView,
  type CommsSection,
} from './components/PassengerCommsView';
import { PassengerPortalView } from './components/PassengerPortalView';
import { PassengerModal } from './components/PassengerModal';
import { PassengersView } from './components/PassengersView';
import { PipelineView } from './components/PipelineView';
import { RecoveryPlanModal } from './components/RecoveryPlanModal';
import { ReportsAnalyticsView } from './components/ReportsAnalyticsView';
import { SchemaView } from './components/SchemaView';
import {
  DEFAULT_DETECTION_THRESHOLDS,
  type DetectionHistoryEntry,
  type DetectionThresholds,
  type ManualDisruptionInput,
  type ManualDisruptionResult,
  clearDetectionHistoryStorage,
  create_manual_disruption,
  evaluateAllFlights,
  loadDetectionHistory,
  loadEngineThresholds,
  saveDetectionHistory,
  saveEngineThresholds,
  scan_and_detect_disruptions,
  validateThresholds,
} from './engine';

export type NavTab =
  | 'overview'
  | 'airports'
  | 'flights'
  | 'gates'
  | 'baggage'
  | 'crew'
  | 'passengers'
  | 'bookings'
  | 'disruptions'
  | 'engine'
  | 'pipeline'
  | 'comms'
  | 'reports'
  | 'schema';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { id: 'overview', label: 'Airport Dashboard', icon: LayoutGrid },
  { id: 'airports', label: 'Airports', icon: Building2 },
  { id: 'flights', label: 'Flights', icon: Plane },
  { id: 'gates', label: 'Gates', icon: DoorOpen },
  { id: 'baggage', label: 'Baggage', icon: Luggage },
  { id: 'crew', label: 'Crew', icon: UserCog },
  { id: 'passengers', label: 'Passengers', icon: Users },
  { id: 'bookings', label: 'Bookings', icon: Ticket },
  { id: 'disruptions', label: 'Disruptions', icon: AlertTriangle },
  { id: 'engine', label: 'Disruption Engine', icon: Activity },
  { id: 'pipeline', label: 'AI Pipeline', icon: Workflow },
  { id: 'comms', label: 'Passenger Communications', icon: MessageSquare },
  { id: 'reports', label: 'Reports and Analytics', icon: BarChart3 },
  { id: 'schema', label: 'Schema & SQL', icon: Database },
];

const VALID_TABS = new Set<NavTab>(NAV_ITEMS.map((item) => item.id));

interface PortalRoute {
  mode: 'checkin' | 'rebook';
  token: string;
}

function parsePortalRouteFromHash(): PortalRoute | null {
  if (typeof window === 'undefined') return null;
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  const [pathPart, queryPart] = raw.split('?');
  const normalizedPath = (pathPart ?? '').toLowerCase();
  if (normalizedPath !== 'checkin' && normalizedPath !== 'rebook') return null;
  const params = new URLSearchParams(queryPart ?? '');
  const token = (params.get('token') ?? '').trim();
  return { mode: normalizedPath, token };
}

function readTabFromHash(): NavTab {
  if (typeof window === 'undefined') return 'overview';
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  const pathPart = (raw.split('?')[0] ?? '').toLowerCase();
  return VALID_TABS.has(pathPart as NavTab) ? (pathPart as NavTab) : 'overview';
}

export default function App() {
  const auth = useAuth();
  const isFlaskConnected = auth.status === 'authenticated';
  const canMutate = !isFlaskConnected || auth.hasRole('OPERATOR', 'ADMIN');
  const [flaskSyncing, setFlaskSyncing] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>(() => readTabFromHash());
  const [portalRoute, setPortalRoute] = useState<PortalRoute | null>(() =>
    parsePortalRouteFromHash()
  );
  const [commsSection, setCommsSection] = useState<CommsSection>('ai_fallback');
  const [commsBookingId, setCommsBookingId] = useState<string | undefined>(undefined);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [notifPopoverOpen, setNotifPopoverOpen] = useState(false);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [headerNotifications, setHeaderNotifications] = useState<NotificationItem[]>([]);
  const [revision, setRevision] = useState(0);

  const loadHeaderNotifications = useCallback(async () => {
    const res = await backendApi.notifications.list({ limit: 8 }, { preferFlask: isFlaskConnected });
    if (res.ok) {
      setUnreadNotificationsCount(res.data.unreadCount);
      setHeaderNotifications(res.data.items);
    }
  }, [isFlaskConnected]);

  useEffect(() => {
    void loadHeaderNotifications();
  }, [loadHeaderNotifications]);

  useEffect(() => {
    const onHashChange = () => {
      setPortalRoute(parsePortalRouteFromHash());
      setActiveTab(readTabFromHash());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Airport modal state
  const [airportModalOpen, setAirportModalOpen] = useState(false);
  const [editingAirport, setEditingAirport] = useState<Airport | null>(null);

  // Flight modal state
  const [flightModalOpen, setFlightModalOpen] = useState(false);
  const [editingFlight, setEditingFlight] = useState<Flight | null>(null);

  // Passenger modal state
  const [passengerModalOpen, setPassengerModalOpen] = useState(false);
  const [editingPassenger, setEditingPassenger] = useState<Passenger | null>(null);

  // Booking modal state
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);

  // Gate modal state
  const [gateModalOpen, setGateModalOpen] = useState(false);
  const [editingGate, setEditingGate] = useState<Gate | null>(null);

  // Baggage modal state
  const [baggageModalOpen, setBaggageModalOpen] = useState(false);
  const [editingBaggage, setEditingBaggage] = useState<Baggage | null>(null);

  // Crew modal state
  const [crewModalOpen, setCrewModalOpen] = useState(false);
  const [editingCrew, setEditingCrew] = useState<Crew | null>(null);

  // Disruption modal state
  const [disruptionModalOpen, setDisruptionModalOpen] = useState(false);
  const [editingDisruption, setEditingDisruption] = useState<Disruption | null>(null);

  // Recovery Plan modal state
  const [recoveryModalOpen, setRecoveryModalOpen] = useState(false);
  const [editingRecoveryPlan, setEditingRecoveryPlan] = useState<RecoveryPlan | null>(null);
  const [defaultRecoveryDisruptionId, setDefaultRecoveryDisruptionId] = useState<
    string | undefined
  >(undefined);

  // Operational History modal state
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [editingHistory, setEditingHistory] = useState<OperationalHistory | null>(null);
  const [defaultHistoryDisruptionId, setDefaultHistoryDisruptionId] = useState<
    string | undefined
  >(undefined);

  // Confirm / error dialog state
  const [dialogState, setDialogState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    tone?: 'danger' | 'primary';
    onConfirm?: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
  });

  // Disruption Engine state (local browser demo storage)
  const [engineThresholds, setEngineThresholds] = useState<DetectionThresholds>(() =>
    loadEngineThresholds()
  );
  const [detectionHistory, setDetectionHistory] = useState<DetectionHistoryEntry[]>(() =>
    loadDetectionHistory()
  );
  const [autoScanEnabled, setAutoScanEnabled] = useState(true);
  const [lastScanAt, setLastScanAt] = useState<string | null>(null);
  const detectionHistoryRef = useRef<DetectionHistoryEntry[]>(detectionHistory);
  const lastAutoSignatureRef = useRef<string | null>(null);

  useEffect(() => {
    detectionHistoryRef.current = detectionHistory;
  }, [detectionHistory]);

  const [notice, setNotice] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [usersModalOpen, setUsersModalOpen] = useState(false);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
    window.setTimeout(() => {
      setNotice((current) => (current === message ? null : current));
    }, 3200);
  }, []);

  const airportsWithFlights = useMemo(() => {
    void revision;
    return aeroNexusDb.getAllAirportsWithFlights();
  }, [revision]);

  const airports = useMemo(() => {
    void revision;
    return aeroNexusDb.getAirports();
  }, [revision]);

  const flightsWithAirports = useMemo(() => {
    void revision;
    return aeroNexusDb.getAllFlightsWithAirports();
  }, [revision]);

  const passengersWithBookings = useMemo(() => {
    void revision;
    return aeroNexusDb.getAllPassengersWithBookings();
  }, [revision]);

  const passengers = useMemo(() => {
    void revision;
    return aeroNexusDb.getPassengers();
  }, [revision]);

  const bookingsWithRelations = useMemo(() => {
    void revision;
    return aeroNexusDb.getAllBookingsWithRelations();
  }, [revision]);

  const gatesWithRelations = useMemo(() => {
    void revision;
    return aeroNexusDb.getAllGatesWithRelations();
  }, [revision]);

  const baggageWithRelations = useMemo(() => {
    void revision;
    return aeroNexusDb.getAllBaggageWithRelations();
  }, [revision]);

  const crewWithRelations = useMemo(() => {
    void revision;
    return aeroNexusDb.getAllCrewWithRelations();
  }, [revision]);

  const disruptionsWithRelations = useMemo(() => {
    void revision;
    return aeroNexusDb.getAllDisruptionsWithRelations();
  }, [revision]);

  const disruptions = useMemo(() => {
    void revision;
    return aeroNexusDb.getDisruptions();
  }, [revision]);

  const recoveryPlansWithRelations = useMemo(() => {
    void revision;
    return aeroNexusDb.getAllRecoveryPlansWithRelations();
  }, [revision]);

  const operationalHistoryWithRelations = useMemo(() => {
    void revision;
    return aeroNexusDb.getAllOperationalHistoryWithRelations();
  }, [revision]);

  const airportsById = useMemo(
    () => new Map(airports.map((airport) => [airport.id, airport])),
    [airports]
  );

  const liveFindings = useMemo(
    () =>
      evaluateAllFlights(
        flightsWithAirports,
        engineThresholds,
        new Date().toISOString(),
        airportsById
      ),
    [flightsWithAirports, engineThresholds, airportsById]
  );

  const bumpRevision = useCallback(() => {
    setRevision((prev) => prev + 1);
  }, []);

  const syncFromFlask = useCallback(
    async (silent = false) => {
      if (auth.status !== 'authenticated') return;
      setFlaskSyncing(true);
      try {
        const [
          airportsRes,
          flightsRes,
          passengersRes,
          bookingsRes,
          gatesRes,
          baggageRes,
          crewRes,
          disruptionsRes,
          plansRes,
          historyRes,
          thresholdsRes,
          detectionHistoryRes,
        ] = await Promise.all([
          backendApi.airports.list(),
          backendApi.flights.list(),
          backendApi.passengers.list(),
          backendApi.bookings.list(),
          backendApi.gates.list(),
          backendApi.baggage.list(),
          backendApi.crew.list(),
          backendApi.disruptions.list(),
          backendApi.recoveryPlans.list(),
          backendApi.operationalHistory.list(),
          backendApi.engine.getThresholds(),
          backendApi.engine.listHistory({ limit: 200 }),
        ]);

        const failed = [
          airportsRes,
          flightsRes,
          passengersRes,
          bookingsRes,
          gatesRes,
          baggageRes,
          crewRes,
          disruptionsRes,
          plansRes,
          historyRes,
        ].find((r) => !r.ok);

        if (failed && !failed.ok) {
          if (!silent) showNotice(`Flask sync error: ${failed.error}`);
          return;
        }

        if (
          airportsRes.ok &&
          flightsRes.ok &&
          passengersRes.ok &&
          bookingsRes.ok &&
          gatesRes.ok &&
          baggageRes.ok &&
          crewRes.ok &&
          disruptionsRes.ok &&
          plansRes.ok &&
          historyRes.ok
        ) {
          aeroNexusDb.replaceState(
            {
              airports: airportsRes.data.items,
              flights: flightsRes.data.items,
              passengers: passengersRes.data.items,
              bookings: bookingsRes.data.items,
              gates: gatesRes.data.items,
              baggage: baggageRes.data.items,
              crew: crewRes.data.items,
              disruptions: disruptionsRes.data.items,
              recoveryPlans: plansRes.data.items,
              operationalHistory: historyRes.data.items,
            },
            false
          );
          if (thresholdsRes.ok) {
            setEngineThresholds({
              delayThresholdMinutes: thresholdsRes.data.thresholds.delayThresholdMinutes,
              significantDelayThresholdMinutes:
                thresholdsRes.data.thresholds.significantDelayThresholdMinutes,
              majorDelayThresholdMinutes: thresholdsRes.data.thresholds.majorDelayThresholdMinutes,
            });
          }
          if (detectionHistoryRes.ok) {
            detectionHistoryRef.current = detectionHistoryRes.data.items;
            setDetectionHistory(detectionHistoryRes.data.items);
          }
          bumpRevision();
          if (!silent) {
            showNotice('Synced operational data from Flask backend.');
          }
        }
      } finally {
        setFlaskSyncing(false);
      }
    },
    [auth.status, bumpRevision, showNotice]
  );

  const wasFlaskRef = useRef(false);
  useEffect(() => {
    if (auth.status === 'authenticated') {
      wasFlaskRef.current = true;
      void syncFromFlask(true);
    } else if (wasFlaskRef.current && auth.status !== 'checking') {
      wasFlaskRef.current = false;
      aeroNexusDb.reloadFromStorage();
      setEngineThresholds(loadEngineThresholds());
      const localHist = loadDetectionHistory();
      detectionHistoryRef.current = localHist;
      setDetectionHistory(localHist);
      bumpRevision();
    }
  }, [auth.status, syncFromFlask, bumpRevision]);

  const handleFlaskWriteError = useCallback(
    (actionLabel: string, error: string) => {
      setDialogState({
        isOpen: true,
        title: `Flask backend rejected ${actionLabel}`,
        message: error,
      });
    },
    []
  );

  const mirrorSaveToFlask = useCallback(
    (
      label: string,
      action: () => Promise<{ ok: boolean; error?: string }>
    ) => {
      if (!isFlaskConnected) return;
      void action().then((res) => {
        if (!res.ok) {
          handleFlaskWriteError(label, res.error ?? 'Request failed.');
        }
        void syncFromFlask(true);
      });
    },
    [isFlaskConnected, handleFlaskWriteError, syncFromFlask]
  );

  const navigateToTab = useCallback((tab: NavTab) => {
    setPortalRoute(null);
    setActiveTab(tab);
    setMobileMenuOpen(false);
    if (typeof window !== 'undefined') {
      const nextHash = `#/${tab}`;
      if (window.location.hash !== nextHash) {
        window.location.hash = nextHash;
      }
    }
  }, []);

  const handleOpenBookingComms = useCallback(
    (bookingId: string, section: 'whatsapp' | 'qr_checkin' | 'rebooking') => {
      setCommsBookingId(bookingId);
      setCommsSection(section);
      navigateToTab('comms');
    },
    [navigateToTab]
  );

  const handleBookingUpdatedFromComms = useCallback(
    (updatedBooking?: {
      id: string;
      flightId: string;
      seatNumber: string;
      bookingStatus: string;
      travelStatus: string;
      updatedAt: string;
    }) => {
      if (updatedBooking) {
        const nextBookingStatus = Object.values(BookingStatus).includes(
          updatedBooking.bookingStatus as BookingStatus
        )
          ? (updatedBooking.bookingStatus as BookingStatus)
          : undefined;
        const nextTravelStatus = Object.values(TravelStatus).includes(
          updatedBooking.travelStatus as TravelStatus
        )
          ? (updatedBooking.travelStatus as TravelStatus)
          : undefined;

        aeroNexusDb.updateBooking(updatedBooking.id, {
          flightId: updatedBooking.flightId,
          seatNumber: updatedBooking.seatNumber,
          ...(nextBookingStatus ? { bookingStatus: nextBookingStatus } : {}),
          ...(nextTravelStatus ? { travelStatus: nextTravelStatus } : {}),
          updatedAt: updatedBooking.updatedAt,
        });
        bumpRevision();
        showNotice(`Booking ${updatedBooking.id} updated via passenger service.`);
      }
      if (isFlaskConnected) {
        void syncFromFlask(true);
      }
    },
    [bumpRevision, isFlaskConnected, showNotice, syncFromFlask]
  );

  // ---- Airport handlers ----

  const handleOpenAddAirport = () => {
    setEditingAirport(null);
    setAirportModalOpen(true);
  };

  const handleOpenEditAirport = (airport: Airport) => {
    setEditingAirport(airport);
    setAirportModalOpen(true);
  };

  const handleSaveAirport = (
    payload: Partial<Airport>,
    originalId?: string
  ): { ok: true } | { ok: false; issues: ValidationIssue[] } => {
    const result = originalId
      ? aeroNexusDb.updateAirport(originalId, payload)
      : aeroNexusDb.createAirport(payload);

    if (!result.ok) {
      return { ok: false, issues: result.issues };
    }
    bumpRevision();
    if (isFlaskConnected) {
      mirrorSaveToFlask('airport save', () =>
        originalId
          ? backendApi.airports.update(originalId, payload)
          : backendApi.airports.create(result.value)
      );
    }
    showNotice(
      originalId
        ? `Updated airport ${result.value.iataCode} (${result.value.id}).`
        : `Created airport ${result.value.iataCode} (${result.value.id}).`
    );
    return { ok: true };
  };

  const handleDeleteAirportRequest = (airport: Airport) => {
    const refFlights = flightsWithAirports.filter(
      (f) => f.originAirportId === airport.id || f.destinationAirportId === airport.id
    );
    const refGates = gatesWithRelations.filter((g) => g.airportId === airport.id);
    const refCrew = crewWithRelations.filter((c) => c.baseAirportId === airport.id);

    if (refFlights.length > 0 || refGates.length > 0 || refCrew.length > 0) {
      const parts: string[] = [];
      if (refFlights.length > 0) {
        parts.push(
          `${refFlights.length} flight${refFlights.length === 1 ? '' : 's'} (${refFlights
            .map((f) => f.flightNumber)
            .join(', ')})`
        );
      }
      if (refGates.length > 0) {
        parts.push(
          `${refGates.length} gate${refGates.length === 1 ? '' : 's'} (${refGates
            .map((g) => g.gateCode)
            .join(', ')})`
        );
      }
      if (refCrew.length > 0) {
        parts.push(
          `${refCrew.length} crew member${refCrew.length === 1 ? '' : 's'} (${refCrew
            .map((c) => c.employeeCode)
            .join(', ')})`
        );
      }
      setDialogState({
        isOpen: true,
        title: 'Cannot delete referenced airport',
        message: `${airport.iataCode} (${airport.id}) is currently referenced by ${parts.join(', ')}. Delete or reassign those records first to preserve foreign-key integrity.`,
      });
      return;
    }

    setDialogState({
      isOpen: true,
      title: `Delete airport ${airport.iataCode}?`,
      message: `This will permanently remove ${airport.name} (${airport.id}) from local storage.`,
      confirmLabel: 'Delete Airport',
      tone: 'danger',
      onConfirm: () => {
        const result = aeroNexusDb.deleteAirport(airport.id);
        if (!result.ok) {
          showNotice(result.message ?? 'Could not delete airport.');
          return;
        }
        bumpRevision();
        if (isFlaskConnected) {
          mirrorSaveToFlask('airport delete', () => backendApi.airports.remove(airport.id));
        }
        showNotice(`Deleted airport ${airport.iataCode}.`);
      },
    });
  };

  // ---- Flight handlers ----

  const handleOpenAddFlight = () => {
    setEditingFlight(null);
    setFlightModalOpen(true);
  };

  const handleOpenEditFlight = (flight: Flight) => {
    setEditingFlight(flight);
    setFlightModalOpen(true);
  };

  const handleSaveFlight = (
    payload: Partial<Flight>,
    originalId?: string
  ): { ok: true } | { ok: false; issues: ValidationIssue[] } => {
    const result = originalId
      ? aeroNexusDb.updateFlight(originalId, payload)
      : aeroNexusDb.createFlight(payload);

    if (!result.ok) {
      return { ok: false, issues: result.issues };
    }
    bumpRevision();
    if (isFlaskConnected) {
      mirrorSaveToFlask('flight save', () =>
        originalId
          ? backendApi.flights.update(originalId, payload)
          : backendApi.flights.create(result.value)
      );
    }
    showNotice(
      originalId
        ? `Updated flight ${result.value.flightNumber} (${result.value.id}).`
        : `Created flight ${result.value.flightNumber} (${result.value.id}).`
    );
    return { ok: true };
  };

  const handleDeleteFlightRequest = (flight: Flight) => {
    const refBookings = bookingsWithRelations.filter((b) => b.flightId === flight.id);
    const refGates = gatesWithRelations.filter((g) => g.assignedFlightId === flight.id);
    const refBaggage = baggageWithRelations.filter((b) => b.flightId === flight.id);
    const refCrew = crewWithRelations.filter((c) => c.assignedFlightId === flight.id);
    const refDisruptions = disruptions.filter((d) =>
      d.affectedFlightIds.includes(flight.id)
    );
    const refHistory = operationalHistoryWithRelations.filter(
      (h) => h.flightId === flight.id
    );

    if (
      refBookings.length > 0 ||
      refGates.length > 0 ||
      refBaggage.length > 0 ||
      refCrew.length > 0 ||
      refDisruptions.length > 0 ||
      refHistory.length > 0
    ) {
      const parts: string[] = [];
      if (refBookings.length > 0) {
        parts.push(
          `${refBookings.length} booking${refBookings.length === 1 ? '' : 's'} (${refBookings
            .map((b) => b.bookingReference)
            .join(', ')})`
        );
      }
      if (refGates.length > 0) {
        parts.push(
          `${refGates.length} gate${refGates.length === 1 ? '' : 's'} (${refGates
            .map((g) => g.gateCode)
            .join(', ')})`
        );
      }
      if (refBaggage.length > 0) {
        parts.push(
          `${refBaggage.length} baggage item${refBaggage.length === 1 ? '' : 's'} (${refBaggage
            .map((b) => b.tagNumber)
            .join(', ')})`
        );
      }
      if (refCrew.length > 0) {
        parts.push(
          `${refCrew.length} crew member${refCrew.length === 1 ? '' : 's'} (${refCrew
            .map((c) => c.employeeCode)
            .join(', ')})`
        );
      }
      if (refDisruptions.length > 0) {
        parts.push(
          `${refDisruptions.length} disruption${refDisruptions.length === 1 ? '' : 's'} (${refDisruptions
            .map((d) => d.id)
            .join(', ')})`
        );
      }
      if (refHistory.length > 0) {
        parts.push(
          `${refHistory.length} operational history record${refHistory.length === 1 ? '' : 's'} (${refHistory
            .map((h) => h.id)
            .join(', ')})`
        );
      }
      setDialogState({
        isOpen: true,
        title: 'Cannot delete referenced flight',
        message: `${flight.flightNumber} (${flight.id}) is currently referenced by ${parts.join(', ')}. Delete or reassign those records first to preserve foreign-key integrity.`,
      });
      return;
    }

    setDialogState({
      isOpen: true,
      title: `Delete flight ${flight.flightNumber}?`,
      message: `This will permanently remove flight record ${flight.id} from local storage.`,
      confirmLabel: 'Delete Flight',
      tone: 'danger',
      onConfirm: () => {
        const result = aeroNexusDb.deleteFlight(flight.id);
        if (!result.ok) {
          showNotice(result.message ?? 'Could not delete flight.');
          return;
        }
        bumpRevision();
        if (isFlaskConnected) {
          mirrorSaveToFlask('flight delete', () => backendApi.flights.remove(flight.id));
        }
        showNotice(`Deleted flight ${flight.flightNumber}.`);
      },
    });
  };

  // ---- Passenger handlers ----

  const handleOpenAddPassenger = () => {
    setEditingPassenger(null);
    setPassengerModalOpen(true);
  };

  const handleOpenEditPassenger = (passenger: Passenger) => {
    setEditingPassenger(passenger);
    setPassengerModalOpen(true);
  };

  const handleSavePassenger = (
    payload: Partial<Passenger>,
    originalId?: string
  ): { ok: true } | { ok: false; issues: ValidationIssue[] } => {
    const result = originalId
      ? aeroNexusDb.updatePassenger(originalId, payload)
      : aeroNexusDb.createPassenger(payload);

    if (!result.ok) {
      return { ok: false, issues: result.issues };
    }
    bumpRevision();
    if (isFlaskConnected) {
      mirrorSaveToFlask('passenger save', () =>
        originalId
          ? backendApi.passengers.update(originalId, payload)
          : backendApi.passengers.create(result.value)
      );
    }
    showNotice(
      originalId
        ? `Updated passenger ${result.value.fullName} (${result.value.id}).`
        : `Created passenger ${result.value.fullName} (${result.value.id}).`
    );
    return { ok: true };
  };

  const handleDeletePassengerRequest = (passenger: Passenger) => {
    const refBookings = bookingsWithRelations.filter(
      (b) => b.passengerId === passenger.id
    );
    const refBaggage = baggageWithRelations.filter(
      (b) => b.passengerId === passenger.id
    );
    if (refBookings.length > 0 || refBaggage.length > 0) {
      const parts: string[] = [];
      if (refBookings.length > 0) {
        parts.push(
          `${refBookings.length} booking${refBookings.length === 1 ? '' : 's'} (${refBookings
            .map((b) => b.bookingReference)
            .join(', ')})`
        );
      }
      if (refBaggage.length > 0) {
        parts.push(
          `${refBaggage.length} baggage item${refBaggage.length === 1 ? '' : 's'} (${refBaggage
            .map((b) => b.tagNumber)
            .join(', ')})`
        );
      }
      setDialogState({
        isOpen: true,
        title: 'Cannot delete referenced passenger',
        message: `${passenger.fullName} (${passenger.id}) is currently referenced by ${parts.join(', ')}. Delete or reassign those records first to preserve foreign-key integrity.`,
      });
      return;
    }

    setDialogState({
      isOpen: true,
      title: `Delete passenger ${passenger.fullName}?`,
      message: `This will permanently remove passenger record ${passenger.id} from local storage.`,
      confirmLabel: 'Delete Passenger',
      tone: 'danger',
      onConfirm: () => {
        const result = aeroNexusDb.deletePassenger(passenger.id);
        if (!result.ok) {
          showNotice(result.message ?? 'Could not delete passenger.');
          return;
        }
        bumpRevision();
        if (isFlaskConnected) {
          mirrorSaveToFlask('passenger delete', () => backendApi.passengers.remove(passenger.id));
        }
        showNotice(`Deleted passenger ${passenger.fullName}.`);
      },
    });
  };

  // ---- Booking handlers ----

  const handleOpenAddBooking = () => {
    setEditingBooking(null);
    setBookingModalOpen(true);
  };

  const handleOpenEditBooking = (booking: Booking) => {
    setEditingBooking(booking);
    setBookingModalOpen(true);
  };

  const handleSaveBooking = (
    payload: Partial<Booking>,
    originalId?: string
  ): { ok: true } | { ok: false; issues: ValidationIssue[] } => {
    const result = originalId
      ? aeroNexusDb.updateBooking(originalId, payload)
      : aeroNexusDb.createBooking(payload);

    if (!result.ok) {
      return { ok: false, issues: result.issues };
    }
    bumpRevision();
    if (isFlaskConnected) {
      mirrorSaveToFlask('booking save', () =>
        originalId
          ? backendApi.bookings.update(originalId, payload)
          : backendApi.bookings.create(result.value)
      );
    }
    showNotice(
      originalId
        ? `Updated booking ${result.value.bookingReference} (${result.value.id}).`
        : `Created booking ${result.value.bookingReference} (${result.value.id}).`
    );
    return { ok: true };
  };

  const handleDeleteBookingRequest = (booking: Booking) => {
    const refBaggage = baggageWithRelations.filter((b) => b.bookingId === booking.id);
    if (refBaggage.length > 0) {
      const tags = refBaggage.map((b) => b.tagNumber).join(', ');
      setDialogState({
        isOpen: true,
        title: 'Cannot delete referenced booking',
        message: `Booking ${booking.bookingReference} (${booking.id}) is currently referenced by ${refBaggage.length} baggage item${refBaggage.length === 1 ? '' : 's'}: ${tags}. Delete or reassign those baggage items first to preserve foreign-key integrity.`,
      });
      return;
    }

    setDialogState({
      isOpen: true,
      title: `Delete booking ${booking.bookingReference}?`,
      message: `This will permanently remove booking record ${booking.id} from local storage.`,
      confirmLabel: 'Delete Booking',
      tone: 'danger',
      onConfirm: () => {
        const result = aeroNexusDb.deleteBooking(booking.id);
        if (!result.ok) {
          showNotice(result.message ?? 'Could not delete booking.');
          return;
        }
        bumpRevision();
        if (isFlaskConnected) {
          mirrorSaveToFlask('booking delete', () => backendApi.bookings.remove(booking.id));
        }
        showNotice(`Deleted booking ${booking.bookingReference}.`);
      },
    });
  };

  // ---- Gate handlers ----

  const handleOpenAddGate = () => {
    setEditingGate(null);
    setGateModalOpen(true);
  };

  const handleOpenEditGate = (gate: Gate) => {
    setEditingGate(gate);
    setGateModalOpen(true);
  };

  const handleSaveGate = (
    payload: Partial<Gate>,
    originalId?: string
  ): { ok: true } | { ok: false; issues: ValidationIssue[] } => {
    const result = originalId
      ? aeroNexusDb.updateGate(originalId, payload)
      : aeroNexusDb.createGate(payload);

    if (!result.ok) {
      return { ok: false, issues: result.issues };
    }
    bumpRevision();
    if (isFlaskConnected) {
      mirrorSaveToFlask('gate save', () =>
        originalId
          ? backendApi.gates.update(originalId, payload)
          : backendApi.gates.create(result.value)
      );
    }
    showNotice(
      originalId
        ? `Updated gate ${result.value.gateCode} (${result.value.id}).`
        : `Created gate ${result.value.gateCode} (${result.value.id}).`
    );
    return { ok: true };
  };

  const handleDeleteGateRequest = (gate: Gate) => {
    setDialogState({
      isOpen: true,
      title: `Delete gate ${gate.gateCode}?`,
      message: `This will permanently remove gate record ${gate.id} from local storage.`,
      confirmLabel: 'Delete Gate',
      tone: 'danger',
      onConfirm: () => {
        const result = aeroNexusDb.deleteGate(gate.id);
        if (!result.ok) {
          showNotice(result.message ?? 'Could not delete gate.');
          return;
        }
        bumpRevision();
        if (isFlaskConnected) {
          mirrorSaveToFlask('gate delete', () => backendApi.gates.remove(gate.id));
        }
        showNotice(`Deleted gate ${gate.gateCode}.`);
      },
    });
  };

  // ---- Baggage handlers ----

  const handleOpenAddBaggage = () => {
    setEditingBaggage(null);
    setBaggageModalOpen(true);
  };

  const handleOpenEditBaggage = (item: Baggage) => {
    setEditingBaggage(item);
    setBaggageModalOpen(true);
  };

  const handleSaveBaggage = (
    payload: Partial<Baggage>,
    originalId?: string
  ): { ok: true } | { ok: false; issues: ValidationIssue[] } => {
    const result = originalId
      ? aeroNexusDb.updateBaggage(originalId, payload)
      : aeroNexusDb.createBaggage(payload);

    if (!result.ok) {
      return { ok: false, issues: result.issues };
    }
    bumpRevision();
    if (isFlaskConnected) {
      mirrorSaveToFlask('baggage save', () =>
        originalId
          ? backendApi.baggage.update(originalId, payload)
          : backendApi.baggage.create(result.value)
      );
    }
    showNotice(
      originalId
        ? `Updated baggage ${result.value.tagNumber} (${result.value.id}).`
        : `Created baggage ${result.value.tagNumber} (${result.value.id}).`
    );
    return { ok: true };
  };

  const handleDeleteBaggageRequest = (item: Baggage) => {
    setDialogState({
      isOpen: true,
      title: `Delete baggage ${item.tagNumber}?`,
      message: `This will permanently remove baggage record ${item.id} from local storage.`,
      confirmLabel: 'Delete Baggage',
      tone: 'danger',
      onConfirm: () => {
        const result = aeroNexusDb.deleteBaggage(item.id);
        if (!result.ok) {
          showNotice(result.message ?? 'Could not delete baggage item.');
          return;
        }
        bumpRevision();
        if (isFlaskConnected) {
          mirrorSaveToFlask('baggage delete', () => backendApi.baggage.remove(item.id));
        }
        showNotice(`Deleted baggage ${item.tagNumber}.`);
      },
    });
  };

  // ---- Crew handlers ----

  const handleOpenAddCrew = () => {
    setEditingCrew(null);
    setCrewModalOpen(true);
  };

  const handleOpenEditCrew = (member: Crew) => {
    setEditingCrew(member);
    setCrewModalOpen(true);
  };

  const handleSaveCrew = (
    payload: Partial<Crew>,
    originalId?: string
  ): { ok: true } | { ok: false; issues: ValidationIssue[] } => {
    const result = originalId
      ? aeroNexusDb.updateCrew(originalId, payload)
      : aeroNexusDb.createCrew(payload);

    if (!result.ok) {
      return { ok: false, issues: result.issues };
    }
    bumpRevision();
    if (isFlaskConnected) {
      mirrorSaveToFlask('crew save', () =>
        originalId
          ? backendApi.crew.update(originalId, payload)
          : backendApi.crew.create(result.value)
      );
    }
    showNotice(
      originalId
        ? `Updated crew member ${result.value.fullName} (${result.value.employeeCode}).`
        : `Created crew member ${result.value.fullName} (${result.value.employeeCode}).`
    );
    return { ok: true };
  };

  const handleDeleteCrewRequest = (member: Crew) => {
    setDialogState({
      isOpen: true,
      title: `Delete crew member ${member.fullName}?`,
      message: `This will permanently remove crew record ${member.id} (${member.employeeCode}) from local storage.`,
      confirmLabel: 'Delete Crew Member',
      tone: 'danger',
      onConfirm: () => {
        const result = aeroNexusDb.deleteCrew(member.id);
        if (!result.ok) {
          showNotice(result.message ?? 'Could not delete crew member.');
          return;
        }
        bumpRevision();
        if (isFlaskConnected) {
          mirrorSaveToFlask('crew delete', () => backendApi.crew.remove(member.id));
        }
        showNotice(`Deleted crew member ${member.fullName}.`);
      },
    });
  };

  // ---- Disruption handlers ----

  const handleOpenAddDisruption = () => {
    setEditingDisruption(null);
    setDisruptionModalOpen(true);
  };

  const handleOpenEditDisruption = (disruption: Disruption) => {
    setEditingDisruption(disruption);
    setDisruptionModalOpen(true);
  };

  const handleSaveDisruption = (
    payload: Partial<Disruption>,
    originalId?: string
  ): { ok: true } | { ok: false; issues: ValidationIssue[] } => {
    const previousStatus = originalId
      ? disruptions.find((d) => d.id === originalId)?.status
      : undefined;
    const result = originalId
      ? aeroNexusDb.updateDisruption(originalId, payload)
      : aeroNexusDb.createDisruption(payload);

    if (!result.ok) {
      return { ok: false, issues: result.issues };
    }
    bumpRevision();
    if (isFlaskConnected) {
      mirrorSaveToFlask('disruption save', () =>
        originalId
          ? backendApi.disruptions.update(originalId, payload)
          : backendApi.disruptions.create(result.value)
      );
    }
    if (originalId && previousStatus && previousStatus !== result.value.status) {
      showNotice(
        `Updated ${result.value.id} (${previousStatus} → ${result.value.status}) and logged history.`
      );
    } else {
      showNotice(
        originalId
          ? `Updated disruption ${result.value.id}.`
          : `Created disruption ${result.value.id} with initial history record.`
      );
    }
    return { ok: true };
  };

  const handleDeleteDisruptionRequest = (disruption: Disruption) => {
    const refPlans = recoveryPlansWithRelations.filter(
      (p) => p.disruptionId === disruption.id
    );
    const refHistory = operationalHistoryWithRelations.filter(
      (h) => h.disruptionId === disruption.id
    );

    if (refPlans.length > 0 || refHistory.length > 0) {
      const parts: string[] = [];
      if (refPlans.length > 0) {
        parts.push(
          `${refPlans.length} recovery plan${refPlans.length === 1 ? '' : 's'} (${refPlans
            .map((p) => p.id)
            .join(', ')})`
        );
      }
      if (refHistory.length > 0) {
        parts.push(
          `${refHistory.length} operational history record${
            refHistory.length === 1 ? '' : 's'
          } (${refHistory.map((h) => h.id).join(', ')})`
        );
      }
      setDialogState({
        isOpen: true,
        title: 'Cannot delete referenced disruption',
        message: `${disruption.id} is currently referenced by ${parts.join(', ')}. Delete those records first to preserve foreign-key integrity.`,
      });
      return;
    }

    setDialogState({
      isOpen: true,
      title: `Delete disruption ${disruption.id}?`,
      message: `This will permanently remove disruption record ${disruption.id} from browser demo storage.`,
      confirmLabel: 'Delete Disruption',
      tone: 'danger',
      onConfirm: () => {
        const result = aeroNexusDb.deleteDisruption(disruption.id);
        if (!result.ok) {
          showNotice(result.message ?? 'Could not delete disruption.');
          return;
        }
        bumpRevision();
        if (isFlaskConnected) {
          mirrorSaveToFlask('disruption delete', () => backendApi.disruptions.remove(disruption.id));
        }
        showNotice(`Deleted disruption ${disruption.id}.`);
      },
    });
  };

  // ---- Recovery Plan handlers ----

  const handleOpenAddRecoveryPlan = (defaultDisruptionId?: string) => {
    setEditingRecoveryPlan(null);
    setDefaultRecoveryDisruptionId(defaultDisruptionId);
    setRecoveryModalOpen(true);
  };

  const handleOpenEditRecoveryPlan = (plan: RecoveryPlan) => {
    setEditingRecoveryPlan(plan);
    setDefaultRecoveryDisruptionId(plan.disruptionId);
    setRecoveryModalOpen(true);
  };

  const handleSaveRecoveryPlan = (
    payload: Partial<RecoveryPlan>,
    originalId?: string
  ): { ok: true } | { ok: false; issues: ValidationIssue[] } => {
    const result = originalId
      ? aeroNexusDb.updateRecoveryPlan(originalId, payload)
      : aeroNexusDb.createRecoveryPlan(payload);

    if (!result.ok) {
      return { ok: false, issues: result.issues };
    }
    bumpRevision();
    if (isFlaskConnected) {
      mirrorSaveToFlask('recovery plan save', () =>
        originalId
          ? backendApi.recoveryPlans.update(originalId, payload)
          : backendApi.recoveryPlans.create(result.value)
      );
    }
    showNotice(
      originalId
        ? `Updated recovery plan ${result.value.id}.`
        : `Created recovery plan ${result.value.id} for ${result.value.disruptionId}.`
    );
    return { ok: true };
  };

  const handleDeleteRecoveryPlanRequest = (plan: RecoveryPlan) => {
    setDialogState({
      isOpen: true,
      title: `Delete recovery plan ${plan.id}?`,
      message: `This will permanently remove recovery plan ${plan.id} (${plan.recoveryStrategy}) from browser demo storage.`,
      confirmLabel: 'Delete Plan',
      tone: 'danger',
      onConfirm: () => {
        const result = aeroNexusDb.deleteRecoveryPlan(plan.id);
        if (!result.ok) {
          showNotice(result.message ?? 'Could not delete recovery plan.');
          return;
        }
        bumpRevision();
        if (isFlaskConnected) {
          mirrorSaveToFlask('recovery plan delete', () => backendApi.recoveryPlans.remove(plan.id));
        }
        showNotice(`Deleted recovery plan ${plan.id}.`);
      },
    });
  };

  const handleApplyAiRecommendation = useCallback(
    (disruptionId: string, action: AiRecommendedAction) => {
      const priority = Object.values(RecoveryPriority).includes(
        action.priority as RecoveryPriority
      )
        ? (action.priority as RecoveryPriority)
        : RecoveryPriority.MEDIUM;

      const payload: Partial<RecoveryPlan> = {
        disruptionId,
        recoveryStrategy: action.recoveryStrategy.slice(0, 140),
        actionDescription: action.actionDescription.slice(0, 900),
        assignedTeam: action.assignedTeam.slice(0, 120),
        priority,
        estimatedRecoveryTime: action.estimatedRecoveryTime.slice(0, 60),
        status: RecoveryStatus.PENDING,
      };

      const res = aeroNexusDb.createRecoveryPlan(payload);
      if (!res.ok) {
        showNotice(res.issues[0]?.message ?? 'Could not save AI recommendation.');
        return;
      }
      bumpRevision();
      if (isFlaskConnected) {
        mirrorSaveToFlask('AI recovery plan save', () => backendApi.recoveryPlans.create(res.value));
      }
      showNotice(`Saved AI recommendation as recovery plan ${res.value.id}.`);
    },
    [bumpRevision, isFlaskConnected, mirrorSaveToFlask, showNotice]
  );

  const handleSavePipelineRecommendation = useCallback(
    (action: PipelinePrioritizedAction, runId: string) => {
      const targetDisruption =
        disruptions.find((d) => d.status !== 'RESOLVED') ?? disruptions[0];
      if (!targetDisruption) {
        showNotice('Create or detect a disruption before tracking a recovery plan.');
        return;
      }
      const priority = Object.values(RecoveryPriority).includes(
        action.priority as RecoveryPriority
      )
        ? (action.priority as RecoveryPriority)
        : RecoveryPriority.MEDIUM;

      const payload: Partial<RecoveryPlan> = {
        disruptionId: targetDisruption.id,
        recoveryStrategy: `${action.sourceAgent}: ${action.action}`.slice(0, 140),
        actionDescription: `[From Pipeline ${runId}] ${action.action}`.slice(0, 900),
        assignedTeam: action.sourceAgent.slice(0, 120),
        priority,
        estimatedRecoveryTime: '45 min',
        status: RecoveryStatus.PENDING,
      };
      const res = aeroNexusDb.createRecoveryPlan(payload);
      if (!res.ok) {
        showNotice(res.issues[0]?.message ?? 'Could not track recovery recommendation.');
        return;
      }
      bumpRevision();
      if (isFlaskConnected) {
        mirrorSaveToFlask('pipeline recovery plan save', () =>
          backendApi.recoveryPlans.create(res.value)
        );
      }
      showNotice(`Tracked ${action.id} as recovery plan ${res.value.id}.`);
    },
    [bumpRevision, disruptions, isFlaskConnected, mirrorSaveToFlask, showNotice]
  );

  // ---- Operational History handlers ----

  const handleOpenAddHistory = (defaultDisruptionId?: string) => {
    setEditingHistory(null);
    setDefaultHistoryDisruptionId(defaultDisruptionId);
    setHistoryModalOpen(true);
  };

  const handleOpenEditHistory = (entry: OperationalHistory) => {
    setEditingHistory(entry);
    setDefaultHistoryDisruptionId(entry.disruptionId);
    setHistoryModalOpen(true);
  };

  const handleSaveHistory = (
    payload: Partial<OperationalHistory>,
    originalId?: string
  ): { ok: true } | { ok: false; issues: ValidationIssue[] } => {
    const result = originalId
      ? aeroNexusDb.updateOperationalHistory(originalId, payload)
      : aeroNexusDb.createOperationalHistory(payload);

    if (!result.ok) {
      return { ok: false, issues: result.issues };
    }
    bumpRevision();
    if (isFlaskConnected) {
      mirrorSaveToFlask('history save', () =>
        originalId
          ? backendApi.operationalHistory.update(originalId, payload)
          : backendApi.operationalHistory.create(result.value)
      );
    }
    showNotice(
      originalId
        ? `Updated history entry ${result.value.id}.`
        : `Logged history entry ${result.value.id} for ${result.value.disruptionId}.`
    );
    return { ok: true };
  };

  const handleDeleteHistoryRequest = (entry: OperationalHistory) => {
    setDialogState({
      isOpen: true,
      title: `Delete history record ${entry.id}?`,
      message: `This will permanently remove operational history record ${entry.id} from browser demo storage.`,
      confirmLabel: 'Delete Entry',
      tone: 'danger',
      onConfirm: () => {
        const result = aeroNexusDb.deleteOperationalHistory(entry.id);
        if (!result.ok) {
          showNotice(result.message ?? 'Could not delete history entry.');
          return;
        }
        bumpRevision();
        if (isFlaskConnected) {
          mirrorSaveToFlask('history delete', () => backendApi.operationalHistory.remove(entry.id));
        }
        showNotice(`Deleted history record ${entry.id}.`);
      },
    });
  };

  // ---- Disruption Engine handlers ----

  const handleRunDetectionScan = useCallback(
    (source: 'manual' | 'auto' = 'manual', overrideThresholds?: DetectionThresholds) => {
      if (isFlaskConnected) {
        if (source === 'auto') return;
        void backendApi.engine.runScan().then((res) => {
          if (!res.ok) {
            handleFlaskWriteError('detection scan', res.error);
            return;
          }
          const s = res.data.summary;
          setLastScanAt(s.timestamp);
          showNotice(
            `Flask scan complete: ${s.created} created, ${s.updated} updated, ${s.resolved} resolved.`
          );
          void syncFromFlask(true);
        });
        return;
      }

      const activeThresholds = overrideThresholds ?? engineThresholds;
      const nowIso = new Date().toISOString();
      const currentFlights = aeroNexusDb.getAllFlightsWithAirports();
      const currentDisruptions = aeroNexusDb.getDisruptions();
      const currentAirports = aeroNexusDb.getAirports();
      const currentAirportMap = new Map(currentAirports.map((a) => [a.id, a]));

      const plan = scan_and_detect_disruptions(
        currentFlights,
        currentDisruptions,
        detectionHistoryRef.current,
        activeThresholds,
        nowIso,
        currentAirportMap
      );

      let createdCount = 0;
      let updatedCount = 0;
      let resolvedCount = 0;

      for (const payload of plan.newDisruptions) {
        const res = aeroNexusDb.createDisruption(payload);
        if (res.ok) createdCount += 1;
      }

      for (const update of plan.updatedDisruptions) {
        const res = aeroNexusDb.updateDisruption(update.originalId, update.patch);
        if (res.ok) updatedCount += 1;
      }

      for (const resolved of plan.resolvedDisruptions) {
        const res = aeroNexusDb.updateDisruption(resolved.originalId, resolved.patch);
        if (res.ok) resolvedCount += 1;
      }

      if (plan.historyEntries.length > 0) {
        const nextHistory = [...plan.historyEntries, ...detectionHistoryRef.current].slice(
          0,
          200
        );
        detectionHistoryRef.current = nextHistory;
        setDetectionHistory(nextHistory);
        saveDetectionHistory(nextHistory);
      }

      setLastScanAt(nowIso);

      if (createdCount > 0 || updatedCount > 0 || resolvedCount > 0) {
        bumpRevision();
        const parts: string[] = [];
        if (createdCount > 0) parts.push(`${createdCount} created`);
        if (updatedCount > 0) parts.push(`${updatedCount} updated`);
        if (resolvedCount > 0) parts.push(`${resolvedCount} resolved`);
        if (source === 'manual' && plan.skippedDuplicateCount > 0) {
          parts.push(
            `${plan.skippedDuplicateCount} duplicate${plan.skippedDuplicateCount === 1 ? '' : 's'} skipped`
          );
        }
        showNotice(
          source === 'auto'
            ? `Auto-scan: ${parts.join(', ')}.`
            : `Scan complete: ${parts.join(', ')}.`
        );
      } else if (source === 'manual') {
        showNotice(
          `Scan complete: ${plan.findings.length} finding${plan.findings.length === 1 ? '' : 's'} evaluated, ${plan.skippedDuplicateCount} active duplicate${plan.skippedDuplicateCount === 1 ? '' : 's'} skipped.`
        );
      }
    },
    [engineThresholds, bumpRevision, showNotice, isFlaskConnected, handleFlaskWriteError, syncFromFlask]
  );

  // Guarded continuous evaluation when flight data or thresholds change.
  const monitorSignature = useMemo(() => {
    const flightKey = flightsWithAirports
      .map(
        (f) =>
          `${f.id}:${f.status}:${f.scheduledDepartureTime}:${f.estimatedDepartureTime}:${f.scheduledArrivalTime}:${f.estimatedArrivalTime}`
      )
      .sort()
      .join('|');
    return `${engineThresholds.delayThresholdMinutes}/${engineThresholds.significantDelayThresholdMinutes}/${engineThresholds.majorDelayThresholdMinutes}::${flightKey}`;
  }, [flightsWithAirports, engineThresholds]);

  useEffect(() => {
    if (!autoScanEnabled || isFlaskConnected) return;
    if (lastAutoSignatureRef.current === monitorSignature) return;
    lastAutoSignatureRef.current = monitorSignature;
    handleRunDetectionScan('auto');
  }, [autoScanEnabled, isFlaskConnected, monitorSignature, handleRunDetectionScan]);

  const handleSaveThresholds = useCallback(
    (
      next: DetectionThresholds
    ): { ok: true } | { ok: false; issues: ValidationIssue[] } => {
      const validation = validateThresholds(next);
      if (!validation.ok || !validation.value) {
        return { ok: false, issues: validation.issues };
      }
      setEngineThresholds(validation.value);
      if (isFlaskConnected) {
        mirrorSaveToFlask('threshold update', () =>
          backendApi.engine.updateThresholds(validation.value!)
        );
      } else {
        saveEngineThresholds(validation.value);
        handleRunDetectionScan('manual', validation.value);
      }
      return { ok: true };
    },
    [handleRunDetectionScan, isFlaskConnected, mirrorSaveToFlask]
  );

  const handleResetThresholds = useCallback(() => {
    const defaults = { ...DEFAULT_DETECTION_THRESHOLDS };
    setEngineThresholds(defaults);
    if (isFlaskConnected) {
      mirrorSaveToFlask('threshold reset', () => backendApi.engine.updateThresholds(defaults));
    } else {
      saveEngineThresholds(defaults);
      handleRunDetectionScan('manual', defaults);
    }
  }, [handleRunDetectionScan, isFlaskConnected, mirrorSaveToFlask]);

  const handleClearDetectionHistoryRequest = useCallback(() => {
    setDialogState({
      isOpen: true,
      title: 'Clear detection history?',
      message:
        'This will clear all logged detection events from browser demo storage. Existing disruption records will not be deleted.',
      confirmLabel: 'Clear Log',
      tone: 'danger',
      onConfirm: () => {
        detectionHistoryRef.current = [];
        setDetectionHistory([]);
        if (isFlaskConnected) {
          mirrorSaveToFlask('history clear', () => backendApi.engine.clearHistory());
        } else {
          clearDetectionHistoryStorage();
        }
        showNotice('Cleared disruption engine detection history.');
      },
    });
  }, [showNotice, isFlaskConnected, mirrorSaveToFlask]);

  const handleCreateManualDisruption = useCallback(
    (input: ManualDisruptionInput): ManualDisruptionResult => {
      const nowIso = new Date().toISOString();
      const currentFlights = aeroNexusDb.getAllFlightsWithAirports();
      const currentDisruptions = aeroNexusDb.getDisruptions();
      const currentAirportMap = new Map(
        aeroNexusDb.getAirports().map((airport) => [airport.id, airport])
      );

      const simResult = create_manual_disruption(
        input,
        currentFlights,
        currentDisruptions,
        detectionHistoryRef.current,
        nowIso,
        currentAirportMap
      );

      if (!simResult.ok) {
        return simResult;
      }

      const dbResult = aeroNexusDb.createDisruption(simResult.disruption);
      if (!dbResult.ok) {
        return { ok: false, issues: dbResult.issues };
      }

      const nextHistory = [
        simResult.historyEntry,
        ...detectionHistoryRef.current,
      ].slice(0, 200);
      detectionHistoryRef.current = nextHistory;
      setDetectionHistory(nextHistory);
      saveDetectionHistory(nextHistory);

      bumpRevision();
      if (isFlaskConnected) {
        mirrorSaveToFlask('manual disruption', () => backendApi.engine.createManualDisruption(input));
      }
      showNotice(
        `Simulated disruption ${dbResult.value.id} (${dbResult.value.severity}) on ${simResult.disruption.flightNumber}.`
      );

      return {
        ok: true,
        disruption: dbResult.value,
        historyEntry: simResult.historyEntry,
      };
    },
    [bumpRevision, showNotice, isFlaskConnected, mirrorSaveToFlask]
  );

  const handleResetSampleData = () => {
    setDialogState({
      isOpen: true,
      title: 'Reset to sample data?',
      message:
        'This will replace your current airports, flights, passengers, bookings, gates, baggage, crew, disruptions, recovery plans, and operational history records in browser demo storage with the original AeroNexus sample records.',
      confirmLabel: 'Reset Data',
      tone: 'primary',
      onConfirm: () => {
        aeroNexusDb.resetToSampleData();
        lastAutoSignatureRef.current = null;
        bumpRevision();
        showNotice('Restored default AeroNexus sample records.');
      },
    });
  };

  const currentTabLabel = portalRoute
    ? portalRoute.mode === 'checkin'
      ? 'QR Check-In Portal'
      : 'Passenger Rebooking Portal'
    : (NAV_ITEMS.find((item) => item.id === activeTab)?.label ?? 'Overview');

  const getCountForTab = (id: NavTab): number | null => {
    switch (id) {
      case 'airports':
        return airports.length;
      case 'flights':
        return flightsWithAirports.length;
      case 'passengers':
        return passengers.length;
      case 'bookings':
        return bookingsWithRelations.length;
      case 'gates':
        return gatesWithRelations.length;
      case 'baggage':
        return baggageWithRelations.length;
      case 'crew':
        return crewWithRelations.length;
      case 'disruptions':
        return disruptions.length;
      case 'engine':
        return liveFindings.length;
      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f7f9] text-slate-900 print:min-h-0 print:bg-white">
      <div className="flex min-h-screen print:block print:min-h-0">
        {/* Desktop Collapsible Sidebar */}
        <aside
          className={`hidden shrink-0 flex-col border-r border-slate-200 bg-white transition-[width] duration-200 lg:flex print:hidden ${
            sidebarCollapsed ? 'w-[72px]' : 'w-64'
          }`}
        >
          <div className={`flex h-14 items-center border-b border-slate-200 ${sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'}`}>
            {!sidebarCollapsed && (
              <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
                AeroNexus
              </span>
            )}
            <button
              type="button"
              onClick={() => setSidebarCollapsed((prev) => !prev)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="rounded-md p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          </div>

          <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-3" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const count = getCountForTab(item.id);
              return (
                <a
                  key={item.id}
                  href={`#/${item.id}`}
                  onClick={(event) => {
                    event.preventDefault();
                    navigateToTab(item.id);
                  }}
                  title={sidebarCollapsed ? item.label : undefined}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex min-h-[38px] w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    sidebarCollapsed ? 'justify-center px-0' : ''
                  } ${
                    isActive
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  {!sidebarCollapsed && count !== null && (
                    <span className="ml-auto font-mono text-xs text-slate-400 tabular-nums">
                      {count}
                    </span>
                  )}
                </a>
              );
            })}
          </nav>

          {!sidebarCollapsed && (
            <div className="border-t border-slate-200 px-4 py-3.5 text-xs text-slate-500">
              {isFlaskConnected ? (
                <>
                  <p className="font-medium text-emerald-700">
                    Flask Backend{auth.authMethod === 'jwt' ? ' (JWT)' : ''}
                  </p>
                  <p className="mt-0.5 leading-relaxed">
                    {flaskSyncing
                      ? 'Syncing operational records...'
                      : `Signed in as ${auth.user?.role ?? 'USER'}. Changes persist to Flask DB.`}
                  </p>
                </>
              ) : (
                <>
                  <p className="font-medium text-slate-700">Operations Runtime</p>
                  <p className="mt-0.5 leading-relaxed">
                    Local data active. Sign in to sync with Flask DB.
                  </p>
                </>
              )}
            </div>
          )}
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-40 flex bg-slate-950/35 lg:hidden print:hidden"
            onClick={(event) => {
              if (event.target === event.currentTarget) setMobileMenuOpen(false);
            }}
          >
            <aside className="flex w-64 flex-col border-r border-slate-200 bg-white shadow-xl">
              <div className="flex h-14 items-center justify-between border-b border-slate-200 px-5">
                <span className="text-base font-bold tracking-tight text-slate-900">
                  AeroNexus
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
                  aria-label="Close navigation menu"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Mobile navigation">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  const count = getCountForTab(item.id);
                  return (
                    <a
                      key={item.id}
                      href={`#/${item.id}`}
                      onClick={(event) => {
                        event.preventDefault();
                        navigateToTab(item.id);
                      }}
                      aria-current={isActive ? 'page' : undefined}
                      className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-blue-50 text-blue-700'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                      {count !== null && (
                        <span className="ml-auto font-mono text-xs text-slate-400 tabular-nums">
                          {count}
                        </span>
                      )}
                    </a>
                  );
                })}
              </nav>
            </aside>
          </div>
        )}

        {/* Main Workspace */}
        <div className="flex min-w-0 flex-1 flex-col print:block">
          <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8 print:hidden">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="min-h-[40px] min-w-[40px] rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden flex items-center justify-center"
                aria-label="Open navigation menu"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="flex min-w-0 items-center gap-2 text-sm">
                <span className="font-semibold text-slate-900 lg:hidden whitespace-nowrap">
                  AeroNexus
                </span>
                <span className="hidden text-slate-400 lg:inline whitespace-nowrap">
                  Operations
                </span>
                <span className="text-slate-300" aria-hidden="true">
                  /
                </span>
                <span className="truncate font-semibold text-slate-800">
                  {currentTabLabel}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              {notice && (
                <p
                  role="status"
                  aria-live="polite"
                  className="hidden max-w-[260px] truncate text-xs font-medium text-emerald-700 md:block"
                >
                  {notice}
                </p>
              )}

              {/* Working Notification Indicator */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    const next = !notifPopoverOpen;
                    setNotifPopoverOpen(next);
                    if (next) void loadHeaderNotifications();
                  }}
                  aria-label={`Notifications (${unreadNotificationsCount} unread)`}
                  className="relative flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 sm:min-h-[36px] sm:min-w-[36px]"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotificationsCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 font-mono text-[10px] font-semibold text-white tabular-nums">
                      {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                    </span>
                  )}
                </button>

                {notifPopoverOpen && (
                  <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-white shadow-lg">
                    <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
                      <span className="text-xs font-semibold text-slate-900">
                        Alerts ({unreadNotificationsCount} unread)
                      </span>
                      <div className="flex items-center gap-2">
                        {canMutate && unreadNotificationsCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              void backendApi.notifications
                                .markAllRead({ preferFlask: isFlaskConnected })
                                .then(() => loadHeaderNotifications());
                            }}
                            className="text-[11px] font-medium text-blue-700 hover:underline"
                          >
                            Mark all read
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setNotifPopoverOpen(false)}
                          aria-label="Close alerts menu"
                          className="rounded p-0.5 text-slate-400 hover:text-slate-700"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                      {headerNotifications.length === 0 ? (
                        <p className="px-4 py-6 text-center text-xs text-slate-500">
                          No operational notifications.
                        </p>
                      ) : (
                        headerNotifications.slice(0, 6).map((item) => (
                          <div
                            key={item.id}
                            className={`px-4 py-2.5 text-xs ${
                              item.status === 'UNREAD' ? 'bg-blue-50/40' : 'bg-white'
                            }`}
                          >
                            <p className="font-medium text-slate-900">{item.title}</p>
                            <p className="mt-0.5 line-clamp-2 text-slate-600">{item.message}</p>
                            <p className="mt-1 font-mono text-[10px] text-slate-400">
                              {item.severity} · {item.status}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="border-t border-slate-200 px-4 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setNotifPopoverOpen(false);
                          navigateToTab('overview');
                        }}
                        className="text-xs font-medium text-blue-700 hover:underline"
                      >
                        Open Airport Dashboard
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <AccountMenu
                onOpenAuthModal={() => setAuthModalOpen(true)}
                onOpenUsersModal={() => setUsersModalOpen(true)}
                onNotice={showNotice}
              />
            </div>
          </header>

          <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-7 print:mx-0 print:max-w-none print:p-0">
            {notice && (
              <p
                role="status"
                aria-live="polite"
                className="mb-4 text-xs font-medium text-emerald-700 sm:hidden print:hidden"
              >
                {notice}
              </p>
            )}

            {portalRoute ? (
              <PassengerPortalView
                mode={portalRoute.mode}
                token={portalRoute.token}
                isFlaskConnected={isFlaskConnected}
                onBack={() => navigateToTab('comms')}
                onBookingUpdated={handleBookingUpdatedFromComms}
              />
            ) : (
              <>
            {activeTab === 'overview' && (
              <OverviewView
                airports={airports}
                flights={flightsWithAirports}
                passengerCount={passengers.length}
                bookings={bookingsWithRelations}
                gateCount={gatesWithRelations.length}
                baggageCount={baggageWithRelations.length}
                crewCount={crewWithRelations.length}
                disruptionCount={disruptions.length}
                isFlaskConnected={isFlaskConnected}
                canMutate={canMutate}
                canAdmin={!isFlaskConnected || auth.hasRole('ADMIN')}
                onBackendMutated={() => {
                  if (isFlaskConnected) void syncFromFlask(true);
                  void loadHeaderNotifications();
                }}
                onSavePipelineRecommendation={handleSavePipelineRecommendation}
                onNotificationsCountChange={setUnreadNotificationsCount}
                onNavigate={navigateToTab}
                onAddAirport={handleOpenAddAirport}
                onAddFlight={handleOpenAddFlight}
                onAddBooking={handleOpenAddBooking}
              />
            )}

            {activeTab === 'airports' && (
              <AirportsView
                airports={airportsWithFlights}
                onAddAirport={handleOpenAddAirport}
                onEditAirport={handleOpenEditAirport}
                onDeleteAirport={handleDeleteAirportRequest}
              />
            )}

            {activeTab === 'flights' && (
              <FlightsView
                flights={flightsWithAirports}
                airportCount={airports.length}
                onAddFlight={handleOpenAddFlight}
                onEditFlight={handleOpenEditFlight}
                onDeleteFlight={handleDeleteFlightRequest}
              />
            )}

            {activeTab === 'passengers' && (
              <PassengersView
                passengers={passengersWithBookings}
                onAddPassenger={handleOpenAddPassenger}
                onEditPassenger={handleOpenEditPassenger}
                onDeletePassenger={handleDeletePassengerRequest}
                onOpenBookingComms={handleOpenBookingComms}
              />
            )}

            {activeTab === 'bookings' && (
              <BookingsView
                bookings={bookingsWithRelations}
                passengerCount={passengers.length}
                flightCount={flightsWithAirports.length}
                onAddBooking={handleOpenAddBooking}
                onEditBooking={handleOpenEditBooking}
                onDeleteBooking={handleDeleteBookingRequest}
                onOpenBookingComms={handleOpenBookingComms}
              />
            )}

            {activeTab === 'gates' && (
              <GatesView
                gates={gatesWithRelations}
                airportCount={airports.length}
                onAddGate={handleOpenAddGate}
                onEditGate={handleOpenEditGate}
                onDeleteGate={handleDeleteGateRequest}
              />
            )}

            {activeTab === 'baggage' && (
              <BaggageView
                baggage={baggageWithRelations}
                bookingCount={bookingsWithRelations.length}
                onAddBaggage={handleOpenAddBaggage}
                onEditBaggage={handleOpenEditBaggage}
                onDeleteBaggage={handleDeleteBaggageRequest}
              />
            )}

            {activeTab === 'crew' && (
              <CrewView
                crew={crewWithRelations}
                airportCount={airports.length}
                onAddCrew={handleOpenAddCrew}
                onEditCrew={handleOpenEditCrew}
                onDeleteCrew={handleDeleteCrewRequest}
              />
            )}

            {activeTab === 'disruptions' && (
              <DisruptionsView
                disruptions={disruptionsWithRelations}
                recoveryPlans={recoveryPlansWithRelations}
                operationalHistory={operationalHistoryWithRelations}
                flightCount={flightsWithAirports.length}
                isFlaskConnected={isFlaskConnected}
                canMutate={canMutate}
                onAddDisruption={handleOpenAddDisruption}
                onEditDisruption={handleOpenEditDisruption}
                onDeleteDisruption={handleDeleteDisruptionRequest}
                onAddRecoveryPlan={handleOpenAddRecoveryPlan}
                onEditRecoveryPlan={handleOpenEditRecoveryPlan}
                onDeleteRecoveryPlan={handleDeleteRecoveryPlanRequest}
                onAddHistory={handleOpenAddHistory}
                onEditHistory={handleOpenEditHistory}
                onDeleteHistory={handleDeleteHistoryRequest}
                onApplyAiRecommendation={handleApplyAiRecommendation}
              />
            )}

            {activeTab === 'engine' && (
              <DetectionEngineView
                flights={flightsWithAirports}
                disruptions={disruptions}
                findings={liveFindings}
                thresholds={engineThresholds}
                detectionHistory={detectionHistory}
                autoScanEnabled={autoScanEnabled}
                lastScanAt={lastScanAt}
                onToggleAutoScan={() => setAutoScanEnabled((prev) => !prev)}
                onRunScan={() => handleRunDetectionScan('manual')}
                onSaveThresholds={handleSaveThresholds}
                onResetThresholds={handleResetThresholds}
                onClearHistory={handleClearDetectionHistoryRequest}
                onCreateManualDisruption={handleCreateManualDisruption}
                onOpenDisruptions={() => navigateToTab('disruptions')}
              />
            )}

            {activeTab === 'pipeline' && (
              <PipelineView
                flights={flightsWithAirports}
                disruptions={disruptions}
                isFlaskConnected={isFlaskConnected}
                canMutate={canMutate}
              />
            )}

            {activeTab === 'comms' && (
              <PassengerCommsView
                bookings={bookingsWithRelations}
                flights={flightsWithAirports}
                disruptions={disruptions}
                isFlaskConnected={isFlaskConnected}
                canMutate={canMutate}
                initialSection={commsSection}
                initialBookingId={commsBookingId}
                onBookingUpdated={handleBookingUpdatedFromComms}
              />
            )}

            {activeTab === 'reports' && (
              <ReportsAnalyticsView
                isFlaskConnected={isFlaskConnected}
                onNavigate={navigateToTab}
              />
            )}

            {activeTab === 'schema' && (
              <SchemaView
                airportCount={airports.length}
                flightCount={flightsWithAirports.length}
                passengerCount={passengers.length}
                bookingCount={bookingsWithRelations.length}
                exportJson={() => aeroNexusDb.exportJson()}
                onResetSampleData={handleResetSampleData}
              />
            )}
              </>
            )}
          </main>
        </div>
      </div>

      <AirportModal
        isOpen={airportModalOpen}
        editingAirport={editingAirport}
        onClose={() => setAirportModalOpen(false)}
        onSave={handleSaveAirport}
      />

      <FlightModal
        isOpen={flightModalOpen}
        editingFlight={editingFlight}
        airports={airports}
        onClose={() => setFlightModalOpen(false)}
        onSave={handleSaveFlight}
      />

      <PassengerModal
        isOpen={passengerModalOpen}
        editingPassenger={editingPassenger}
        onClose={() => setPassengerModalOpen(false)}
        onSave={handleSavePassenger}
      />

      <BookingModal
        isOpen={bookingModalOpen}
        editingBooking={editingBooking}
        passengers={passengers}
        flights={flightsWithAirports}
        onClose={() => setBookingModalOpen(false)}
        onSave={handleSaveBooking}
      />

      <GateModal
        isOpen={gateModalOpen}
        editingGate={editingGate}
        airports={airports}
        flights={flightsWithAirports}
        onClose={() => setGateModalOpen(false)}
        onSave={handleSaveGate}
      />

      <BaggageModal
        isOpen={baggageModalOpen}
        editingBaggage={editingBaggage}
        bookings={bookingsWithRelations}
        onClose={() => setBaggageModalOpen(false)}
        onSave={handleSaveBaggage}
      />

      <CrewModal
        isOpen={crewModalOpen}
        editingCrew={editingCrew}
        airports={airports}
        flights={flightsWithAirports}
        onClose={() => setCrewModalOpen(false)}
        onSave={handleSaveCrew}
      />

      <DisruptionModal
        isOpen={disruptionModalOpen}
        editingDisruption={editingDisruption}
        flights={flightsWithAirports}
        onClose={() => setDisruptionModalOpen(false)}
        onSave={handleSaveDisruption}
      />

      <RecoveryPlanModal
        isOpen={recoveryModalOpen}
        editingPlan={editingRecoveryPlan}
        defaultDisruptionId={defaultRecoveryDisruptionId}
        disruptions={disruptions}
        onClose={() => setRecoveryModalOpen(false)}
        onSave={handleSaveRecoveryPlan}
      />

      <OperationalHistoryModal
        isOpen={historyModalOpen}
        editingEntry={editingHistory}
        defaultDisruptionId={defaultHistoryDisruptionId}
        disruptions={disruptions}
        flights={flightsWithAirports}
        onClose={() => setHistoryModalOpen(false)}
        onSave={handleSaveHistory}
      />

      <ConfirmDialog
        isOpen={dialogState.isOpen}
        title={dialogState.title}
        message={dialogState.message}
        confirmLabel={dialogState.confirmLabel}
        tone={dialogState.tone}
        onConfirm={dialogState.onConfirm}
        onClose={() =>
          setDialogState((prev) => ({ ...prev, isOpen: false, onConfirm: undefined }))
        }
      />

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onNotice={showNotice}
      />

      <UsersAdminModal
        isOpen={usersModalOpen}
        onClose={() => setUsersModalOpen(false)}
        onNotice={showNotice}
      />
    </div>
  );
}
