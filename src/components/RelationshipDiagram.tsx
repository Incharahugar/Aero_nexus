interface RelationshipDiagramProps {
  airportCount: number;
  flightCount: number;
  passengerCount: number;
  bookingCount: number;
  compact?: boolean;
}

export function RelationshipDiagram({
  airportCount,
  flightCount,
  passengerCount,
  bookingCount,
  compact = false,
}: RelationshipDiagramProps) {
  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox="0 0 880 650"
        className={`h-auto w-full ${compact ? 'max-w-4xl' : 'max-w-5xl'}`}
        role="img"
        aria-label="Entity relationship diagram showing airports linked to flights, and passengers and flights linked to bookings"
      >
        <defs>
          <pattern
            id="schema-dots"
            x="0"
            y="0"
            width="20"
            height="20"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="1" cy="1" r="1" fill="#e2e8f0" />
          </pattern>
        </defs>
        <rect width="880" height="650" fill="url(#schema-dots)" rx="6" />

        {/* Airport.id -> Flight.origin_airport_id */}
        <path
          d="M 304 88 L 410 88 L 410 132 L 512 132"
          fill="none"
          stroke="#1d4ed8"
          strokeWidth="1.75"
        />
        <line x1="316" y1="80" x2="316" y2="96" stroke="#1d4ed8" strokeWidth="1.75" />
        <path d="M 498 124 L 512 132 L 498 140" fill="none" stroke="#1d4ed8" strokeWidth="1.75" />
        <line x1="494" y1="124" x2="494" y2="140" stroke="#1d4ed8" strokeWidth="1.5" />

        {/* Airport.id -> Flight.destination_airport_id */}
        <path
          d="M 304 88 L 372 88 L 372 160 L 512 160"
          fill="none"
          stroke="#475569"
          strokeWidth="1.75"
          strokeDasharray="5 3"
        />
        <path d="M 498 152 L 512 160 L 498 168" fill="none" stroke="#475569" strokeWidth="1.75" />
        <line x1="494" y1="152" x2="494" y2="168" stroke="#475569" strokeWidth="1.5" />

        {/* Passenger.id -> Booking.passenger_id */}
        <path
          d="M 304 422 L 400 422 L 400 468 L 512 468"
          fill="none"
          stroke="#1d4ed8"
          strokeWidth="1.75"
        />
        <line x1="316" y1="414" x2="316" y2="430" stroke="#1d4ed8" strokeWidth="1.75" />
        <path d="M 498 460 L 512 468 L 498 476" fill="none" stroke="#1d4ed8" strokeWidth="1.75" />
        <line x1="494" y1="460" x2="494" y2="476" stroke="#1d4ed8" strokeWidth="1.5" />

        {/* Flight.id -> Booking.flight_id */}
        <path
          d="M 512 76 L 460 76 L 460 496 L 512 496"
          fill="none"
          stroke="#0f766e"
          strokeWidth="1.75"
        />
        <line x1="498" y1="68" x2="498" y2="84" stroke="#0f766e" strokeWidth="1.75" />
        <path d="M 498 488 L 512 496 L 498 504" fill="none" stroke="#0f766e" strokeWidth="1.75" />
        <line x1="494" y1="488" x2="494" y2="504" stroke="#0f766e" strokeWidth="1.5" />

        {/* Relationship labels */}
        <text
          x="358"
          y="78"
          fill="#1d4ed8"
          fontSize="10.5"
          fontFamily="IBM Plex Mono, monospace"
          fontWeight="500"
        >
          1:N origin
        </text>
        <text
          x="358"
          y="181"
          fill="#475569"
          fontSize="10.5"
          fontFamily="IBM Plex Mono, monospace"
          fontWeight="500"
        >
          1:N destination
        </text>
        <text
          x="350"
          y="412"
          fill="#1d4ed8"
          fontSize="10.5"
          fontFamily="IBM Plex Mono, monospace"
          fontWeight="500"
        >
          1:N passenger
        </text>
        <text
          x="450"
          y="330"
          fill="#0f766e"
          fontSize="10.5"
          fontFamily="IBM Plex Mono, monospace"
          fontWeight="500"
          textAnchor="end"
        >
          1:N flight
        </text>
        <text
          x="440"
          y="20"
          fill="#64748b"
          fontSize="10.5"
          fontFamily="Manrope, sans-serif"
          textAnchor="middle"
        >
          All foreign keys enforce ON DELETE RESTRICT · ON UPDATE CASCADE
        </text>

        {/* Airports Entity */}
        <g transform="translate(34, 40)">
          <rect width="270" height="192" rx="6" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.25" />
          <path d="M 0 6 Q 0 0 6 0 L 264 0 Q 270 0 270 6 L 270 34 L 0 34 Z" fill="#0f172a" />
          <text x="14" y="22" fill="#ffffff" fontSize="12.5" fontFamily="Manrope, sans-serif" fontWeight="600">
            airports
          </text>
          <text x="256" y="22" fill="#cbd5e1" fontSize="11" fontFamily="IBM Plex Mono, monospace" textAnchor="end">
            {airportCount} rows
          </text>

          <g fontFamily="IBM Plex Mono, monospace" fontSize="11">
            <rect x="1" y="34" width="268" height="28" fill="#eff6ff" />
            <text x="14" y="52" fill="#1d4ed8" fontWeight="600">PK</text>
            <text x="42" y="52" fill="#0f172a" fontWeight="500">id</text>
            <text x="256" y="52" fill="#64748b" textAnchor="end" fontSize="10">VARCHAR(32)</text>

            <line x1="0" y1="62" x2="270" y2="62" stroke="#e2e8f0" />
            <text x="42" y="81" fill="#334155">name</text>
            <text x="256" y="81" fill="#64748b" textAnchor="end" fontSize="10">VARCHAR(120)</text>

            <line x1="0" y1="91" x2="270" y2="91" stroke="#e2e8f0" />
            <text x="14" y="110" fill="#475569" fontWeight="500">UQ</text>
            <text x="42" y="110" fill="#334155">iata_code</text>
            <text x="256" y="110" fill="#64748b" textAnchor="end" fontSize="10">CHAR(3)</text>

            <line x1="0" y1="120" x2="270" y2="120" stroke="#e2e8f0" />
            <text x="42" y="139" fill="#334155">city</text>
            <text x="256" y="139" fill="#64748b" textAnchor="end" fontSize="10">VARCHAR(80)</text>

            <line x1="0" y1="149" x2="270" y2="149" stroke="#e2e8f0" />
            <text x="42" y="168" fill="#334155">country</text>
            <text x="256" y="168" fill="#64748b" textAnchor="end" fontSize="10">VARCHAR(80)</text>
          </g>
        </g>

        {/* Flights Entity */}
        <g transform="translate(512, 34)">
          <rect width="334" height="286" rx="6" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.25" />
          <path d="M 0 6 Q 0 0 6 0 L 328 0 Q 334 0 334 6 L 334 34 L 0 34 Z" fill="#0f172a" />
          <text x="14" y="22" fill="#ffffff" fontSize="12.5" fontFamily="Manrope, sans-serif" fontWeight="600">
            flights
          </text>
          <text x="320" y="22" fill="#cbd5e1" fontSize="11" fontFamily="IBM Plex Mono, monospace" textAnchor="end">
            {flightCount} rows
          </text>

          <g fontFamily="IBM Plex Mono, monospace" fontSize="11">
            <rect x="1" y="34" width="332" height="28" fill="#f0fdfa" />
            <text x="14" y="52" fill="#0f766e" fontWeight="600">PK</text>
            <text x="42" y="52" fill="#0f172a" fontWeight="500">id</text>
            <text x="320" y="52" fill="#64748b" textAnchor="end" fontSize="10">VARCHAR(32)</text>

            <line x1="0" y1="62" x2="334" y2="62" stroke="#e2e8f0" />
            <text x="42" y="81" fill="#334155">flight_number</text>
            <text x="320" y="81" fill="#64748b" textAnchor="end" fontSize="10">VARCHAR(8)</text>

            <rect x="1" y="90" width="332" height="28" fill="#eff6ff" />
            <line x1="0" y1="90" x2="334" y2="90" stroke="#e2e8f0" />
            <text x="14" y="108" fill="#1d4ed8" fontWeight="600">FK</text>
            <text x="42" y="108" fill="#0f172a" fontWeight="500">origin_airport_id</text>
            <text x="320" y="108" fill="#64748b" textAnchor="end" fontSize="10">VARCHAR(32)</text>

            <rect x="1" y="118" width="332" height="28" fill="#f8fafc" />
            <line x1="0" y1="118" x2="334" y2="118" stroke="#e2e8f0" />
            <text x="14" y="136" fill="#475569" fontWeight="600">FK</text>
            <text x="42" y="136" fill="#0f172a" fontWeight="500">destination_airport_id</text>
            <text x="320" y="136" fill="#64748b" textAnchor="end" fontSize="10">VARCHAR(32)</text>

            <line x1="0" y1="146" x2="334" y2="146" stroke="#e2e8f0" />
            <text x="42" y="165" fill="#334155">scheduled_departure_time</text>
            <text x="320" y="165" fill="#64748b" textAnchor="end" fontSize="10">TIMESTAMPTZ</text>

            <line x1="0" y1="174" x2="334" y2="174" stroke="#e2e8f0" />
            <text x="42" y="193" fill="#334155">estimated_departure_time</text>
            <text x="320" y="193" fill="#64748b" textAnchor="end" fontSize="10">TIMESTAMPTZ</text>

            <line x1="0" y1="202" x2="334" y2="202" stroke="#e2e8f0" />
            <text x="42" y="221" fill="#334155">scheduled_arrival_time</text>
            <text x="320" y="221" fill="#64748b" textAnchor="end" fontSize="10">TIMESTAMPTZ</text>

            <line x1="0" y1="230" x2="334" y2="230" stroke="#e2e8f0" />
            <text x="42" y="249" fill="#334155">estimated_arrival_time</text>
            <text x="320" y="249" fill="#64748b" textAnchor="end" fontSize="10">TIMESTAMPTZ</text>

            <line x1="0" y1="258" x2="334" y2="258" stroke="#e2e8f0" />
            <text x="42" y="276" fill="#334155">status</text>
            <text x="320" y="276" fill="#64748b" textAnchor="end" fontSize="10">flight_status</text>
          </g>
        </g>

        {/* Passengers Entity */}
        <g transform="translate(34, 374)">
          <rect width="270" height="232" rx="6" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.25" />
          <path d="M 0 6 Q 0 0 6 0 L 264 0 Q 270 0 270 6 L 270 34 L 0 34 Z" fill="#0f172a" />
          <text x="14" y="22" fill="#ffffff" fontSize="12.5" fontFamily="Manrope, sans-serif" fontWeight="600">
            passengers
          </text>
          <text x="256" y="22" fill="#cbd5e1" fontSize="11" fontFamily="IBM Plex Mono, monospace" textAnchor="end">
            {passengerCount} rows
          </text>

          <g fontFamily="IBM Plex Mono, monospace" fontSize="11">
            <rect x="1" y="34" width="268" height="28" fill="#eff6ff" />
            <text x="14" y="52" fill="#1d4ed8" fontWeight="600">PK</text>
            <text x="42" y="52" fill="#0f172a" fontWeight="500">id</text>
            <text x="256" y="52" fill="#64748b" textAnchor="end" fontSize="10">VARCHAR(32)</text>

            <line x1="0" y1="62" x2="270" y2="62" stroke="#e2e8f0" />
            <text x="42" y="81" fill="#334155">full_name</text>
            <text x="256" y="81" fill="#64748b" textAnchor="end" fontSize="10">VARCHAR(120)</text>

            <line x1="0" y1="90" x2="270" y2="90" stroke="#e2e8f0" />
            <text x="14" y="109" fill="#475569" fontWeight="500">UQ</text>
            <text x="42" y="109" fill="#334155">email</text>
            <text x="256" y="109" fill="#64748b" textAnchor="end" fontSize="10">VARCHAR(120)</text>

            <line x1="0" y1="118" x2="270" y2="118" stroke="#e2e8f0" />
            <text x="42" y="137" fill="#334155">phone_number</text>
            <text x="256" y="137" fill="#64748b" textAnchor="end" fontSize="10">VARCHAR(24)</text>

            <line x1="0" y1="146" x2="270" y2="146" stroke="#e2e8f0" />
            <text x="42" y="165" fill="#334155">identification_number</text>
            <text x="256" y="165" fill="#64748b" textAnchor="end" fontSize="10">VARCHAR(40)</text>

            <line x1="0" y1="174" x2="270" y2="174" stroke="#e2e8f0" />
            <text x="42" y="193" fill="#334155">created_at</text>
            <text x="256" y="193" fill="#64748b" textAnchor="end" fontSize="10">TIMESTAMPTZ</text>

            <line x1="0" y1="202" x2="270" y2="202" stroke="#e2e8f0" />
            <text x="42" y="221" fill="#334155">updated_at</text>
            <text x="256" y="221" fill="#64748b" textAnchor="end" fontSize="10">TIMESTAMPTZ</text>
          </g>
        </g>

        {/* Bookings Entity */}
        <g transform="translate(512, 342)">
          <rect width="334" height="292" rx="6" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.25" />
          <path d="M 0 6 Q 0 0 6 0 L 328 0 Q 334 0 334 6 L 334 34 L 0 34 Z" fill="#0f172a" />
          <text x="14" y="22" fill="#ffffff" fontSize="12.5" fontFamily="Manrope, sans-serif" fontWeight="600">
            bookings
          </text>
          <text x="320" y="22" fill="#cbd5e1" fontSize="11" fontFamily="IBM Plex Mono, monospace" textAnchor="end">
            {bookingCount} rows
          </text>

          <g fontFamily="IBM Plex Mono, monospace" fontSize="11">
            <text x="14" y="52" fill="#1d4ed8" fontWeight="600">PK</text>
            <text x="42" y="52" fill="#0f172a" fontWeight="500">id</text>
            <text x="320" y="52" fill="#64748b" textAnchor="end" fontSize="10">VARCHAR(32)</text>

            <line x1="0" y1="60" x2="334" y2="60" stroke="#e2e8f0" />
            <text x="14" y="78" fill="#475569" fontWeight="500">UQ</text>
            <text x="42" y="78" fill="#334155">booking_reference</text>
            <text x="320" y="78" fill="#64748b" textAnchor="end" fontSize="10">CHAR(6)</text>

            <rect x="1" y="86" width="332" height="26" fill="#eff6ff" />
            <line x1="0" y1="86" x2="334" y2="86" stroke="#e2e8f0" />
            <text x="14" y="103" fill="#1d4ed8" fontWeight="600">FK</text>
            <text x="42" y="103" fill="#0f172a" fontWeight="500">passenger_id</text>
            <text x="320" y="103" fill="#64748b" textAnchor="end" fontSize="10">VARCHAR(32)</text>

            <rect x="1" y="112" width="332" height="26" fill="#f0fdfa" />
            <line x1="0" y1="112" x2="334" y2="112" stroke="#e2e8f0" />
            <text x="14" y="129" fill="#0f766e" fontWeight="600">FK</text>
            <text x="42" y="129" fill="#0f172a" fontWeight="500">flight_id</text>
            <text x="320" y="129" fill="#64748b" textAnchor="end" fontSize="10">VARCHAR(32)</text>

            <line x1="0" y1="138" x2="334" y2="138" stroke="#e2e8f0" />
            <text x="42" y="155" fill="#334155">booking_date</text>
            <text x="320" y="155" fill="#64748b" textAnchor="end" fontSize="10">TIMESTAMPTZ</text>

            <line x1="0" y1="164" x2="334" y2="164" stroke="#e2e8f0" />
            <text x="42" y="181" fill="#334155">seat_number</text>
            <text x="320" y="181" fill="#64748b" textAnchor="end" fontSize="10">VARCHAR(4)</text>

            <line x1="0" y1="190" x2="334" y2="190" stroke="#e2e8f0" />
            <text x="42" y="207" fill="#334155">booking_status</text>
            <text x="320" y="207" fill="#64748b" textAnchor="end" fontSize="10">booking_status</text>

            <line x1="0" y1="216" x2="334" y2="216" stroke="#e2e8f0" />
            <text x="42" y="233" fill="#334155">travel_status</text>
            <text x="320" y="233" fill="#64748b" textAnchor="end" fontSize="10">travel_status</text>

            <line x1="0" y1="242" x2="334" y2="242" stroke="#e2e8f0" />
            <text x="42" y="259" fill="#334155">created_at</text>
            <text x="320" y="259" fill="#64748b" textAnchor="end" fontSize="10">TIMESTAMPTZ</text>

            <line x1="0" y1="268" x2="334" y2="268" stroke="#e2e8f0" />
            <text x="42" y="284" fill="#334155">updated_at</text>
            <text x="320" y="284" fill="#64748b" textAnchor="end" fontSize="10">TIMESTAMPTZ</text>
          </g>
        </g>
      </svg>
    </div>
  );
}
