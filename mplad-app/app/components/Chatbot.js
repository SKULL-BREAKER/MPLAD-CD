'use client';
import { useState, useRef, useEffect } from 'react';
import { AiIcon, CloseIcon, SendIcon } from './Icons';

// Lightweight markdown renderer (no external dependencies)
function renderMarkdown(text) {
  if (!text) return '';
  let html = text
    .replace(/\r\n/g, '\n')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code style="background:rgba(42,58,49,0.08);padding:1px 5px;border-radius:4px;font-size:0.84em;color:#1E2D24">$1</code>')
    .replace(/\|(.+)\|/g, (line) => {
      if (line.includes('---') || /^\|[\s:\-]+\|$/.test(line.trim())) return '';
      const cells = line.split('|').filter(Boolean).map(c => `<td style="padding:5px 8px;border:1px solid rgba(42,58,49,0.12);font-size:0.76rem">${c.trim()}</td>`).join('');
      return `<tr>${cells}</tr>`;
    })
    .replace(/(<tr>.*<\/tr>\n?)+/gs, m => `<div style="overflow-x:auto;margin:6px 0;"><table style="border-collapse:collapse;width:100%;border:1px solid rgba(42,58,49,0.12)">${m}</table></div>`)
    .replace(/^[•\-\*] (.+)$/gm, '<li>$1</li>')
    .replace(/(<li>.*<\/li>\n?)+/gs, m => `<ul>${m.replace(/\n+/g, '')}</ul>`)
    .replace(/^#### (.+)$/gm, '<h5 style="margin:8px 0 4px;font-size:0.84rem;color:#1E2D24;font-weight:700">$1</h5>')
    .replace(/^### (.+)$/gm, '<h4 style="margin:8px 0 4px;font-size:0.9rem;color:#1E2D24;font-weight:800">$1</h4>')
    .replace(/^## (.+)$/gm, '<h3 style="margin:8px 0 4px;font-size:0.95rem;color:#1E2D24;font-weight:800">$1</h3>')
    .replace(/(^|\s)\_([^_\n]+?)\_(?=\s|[.,!?:;]|$)/g, '$1<em>$2</em>');

  // Remove trailing newlines right after block tags before converting remaining line breaks
  html = html
    .replace(/(<\/(?:h[345]|ul|div)>)\n+/g, '$1')
    .replace(/\n{2,}/g, '<br><br>')
    .replace(/\n/g, '<br>');

  return html;
}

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
      text: `Greetings. I am **ZUDO AI**, the analytical intelligence companion for the **MPLADS Scheme**.\n\nI provide verified information on works, fund entitlements, district expenditures, ${role === 'officer' ? 'surveillance flags, risk evaluations, ' : ''}and statutory compliance rules.\n\n_${role === 'officer' ? 'Authorised Officer Mode: Full audit analytics enabled.' : 'Public Citizen Mode: General transparency records.'}_`,
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const messagesBoxRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const el = messagesBoxRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, loading, isOpen]);

  useEffect(() => {
    if (isOpen) setTimeout(() => inputRef.current?.focus(), 100);
  }, [isOpen]);

  const send = async (text) => {
    const msg = text || input.trim();
    if (!msg) return;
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
          bottom: 90px;
          right: 24px;
          width: 410px;
          max-width: calc(100vw - 32px);
          height: min(560px, calc(100vh - 148px));
          height: min(560px, calc(100dvh - 148px));
          max-height: calc(100vh - 148px);
          max-height: calc(100dvh - 148px);
          min-height: 0;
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
        .prahari-messages {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          overflow-x: hidden;
          scrollbar-width: thin;
          scrollbar-color: rgba(42,58,49,0.25) transparent;
        }
        .prahari-messages::-webkit-scrollbar { width: 5px; }
        .prahari-messages::-webkit-scrollbar-track { background: transparent; }
        .prahari-messages::-webkit-scrollbar-thumb { background: rgba(42,58,49,0.22); border-radius: 99px; }
        .prahari-messages::-webkit-scrollbar-button { display: none; height: 0; width: 0; }
        .prahari-md > :first-child { margin-top: 0 !important; }
        .prahari-md > :last-child { margin-bottom: 0 !important; }
        .prahari-md ul { margin: 4px 0 6px 18px; padding: 0; }
        .prahari-md li { margin-bottom: 3px; }
        @media (max-width: 600px) {
          .prahari-fab {
            bottom: 14px !important;
            right: 14px !important;
            width: 52px !important;
            height: 52px !important;
          }
          .prahari-window {
            bottom: 76px;
            right: 10px;
            left: 10px;
            width: auto;
            max-width: none;
            height: min(520px, calc(100dvh - 108px));
            max-height: calc(100dvh - 108px);
          }
        }
      `}</style>

      {/* Floating Action Button */}
      <button
        className="prahari-fab"
        onClick={() => setIsOpen(o => !o)}
        aria-label="Toggle ZUDO AI Assistant"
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
            padding: '12px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            borderBottom: '2px solid #D4AF37',
            flexShrink: 0,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
              <AiIcon size={28} variant="nav" />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: '0.94rem', letterSpacing: '-0.2px', color: '#FDFBF7', whiteSpace: 'nowrap' }}>
                  ZUDO AI
                </div>
                <div style={{ fontSize: '0.68rem', color: '#D4AF37', marginTop: 1, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {loading ? 'Processing query...' : 'Online · Live Audit Ledger'}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              <span style={{
                fontSize: '0.62rem',
                background: 'rgba(212,175,55,0.15)',
                color: '#D4AF37',
                border: '1px solid rgba(212,175,55,0.3)',
                padding: '3px 8px',
                borderRadius: 6,
                fontWeight: 700,
                letterSpacing: '0.4px',
                textTransform: 'uppercase',
                whiteSpace: 'nowrap',
              }}>
                {role === 'officer' ? 'Officer' : 'Public'}
              </span>
              <button
                onClick={() => setIsOpen(false)}
                aria-label="Close Assistant"
                style={{ background: 'none', border: 'none', color: '#FDFBF7', cursor: 'pointer', padding: 4, display: 'flex', flexShrink: 0 }}
              >
                <CloseIcon size={16} />
              </button>
            </div>
          </div>

          {/* Message History */}
          <div
            ref={messagesBoxRef}
            className="prahari-messages"
            style={{
              padding: '14px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              background: '#F9FAF9',
            }}
          >
            {messages.map((msg, i) => (
              <div
                key={i}
                style={{
                  alignSelf: msg.sender === 'user' ? 'flex-end' : 'flex-start',
                  flexShrink: 0,
                  width: 'fit-content',
                  maxWidth: msg.sender === 'user' ? '82%' : '90%',
                  background: msg.sender === 'user' ? brandPrimary : '#FFFFFF',
                  color: msg.sender === 'user' ? '#FDFBF7' : '#1E2D24',
                  padding: msg.sender === 'user' ? '9px 14px' : '11px 14px',
                  borderRadius: msg.sender === 'user' ? '14px 14px 3px 14px' : '14px 14px 14px 3px',
                  fontSize: '0.84rem',
                  lineHeight: 1.5,
                  boxShadow: '0 2px 8px rgba(30,45,36,0.06)',
                  border: msg.sender === 'bot' ? '1px solid rgba(42,58,49,0.1)' : '1px solid rgba(212,175,55,0.3)',
                  wordBreak: 'break-word',
                  overflowWrap: 'anywhere',
                }}
              >
                {msg.sender === 'bot' ? (
                  <div className="prahari-md" dangerouslySetInnerHTML={{ __html: renderMarkdown(msg.text) }} />
                ) : (
                  msg.text
                )}
              </div>
            ))}

            {loading && (
              <div style={{
                alignSelf: 'flex-start',
                flexShrink: 0,
                background: '#FFFFFF',
                border: '1px solid rgba(42,58,49,0.1)',
                borderRadius: '14px 14px 14px 3px',
                padding: '6px 14px',
                boxShadow: '0 2px 8px rgba(30,45,36,0.06)',
              }}>
                <TypingDots />
              </div>
            )}
            <div style={{ height: 2, flexShrink: 0 }} />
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
              placeholder=""
              aria-label="Message input"
              disabled={loading}
              style={{
                flex: 1,
                minWidth: 0,
                padding: '10px 12px',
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
              aria-label="Send message"
              title="Send"
              style={{
                padding: '10px 14px',
                borderRadius: 10,
                border: 'none',
                background: brandPrimary,
                color: '#D4AF37',
                cursor: (loading || !input.trim()) ? 'not-allowed' : 'pointer',
                opacity: (loading || !input.trim()) ? 0.5 : 1,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <SendIcon size={16} color="#D4AF37" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
