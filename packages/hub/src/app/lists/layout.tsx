import Link from 'next/link';
import { FeatureTheme } from '@/components';

export default function ListsLayout({ children }: { children: React.ReactNode }) {
  return (
    // `h-dvh`, not `h-screen`, so the page fits above mobile browser chrome (see Calories).
    <FeatureTheme feature="lists" className="flex h-dvh flex-col bg-[var(--bg)] text-[var(--text)]">
      <div className="shrink-0 border-b border-[var(--border)] bg-[var(--shell)] px-4 md:px-6">
        <div className="flex h-12 items-center gap-2.5">
          <Link href="/" className="flex items-center gap-1 text-[13px] font-medium text-[var(--accent)] no-underline">
            <span className="text-base leading-none">←</span>
            <span className="font-normal text-[var(--muted)]">Hub</span>
          </Link>
          <span className="text-sm text-[var(--border)]">/</span>
          <Link href="/lists" className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)] no-underline">
            Lists
          </Link>
        </div>
      </div>
      {/* Cards bleed to the screen edge on phones by exactly --page-gutter. */}
      <div className="flex-1 overflow-y-auto bg-linear-to-b from-[var(--accent-d)] to-transparent to-50% px-(--page-gutter) pb-16 pt-5 [--page-gutter:1rem] md:[--page-gutter:1.75rem]">
        {children}
      </div>
    </FeatureTheme>
  );
}
