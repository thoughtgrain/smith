interface CraftAgentsLogoProps {
  className?: string
}

/**
 * Smith's wordmark: the anvil and SMITH in the same blocks.
 * Drawn by scripts/rebrand/make_assets.py; the component keeps upstream's name so imports don't change.
 * Uses the accent colour from the theme (currentColor from className).
 */
export function CraftAgentsLogo({ className }: CraftAgentsLogoProps) {
  return (
    <svg
      viewBox="0 0 62.2 8"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path d="M3 0h13v1h-13Z M0 1h16v1h-16Z M3 2h12v1h-12Z M6 3h7v1h-7Z M7 4h5v1h-5Z M7 5h5v1h-5Z M5 6h9v1h-9Z M4 7h11v1h-11Z M20.6 0h6.4v1.6h-6.4Z M28.6 0h1.6v1.6h-1.6Z M35 0h1.6v1.6h-1.6Z M38.2 0h4.8v1.6h-4.8Z M44.6 0h8v1.6h-8Z M54.2 0h1.6v1.6h-1.6Z M60.6 0h1.6v1.6h-1.6Z M19 1.6h1.6v1.6h-1.6Z M28.6 1.6h3.2v1.6h-3.2Z M33.4 1.6h3.2v1.6h-3.2Z M39.8 1.6h1.6v1.6h-1.6Z M47.8 1.6h1.6v1.6h-1.6Z M54.2 1.6h1.6v1.6h-1.6Z M60.6 1.6h1.6v1.6h-1.6Z M20.6 3.2h4.8v1.6h-4.8Z M28.6 3.2h1.6v1.6h-1.6Z M31.8 3.2h1.6v1.6h-1.6Z M35 3.2h1.6v1.6h-1.6Z M39.8 3.2h1.6v1.6h-1.6Z M47.8 3.2h1.6v1.6h-1.6Z M54.2 3.2h8v1.6h-8Z M25.4 4.8h1.6v1.6h-1.6Z M28.6 4.8h1.6v1.6h-1.6Z M35 4.8h1.6v1.6h-1.6Z M39.8 4.8h1.6v1.6h-1.6Z M47.8 4.8h1.6v1.6h-1.6Z M54.2 4.8h1.6v1.6h-1.6Z M60.6 4.8h1.6v1.6h-1.6Z M19 6.4h6.4v1.6h-6.4Z M28.6 6.4h1.6v1.6h-1.6Z M35 6.4h1.6v1.6h-1.6Z M38.2 6.4h4.8v1.6h-4.8Z M47.8 6.4h1.6v1.6h-1.6Z M54.2 6.4h1.6v1.6h-1.6Z M60.6 6.4h1.6v1.6h-1.6Z" fill="currentColor" fillRule="nonzero" />
    </svg>
  )
}
