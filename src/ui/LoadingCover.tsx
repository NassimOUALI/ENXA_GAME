/** The full-screen ENSA loading cover: red accent, a title, an indeterminate bar. Used for the first
 *  load (before the game code has arrived) and, through LoadingScreen, for every map change. */
export function LoadingCover({ title, visible = true, fadeMs = 0 }: { title: string; visible?: boolean; fadeMs?: number }) {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        display: 'grid',
        placeItems: 'center',
        background: 'radial-gradient(ellipse at 30% 40%, #23262b 0%, #101114 70%)',
        opacity: visible ? 1 : 0,
        transition: `opacity ${fadeMs}ms ease`,
        pointerEvents: visible ? 'auto' : 'none',
        zIndex: 10,
      }}
    >
      <style>{`
        @keyframes ensa-load { 0% { transform: translateX(-100%) } 100% { transform: translateX(250%) } }
      `}</style>
      {/* Red diagonal band */}
      <div style={{ position: 'absolute', left: '-10%', right: '-10%', bottom: '18%', height: 6, background: '#e0262f', transform: 'rotate(-4deg)', opacity: 0.85 }} />
      <div style={{ textAlign: 'center', color: '#f2f2f2', fontFamily: '"Segoe UI", Arial, sans-serif' }}>
        <div style={{ fontSize: 13, letterSpacing: '0.45em', color: '#e0262f', fontWeight: 700 }}>ENXA GAME</div>
        <div style={{ fontSize: 'clamp(30px, 9vw, 56px)', fontWeight: 800, margin: '10px 0 22px', padding: '0 16px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{title}</div>
        <div style={{ width: 'min(260px, 70vw)', height: 4, margin: '0 auto', background: 'rgba(255,255,255,0.12)', overflow: 'hidden', borderRadius: 2 }}>
          <div style={{ width: '40%', height: '100%', background: '#e0262f', animation: 'ensa-load 1.1s ease-in-out infinite' }} />
        </div>
        <div style={{ marginTop: 14, fontSize: 13, color: 'rgba(255,255,255,0.55)' }}>Chargement…</div>
      </div>
    </div>
  )
}
