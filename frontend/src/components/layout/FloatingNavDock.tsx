import {
  Box,
  Compass,
  Layers,
  LayoutGrid,
  Palette,
  Plus,
  type LucideIcon,
} from "lucide-react";
import { Link, NavLink } from "react-router-dom";

interface DockNavItem {
  to: string;
  label: string;
  end: boolean;
  icon: LucideIcon;
}

const EXHIBITION_LINKS: readonly DockNavItem[] = [
  { to: "/", label: "Visualizador 3D", end: true, icon: Box },
  { to: "/configurador", label: "Configurador 3D", end: false, icon: LayoutGrid },
];

const CADASTRO_LINKS: readonly DockNavItem[] = [
  { to: "/modelos", label: "Modelos & Peças", end: false, icon: Layers },
  { to: "/contornos", label: "Contornos & Snap", end: false, icon: Compass },
  {
    to: "/acabamentos",
    label: "Catálogo de Acabamentos",
    end: false,
    icon: Palette,
  },
];

function DockLinkItem({ item }: { item: DockNavItem }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.end}
      title={item.label}
      className={({ isActive }) =>
        [
          "floating-nav-item relative inline-flex items-center justify-center h-7 px-2 rounded-full text-xs shrink-0",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-strong",
          isActive
            ? "bg-brand-off-white text-ink-primary font-medium ring-1 ring-inset ring-brand-off-black/20"
            : "text-ink-muted hover:text-ink-primary hover:bg-surface-subtle/80 font-normal",
        ].join(" ")
      }
    >
      {({ isActive }) => (
        <>
          <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.65} aria-hidden="true" />
          <span className="floating-nav-label-wrap">
            <span className="floating-nav-label-text">{item.label}</span>
          </span>
          {isActive ? (
            <span
              aria-hidden="true"
              className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-brand-off-black"
            />
          ) : null}
        </>
      )}
    </NavLink>
  );
}

export function FloatingNavDock() {
  return (
    <nav
      aria-label="Principal"
      data-testid="floating-nav-dock"
      className="floating-nav-dock fixed bottom-3 md:bottom-auto md:top-[6px] left-1/2 -translate-x-1/2 z-50 rounded-full bg-surface-card/90 backdrop-blur-md border border-outline-subtle/90 shadow-[0_2px_10px_rgba(46,42,38,0.06)] px-1.5 py-1"
    >
      <div className="floating-nav-track flex items-center gap-0.5 overflow-x-auto">
        <div
          data-testid="nav-group-exibicao"
          className="flex items-center gap-0.5"
        >
          {EXHIBITION_LINKS.map((item) => (
            <DockLinkItem key={item.to} item={item} />
          ))}
        </div>

        <span
          className="h-4 w-px bg-outline-subtle mx-1 shrink-0"
          aria-hidden="true"
        />

        <div
          data-testid="nav-group-cadastro"
          className="flex items-center gap-0.5"
        >
          {CADASTRO_LINKS.map((item) => (
            <DockLinkItem key={item.to} item={item} />
          ))}
        </div>

        <span
          className="h-4 w-px bg-outline-subtle mx-1 shrink-0"
          aria-hidden="true"
        />

        <Link
          to="/modelos?novo=1"
          title="+ Novo Modelo"
          className="floating-nav-item relative inline-flex items-center justify-center h-7 px-2 rounded-full text-xs font-medium text-ink-primary hover:bg-brand-off-white shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-strong"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
          <span className="floating-nav-label-wrap">
            <span className="floating-nav-label-text">+ Novo Modelo</span>
          </span>
        </Link>
      </div>
    </nav>
  );
}

export default FloatingNavDock;
