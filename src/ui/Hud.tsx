export function Hud() {
  return (
    <div
      style={{
        position: 'fixed',
        left: 16,
        bottom: 16,
        padding: '8px 12px',
        background: 'rgba(0,0,0,0.5)',
        borderRadius: 6,
        fontSize: 13,
        lineHeight: 1.5,
        pointerEvents: 'none',
      }}
    >
      Click to control the camera · Esc to release
      <br />
      ZQSD / WASD move · Shift sprint · Space jump · Wheel zoom
    </div>
  )
}
