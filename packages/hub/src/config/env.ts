import 'server-only';
import { DEALS_DIR_DEFAULT, RECEIPT_SCAN_SOCKET_DEFAULT } from '@my-hub/shared/constants';
import { getEnvVar } from '@my-hub/shared/utils';

function parseEmails(raw: string): string[] {
  return raw
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean);
}

function getSharedCookieDomain(nextAuthUrl: string): string | undefined {
  try {
    const host = new URL(nextAuthUrl).hostname;
    if (host === 'localhost' || host.startsWith('127.') || host === '[::1]') return undefined;
    const parts = host.split('.');
    if (parts.length >= 3) return '.' + parts.slice(-2).join('.');
    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * Hub server-side environment configuration.
 *
 * This file is marked `server-only` — any accidental import from a Client
 * Component will cause a build-time error, preventing secrets from leaking
 * to the browser bundle.
 *
 * Uses lazy property getters so that importing this module at Next.js build
 * time (when env vars are not yet set) does not throw. Values are read on
 * first access, which always happens at request/runtime.
 */
export const hubEnvConfig = {
  get NEXTAUTH_SECRET() {
    return getEnvVar('NEXTAUTH_SECRET');
  },
  get NEXTAUTH_URL() {
    return getEnvVar('NEXTAUTH_URL');
  },
  /** Parsed list of lowercase email addresses allowed to sign in via Google OAuth. */
  get ALLOWED_EMAILS() {
    return parseEmails(getEnvVar('ALLOWED_EMAILS', ''));
  },
  get GOOGLE_CLIENT_ID() {
    return getEnvVar('GOOGLE_CLIENT_ID');
  },
  get GOOGLE_CLIENT_SECRET() {
    return getEnvVar('GOOGLE_CLIENT_SECRET');
  },
  /** MCP server origin, used to validate redirect targets in the OAuth bridge. */
  get MCP_SERVER_URL() {
    return getEnvVar('NEXT_PUBLIC_MCP_URL');
  },
  /**
   * Base URL the Hub server uses to call the mcp-server directly (e.g. `http://mcp:3001` on the Docker network).
   * Empty when unset (the UI sandbox), and the calls are skipped. No fallback to the public URL: that would send
   * server-to-server calls out through the internet.
   */
  get MCP_INTERNAL_URL() {
    return getEnvVar('MCP_INTERNAL_URL', '');
  },
  /** Public Hub URL, used for building report links and unsubscribe URLs. */
  get HUB_URL() {
    return getEnvVar('HUB_URL');
  },
  /**
   * Shared cookie domain derived from NEXTAUTH_URL so that the session JWT
   * set by hub.alexiuc.dev is readable by sibling subdomains (e.g. mcp.alexiuc.dev).
   */
  get SHARED_COOKIE_DOMAIN() {
    return getSharedCookieDomain(getEnvVar('NEXTAUTH_URL'));
  },
  /** Current Node.js environment (e.g. 'development', 'test', 'production'). */
  get NODE_ENV() {
    return getEnvVar('NODE_ENV', 'development');
  },
  /** Comma-separated list of e2e test email addresses. Verification emails are skipped for these. */
  get E2E_TEST_EMAILS() {
    return parseEmails(getEnvVar('E2E_TEST_EMAILS', ''));
  },
  /** When true, log parsed request payloads (params/body/query) on route errors. Never enable in production. */
  get PRINT_PAYLOADS() {
    return getEnvVar('PRINT_PAYLOADS', 'false') === 'true';
  },
  /** Read-only deals export (index.json); the Lists page reads product group names and shop-aisle order from it. */
  get DEALS_DIR() {
    return getEnvVar('DEALS_DIR', DEALS_DIR_DEFAULT);
  },
  /** Unix socket of the receipt reader, a private service on the host. Receipt scanning is off when it does not exist. */
  get RECEIPT_SCAN_SOCKET() {
    return getEnvVar('RECEIPT_SCAN_SOCKET', RECEIPT_SCAN_SOCKET_DEFAULT);
  },
};
