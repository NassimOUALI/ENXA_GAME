import { lookColour } from '../../game/character/characters'

// Small line icons for the start menu (24×24, drawn in the text colour).

const paths = {
  play: 'M7 4.5v15l12-7.5z',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9c0-3.3 3.1-6 7-6s7 2.7 7 6M17 3.5a4 4 0 0 1 0 7.5M19.5 14.5c1.6.9 2.5 2.6 2.5 4.5',
  roster: 'M12 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM6 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zm12 0a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM6.5 21c0-3 2.5-5.5 5.5-5.5s5.5 2.5 5.5 5.5M1.5 19c0-2.2 1.8-4 4-4M22.5 19c0-2.2-1.8-4-4-4',
  brush: 'M14.5 4.5l5 5L10 19H5v-5zM12.5 6.5l5 5',
  pad: 'M7 8h10a5 5 0 0 1 4.8 6.3l-.9 3.4a2.5 2.5 0 0 1-4.3 1L14.5 16h-5l-2.1 2.7a2.5 2.5 0 0 1-4.3-1l-.9-3.4A5 5 0 0 1 7 8zM8 11v3M6.5 12.5h3M15.5 12h.01M17.5 13.5h.01',
  gear: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7 7 0 0 1-2 1.2l-.3 2h-4l-.3-2a7 7 0 0 1-2-1.2l-1.9.7-2-3.4 1.6-1.2a7 7 0 0 1 0-3L3 9.3l2-3.4 1.9.7a7 7 0 0 1 2-1.2l.3-2h4l.3 2a7 7 0 0 1 2 1.2l1.9-.7 2 3.4-1.6 1.2a7 7 0 0 1 0 3z',
  exit: 'M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  back: 'M15 5l-7 7 7 7',
  trophy: 'M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5a3.5 3.5 0 0 1-3.5 3.5M12 14v3.5M8 21h8M9.5 21v-3.5h5V21',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M5.5 11h13v9.5h-13z',
  expand: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
} as const

export type IconName = keyof typeof paths

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const filled = name === 'play'
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={filled ? 0 : 2} strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  )
}

/** The student, flat, in a shirt colour: the profile card's portrait */
export function Portrait({ look, size = 40 }: { look: number; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <rect x="11" y="23" width="18" height="17" rx="2" fill={lookColour(look)} />
      <rect x="8" y="24" width="5" height="12" rx="2" fill={lookColour(look)} />
      <rect x="27" y="24" width="5" height="12" rx="2" fill={lookColour(look)} />
      <rect x="12" y="6" width="16" height="16" rx="2" fill="#b07a52" />
      <rect x="12" y="5" width="16" height="5" rx="1.5" fill="#1d1612" />
      <rect x="15.5" y="13" width="2.5" height="2.5" fill="#1d1612" />
      <rect x="22" y="13" width="2.5" height="2.5" fill="#1d1612" />
    </svg>
  )
}
