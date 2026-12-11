import EvidenceUploadForm from '../components/EvidenceUploadForm';

export default function PhotoUploadDemo() {
  return (
    <main className="main-content" style={{ maxWidth: '800px', margin: '0 auto', fontFamily: 'var(--font-geist-sans)' }}>
      <h1 style={{ fontSize: 'clamp(1.4rem, 4.5vw, 2rem)', marginBottom: '16px', color: 'var(--text-main)' }}>Geo-Tagged Photo Upload Simulator</h1>
      <p style={{ color: 'var(--text-muted)', marginBottom: '32px', lineHeight: 1.6 }}>
        Demonstrates the geo-location verification pipeline for MPLADS work evidence. Select a photo from your device
        (with or without EXIF GPS) or capture one using the Live Camera. Photos without embedded EXIF coordinates
        automatically capture verified device GPS before upload.
      </p>

      <div className="glass-card" style={{ padding: 'clamp(18px, 4vw, 32px)', borderLeft: '4px solid var(--accent)' }}>
        <h2 style={{ fontSize: '1.2rem', marginBottom: '20px', color: 'var(--accent)' }}>Test Evidence Upload</h2>
        <EvidenceUploadForm workId="DEMO-WORK-ID" authority="PUBLIC" />
      </div>

      <div style={{ marginTop: '36px', padding: '24px', background: 'rgba(42, 58, 49, 0.05)', borderRadius: '12px', border: '1px solid rgba(42, 58, 49, 0.14)' }}>
        <h3 style={{ fontSize: '1rem', color: '#1E2D24', marginBottom: '12px' }}>How this works</h3>
        <ul style={{ color: 'var(--text-muted)', fontSize: '0.85rem', lineHeight: 1.7, paddingLeft: '20px' }}>
          <li>Uploaded photos are inspected in-browser via <code>exifr</code> for embedded <code>GPSLatitude</code> and <code>GPSLongitude</code> EXIF metadata.</li>
          <li>When EXIF GPS is unavailable or Live Camera is used, the browser captures live GPS coordinates via Geolocation API.</li>
          <li>Both the image file and verified coordinates are submitted directly to the upload endpoint before storage.</li>
        </ul>
      </div>
    </main>
  );
}
