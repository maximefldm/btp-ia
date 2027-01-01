export default function StartLayout({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-5 pb-[max(1.5rem,var(--safe-bottom))] pt-[max(1rem,var(--safe-top))]">{children}</main>;
}
