export default function Loading() {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      minHeight: '60vh', padding: '24px',
    }}>
      <style>{`
        .loader {
          width: 44px;
          height: 44px;
          border: 4px solid rgba(42, 58, 49, 0.14);
          border-bottom-color: #D4AF37;
          border-top-color: #1E2D24;
          border-radius: 50%;
          display: inline-block;
          box-sizing: border-box;
          animation: rotation 0.8s linear infinite;
        }
        @keyframes rotation {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>
      <span className="loader"></span>
      <p style={{ marginTop: '16px', color: '#5E7065', fontSize: '0.82rem', fontWeight: 700, letterSpacing: '1px' }}>
        LOADING PORTAL...
      </p>
    </div>
  );
}
