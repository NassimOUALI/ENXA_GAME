import { FADE_MS, useTravel } from '../game/travel'

/** Full-screen cover during map travel: ENSA red accent, destination name, indeterminate progress bar. */
export function LoadingScreen() {
  const phase = useTravel((s) => s.phase)
  const title = useTravel((s) => s.title)
  const visible = phase === 'fadeOut' || phase === 'loading'

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        display: 'grid',
        placeItems: 'center',
        background: 'radial-gradient(ellipse at 30% 40%, #23262b 0%, #101114 70%)',
        opacity: visible ? 1 : 0,
        transition: `opacity ${FADE_MS}ms ease`,
        pointerEvents: visible ? 'auto' : 'none',
        zIndex: 10,
      }}
    >
      <style>{`
        @keyframes ensa-load { 0% { transform: translateX(-100%) } 100% { transform: translateX(250%) } }
      `}</style>
      {/* Red diagonal band */}
      <div
        style={{
          position: 'absolute',
          left: '-10%',
          right: '-10%',
          bottom: '18%',
          height: 6,
          background: '#e0262f',
          transform: 'rotate(-4deg)',
          opacity: 0.85,
        }}
      />
      <div style={{ textAlign: 'center', color: '#f2f2f2', fontFamily: '"Segoe UI", Arial, sans-serif' }}>
        <div style={{ fontSize: 13, letterSpacing: '0.45em', color: '#e0262f', fontWeight: 700 }}>ENSA AGADIR</div>
        <div style={{ fontSize: 56, fontWeight: 800, margin: '10px 0 22px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{title}</div>
        <div style={{ width: 260, height: 4, margin: '0 auto', background: 'rgba(255,255,255,0.12)', overflow: 'hidden', borderRadius: 2 }}>
          <div style={{ width: '40%', height: '100%', background: '#e0262f', animation: 'ensa-load 1.1s ease-in-out infinite' }} />
        </div>
        <div style={{ marginTop: 14, fontSize: 13, color: 'rgba(255,255,255,0.55)' }}>Chargement…</div>
      </div>
    </div>
  )
}
