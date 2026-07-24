import { LOGO_LOGIN } from '../../utils/brand.jsx';
import { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useLang, LANGUAGES } from '../../context/LangContext';

export default function LoginPage() {
  const { login }  = useAuth();
  const toast      = useToast();
  const { lang, setLanguage } = useLang();
  const [email, setEmail] = useState('');
  const [pass,  setPass]  = useState('');
  const [show,  setShow]  = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [capsLock, setCapsLock] = useState(false);
  const [attempts, setAttempts] = useState(0);

  // Detect Caps Lock
  useEffect(() => {
    const onKey = (e) => setCapsLock(e.getModifierState?.('CapsLock') ?? false);
    window.addEventListener('keyup', onKey);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keyup', onKey); window.removeEventListener('keydown', onKey); };
  }, []);

  const TX = {
    en: { tag:'Staff Portal', title:'Welcome back', sub:'Sign in to manage your hotel', emailLbl:'Email address', passLbl:'Password', btn:'Sign in', errReq:'Please enter your email and password', errFail:'Incorrect email or password' },
    hi: { tag:'स्टाफ पोर्टल', title:'वापस स्वागत है', sub:'अपना होटल मैनेज करें', emailLbl:'ईमेल', passLbl:'पासवर्ड', btn:'साइन इन', errReq:'ईमेल और पासवर्ड आवश्यक', errFail:'गलत ईमेल या पासवर्ड' },
  };
  const tx = TX[lang] || TX.en;

  async function handleSubmit(e) {
    e?.preventDefault();
    if (!email.trim() || !pass) { setError(tx.errReq); return; }
    setLoading(true); setError('');
    try {
      const u = await login(email.trim(), pass);
      toast(lang === 'hi' ? `स्वागत है, ${u.name}!` : `Welcome back, ${u.name}!`, 'success');
    } catch (err) {
      setAttempts(a => a + 1);
      setError(err.message || tx.errFail);
    } finally { setLoading(false); }
  }

  const features = [
    { icon:'📋', text:'Real-time order & table management' },
    { icon:'🏨', text:'Room check-in, checkout & billing' },
    { icon:'📊', text:'GST-compliant invoices & reports' },
    { icon:'📱', text:'QR menu — zero printing needed' },
  ];

  return (
    <div className="login-page">
      {/* ── Left dark hero panel ── */}
      <div className="login-panel-left">
        <div className="login-left-inner">
          <div className="login-logo" style={{marginBottom:40}}>
            <div style={{background:'#fff',borderRadius:10,padding:'5px 10px',display:'inline-flex',alignItems:'center',justifyContent:'center',boxShadow:'0 2px 12px rgba(0,87,255,.18)'}}>
              <img src={LOGO_LOGIN.src} alt="SuvidhaSetu" width={LOGO_LOGIN.width} height={LOGO_LOGIN.height} style={{objectFit:'contain',display:'block'}}/>
            </div>
          </div>

          <h1 className="login-hero">
            Run your hotel<br/>
            <span>smarter, faster.</span>
          </h1>
          <p className="login-hero-sub">
            One platform for orders, rooms, staff and billing.
            Trusted by 500+ hotels across India.
          </p>

          <div className="login-features">
            {features.map(f => (
              <div key={f.text} className="login-feat">
                <div className="login-feat-ico">{f.icon}</div>
                <span className="login-feat-txt">{f.text}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Right white form panel ── */}
      <div className="login-panel-right">
        <div className="login-form-inner">
          {/* Language */}
          <div style={{ display:'flex', justifyContent:'flex-end', marginBottom:32 }}>
            <select value={lang} onChange={e => setLanguage(e.target.value)}
              style={{ background:'var(--blue-s10)', border:'1px solid rgba(0,87,255,.18)', borderRadius:8, padding:'6px 14px', color:'var(--blue)', fontSize:12, fontWeight:700, cursor:'pointer', fontFamily:'inherit', appearance:'none' }}>
              {Object.entries(LANGUAGES).map(([code, info]) => (
                <option key={code} value={code}>{info.flag} {info.nativeLabel}</option>
              ))}
            </select>
          </div>

          <div className="login-form-tag">{tx.tag}</div>
          <h2 className="login-form-title">{tx.title}</h2>
          <p className="login-form-sub">{tx.sub}</p>

          <div className="login-card">
            <form onSubmit={handleSubmit} noValidate>
              <div className="field">
                <label className="field-label">{tx.emailLbl}</label>
                <input className={`field-inp${error && !pass ? ' field-error' : ''}`} type="email"
                  value={email} onChange={e => { setEmail(e.target.value); setError(''); }}
                  autoComplete="email" placeholder="staff@hotel.com"
                  disabled={loading} autoFocus />
              </div>

              <div className="field">
                <label className="field-label" style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                  <span>{tx.passLbl}</span>
                  {capsLock && !show && (
                    <span style={{ fontSize:10, color:'#b45309', fontWeight:700, background:'rgba(224,160,48,.10)', padding:'1px 6px', borderRadius:4 }}>
                      ⚠ Caps Lock is ON
                    </span>
                  )}
                </label>
                <div style={{ position:'relative' }}>
                  <input className={`field-inp${error && pass ? ' field-error' : ''}`}
                    type={show ? 'text' : 'password'}
                    value={pass} onChange={e => { setPass(e.target.value); setError(''); }}
                    autoComplete="current-password" placeholder="••••••••"
                    disabled={loading} style={{ paddingRight:46 }} />
                  <button type="button" onClick={() => setShow(v => !v)}
                    style={{ position:'absolute', right:12, top:'50%', transform:'translateY(-50%)', background:'none', border:'none', color:'var(--text4)', fontSize:17, cursor:'pointer', padding:4 }}>
                    {show ? '🙈' : '👁️'}
                  </button>
                </div>
              </div>

              {error && (
                <div style={{ background:'#FFF4F4', border:'1px solid rgba(220,38,38,.2)', borderRadius:8, padding:'10px 13px', marginBottom:14, color:'var(--red)', fontSize:12, fontWeight:600 }}>
                  <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom: attempts >= 2 ? 6 : 0 }}>
                    ⚠️ {error}
                  </div>
                  {attempts >= 2 && (
                    <div style={{ fontSize:11, color:'#7f1d1d', paddingLeft:22, lineHeight:1.6 }}>
                      Check that your email is correct and Caps Lock is off. Contact your administrator if you've forgotten your password.
                    </div>
                  )}
                </div>
              )}

              <button type="submit" disabled={loading}
                className={`btn btn-primary${loading ? ' btn-loading' : ''}`}
                style={{ width:'100%', justifyContent:'center', padding:'12px', fontSize:14, marginTop:4 }}>
                {loading ? '' : `${tx.btn} →`}
              </button>
            </form>

            {/* ── Demo Quick Login Buttons ── */}
            <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px dashed rgba(0,87,255,.2)' }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#0057FF', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                <span>⚡</span> Quick Demo Access (1-Click Login)
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {[
                  { label: '👑 Admin (Owner)', e: 'admin@hotel.com', p: 'admin123' },
                  { label: '👔 Manager', e: 'manager@hotel.com', p: 'manager123' },
                  { label: '💳 Cashier', e: 'cashier@hotel.com', p: 'cashier123' },
                  { label: '🧹 Staff / Tasks', e: 'staff@hotel.com', p: 'staff123' },
                ].map(r => (
                  <button key={r.e} type="button"
                    onClick={async () => {
                      setEmail(r.e);
                      setPass(r.p);
                      setError('');
                      setLoading(true);
                      try {
                        const u = await login(r.e, r.p);
                        toast(lang === 'hi' ? `स्वागत है, ${u.name}!` : `Welcome back, ${u.name}!`, 'success');
                      } catch (err) {
                        setError(err.message || tx.errFail);
                      } finally { setLoading(false); }
                    }}
                    style={{
                      padding: '8px 10px',
                      background: 'rgba(0,87,255,.05)',
                      border: '1px solid rgba(0,87,255,.18)',
                      borderRadius: 8,
                      fontSize: 11,
                      fontWeight: 700,
                      color: '#0057FF',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'all 0.2s ease',
                      fontFamily: 'inherit'
                    }}
                    onMouseOver={e => e.currentTarget.style.background = 'rgba(0,87,255,.12)'}
                    onMouseOut={e => e.currentTarget.style.background = 'rgba(0,87,255,.05)'}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="login-hint">
            🔒 Authorized hotel staff only<br/>
            All sessions are encrypted &amp; monitored
          </div>
        </div>
      </div>
    </div>
  );
}