import { siNetflix, siSpotify, siNotion, siFigma } from 'simple-icons'
import { discoverIcon } from './subscriptions/catalog'

// Relative luminance of a brand colour; light brands get a dark glyph so it stays legible.
function light(hex: string) {
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45
}

export function ServiceIcon({ name, website, size = 38 }: { name: string; website?: string; size?: number }) {
  const icon = discoverIcon(name, website)
  const dark = icon === siNetflix || icon === siFigma
  const bg = dark
    ? '#121214'
    : icon === siNotion
      ? 'white'
      : icon
        ? '#' + icon.hex
        : 'hsl(' + (((name.charCodeAt(0) || 0) * 29) % 360) + ' 48% 49%)'
  const color =
    icon === siNetflix
      ? '#ff1525'
      : icon === siSpotify || icon === siNotion || (icon && !dark && light(icon.hex))
        ? '#101014'
        : 'white'
  return (
    <span
      aria-hidden
      className="service-icon"
      style={{
        width: size,
        height: size,
        borderRadius: icon === siSpotify ? '50%' : size * 0.26,
        background: bg,
        color,
        fontSize: size * 0.46,
      }}
    >
      {!icon ? (
        name.slice(0, 1).toUpperCase()
      ) : icon === siFigma ? (
        <svg viewBox="0 0 16 24" style={{ width: '49%', height: 'auto' }}>
          <path fill="#F24E1E" d="M8 0H4a4 4 0 0 0 0 8h4Z" />
          <path fill="#FF7262" d="M8 0h4a4 4 0 0 1 0 8H8Z" />
          <path fill="#A259FF" d="M8 8H4a4 4 0 0 0 0 8h4Z" />
          <circle fill="#1ABCFE" cx="12" cy="12" r="4" />
          <path fill="#0ACF83" d="M8 16H4a4 4 0 1 0 4 4Z" />
        </svg>
      ) : (
        <svg
          viewBox="0 0 24 24"
          style={{ width: icon === siSpotify ? '100%' : '64%', height: 'auto' }}
          fill="currentColor"
        >
          {icon === siSpotify ? <circle cx="12" cy="12" r="11" /> : null}
          <path fill={icon === siSpotify ? bg : color} fillRule={icon.fillRule} d={icon.path} />
        </svg>
      )}
    </span>
  )
}
