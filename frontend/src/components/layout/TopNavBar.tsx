import type { ReactNode } from "react";
import { Plus } from "lucide-react";
import { Link, NavLink } from "react-router-dom";

export interface TopNavBarProps {
  rightSlot?: ReactNode;
  className?: string;
}

const NAV_LINKS = [
  { to: "/", label: "Visualizador 3D", end: true },
  { to: "/modelos", label: "Modelos & Peças", end: false },
  { to: "/acabamentos", label: "Catálogo de Acabamentos", end: false },
] as const;

export function TopNavBar({ rightSlot, className = "" }: TopNavBarProps) {
  return (
    <header
      className={`shrink-0 bg-surface-card border-b border-outline-subtle ${className}`.trim()}
    >
      <div className="max-w-[1440px] mx-auto px-6 lg:px-8 h-16 flex items-center justify-between gap-6">
        <div className="flex items-center gap-8 h-full min-w-0">
          <Link
            to="/"
            className="flex items-center gap-3 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-strong rounded-xs py-1"
          >
            <span className="font-serif text-2xl tracking-tight text-ink-primary leading-none">
              Lider Design
            </span>
            <span className="hidden sm:inline-block border-l border-outline-subtle pl-3 text-[11px] font-medium uppercase tracking-[0.14em] text-ink-muted">
              Visualizador 3D
            </span>
          </Link>

          <nav
            aria-label="Principal"
            className="flex items-center gap-5 lg:gap-7 h-full overflow-x-auto"
          >
            {NAV_LINKS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  [
                    "inline-flex items-center h-full border-b-2 text-sm whitespace-nowrap transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-strong focus-visible:ring-inset",
                    isActive
                      ? "border-brand-off-black text-ink-primary font-medium"
                      : "border-transparent text-ink-muted hover:text-ink-primary font-normal",
                  ].join(" ")
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {rightSlot}
          <Link
            to="/modelos?novo=1"
            className="inline-flex items-center gap-2 h-10 px-4 rounded bg-brand-off-black text-brand-off-white text-sm font-medium transition-colors duration-[300ms] ease-out hover:bg-brand-eucalipto hover:text-brand-off-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-strong focus-visible:ring-offset-2"
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>+ Novo Modelo</span>
          </Link>
        </div>
      </div>
    </header>
  );
}

export default TopNavBar;
