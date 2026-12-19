export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-ink text-sm font-bold text-white">BP</div>
          <p className="text-sm text-muted">BTP Pro</p>
        </div>
        <div className="rounded-[var(--radius-card)] border border-line bg-paper p-6">{children}</div>
      </div>
    </main>
  );
}
