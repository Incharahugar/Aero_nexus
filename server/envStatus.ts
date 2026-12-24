import type { Express, Request, Response } from 'express';
import { getDatabaseHealthSummary } from './database.ts';
import { getAiProviderStatus } from './disruptionAi.ts';
import { openSkyOAuthClient } from './openskyAuth.ts';
import { getTwilioConfig } from './passengerComms.ts';

function isConfigured(raw: string | undefined): boolean {
  const val = (raw ?? '').trim();
  if (!val) return false;
  return !/^(MY_|replace_with|your_|change_me|example_)/i.test(val);
}

export interface SafeEnvVarEntry {
  name: string;
  scope: 'frontend' | 'backend';
  required: boolean;
  status: 'configured' | 'default' | 'missing_optional' | 'invalid';
  note: string;
}

export interface SafeConfigStatus {
  ok: true;
  environment: 'production' | 'development';
  warnings: string[];
  variables: SafeEnvVarEntry[];
}

export function getSafeEnvironmentStatus(): SafeConfigStatus {
  const isProd = process.env.NODE_ENV === 'production';
  const dbHealth = getDatabaseHealthSummary();
  const opensky = openSkyOAuthClient.getAuthStatus();
  const ai = getAiProviderStatus();
  const twilio = getTwilioConfig();

  const dbUrlSet = isConfigured(process.env.DATABASE_URL);
  const appUrlSet = isConfigured(process.env.APP_URL);
  const passengerSecretSet = isConfigured(process.env.PASSENGER_TOKEN_SECRET);
  const viteBackendUrlSet = isConfigured(process.env.VITE_OPENSKY_API_BASE_URL);
  const proxySet = Boolean(
    (process.env.HTTPS_PROXY ?? process.env.https_proxy ?? process.env.HTTP_PROXY ?? process.env.http_proxy ?? '').trim()
  );

  const warnings: string[] = [];
  if (!dbHealth.connected) {
    warnings.push('Database is not connected; check DATABASE_URL or SQLite directory permissions.');
  }
  if (!opensky.configured) {
    warnings.push('OpenSky credentials are not configured (OPENSKY_CLIENT_ID / OPENSKY_CLIENT_SECRET); Live Flight Map uses demo fallback.');
  }
  if (!ai.primary.configured) {
    warnings.push('GEMINI_API_KEY is not configured; AI disruption analysis will rely on fallback providers or deterministic mode.');
  }
  if (!ai.fallback.configured) {
    warnings.push('GROQ_API_KEY is not configured; automatic Groq fallback is disabled.');
  }
  if (!twilio.configured) {
    warnings.push('Twilio WhatsApp credentials are incomplete; notifications run in SIMULATED mode.');
  } else if (!twilio.configValid) {
    warnings.push('Twilio WhatsApp configuration has format warnings; inspect /api/communications/whatsapp/status.');
  }
  if (isProd && !passengerSecretSet) {
    warnings.push('PASSENGER_TOKEN_SECRET is not set; using ephemeral fallback secret in Express (recommended to set in production).');
  }

  const variables: SafeEnvVarEntry[] = [
    {
      name: 'NODE_ENV',
      scope: 'backend',
      required: false,
      status: isConfigured(process.env.NODE_ENV) ? 'configured' : 'default',
      note: isProd ? 'production' : 'development',
    },
    {
      name: 'PORT',
      scope: 'backend',
      required: false,
      status: isConfigured(process.env.PORT) ? 'configured' : 'default',
      note: 'Defaults to 3000.',
    },
    {
      name: 'APP_URL',
      scope: 'backend',
      required: false,
      status: appUrlSet ? 'configured' : 'default',
      note: 'Public URL for passenger QR check-in and rebooking links.',
    },
    {
      name: 'VITE_OPENSKY_API_BASE_URL',
      scope: 'frontend',
      required: false,
      status: viteBackendUrlSet ? 'configured' : 'default',
      note: 'Public non-secret URL; empty uses same-origin Express backend.',
    },
    {
      name: 'DATABASE_URL',
      scope: 'backend',
      required: false,
      status: dbUrlSet ? 'configured' : dbHealth.connected ? 'default' : 'invalid',
      note: dbUrlSet
        ? 'Custom database URI configured (value hidden).'
        : 'Default SQLite database (backend/instance/aeronexus.db).',
    },
    {
      name: 'PASSENGER_TOKEN_SECRET',
      scope: 'backend',
      required: false,
      status: passengerSecretSet ? 'configured' : 'missing_optional',
      note: 'HMAC signing secret for passenger QR/rebooking tokens.',
    },
    {
      name: 'OPENSKY_CLIENT_ID',
      scope: 'backend',
      required: false,
      status: opensky.clientIdConfigured ? 'configured' : 'missing_optional',
      note: 'OpenSky OAuth2 client ID (server-side only).',
    },
    {
      name: 'OPENSKY_CLIENT_SECRET',
      scope: 'backend',
      required: false,
      status: opensky.clientSecretConfigured ? 'configured' : 'missing_optional',
      note: 'OpenSky OAuth2 client secret (server-side only).',
    },
    {
      name: 'OPENSKY_TOKEN_URL',
      scope: 'backend',
      required: false,
      status: isConfigured(process.env.OPENSKY_TOKEN_URL) ? 'configured' : 'default',
      note: opensky.endpointValid ? 'Validated official OpenSky HTTPS endpoint.' : 'Invalid override rejected.',
    },
    {
      name: 'OPENSKY_API_BASE_URL',
      scope: 'backend',
      required: false,
      status: isConfigured(process.env.OPENSKY_API_BASE_URL) ? 'configured' : 'default',
      note: opensky.endpointValid ? 'Validated official OpenSky HTTPS endpoint.' : 'Invalid override rejected.',
    },
    {
      name: 'HTTP_PROXY / HTTPS_PROXY',
      scope: 'backend',
      required: false,
      status: proxySet ? 'configured' : 'missing_optional',
      note: 'Optional outbound proxy settings.',
    },
    {
      name: 'GEMINI_API_KEY',
      scope: 'backend',
      required: false,
      status: ai.primary.configured ? 'configured' : 'missing_optional',
      note: 'Primary AI disruption analysis provider (server-side only).',
    },
    {
      name: 'GROQ_API_KEY',
      scope: 'backend',
      required: false,
      status: ai.fallback.configured ? 'configured' : 'missing_optional',
      note: 'Fallback AI provider (server-side only).',
    },
    {
      name: 'GROQ_MODEL',
      scope: 'backend',
      required: false,
      status: isConfigured(process.env.GROQ_MODEL) ? 'configured' : 'default',
      note: `Active model: ${ai.fallback.model}.`,
    },
    {
      name: 'TWILIO_ACCOUNT_SID',
      scope: 'backend',
      required: false,
      status: twilio.missingEnvVars.includes('TWILIO_ACCOUNT_SID')
        ? 'missing_optional'
        : twilio.sidFormatValid
          ? 'configured'
          : 'invalid',
      note: 'Twilio Account SID (value hidden).',
    },
    {
      name: 'TWILIO_AUTH_TOKEN',
      scope: 'backend',
      required: false,
      status: twilio.missingEnvVars.includes('TWILIO_AUTH_TOKEN')
        ? 'missing_optional'
        : twilio.tokenFormatValid
          ? 'configured'
          : 'invalid',
      note: 'Twilio Auth Token (value hidden).',
    },
    {
      name: 'TWILIO_WHATSAPP_FROM',
      scope: 'backend',
      required: false,
      status: twilio.missingEnvVars.includes('TWILIO_WHATSAPP_FROM')
        ? 'missing_optional'
        : twilio.senderFormatValid
          ? 'configured'
          : 'invalid',
      note: 'Twilio WhatsApp sender (E.164).',
    },
    {
      name: 'TWILIO_CONTENT_SID',
      scope: 'backend',
      required: false,
      status: twilio.contentSidConfigured
        ? twilio.contentSidFormatValid
          ? 'configured'
          : 'invalid'
        : 'missing_optional',
      note: 'Optional approved template SID (HX...). Leave blank for Body/Sandbox mode.',
    },
    {
      name: 'NGROK_AUTHTOKEN',
      scope: 'backend',
      required: false,
      status: isConfigured(process.env.NGROK_AUTHTOKEN) ? 'configured' : 'missing_optional',
      note: 'Optional Ngrok HTTPS tunnel token (value hidden; server/local script only).',
    },
    {
      name: 'NGROK_PUBLIC_URL',
      scope: 'backend',
      required: false,
      status: isConfigured(process.env.NGROK_PUBLIC_URL) ? 'configured' : 'default',
      note: 'Optional active public HTTPS base URL for Twilio webhooks.',
    },
    {
      name: 'TWILIO_WEBHOOK_ENFORCE_SIGNATURE',
      scope: 'backend',
      required: false,
      status: isConfigured(process.env.TWILIO_WEBHOOK_ENFORCE_SIGNATURE) ? 'configured' : 'default',
      note: 'Defaults to true (enforces HMAC-SHA1 X-Twilio-Signature validation).',
    },
  ];

  return {
    ok: true,
    environment: isProd ? 'production' : 'development',
    warnings,
    variables,
  };
}

export function logSafeEnvWarnings(): void {
  const status = getSafeEnvironmentStatus();
  if (status.warnings.length === 0) {
    console.log('[env] All optional integrations configured (values hidden).');
    return;
  }
  for (const warning of status.warnings) {
    console.warn(`[env] WARNING: ${warning}`);
  }
}

export function registerConfigStatusRoute(app: Express): void {
  app.get('/api/config/status', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getSafeEnvironmentStatus());
  });
}
