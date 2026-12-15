import smithLogo from "@/assets/craft_logo_c.svg"

interface SmithAppIconProps {
  className?: string
  size?: number
}

/**
 * SmithAppIcon - Displays the Smith logo (colorful "C" icon)
 */
export function SmithAppIcon({ className, size = 64 }: SmithAppIconProps) {
  return (
    <img
      src={smithLogo}
      alt="Smith"
      width={size}
      height={size}
      className={className}
    />
  )
}
