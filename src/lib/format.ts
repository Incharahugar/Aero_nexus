import {
  BaggageStatus,
  BookingStatus,
  CrewStatus,
  DisruptionSeverity,
  DisruptionStatus,
  FlightStatus,
  GateStatus,
  RecoveryPriority,
  RecoveryStatus,
  TravelStatus,
} from '../db/models';

export function formatUtcTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  return `${year}-${month}-${day} ${hours}:${minutes} UTC`;
}

export function formatUtcShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const month = months[date.getUTCMonth()];
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  return `${day} ${month}, ${hours}:${minutes}Z`;
}

export function isoToUtcInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 16);
}

export function utcInputToIso(value: string): string {
  if (!value.trim()) return '';
  const hasZone = /[Zz]|[+-]\d{2}:\d{2}$/.test(value);
  const candidate = hasZone ? value : `${value}:00.000Z`;
  const parsed = new Date(candidate);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
}

export function getFlightStatusTextClass(status: FlightStatus): string {
  switch (status) {
    case FlightStatus.ARRIVED:
      return 'text-emerald-700';
    case FlightStatus.IN_AIR:
    case FlightStatus.DEPARTED:
      return 'text-blue-700';
    case FlightStatus.BOARDING:
      return 'text-indigo-700';
    case FlightStatus.DELAYED:
      return 'text-amber-700';
    case FlightStatus.CANCELLED:
      return 'text-red-700';
    case FlightStatus.DIVERTED:
      return 'text-purple-700';
    case FlightStatus.SCHEDULED:
    default:
      return 'text-slate-600';
  }
}

export function getBookingStatusTextClass(status: BookingStatus): string {
  switch (status) {
    case BookingStatus.CONFIRMED:
      return 'text-blue-700';
    case BookingStatus.COMPLETED:
      return 'text-emerald-700';
    case BookingStatus.PENDING:
      return 'text-amber-700';
    case BookingStatus.CANCELLED:
      return 'text-red-700';
    default:
      return 'text-slate-600';
  }
}

export function getTravelStatusTextClass(status: TravelStatus): string {
  switch (status) {
    case TravelStatus.COMPLETED:
      return 'text-emerald-700';
    case TravelStatus.BOARDED:
      return 'text-blue-700';
    case TravelStatus.CHECKED_IN:
      return 'text-indigo-700';
    case TravelStatus.UPCOMING:
    default:
      return 'text-slate-600';
  }
}

export function getGateStatusTextClass(status: GateStatus): string {
  switch (status) {
    case GateStatus.AVAILABLE:
      return 'text-emerald-700';
    case GateStatus.BOARDING:
      return 'text-indigo-700';
    case GateStatus.OCCUPIED:
      return 'text-blue-700';
    case GateStatus.MAINTENANCE:
      return 'text-amber-700';
    case GateStatus.CLOSED:
    default:
      return 'text-red-700';
  }
}

export function getBaggageStatusTextClass(status: BaggageStatus): string {
  switch (status) {
    case BaggageStatus.CLAIMED:
    case BaggageStatus.ARRIVED:
      return 'text-emerald-700';
    case BaggageStatus.LOADED:
    case BaggageStatus.IN_TRANSIT:
      return 'text-blue-700';
    case BaggageStatus.SCREENED:
      return 'text-indigo-700';
    case BaggageStatus.DELAYED:
      return 'text-amber-700';
    case BaggageStatus.LOST:
      return 'text-red-700';
    case BaggageStatus.CHECKED_IN:
    default:
      return 'text-slate-600';
  }
}

export function getCrewStatusTextClass(status: CrewStatus): string {
  switch (status) {
    case CrewStatus.ON_DUTY:
      return 'text-blue-700';
    case CrewStatus.ACTIVE:
      return 'text-emerald-700';
    case CrewStatus.STANDBY:
      return 'text-amber-700';
    case CrewStatus.ON_LEAVE:
      return 'text-red-700';
    case CrewStatus.OFF_DUTY:
    default:
      return 'text-slate-600';
  }
}

export function getDisruptionSeverityTextClass(severity: DisruptionSeverity): string {
  switch (severity) {
    case DisruptionSeverity.CRITICAL:
      return 'text-red-700';
    case DisruptionSeverity.HIGH:
      return 'text-orange-700';
    case DisruptionSeverity.MEDIUM:
      return 'text-amber-700';
    case DisruptionSeverity.LOW:
    default:
      return 'text-slate-600';
  }
}

export function getDisruptionSeverityDotClass(severity: DisruptionSeverity): string {
  switch (severity) {
    case DisruptionSeverity.CRITICAL:
      return 'bg-red-600';
    case DisruptionSeverity.HIGH:
      return 'bg-orange-500';
    case DisruptionSeverity.MEDIUM:
      return 'bg-amber-500';
    case DisruptionSeverity.LOW:
    default:
      return 'bg-slate-400';
  }
}

export function getDisruptionStatusTextClass(status: DisruptionStatus): string {
  switch (status) {
    case DisruptionStatus.ACTIVE:
      return 'text-red-700';
    case DisruptionStatus.INVESTIGATING:
      return 'text-amber-700';
    case DisruptionStatus.DETECTED:
      return 'text-indigo-700';
    case DisruptionStatus.RESOLVED:
    default:
      return 'text-emerald-700';
  }
}

export function getRecoveryPriorityTextClass(priority: RecoveryPriority): string {
  switch (priority) {
    case RecoveryPriority.CRITICAL:
      return 'text-red-700';
    case RecoveryPriority.HIGH:
      return 'text-orange-700';
    case RecoveryPriority.MEDIUM:
      return 'text-amber-700';
    case RecoveryPriority.LOW:
    default:
      return 'text-slate-600';
  }
}

export function getRecoveryStatusTextClass(status: RecoveryStatus): string {
  switch (status) {
    case RecoveryStatus.COMPLETED:
      return 'text-emerald-700';
    case RecoveryStatus.IN_PROGRESS:
      return 'text-blue-700';
    case RecoveryStatus.PENDING:
    default:
      return 'text-amber-700';
  }
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
