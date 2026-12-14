/** The × at the top left of every window (shop, bag, computer, pause, the start menu's screens): same place and look everywhere */
export function CloseButton({ onClose, label = 'Fermer', fixed, style }: { onClose: () => void; label?: string; fixed?: boolean; style?: React.CSSProperties }) {
  return (
    <button
      className={`x-close${fixed ? ' fixed' : ''}`}
      aria-label={label}
      title={label}
      data-touch-ui
      style={style}
      onClick={(e) => {
        e.stopPropagation()
        onClose()
      }}
    >
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
        <path d="M4 4l10 10M14 4L4 14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    </button>
  )
}
