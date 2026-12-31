export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 pb-10 pt-[calc(2.5rem+var(--safe-top))]">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl brand-fill text-sm font-bold">BTP</div>
          <p className="text-sm text-muted">BTP IA</p>
        </div>
        <div className="card p-6">{children}</div>
      </div>
    </main>
  );
}
