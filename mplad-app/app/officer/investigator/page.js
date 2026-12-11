'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';

export default function InvestigatorDashboard() {
  const [queue, setQueue] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedWork, setSelectedWork] = useState(null);
  const [verdictMap, setVerdictMap] = useState({});
  const [feedbackStatus, setFeedbackStatus] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetch('/api/investigator')
      .then(async res => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        setQueue(data.queue || []);
        setLoading(false);
      })
      .catch(err => {
        setError(err.message || 'Failed to load investigator queue');
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (!selectedWork?.id) return;
    setFeedbackStatus(null);
    fetch(`/api/fraud/feedback?work_id=${encodeURIComponent(selectedWork.id)}`)
      .then(r => r.json())
      .then(data => {
        if (data.ok && Array.isArray(data.flags) && data.flags.length > 0) {
          setVerdictMap(prev => ({ ...prev, [selectedWork.id]: data.flags[0].investigator_verdict }));
        }
      })
      .catch(() => {});
  }, [selectedWork?.id]);

  const handleVerdict = async (verdict) => {
    if (!selectedWork?.id) return;
    setSubmitting(true);
    setFeedbackStatus(null);
    try {
      const res = await fetch('/api/fraud/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ work_id: selectedWork.id, verdict }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedbackStatus({ ok: false, text: data.error || 'Failed to save verdict.' });
      } else {
        setVerdictMap(prev => ({ ...prev, [selectedWork.id]: verdict }));
        setFeedbackStatus({ ok: true, text: data.message });
      }
    } catch (err) {
      setFeedbackStatus({ ok: false, text: err.message || 'Network error while saving verdict.' });
    } finally {
      setSubmitting(false);
    }
  };

  const getRiskColor = (level) => {
    if (level === 'CRITICAL') return '#C55A5A';
    if (level === 'HIGH') return '#D97746';
    if (level === 'MEDIUM') return '#C48F37';
    return '#10B981';
  };

  return (
    <main className="main-content" style={{ maxWidth: '1200px', margin: '0 auto' }}>
      <header style={{ marginBottom: '28px' }}>
        <h1 style={{ fontSize: 'clamp(1.45rem, 4.5vw, 2.2rem)', fontWeight: 800, marginBottom: '8px' }}> Investigator Dashboard</h1>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem' }}>
          Powered by the 10-Module Fusion Brain. Priority Audit Queue sorted by composite Risk Score.
        </p>
      </header>

      {error ? (
        <div className="glass-card" style={{ padding: '24px', borderLeft: '4px solid #C55A5A' }}>
          <div style={{ fontWeight: 700, color: '#C55A5A', marginBottom: 8 }}>Unable to load Investigator Queue</div>
          <div style={{ color: 'var(--text-muted)', marginBottom: 14 }}>{error}</div>
          <Link href="/login?role=OFFICER" className="btn" style={{ background: '#1E2D24', color: '#D4AF37', textDecoration: 'none' }}>
            Sign In as Officer / Authority
          </Link>
        </div>
      ) : loading ? (
        <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>Analyzing thousands of records across 10 modules...</div>
      ) : (
        <div className="split-panel-layout" style={{ gap: '24px' }}>
          {/* LEFT: Priority Queue */}
          <div className="split-panel-sidebar" style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <h2 style={{ fontSize: '1.2rem', borderBottom: '1px solid #334155', paddingBottom: '10px' }}>Priority Audit Queue</h2>
            {queue.map(work => (
              <div 
                key={work.id} 
                className="glass-card" 
                style={{ 
                  cursor: 'pointer', 
                  borderLeft: `4px solid ${getRiskColor(work.aiAnalysis.level)}`,
                  background: selectedWork?.id === work.id ? 'rgba(42, 58, 49, 0.05)' : ''
                }}
                onClick={() => setSelectedWork(work)}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <h3 style={{ fontSize: '1.1rem', marginBottom: '4px' }}>{work.category} ({work.id.slice(0,8)})</h3>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      Amount: ₹{work.sanctioned_amount.toLocaleString()} | Contractor: {work.agency_id || 'N/A'}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '1.8rem', fontWeight: 800, color: getRiskColor(work.aiAnalysis.level) }}>
                      {work.aiAnalysis.score}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>RISK SCORE</div>
                  </div>
                </div>
              </div>
            ))}
            {queue.length === 0 && <div className="alert alert-info">No works found in the database to analyze.</div>}
          </div>

          {/* RIGHT: Drill-down & Evidence */}
          <div className="split-panel-main" style={{ flex: 1.5 }}>
            {selectedWork ? (
              <div className="glass-card" style={{ position: 'sticky', top: '20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
                  <h2 style={{ fontSize: '1.4rem', margin: 0 }}>Work Drill-Down: {selectedWork.id}</h2>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <Link href={`/work/${selectedWork.id}`} className="btn" style={{ background: '#1E2D24', color: '#D4AF37', fontSize: '0.8rem', textDecoration: 'none', fontWeight: 700 }}>
                      Open Full Work &amp; Alert Dossier ›
                    </Link>
                    <button className="btn" style={{ background: '#374151', fontSize: '0.8rem' }} onClick={() => window.print()}> Export Alert (PDF)</button>
                  </div>
                </div>

                <div className="grid-2" style={{ gap: '16px', marginBottom: '24px' }}>
                  <div style={{ background: 'rgba(0,0,0,0.2)', padding: '12px', borderRadius: '8px' }}>
                    <div className="label">Composite Risk</div>
                    <div style={{ fontSize: '1.2rem', color: getRiskColor(selectedWork.aiAnalysis.level), fontWeight: 'bold' }}>
                      {selectedWork.aiAnalysis.level} ({selectedWork.aiAnalysis.score}/100)
                    </div>
                  </div>
                  <div style={{ background: 'rgba(0,0,0,0.2)', padding: '12px', borderRadius: '8px' }}>
                    <div className="label">Current State</div>
                    <div style={{ fontSize: '1.1rem' }}>{selectedWork.status}</div>
                  </div>
                </div>

                <h3 style={{ fontSize: '1.1rem', marginBottom: '12px', borderBottom: '1px solid #334155', paddingBottom: '8px' }}>Module Flags</h3>
                {selectedWork.aiAnalysis.factors.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {selectedWork.aiAnalysis.factors.map((flag, idx) => (
                      <div key={idx} style={{ background: 'rgba(239, 68, 68, 0.1)', borderLeft: '3px solid #C55A5A', padding: '12px', borderRadius: '4px' }}>
                        <div style={{ fontWeight: 600, color: '#FCA5A5', marginBottom: '4px', fontSize: '0.9rem' }}>{flag.module} (+{flag.severity} risk)</div>
                        <div style={{ fontSize: '0.85rem' }}>{flag.detail}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="alert alert-info">No fraud modules flagged this project. It appears completely normal.</div>
                )}

                <h3 style={{ fontSize: '1.1rem', marginTop: '24px', marginBottom: '12px', borderBottom: '1px solid #334155', paddingBottom: '8px' }}>Case Management</h3>
                <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
                  <Link href={`/officer/${selectedWork.id}/cost`} className="btn" style={{ background: 'rgba(56,189,248,0.15)', border: '1px solid rgba(56,189,248,0.4)', color: '#62A4B0', flex: 1, textAlign: 'center', textDecoration: 'none' }}>
                     View Detailed Cost Analysis (V3)
                  </Link>
                </div>
                {verdictMap[selectedWork.id] && (
                  <div style={{ marginBottom: 10, fontSize: '0.82rem', fontWeight: 700, color: verdictMap[selectedWork.id] === 'FALSE_POSITIVE' ? '#10B981' : '#C55A5A' }}>
                    Saved Investigator Verdict: {verdictMap[selectedWork.id].replace(/_/g, ' ')}
                  </div>
                )}
                {feedbackStatus && (
                  <div style={{ marginBottom: 10, fontSize: '0.82rem', color: feedbackStatus.ok ? '#10B981' : '#C55A5A' }}>
                    {feedbackStatus.text}
                  </div>
                )}
                <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                  <button
                    className="btn"
                    disabled={submitting}
                    style={{ background: '#10B981', flex: 1, opacity: submitting ? 0.6 : 1 }}
                    onClick={() => handleVerdict('FALSE_POSITIVE')}
                  >
                    Mark False Positive
                  </button>
                  <button
                    className="btn"
                    disabled={submitting}
                    style={{ background: '#C55A5A', flex: 1, opacity: submitting ? 0.6 : 1 }}
                    onClick={() => handleVerdict('CONFIRMED_FRAUD')}
                  >
                    Verify Fraud
                  </button>
                </div>
              </div>
            ) : (
              <div className="glass-card" style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--text-muted)' }}>
                <div style={{ fontSize: '3rem', marginBottom: '16px' }}></div>
                Select a project from the Priority Audit Queue to view the Fusion Brain drill-down and evidence trails.
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
