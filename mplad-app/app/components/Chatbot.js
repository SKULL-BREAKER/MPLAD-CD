'use client';
import { useState, useRef, useEffect } from 'react';
import { AiIcon, CloseIcon, SendIcon } from './Icons';

// Lightweight markdown renderer (no external dependencies)
function renderMarkdown(text) {
  if (!text) return '';
  return text
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code style="background:rgba(42,58,49,0.08);padding:1px 5px;border-radius:4px;font-size:0.85em;color:#1E2D24">$1</code>')
    .replace(/\|(.+)\|/g, (line) => {
      if (line.includes('---') || /^\|[\s:\-]+\|$/.test(line.trim())) return '';
      const cells = line.split('|').filter(Boolean).map(c => `<td style="padding:6px 8px;border:1px solid rgba(42,58,49,0.12);font-size:0.78rem">${c.trim()}</td>`).join('');
      return `<tr>${cells}</tr>`;
    })
    .replace(/(<tr>.*<\/tr>\n?)+/gs, m => `<div style="overflow-x:auto;margin:8px 0;"><table style="border-collapse:collapse;width:100%;border:1px solid rgba(42,58,49,0.12)">${m}</table></div>`)
    .replace(/^[•\-\*] (.+)$/gm, '<li>$1</li>')
    .replace(/(<li>.*<\/li>\n?)+/gs, m => `<ul style="margin:6px 0 6px 18px;padding:0">${m}</ul>`)
    .replace(/^#### (.+)$/gm, '<h5 style="margin:8px 0 3px;font-size:0.85rem;color:#1E2D24;font-weight:700">$1</h5>')
    .replace(/^### (.+)$/gm, '<h4 style="margin:10px 0 4px;font-size:0.92rem;color:#1E2D24;font-weight:800">$1</h4>')
    .replace(/^## (.+)$/gm, '<h3 style="margin:12px 0 6px;font-size:0.98rem;color:#1E2D24;font-weight:800">$1</h3>')
    .replace(/\_(.+?)\_/g, '<em>$1</em>')
    .replace(/\n/g, '<br>');
}

const SUGGESTIONS = {
  officer: [
    'View national scheme statistics',
    'List top 5 sanctioned projects',
    'Inspect high risk works',
    'District allocation summary',
  ],
  public: [
    'Explain MPLADS framework',
    'View national scheme statistics',
    'Mandatory SC and ST community works',
    'District allocation summary',
  ],
};

function TypingDots() {
  return (
    <div style={{ display: 'flex', gap: '5px', alignItems: 'center', padding: '8px 4px' }}>
      {[0, 1, 2].map(i => (
        <span key={i} style={{
          width: 6, height: 6, borderRadius: '50%',
          background: '#D4AF37',
          animation: `prahariPulse 1.2s ease-in-out ${i * 0.2}s infinite`,
          display: 'inline-block',
        }} />
      ))}
    </div>
  );
}

export default function Chatbot({ role }) {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([
    {
      sender: 'bot',
      text: `Greetings. I am the **PRAHARI Sentinel Assistant**, the analytical companion for the **MPLADS Scheme**.\n\nI provide verified information on works, fund entitlements, district expenditures, ${role === 'officer' ? 'surveillance flags, risk evaluations, ' : ''}and statutory compliance rules.\n\n_${role === 'officer' ? 'Authorised Officer Mode: Full audit analytics enabled.' : 'Public Citizen Mode: General transparency records.'}_`,
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(true);
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    if (isOpen) setTimeout(() => inputRef.current?.focus(), 100);
  }, [isOpen]);

  const send = async (text) => {
    const msg = text || input.trim();
    if (!msg) return;
    setShowSuggestions(false);
    const newMessages = [...messages, { sender: 'user', text: msg }];
    setMessages(newMessages);
    setInput('');
    setLoading(true);
    try {
      const historyPayload = newMessages.slice(-8).map(m => ({
        role: m.sender === 'bot' ? 'assistant' : 'user',
        content: m.text,
      }));
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: msg, history: historyPayload, role }),
      });
      const data = await res.json();
      setMessages(prev => [
        ...prev,
        {
          sender: 'bot',
          text: data.reply || 'No information returned for this query.',
          suggestions: data.suggestions || [],
        },
      ]);
    } catch {
      setMessages(prev => [...prev, { sender: 'bot', text: 'Service communication error. Please try again shortly.' }]);
    } finally {
      setLoading(false);
    }
  };

  const brandPrimary = '#1E2D24';
  const brandGold = '#D4AF37';

  return (
    <>
      <style>{`
        @keyframes prahariPulse {
          0%, 80%, 100% { transform: scale(0.6); opacity: 0.4; }
          40% { transform: scale(1); opacity: 1; }
        }
        .prahari-fab { transition: transform 0.2s, box-shadow 0.2s; }
        .prahari-fab:hover { transform: translateY(-2px) scale(1.04); box-shadow: 0 10px 28px rgba(30,45,36,0.35) !important; }
        .prahari-fab:active { transform: scale(0.96); }
        .prahari-suggestion { transition: all 0.15s; border: 1px solid rgba(42,58,49,0.15); }
        .prahari-suggestion:hover { background: #1E2D24 !important; color: #D4AF37 !important; border-color: #1E2D24; transform: translateY(-1px); }
        .prahari-input:focus { border-color: #1E2D24 !important; box-shadow: 0 0 0 3px rgba(212,175,55,0.2) !important; }
        .prahari-send:hover:not(:disabled) { background: #2A3A31 !important; }
        .prahari-send { transition: all 0.15s; }
        @keyframes chatSlideUp { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }
        .prahari-window {
          position: fixed;
          bottom: 96px;
          right: 24px;
          width: 390px;
          max-width: calc(100vw - 32px);
          height: 580px;
          max-height: calc(100vh - 120px);
          background: #FFFFFF;
          border-radius: 16px;
          box-shadow: 0 16px 40px rgba(30,45,36,0.22);
          display: flex;
          flex-direction: column;
          overflow: hidden;
          z-index: 10000;
          border: 1px solid rgba(42,58,49,0.15);
          animation: chatSlideUp 0.25s ease-out;
        }
        @media (max-width: 600px) {
          .prahari-window {
            bottom: 84px;
            right: 16px;
            width: calc(100vw - 32px);
            height: calc(100vh - 110px);
          }
        }
      `}</style>

      {/* Floating Action Button */}
      <button
        className="prahari-fab"
        onClick={() => setIsOpen(o => !o)}
        aria-label="Toggle PRAHARI Sentinel Assistant"
        style={{
          position: 'fixed', bottom: 24, right: 24,
          width: 58, height: 58, borderRadius: '16px',
          backgroundColor: brandPrimary,
          border: '2px solid rgba(212,175,55,0.6)',
          boxShadow: '0 8px 24px rgba(30,45,36,0.28)',
          cursor: 'pointer', zIndex: 9999,
          display: 'flex', justifyContent: 'center', alignItems: 'center',
        }}
      >
        {isOpen
          ? <CloseIcon size={20} color="#FDFBF7" />
          : <AiIcon size={36} variant="nav" />
        }
      </button>

      {/* Chat Window */}
      {isOpen && (
        <div className="prahari-window">

          {/* Header */}
          <div style={{
            background: brandPrimary,
            color: '#FDFBF7',
            padding: '14px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: '2px solid #D4AF37',
            flexShrink: 0,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <AiIcon size={28} variant="nav" />
              <div>
                <div style={{ fontWeight: 800, fontSize: '0.95rem', letterSpacing: '-0.2px', color: '#FDFBF7' }}>
                  PRAHARI Assistant
                </div>
                <div style={{ fontSize: '0.7rem', color: '#D4AF37', marginTop: 2, fontWeight: 500 }}>
                  {loading ? 'Consulting Audit Ledger...' : 'Verified Active · Live Audit Ledger'}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{
                fontSize: '0.65rem',
                background: 'rgba(212,175,55,0.15)',
                color: '#D4AF37',
                border: '1px solid rgba(212,175,55,0.3)',
                padding: '3px 8px',
                borderRadius: 6,
                fontWeight: 700,
                letterSpacing: '0.5px',
                textTransform: 'uppercase',
              }}>
                {role === 'officer' ? 'Officer Clearance' : 'Public Clearance'}
              </span>
              <button
                onClick={() => setIsOpen(false)}
                aria-label="Close Assistant"
                style={{ background: 'none', border: 'none', color: '#FDFBF7', cursor: 'pointer', padding: 2, display: 'flex' }}
              >
                <CloseIcon size={16} />
              </button>
            </div>
          </div>

          {/* Message History */}
          <div style={{
            flex: 1,
            overflowY: 'auto',
            padding: '16px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            background: '#F9FAF9',
          }}>
            {messages.map((msg, i) => (
              <div
                key={i}
                style={{
                  alignSelf: msg.sender === 'user' ? 'flex-end' : 'flex-start',
                  maxWidth: '88%',
                  background: msg.sender === 'user' ? brandPrimary : '#FFFFFF',
                  color: msg.sender === 'user' ? '#FDFBF7' : '#1E2D24',
                  padding: '11px 14px',
                  borderRadius: msg.sender === 'user' ? '14px 14px 3px 14px' : '14px 14px 14px 3px',
                  fontSize: '0.85rem',
                  lineHeight: 1.55,
                  boxShadow: '0 2px 8px rgba(30,45,36,0.06)',
                  border: msg.sender === 'bot' ? '1px solid rgba(42,58,49,0.1)' : '1px solid rgba(212,175,55,0.3)',
                  overflowX: 'auto',
                }}
              >
                {msg.sender === 'bot' ? (
                  <>
                    <div dangerouslySetInnerHTML={{ __html: renderMarkdown(msg.text) }} />
                    {msg.suggestions && msg.suggestions.length > 0 && i === messages.length - 1 && !loading && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10, paddingTop: 8, borderTop: '1px solid rgba(42,58,49,0.08)' }}>
                        {msg.suggestions.map((s, sIdx) => (
                          <button
                            key={sIdx}
                            className="prahari-suggestion"
                            onClick={() => send(s)}
                            style={{
                              background: 'rgba(212,175,55,0.08)',
                              border: '1px solid rgba(212,175,55,0.3)',
                              borderRadius: 6,
                              padding: '4px 8px',
                              fontSize: '0.72rem',
                              cursor: 'pointer',
                              color: '#1E2D24',
                              fontWeight: 600,
                            }}
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  msg.text
                )}
              </div>
            ))}

            {/* Suggested Queries */}
            {showSuggestions && messages.length === 1 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                {(SUGGESTIONS[role] || SUGGESTIONS.public).map(s => (
                  <button
                    key={s}
                    className="prahari-suggestion"
                    onClick={() => send(s)}
                    style={{
                      background: '#FFFFFF',
                      borderRadius: 8,
                      padding: '6px 12px',
                      fontSize: '0.78rem',
                      cursor: 'pointer',
                      color: '#1E2D24',
                      fontWeight: 600,
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            {loading && (
              <div style={{
                alignSelf: 'flex-start',
                background: '#FFFFFF',
                border: '1px solid rgba(42,58,49,0.1)',
                borderRadius: '14px 14px 14px 3px',
                padding: '6px 14px',
                boxShadow: '0 2px 8px rgba(30,45,36,0.06)',
              }}>
                <TypingDots />
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Prompt Input Form */}
          <form
            onSubmit={e => { e.preventDefault(); send(); }}
            style={{
              display: 'flex',
              gap: 8,
              padding: '12px 14px',
              borderTop: '1px solid rgba(42,58,49,0.1)',
              background: '#FFFFFF',
              flexShrink: 0,
            }}
          >
            <input
              ref={inputRef}
              className="prahari-input"
              type="text"
              value={input}
              onChange={e => setInput(e.target.value)}
              placeholder="Ask about a project, district, or rule..."
              disabled={loading}
              style={{
                flex: 1,
                padding: '10px 14px',
                borderRadius: 10,
                border: '1.5px solid rgba(42,58,49,0.15)',
                background: '#F9FAF9',
                color: '#1E2D24',
                fontSize: '0.865rem',
                outline: 'none',
                transition: 'border-color 0.2s, box-shadow 0.2s',
              }}
            />
            <button
              type="submit"
              className="prahari-send"
              disabled={loading || !input.trim()}
              style={{
                padding: '10px 16px',
                borderRadius: 10,
                border: 'none',
                background: brandPrimary,
                color: '#D4AF37',
                fontWeight: 700,
                fontSize: '0.85rem',
                cursor: (loading || !input.trim()) ? 'not-allowed' : 'pointer',
                opacity: (loading || !input.trim()) ? 0.5 : 1,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                whiteSpace: 'nowrap',
              }}
            >
              <span>Transmit</span>
              <SendIcon size={14} color="#D4AF37" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
