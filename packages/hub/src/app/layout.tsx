import '@/styles/globals.css';
import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { Providers } from '@/components';
import type { ThemeOverrides } from '@/components';
import { ReceiptScanAccess } from '@/app/finances/receipts/ReceiptScanAccess';
import { getAuthUser } from '@/lib/auth-user';
import { mayScanReceipts } from '@/lib/receipt-scan';
import { getUserThemePreferences } from '@my-hub/shared/services';
import { DEFAULT_THEME_BY_SCOPE, themeClassName } from '@my-hub/shared/constants';

export const metadata: Metadata = {
  title: 'My Hub',
  description: 'Personal platform admin panel',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'My Hub',
  },
};

export const viewport: Viewport = {
  // Only the visual viewport shrinks when the virtual keyboard appears;
  // the layout viewport (and thus fixed-position elements) stays unchanged.
  // Prevents fixed modals from jumping when keyboard opens on Android Chrome.
  interactiveWidget: 'resizes-visual',
};

/**
 * Reads the signed-in user's stored theme overrides. Returns an empty map when signed out or on
 * any failure — theming must never be able to break the shell, and an empty map resolves to the
 * shipped defaults.
 */
async function readThemeOverrides(): Promise<ThemeOverrides> {
  try {
    const user = await getAuthUser();
    if (!user) return {};
    const rows = await getUserThemePreferences(user.id);
    return Object.fromEntries(rows.map(({ scope, themeKey }) => [scope, themeKey]));
  } catch {
    return {};
  }
}

/** Whether to show the scan buttons, false on any failure. Read here because the home page has one too. */
async function readReceiptScan(): Promise<boolean> {
  try {
    return mayScanReceipts(await getAuthUser());
  } catch {
    return false;
  }
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Opts the layout into dynamic rendering so Next.js can read the x-nonce
  // request header (set by proxy.ts) and inject it into its inline bootstrap scripts.
  await headers();

  // Resolved on the server so the very first paint already carries the right palette — a
  // client-side application would flash the default theme first.
  const themeOverrides = await readThemeOverrides();
  const globalTheme = themeOverrides.global ?? DEFAULT_THEME_BY_SCOPE.global;

  const receiptScan = await readReceiptScan();

  // Resolved server-side and seeded into SessionProvider so useSession() knows the real status on
  // the very first client render, instead of starting at 'loading' on every page load.
  const session = await getServerSession(authOptions);

  return (
    <html lang="en">
      {/* `min-h-dvh`, not `min-h-screen`: on phones that is taller than the visible part, so the page scrolls too. */}
      <body className={`${themeClassName(globalTheme)} min-h-dvh bg-[var(--bg)] text-[var(--text)]`}>
        <Providers themeOverrides={themeOverrides} session={session}>
          <ReceiptScanAccess enabled={receiptScan}>{children}</ReceiptScanAccess>
        </Providers>
      </body>
    </html>
  );
}
