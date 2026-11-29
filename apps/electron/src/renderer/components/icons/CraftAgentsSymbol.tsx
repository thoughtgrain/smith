interface CraftAgentsSymbolProps {
  className?: string
}

/**
 * Smith's mark: a pixel anvil.
 * Drawn by scripts/rebrand/make_assets.py; the component keeps upstream's name so imports don't change.
 * Uses the accent colour from the theme (currentColor from className).
 */
export function CraftAgentsSymbol({ className }: CraftAgentsSymbolProps) {
  return (
    <svg
      viewBox="0 0 16 8"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path d="M3 0h13v1h-13Z M0 1h16v1h-16Z M3 2h12v1h-12Z M6 3h7v1h-7Z M7 4h5v1h-5Z M7 5h5v1h-5Z M5 6h9v1h-9Z M4 7h11v1h-11Z" fill="currentColor" fillRule="nonzero" />
    </svg>
  )
}
