import { Link } from "react-router-dom";

export interface BrandLogoLinkProps {
  showDivider?: boolean;
  className?: string;
}

export function BrandLogoLink({
  showDivider = false,
  className = "",
}: BrandLogoLinkProps) {
  return (
    <div className={`flex items-center gap-3 shrink-0 ${className}`.trim()}>
      <Link
        to="/"
        aria-label="Lider — Ir para o Visualizador 3D"
        className="inline-flex items-center h-8 px-1 -ml-1 rounded hover:opacity-80 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-strong"
      >
        <img
          src="/lider-logo.png"
          alt="Lider"
          width={1024}
          height={275}
          className="block h-[16px] w-auto select-none"
        />
      </Link>
      {showDivider ? (
        <span className="h-4 w-px bg-outline-subtle shrink-0" aria-hidden="true" />
      ) : null}
    </div>
  );
}

export default BrandLogoLink;
