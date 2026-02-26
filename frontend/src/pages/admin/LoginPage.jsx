import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

export default function LoginPage() {
  const { login } = useAuth();
  const toast = useToast();
  const [email,    setEmail]    = useState('admin@hotel.com');
  const [password, setPassword] = useState('Admin@123');
  const [show,     setShow]     = useState(false);
  const [loading,  setLoading]  = useState(false);
  const [error,    setError]    = useState('');

  async function handleSubmit(e) {
    e?.preventDefault();
    if (!email.trim() || !password) { setError('Email and password required'); return; }
    setLoading(true); setError('');
    try {
      const u = await login(email.trim(), password);
      toast(`Welcome back, ${u.name}!`, 'success');
    } catch (err) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-panel">
        <div className="login-crest">🏨</div>
        <div className="login-title">Grand Palace</div>
        <div className="login-sub">Hotel Management System</div>

        <div className="login-card">
          <form onSubmit={handleSubmit} noValidate>
            <div className="field">
              <label className="field-label">Email Address</label>
              <input className="field-inp" type="email" value={email}
                onChange={e => setEmail(e.target.value)} autoComplete="email"
                placeholder="your@hotel.com" disabled={loading} />
            </div>

            <div className="field">
              <label className="field-label">Password</label>
              <div style={{ position:'relative' }}>
                <input className="field-inp" type={show ? 'text' : 'password'}
                  value={password} onChange={e => setPassword(e.target.value)}
                  autoComplete="current-password" placeholder="••••••••"
                  disabled={loading} style={{ paddingRight: 44 }} />
                <button type="button" onClick={() => setShow(v=>!v)}
                  style={{ position:'absolute',right:12,top:'50%',transform:'translateY(-50%)',
                    background:'none',border:'none',color:'var(--cream4)',fontSize:16,cursor:'pointer' }}>
                  {show ? '🙈' : '👁️'}
                </button>
              </div>
            </div>

            {error && <p style={{ color:'var(--red)',fontSize:12,textAlign:'center',marginBottom:12 }}>{error}</p>}

            <button type="submit" className={`btn btn-primary${loading?' btn-loading':''}`}
              style={{ width:'100%',justifyContent:'center',padding:'13px' }} disabled={loading}>
              {loading ? '' : 'Sign In →'}
            </button>
          </form>
        </div>

        <div className="login-hint">
          <b style={{color:'var(--cream3)'}}>admin@hotel.com</b> / Admin@123<br />
          <b style={{color:'var(--cream3)'}}>manager@hotel.com</b> / Manager@123<br />
          <b style={{color:'var(--cream3)'}}>cashier@hotel.com</b> / Cashier@123
        </div>
      </div>
    </div>
  );
}
