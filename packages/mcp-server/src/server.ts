import 'dotenv-mono/load';
import Fastify from 'fastify';
import { preloadSchemas } from '@modelcontextprotocol/server';
import cors from '@fastify/cors';
import formbody from '@fastify/formbody';
import { healthRoutes } from './routes/health.js';
import { oauthRoutes } from './routes/oauth.js';
import { monitorRoute } from './routes/monitor.js';
import { publicRoutes } from './routes/public/index.js';
import relaxedJsonBodyPlugin from './plugins/relaxed-json-body.js';
import requestLoggerPlugin from './plugins/request-logger.js';
import { McpServerNames } from '@my-hub/shared/constants';
import { registerMcpSubServer } from './mcp/sub-server.js';
import { mcpSubServers } from './mcp/registry.js';
import { createCaloriesServer } from './calories/server.js';
import { createTravelServer } from './travel/server.js';
import { createFinancesServer } from './finances/server.js';
import { createVacationServer } from './vacation/server.js';
import { createNotesServer } from './notes/server.js';
import { startDealsMarketRefresh } from './deals/market.js';
import { createDealsServer } from './deals/server.js';
import { warmNotesRuntime } from './notes/runtime.js';
import { notesInternalRoutes } from './notes/routes.js';
import { envConfig } from './config/env.js';

export async function buildServer() {
  // Clear the shared registry so that repeated buildServer() calls (e.g. in tests)
  // don't accumulate duplicate sub-server entries.
  mcpSubServers.length = 0;

  // The SDK builds its protocol wire schemas lazily on first use. This is a long-lived process,
  // so pay that once at boot instead of inside the first MCP request.
  preloadSchemas();

  const app = Fastify({
    logger: {
      level: envConfig.LOG_LEVEL,
      transport: {
        target: 'pino-pretty',
        options: {
          colorize: true,
          singleLine: true,
          ignore: 'pid,hostname',
          translateTime: 'UTC:yyyy-mm-dd"T"HH:MM:ss.l"Z"',
        },
      },
    },

    // Disable Fastify's built-in request/response logging — we use our own
    // requestLoggerPlugin which formats lines as `<-- GET /path` / `--> GET /path`.
    disableRequestLogging: true,
    // Trust the X-Forwarded-Proto / X-Forwarded-Host headers set by a reverse proxy so
    // that req.protocol and req.hostname reflect the external scheme and host rather than
    // the plain-HTTP / unqualified values seen on the internal socket.
    trustProxy: true,
  });

  await app.register(cors, {
    origin: envConfig.CORS_ORIGIN,
  });

  // Claude probes MCP endpoints with Content-Type: application/json even when
  // some methods (notably DELETE) send no body. Treat empty JSON payloads as
  // null so the transport can handle the request instead of failing in parsing.
  await app.register(relaxedJsonBodyPlugin);

  // Parse application/x-www-form-urlencoded payloads used by OAuth /token.
  await app.register(formbody);

  // Custom two-line request logger (console + DB)
  await app.register(requestLoggerPlugin);

  // Public root routes: discovery metadata + favicon.
  await app.register(publicRoutes);

  // OAuth endpoints: /api/register  /api/authorize  /api/token
  await app.register(oauthRoutes, { prefix: '/api' });

  // Health check: /api/health
  await app.register(healthRoutes, { prefix: '/api' });

  // MCP sub-servers: /api/calories/mcp  /api/travel/mcp  /api/finances/mcp  /api/vacation/mcp  /api/notes/mcp  /api/deals/mcp
  // Registered directly on app (not via prefix plugin) because FastifyMcpServer
  // manages its own child scopes and fp()-based plugins bypass prefix inheritance.
  registerMcpSubServer(app, '/api/calories/mcp', McpServerNames.Calories, createCaloriesServer);
  registerMcpSubServer(app, '/api/travel/mcp', McpServerNames.Travel, createTravelServer);
  registerMcpSubServer(app, '/api/finances/mcp', McpServerNames.Finances, createFinancesServer);
  registerMcpSubServer(app, '/api/vacation/mcp', McpServerNames.Vacation, createVacationServer);
  registerMcpSubServer(app, '/api/notes/mcp', McpServerNames.Notes, createNotesServer);
  registerMcpSubServer(app, '/api/deals/mcp', McpServerNames.Deals, createDealsServer);

  // The shops and region named in the deals server's texts come from the export on disk, read outside requests.
  const stopDealsMarketRefresh = await startDealsMarketRefresh();
  app.addHook('onClose', async () => stopDealsMarketRefresh());

  // Internal, Hub-only: POST /api/notes/delete-all ("Delete all my data").
  await app.register(notesInternalRoutes);

  // Load the embedding model in the background (when notes are configured) so the first search is fast.
  warmNotesRuntime();

  // Monitor route: /api/monitor
  // Uses fp() so registered at root — path is set to /api/monitor directly in monitor.ts.
  await app.register(monitorRoute);

  // Silently absorb requests to unknown paths (scanner/bot probes).
  // Unmatched requests have no routeOptions.url, so requestLoggerPlugin skips both console + DB logging.
  app.setNotFoundHandler(async (_req, reply) => {
    return reply.status(404).send();
  });

  return app;
}
