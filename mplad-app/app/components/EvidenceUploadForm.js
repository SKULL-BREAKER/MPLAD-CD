'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import exifr from 'exifr';

async function compressRasterIfLarge(file) {
  if (!file || file.size <= 1.2 * 1024 * 1024) return file;
  const mime = String(file.type || '').toLowerCase();
  if (mime === 'image/gif' || (!mime.startsWith('image/') && !/\.(jpe?g|png|webp)$/i.test(file.name || ''))) {
    return file;
  }
  try {
    const imgUrl = URL.createObjectURL(file);
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = imgUrl;
    });
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(imgUrl);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob || blob.size >= file.size) return file;
    const baseName = (file.name || 'evidence').replace(/\.[^.]+$/, '');
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

export default function EvidenceUploadForm({ workId, authority = 'PUBLIC', onUploaded }) {
  const router = useRouter();

  const [selectedFile, setSelectedFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);

  const [geoLocating, setGeoLocating] = useState(false);
  const [geoFailed, setGeoFailed] = useState(false);
  const [coords, setCoords] = useState(null);
  const [coordSource, setCoordSource] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [manualLat, setManualLat] = useState('');
  const [manualLng, setManualLng] = useState('');

  const [phaseLabel, setPhaseLabel] = useState('SITE_PHOTO');
  const [statusMessage, setStatusMessage] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [recentUpload, setRecentUpload] = useState(null);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const galleryInputRef = useRef(null);
  const nativeCamInputRef = useRef(null);
  const objectUrlRef = useRef(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try { track.stop(); } catch {}
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      try { videoRef.current.srcObject = null; } catch {}
    }
    setCameraReady(false);
  }, []);

  const clearObjectUrl = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopStream();
      clearObjectUrl();
    };
  }, [stopStream, clearObjectUrl]);

  // Bind stream and monitor frame readiness when Live Camera opens
  useEffect(() => {
    if (!cameraActive || !videoRef.current || !streamRef.current) return;
    const video = videoRef.current;
    video.srcObject = streamRef.current;
    video.play().catch(() => {});

    const markReadyIfDecoded = () => {
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        setCameraReady(true);
      }
    };
    markReadyIfDecoded();
    const timer = setInterval(markReadyIfDecoded, 150);
    return () => clearInterval(timer);
  }, [cameraActive]);

  const requestLocation = useCallback(() => {
    setGeoLocating(true);
    setGeoFailed(false);
    setStatusMessage(null);

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGeoFailed(true);
      setGeoLocating(false);
      return;
    }

    const onSuccess = (pos) => {
      setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      setCoordSource('Live Device GPS');
      setGeoFailed(false);
      setGeoLocating(false);
    };

    const onFinalError = () => {
      setGeoFailed(true);
      setGeoLocating(false);
    };

    navigator.geolocation.getCurrentPosition(
      onSuccess,
      (err) => {
        if (err?.code === 2 || err?.code === 3) {
          navigator.geolocation.getCurrentPosition(
            onSuccess,
            onFinalError,
            { enableHighAccuracy: false, timeout: 7000, maximumAge: 300000 }
          );
        } else {
          onFinalError();
        }
      },
      { enableHighAccuracy: true, timeout: 7000, maximumAge: 60000 }
    );
  }, []);

  const processSelectedFile = useCallback(async (rawFile) => {
    if (!rawFile) {
      clearObjectUrl();
      setSelectedFile(null);
      setPhotoPreview(null);
      setCoords(null);
      setCoordSource('');
      setGeoFailed(false);
      return;
    }

    clearObjectUrl();
    const previewUrl = URL.createObjectURL(rawFile);
    objectUrlRef.current = previewUrl;
    setSelectedFile(rawFile);
    setPhotoPreview(previewUrl);
    setGeoLocating(true);
    setGeoFailed(false);
    setStatusMessage(null);
    setCoords(null);
    setCoordSource('');
    setRecentUpload(null);

    // Extract EXIF GPS from original file before optional compression
    let detectedGps = null;
    try {
      const gps = await exifr.gps(rawFile).catch(() => null);
      if (gps && Number.isFinite(gps.latitude) && Number.isFinite(gps.longitude)) {
        detectedGps = { lat: gps.latitude, lng: gps.longitude };
      }
    } catch {}

    const uploadReadyFile = await compressRasterIfLarge(rawFile);
    setSelectedFile(uploadReadyFile);

    if (detectedGps) {
      setCoords(detectedGps);
      setCoordSource('Photo EXIF GPS');
      setGeoLocating(false);
      return;
    }

    requestLocation();
  }, [clearObjectUrl, requestLocation]);

  const startCamera = async () => {
    setStatusMessage(null);
    setRecentUpload(null);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (nativeCamInputRef.current) {
        nativeCamInputRef.current.click();
        return;
      }
      setStatusMessage({ type: 'error', text: 'Live camera requires localhost or HTTPS in this browser.' });
      return;
    }

    stopStream();
    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      streamRef.current = stream;
      setCameraReady(false);
      setCameraActive(true);
    } catch (err) {
      // Offer native camera capture picker if desktop webcam absent or constraints fail
      if (nativeCamInputRef.current && err?.name !== 'NotAllowedError') {
        nativeCamInputRef.current.click();
        return;
      }
      setStatusMessage({
        type: 'error',
        text: `Camera access blocked or unavailable (${err?.message || 'Permission denied'}). Use Upload Photo instead.`,
      });
      setCameraActive(false);
    }
  };

  const captureFromVideo = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    // Wait briefly if camera stream has just started decoding frames
    let attempts = 0;
    while ((!video.videoWidth || !video.videoHeight) && attempts < 12) {
      await new Promise(r => setTimeout(r, 50));
      attempts++;
    }

    if (!video.videoWidth || !video.videoHeight) {
      setStatusMessage({ type: 'error', text: 'Camera sensor not ready yet. Please retry or use Upload Photo.' });
      return;
    }

    const maxW = 1600;
    const scale = video.videoWidth > maxW ? maxW / video.videoWidth : 1;
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);

    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    stopStream();
    setCameraActive(false);
    clearObjectUrl();
    setPhotoPreview(dataUrl);
    setStatusMessage(null);
    setGeoFailed(false);

    canvas.toBlob((blob) => {
      if (!blob) {
        setStatusMessage({ type: 'error', text: 'Could not encode camera image. Please retry.' });
        return;
      }
      const capturedFile = new File([blob], `capture_${Date.now()}.jpg`, { type: 'image/jpeg' });
      setSelectedFile(capturedFile);
      requestLocation();
    }, 'image/jpeg', 0.88);
  };

  const applyManualCoords = () => {
    const lat = Number(manualLat);
    const lng = Number(manualLng);
    if (!manualLat.trim() || !manualLng.trim() || !Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      setStatusMessage({ type: 'error', text: 'Enter valid Latitude (-90 to 90) and Longitude (-180 to 180).' });
      return;
    }
    setCoords({ lat, lng });
    setCoordSource('Manual Entry');
    setGeoFailed(false);
    setManualOpen(false);
    setStatusMessage(null);
  };

  const resetForm = () => {
    stopStream();
    clearObjectUrl();
    setCameraActive(false);
    setSelectedFile(null);
    setPhotoPreview(null);
    setCoords(null);
    setCoordSource('');
    setGeoFailed(false);
    setManualOpen(false);
    setStatusMessage(null);
    if (galleryInputRef.current) galleryInputRef.current.value = '';
    if (nativeCamInputRef.current) nativeCamInputRef.current.value = '';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setStatusMessage({ type: 'error', text: 'Please capture or select a photo first.' });
      return;
    }

    setSubmitting(true);
    setStatusMessage(null);

    try {
      const fd = new FormData();
      fd.set('work_id', String(workId));
      fd.set('authority', String(authority || 'PUBLIC'));
      fd.set('media_type', 'PHOTO');
      fd.set('phase_label', phaseLabel);
      if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) {
        fd.set('latitude', String(coords.lat));
        fd.set('longitude', String(coords.lng));
        fd.set('coord_source', coordSource || 'Live Device GPS');
      } else {
        fd.set('coord_source', 'Unverified');
      }
      fd.set('evidence_photo', selectedFile, selectedFile.name || `evidence_${Date.now()}.jpg`);

      const res = await fetch('/api/evidence/upload', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setStatusMessage({ type: 'error', text: data.error || `Upload failed (HTTP ${res.status})` });
        return;
      }

      const saved = data.evidence;
      setRecentUpload({
        id: saved?.id,
        image_path: saved?.image_path || null,
        lat: saved?.lat ?? null,
        lon: saved?.lon ?? null,
        status: saved?.status || 'submitted',
        phase_label: saved?.phase_label || phaseLabel,
      });
      resetForm();
      setStatusMessage({
        type: 'success',
        text: saved?.lat != null
          ? `Saved evidence ${saved.id} with verified coordinates (${Number(saved.lat).toFixed(4)}, ${Number(saved.lon).toFixed(4)}).`
          : `Saved photo ${saved?.id || ''} (GPS unverified - tagged for field geo review).`,
      });
      if (onUploaded) onUploaded(saved);
      router.refresh();
    } catch (err) {
      setStatusMessage({ type: 'error', text: err?.message || 'Network error during photo upload.' });
    } finally {
      setSubmitting(false);
    }
  };

  // Allow submission whenever a photo is ready and GPS detection isn't currently blocking
  const canSubmit = Boolean(selectedFile && !geoLocating && !submitting);

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1 }}>
      {/* Hidden inputs for gallery file selection and native mobile camera fallback */}
      <input
        type="file"
        accept="image/*"
        ref={galleryInputRef}
        onChange={(e) => processSelectedFile(e.target.files?.[0] || null)}
        style={{ display: 'none' }}
      />
      <input
        type="file"
        accept="image/*"
        capture="environment"
        ref={nativeCamInputRef}
        onChange={(e) => processSelectedFile(e.target.files?.[0] || null)}
        style={{ display: 'none' }}
      />

      {cameraActive ? (
        <div style={{ position: 'relative', width: '100%', maxWidth: '340px', borderRadius: '10px', overflow: 'hidden', background: '#111827', border: '1px solid rgba(212, 175, 55, 0.35)' }}>
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            onLoadedMetadata={() => {
              if (videoRef.current?.videoWidth > 0) setCameraReady(true);
            }}
            onPlaying={() => {
              if (videoRef.current?.videoWidth > 0) setCameraReady(true);
            }}
            style={{ width: '100%', minHeight: '190px', objectFit: 'cover', display: 'block' }}
          />
          <canvas ref={canvasRef} style={{ display: 'none' }} />
          <div style={{ position: 'absolute', bottom: '10px', left: 0, right: 0, display: 'flex', justifyContent: 'center', gap: '10px', padding: '0 10px' }}>
            <button
              type="button"
              onClick={captureFromVideo}
              className="clay-btn clay-btn-success"
              style={{ padding: '8px 14px', fontSize: '0.8rem' }}
            >
              {cameraReady ? 'Take Photo' : 'Capture Frame'}
            </button>
            <button type="button" onClick={resetForm} className="clay-btn clay-btn-danger" style={{ padding: '8px 14px', fontSize: '0.8rem' }}>
              Cancel
            </button>
          </div>
        </div>
      ) : photoPreview ? (
        <div style={{ position: 'relative', width: '100%', maxWidth: '340px' }}>
          <img src={photoPreview} alt="Selected Evidence Preview" style={{ width: '100%', maxHeight: '220px', objectFit: 'cover', borderRadius: '8px', display: 'block', border: '1px solid rgba(42, 58, 49, 0.16)' }} />
          <button
            type="button"
            onClick={resetForm}
            className="clay-btn clay-btn-danger"
            style={{ position: 'absolute', top: '6px', right: '6px', padding: '4px 10px', fontSize: '0.72rem' }}
          >
            Remove
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => galleryInputRef.current?.click()}
            className="btn"
            style={{
              flex: 1,
              padding: '8px 10px',
              fontSize: '0.76rem',
              fontWeight: 700,
              whiteSpace: 'nowrap',
            }}
          >
            Upload Photo
          </button>

          <button
            type="button"
            onClick={startCamera}
            className="btn btn-primary"
            style={{
              flex: 1,
              padding: '8px 10px',
              fontSize: '0.76rem',
              fontWeight: 700,
              whiteSpace: 'nowrap',
            }}
          >
            Live Camera
          </button>
        </div>
      )}

      {/* Optional Phase Tag when file is chosen */}
      {selectedFile && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.74rem' }}>
          <label style={{ color: 'var(--text-muted)', fontWeight: 600, whiteSpace: 'nowrap' }}>Work Stage:</label>
          <select
            value={phaseLabel}
            onChange={(e) => setPhaseLabel(e.target.value)}
            style={{
              flex: 1,
              padding: '5px 8px',
              borderRadius: '7px',
              border: '1px solid rgba(42, 58, 49, 0.16)',
              background: '#FFFFFF',
              color: '#1E2D24',
              fontSize: '0.74rem',
              fontWeight: 600,
            }}
          >
            <option value="SITE_PHOTO">Site Verification Photo</option>
            <option value="BEFORE_START">Before Work Start</option>
            <option value="IN_PROGRESS">During Execution</option>
            <option value="COMPLETED_ASSET">Completed Asset</option>
          </select>
        </div>
      )}

      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '8px',
        marginTop: '2px',
        padding: '8px 12px',
        borderRadius: '10px',
        background: 'rgba(42, 58, 49, 0.04)',
        border: '1px solid rgba(42, 58, 49, 0.12)',
      }}>
        <div style={{ minWidth: 0, flex: '1 1 150px' }}>
          {geoLocating ? (
            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)', fontWeight: 600 }}>Detecting GPS location...</span>
          ) : coords ? (
            <span style={{ fontSize: '0.73rem', color: '#15803D', fontWeight: 700, display: 'inline-flex', flexDirection: 'column', gap: 1 }}>
              <span>Location Verified ({coordSource})</span>
              <span style={{ fontSize: '0.67rem', color: '#5E7065', fontWeight: 600 }}>
                {coords.lat.toFixed(4)}, {coords.lng.toFixed(4)}
              </span>
            </span>
          ) : selectedFile && geoFailed ? (
            <span style={{ fontSize: '0.72rem', color: '#B45309', fontWeight: 600 }}>
              Device GPS unavailable - ready to submit as unverified GPS, or enter coordinates
            </span>
          ) : (
            <span style={{ fontSize: '0.73rem', color: '#8C6410', fontWeight: 600 }}>
              {selectedFile ? 'Photo selected - ready to upload' : 'Select or capture a site photo'}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap', flexShrink: 0 }}>
          {selectedFile && !coords && !geoLocating && (
            <>
              <button
                type="button"
                onClick={requestLocation}
                className="btn"
                style={{
                  padding: '6px 9px',
                  fontSize: '0.71rem',
                  fontWeight: 700,
                  background: '#FDFBF7',
                  color: '#1E2D24',
                  border: '1px solid rgba(42, 58, 49, 0.2)',
                }}
              >
                Retry GPS
              </button>
              <button
                type="button"
                onClick={() => setManualOpen(o => !o)}
                className="btn"
                style={{
                  padding: '6px 9px',
                  fontSize: '0.71rem',
                  fontWeight: 700,
                  background: '#FDFBF7',
                  color: '#8C6410',
                  border: '1px solid rgba(212, 175, 55, 0.45)',
                }}
              >
                {manualOpen ? 'Hide Coords' : 'Enter GPS'}
              </button>
            </>
          )}
          <button
            type="submit"
            className={`btn ${canSubmit ? 'btn-success' : ''}`}
            disabled={!canSubmit}
            style={{
              padding: '7px 12px',
              fontSize: '0.75rem',
              fontWeight: 700,
              whiteSpace: 'nowrap',
              flexShrink: 0,
              ...(!canSubmit ? {
                background: 'rgba(42, 58, 49, 0.10)',
                color: '#5E7065',
                border: '1px solid rgba(42, 58, 49, 0.16)',
                opacity: 1,
                boxShadow: 'none',
              } : {}),
            }}
          >
            {submitting ? 'Uploading...' : 'Submit Evidence'}
          </button>
        </div>
      </div>

      {/* Optional manual coordinate input when browser GPS is blocked */}
      {manualOpen && selectedFile && !coords && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', padding: '8px', borderRadius: '8px', background: '#FFFFFF', border: '1px solid rgba(42, 58, 49, 0.16)' }}>
          <input
            type="number"
            step="any"
            placeholder="Latitude (e.g. 25.4358)"
            value={manualLat}
            onChange={(e) => setManualLat(e.target.value)}
            style={{ flex: '1 1 110px', padding: '6px 8px', borderRadius: '6px', border: '1px solid rgba(42, 58, 49, 0.18)', fontSize: '0.76rem' }}
          />
          <input
            type="number"
            step="any"
            placeholder="Longitude (e.g. 81.8463)"
            value={manualLng}
            onChange={(e) => setManualLng(e.target.value)}
            style={{ flex: '1 1 110px', padding: '6px 8px', borderRadius: '6px', border: '1px solid rgba(42, 58, 49, 0.18)', fontSize: '0.76rem' }}
          />
          <button
            type="button"
            onClick={applyManualCoords}
            className="btn btn-primary"
            style={{ padding: '6px 10px', fontSize: '0.74rem' }}
          >
            Set Coords
          </button>
        </div>
      )}

      {statusMessage && (
        <div style={{
          fontSize: '0.74rem',
          fontWeight: 700,
          padding: '7px 10px',
          borderRadius: '8px',
          background: statusMessage.type === 'success' ? 'rgba(21, 128, 61, 0.10)' : 'rgba(185, 28, 28, 0.08)',
          color: statusMessage.type === 'success' ? '#15803D' : '#B91C1C',
          border: `1px solid ${statusMessage.type === 'success' ? 'rgba(21, 128, 61, 0.25)' : 'rgba(185, 28, 28, 0.25)'}`,
        }}>
          {statusMessage.text}
        </div>
      )}

      {recentUpload?.image_path && (
        <div style={{ marginTop: '4px', padding: '8px', borderRadius: '8px', background: '#FDFBF7', border: '1px solid rgba(21, 128, 61, 0.25)' }}>
          <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#15803D', marginBottom: '4px' }}>
            Uploaded ({recentUpload.id}) · {recentUpload.phase_label?.replace(/_/g, ' ')}
          </div>
          <img src={recentUpload.image_path} alt="Uploaded Evidence" style={{ width: '100%', maxWidth: '220px', borderRadius: '6px', display: 'block' }} />
        </div>
      )}
    </form>
  );
}
