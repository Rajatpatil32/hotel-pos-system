import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useLang, LANGUAGES } from '../../context/LangContext';

const DEMO = [
  { role: 'Admin', email: 'admin@hotel.com', pass: 'Admin@123' },
  { role: 'Manager', email: 'manager@hotel.com', pass: 'Manager@123' },
  { role: 'Cashier', email: 'cashier@hotel.com', pass: 'Cashier@123' },
];

export default function LoginPage() {
  const { login } = useAuth();
  const toast = useToast();
  const { lang, switchLang, setLanguage } = useLang();

  const [email, setEmail] = useState('admin@hotel.com');
  const [pass, setPass] = useState('Admin@123');
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const TX = {
    en: { title: 'Hotel POS', sub: 'Staff Portal', emailLbl: 'Email', passLbl: 'Password', btn: 'Sign In →', errReq: 'Email and password required', errFail: 'Login failed' },
    hi: { title: 'होटल POS', sub: 'स्टाफ पोर्टल', emailLbl: 'ईमेल', passLbl: 'पासवर्ड', btn: 'साइन इन करें →', errReq: 'ईमेल और पासवर्ड आवश्यक', errFail: 'लॉगिन विफल' },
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
      setError(err.message || tx.errFail);
    } finally { setLoading(false); }
  }

  return (
    <div className="login-page">
      {/* Language toggle — top right */}
      <div style={{ position: 'fixed', top: 16, right: 16, zIndex: 10 }}>
        <select
          value={lang}
          onChange={e => setLanguage(e.target.value)}
          style={{
            background: 'rgba(201,147,58,.12)', border: '1px solid rgba(201,147,58,.25)',
            borderRadius: 8, padding: '6px 12px', color: '#e8b860', fontSize: 12, fontWeight: 700,
            cursor: 'pointer', fontFamily: 'inherit', appearance: 'none',
            paddingRight: 28,
          }}>
          {Object.entries(LANGUAGES).map(([code, info]) => (
            <option key={code} value={code} style={{ background: '#1c1812', color: '#e8b860' }}>
              {info.flag} {info.nativeLabel}
            </option>
          ))}
        </select>
      </div>

      <div className="login-panel">
        {/* Crest */}
        <div className="login-crest">🏨</div>
        <div className="login-title">{tx.title}</div>
        <div className="login-sub">{tx.sub}</div>

        <div className="login-card">
          <form onSubmit={handleSubmit} noValidate>
            {/* Email */}
            <div className="field">
              <label className="field-label">{tx.emailLbl}</label>
              <input className="field-inp" type="email"
                value={email} onChange={e => setEmail(e.target.value)}
                autoComplete="email" placeholder="staff@hotel.com"
                disabled={loading} autoFocus />
            </div>

            {/* Password */}
            <div className="field">
              <label className="field-label">{tx.passLbl}</label>
              <div style={{ position: 'relative' }}>
                <input className="field-inp" type={show ? 'text' : 'password'}
                  value={pass} onChange={e => setPass(e.target.value)}
                  autoComplete="current-password" placeholder="••••••••"
                  disabled={loading} style={{ paddingRight: 44 }} />
                <button type="button" onClick={() => setShow(v => !v)}
                  style={{
                    position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)',
                    background: 'none', border: 'none', color: 'var(--cream4)',
                    fontSize: 16, cursor: 'pointer'
                  }}>
                  {show ? '🙈' : '👁️'}
                </button>
              </div>
            </div>

            {/* Error */}
            {error && (
              <div style={{
                background: 'rgba(224,85,85,.1)', border: '1px solid rgba(224,85,85,.25)',
                borderRadius: 8, padding: '8px 12px', marginBottom: 12,
                color: 'var(--red)', fontSize: 12
              }}>
                ⚠️ {error}
              </div>
            )}

            {/* Submit */}
            <button type="submit" disabled={loading}
              className={`btn btn-primary${loading ? ' btn-loading' : ''}`}
              style={{ width: '100%', justifyContent: 'center', padding: 13, fontSize: 14 }}>
              {loading ? '' : tx.btn}
            </button>
          </form>

          {/* Quick-fill demo buttons */}
          <div style={{
            marginTop: 20,
            padding: 16,
            borderRadius: 14,
            background: 'linear-gradient(145deg, rgba(255,248,230,0.06), rgba(255,248,230,0.02))',
            border: '1px solid rgba(255,248,230,0.08)',
            textAlign: 'center',
            backdropFilter: 'blur(6px)'
          }}>

            {/* Title */}
            <div style={{
              fontSize: 11,
              fontWeight: 700,
              color: 'var(--cream3)',
              letterSpacing: 1,
              marginBottom: 6,
              textTransform: 'uppercase'
            }}>
              🔒 {lang === 'hi' ? 'सुरक्षित लॉगिन पोर्टल' : 'Secure Access Portal'}
            </div>

            {/* Description */}
            <div style={{
              fontSize: 10,
              color: 'var(--cream4)',
              lineHeight: 1.5,
              marginBottom: 10
            }}>
              {lang === 'hi'
                ? 'केवल अधिकृत स्टाफ के लिए। सभी लॉगिन गतिविधियाँ सुरक्षित रूप से मॉनिटर की जाती हैं।'
                : 'Authorized staff access only. All login activities are securely monitored.'
              }
            </div>

            {/* Branding */}
            <div style={{
              fontSize: 9,
              color: 'var(--cream4)',
              opacity: 0.7,
              letterSpacing: 1
            }}>
              {lang === 'hi'
                ? 'नेत्रा POS • स्मार्ट • तेज • पेपरलेस'
                : 'Netra POS • Smart • Fast • Paperless'
              }
            </div>

          </div>
        </div>
      </div>
    </div>
  );
}