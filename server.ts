import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OpenSkyAuthError,
  openSkyOAuthClient,
  validateStatesQuery,
} from './server/openskyAuth.ts';
import {
  DisruptionAiError,
  analyzeDisruptionWithGemini,
  getAiProviderStatus,
} from './server/disruptionAi.ts';
import { registerCommandCentreRoutes } from './server/commandCentre.ts';
import { registerPipelineRoutes } from './server/langgraphPipeline.ts';
import { registerPassengerCommsRoutes } from './server/passengerComms.ts';
import { logSafeEnvWarnings, registerConfigStatusRoute } from './server/envStatus.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

function sendOpenSkyError(res: Response, error: unknown): void {
  if (error instanceof OpenSkyAuthError) {
    if (error.retryAfterSeconds !== null && error.statusCode === 429) {
      res.setHeader('Retry-After', String(error.retryAfterSeconds));
    }
    res.status(error.statusCode).json({
      ok: false,
      code: error.code,
      error: error.message,
      retryAfterSeconds: error.retryAfterSeconds,
      diagnostics: error.diagnostics,
    });
    return;
  }

  console.error('[opensky] Unexpected server error handling OpenSky request.');
  res.status(500).json({
    ok: false,
    code: 'INTERNAL_ERROR',
    error: 'Unexpected error while processing OpenSky authentication request.',
  });
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));
  app.use(express.urlencoded({ extended: false, limit: '32kb' }));

  // Prevent caching of live auth, operational dashboard, simulation, agent, notification, and AI responses.
  app.use(
    [
      '/api/opensky',
      '/api/ai',
      '/api/dashboard',
      '/api/simulations',
      '/api/agents',
      '/api/notifications',
      '/api/pipeline',
      '/api/communications',
      '/api/checkin',
      '/api/rebooking',
      '/api/bookings',
      '/api/config',
    ],
    (_req: Request, res: Response, next: NextFunction) => {
      res.setHeader('Cache-Control', 'no-store');
      next();
    }
  );

  // Returns non-sensitive configuration and token cache metadata only.
  app.get('/api/opensky/status', (_req: Request, res: Response) => {
    const status = openSkyOAuthClient.getAuthStatus();
    res.json({ ok: true, status });
  });

  // Returns safe implementation & configuration checks runnable inside AI Studio (no live network call).
  app.get('/api/opensky/readiness', (_req: Request, res: Response) => {
    const status = openSkyOAuthClient.getAuthStatus();
    res.json({
      ok: true,
      backend: 'express',
      checks: [
        {
          id: 'oauth_flow',
          label: 'OAuth2 Client Credentials flow configured',
          status: 'PASS',
          scope: 'implementation',
          detail: 'Uses grant_type=client_credentials with application/x-www-form-urlencoded POST.',
        },
        {
          id: 'endpoint_allowlist',
          label: 'Official HTTPS OpenSky endpoints validated',
          status: status.endpointValid ? 'PASS' : 'FAIL',
          scope: 'configuration',
          detail: status.endpointValid
            ? 'Token and API URLs restricted to official HTTPS OpenSky hosts.'
            : 'Endpoint override rejected by HTTPS OpenSky host allowlist.',
        },
        {
          id: 'server_env_credentials',
          label: 'Server-side credentials present',
          status: status.configured ? 'PASS' : 'WARN',
          scope: 'configuration',
          detail: status.configured
            ? 'OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET are set on the server (values hidden).'
            : 'Missing OPENSKY_CLIENT_ID and/or OPENSKY_CLIENT_SECRET in server environment.',
        },
        {
          id: 'token_cache_refresh',
          label: 'Token caching, proactive expiry refresh, and 401 retry',
          status: 'PASS',
          scope: 'implementation',
          detail: 'In-memory server cache refreshes 60s before expiry, deduplicates refreshes, and retries once on HTTP 401.',
        },
        {
          id: 'secret_protection',
          label: 'Server-side secret isolation and no-store caching',
          status: 'PASS',
          scope: 'implementation',
          detail: 'Credentials and access tokens stay server-side with Cache-Control: no-store and redaction.',
        },
        {
          id: 'live_connectivity',
          label: 'Live OpenSky token exchange & /states/all response',
          status: 'PENDING_LOCAL',
          scope: 'live',
          detail: 'Requires a network that can reach auth.opensky-network.org:443 (verify after exporting to VS Code).',
        },
      ],
    });
  });

  // Runs staged connectivity diagnostics (DNS, TCP/proxy, OAuth2, API) with no secret exposure.
  app.get('/api/opensky/diagnostics', async (_req: Request, res: Response) => {
    try {
      const diagnostics = await openSkyOAuthClient.runDiagnostics();
      res.json({ ok: true, diagnostics });
    } catch (error) {
      sendOpenSkyError(res, error);
    }
  });

  // Tests real OAuth2 Client Credentials token acquisition without returning the token.
  app.post('/api/opensky/token-check', async (req: Request, res: Response) => {
    try {
      const forceRefresh = req.body?.forceRefresh === true;
      const result = await openSkyOAuthClient.checkTokenAcquisition({ forceRefresh });
      res.json(result);
    } catch (error) {
      sendOpenSkyError(res, error);
    }
  });

  // Proxies authenticated OpenSky /api/states/all requests with a server-managed Bearer token.
  app.get('/api/opensky/states', async (req: Request, res: Response) => {
    try {
      const validatedQuery = validateStatesQuery(req.query as Record<string, unknown>);
      const allowFallback = String(req.query.allowFallback ?? '').toLowerCase() === 'true';
      const result = await openSkyOAuthClient.fetchStates(validatedQuery, { allowFallback });
      res.json(result);
    } catch (error) {
      sendOpenSkyError(res, error);
    }
  });

  // Subtask 3.3.1: Non-sensitive AI provider & Groq fallback configuration status.
  app.get('/api/ai/providers', (_req: Request, res: Response) => {
    res.json(getAiProviderStatus());
  });

  // Server-side Gemini AI disruption analysis with automatic Groq fallback.
  app.post('/api/ai/analyze-disruption', async (req: Request, res: Response) => {
    try {
      const result = await analyzeDisruptionWithGemini(req.body);
      res.json(result);
    } catch (error) {
      if (error instanceof DisruptionAiError) {
        res.status(error.statusCode).json({
          ok: false,
          code: error.code,
          error: error.message,
          ...(error.attempts ? { attempts: error.attempts } : {}),
        });
        return;
      }
      console.error('[ai] Unexpected error analyzing disruption.');
      res.status(500).json({
        ok: false,
        code: 'INTERNAL_ERROR',
        error: 'Unexpected error while analyzing disruption.',
      });
    }
  });

  // Milestone 3.1.3 command centre operational data, simulations, agents, and notifications.
  registerCommandCentreRoutes(app);

  // Milestone 3.2 six-agent LangGraph sequential pipeline.
  registerPipelineRoutes(app);

  // Milestone 3.3 Twilio WhatsApp, QR check-in, and passenger rebooking links.
  registerPassengerCommsRoutes(app);

  // Redacted, non-sensitive environment configuration status.
  registerConfigStatusRoute(app);

  // Return JSON 404 for unknown API routes.
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ ok: false, error: 'API route not found.' });
  });

  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const enableHmr = process.env.ENABLE_HMR === 'true';
    const vite = await createViteServer({
      plugins: enableHmr
        ? []
        : [
            {
              name: 'disable-hmr-websocket-connect',
              enforce: 'post',
              transform(code, id) {
                const normalized = id.replace(/\\/g, '/');
                if (normalized.endsWith('/vite/dist/client/client.mjs')) {
                  return {
                    code: code
                      .replace(
                        'transport.connect(createHMRHandler(handleMessage));',
                        '/* HMR disabled: skip WebSocket connection */'
                      )
                      .replace(
                        'setupForwardConsoleHandler(transport, forwardConsole);',
                        '/* HMR disabled: skip WebSocket console forwarding */'
                      ),
                    map: null,
                  };
                }
                return null;
              },
            },
          ],
      server: {
        middlewareMode: true,
        hmr: enableHmr,
        watch: process.env.DISABLE_HMR === 'true' ? null : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`AeroNexus server listening on http://${HOST}:${PORT}`);
    logSafeEnvWarnings();
  });
}

createServer().catch((error) => {
  console.error('Failed to start AeroNexus server:', error instanceof Error ? error.message : 'Unknown error');
  process.exit(1);
});
