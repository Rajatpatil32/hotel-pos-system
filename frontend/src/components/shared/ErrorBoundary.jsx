import { Component } from 'react';

/**
 * React Error Boundary — catches rendering errors in child component trees.
 * Prevents the entire app from crashing due to a single page error.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, info: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    this.setState({ info });
    if (!import.meta.env.DEV) {
      console.error('[ErrorBoundary]', error, info?.componentStack);
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null, info: null });
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    const isDev = import.meta.env.DEV;

    return (
      <div style={{
        display:'flex', flexDirection:'column', alignItems:'center',
        justifyContent:'center', height:'100%', padding:'40px 20px',
        background:'var(--bg)', color:'var(--text)',
        fontFamily:"'DM Sans', sans-serif",
      }}>
        <div style={{ fontSize:56, marginBottom:16 }}>⚠️</div>
        <div style={{
          fontSize:20, fontWeight:800, color:'var(--text)',
          fontFamily:"'Space Grotesk', sans-serif", marginBottom:8,
        }}>
          Something went wrong
        </div>
        <div style={{
          fontSize:13, color:'var(--text3)', lineHeight:1.7,
          maxWidth:440, textAlign:'center', marginBottom:24,
        }}>
          An unexpected error occurred. Try refreshing the page — if it keeps
          happening, contact your system administrator.
        </div>

        {isDev && this.state.error && (
          <details style={{
            background:'rgba(220,38,38,.06)', border:'1px solid rgba(220,38,38,.20)',
            borderRadius:10, padding:'12px 16px', maxWidth:600, width:'100%',
            marginBottom:20, fontSize:11, fontFamily:'monospace', color:'var(--red)',
            textAlign:'left',
          }}>
            <summary style={{ cursor:'pointer', fontWeight:700, marginBottom:8 }}>
              Error Details (dev only)
            </summary>
            <pre style={{ whiteSpace:'pre-wrap', wordBreak:'break-all', margin:0 }}>
              {this.state.error?.toString()}
              {'\n\n'}
              {this.state.info?.componentStack}
            </pre>
          </details>
        )}

        <div style={{ display:'flex', gap:10 }}>
          <button
            onClick={this.handleReset}
            style={{
              padding:'10px 22px', borderRadius:10, border:'none',
              background:'var(--blue)', color:'#fff',
              fontWeight:800, fontSize:13, cursor:'pointer', fontFamily:'inherit',
            }}>
            Try Again
          </button>
          <button
            onClick={() => window.location.reload()}
            style={{
              padding:'10px 22px', borderRadius:10, border:'1px solid #E2E8FF',
              background:'transparent', color:'var(--text3)',
              fontWeight:700, fontSize:13, cursor:'pointer', fontFamily:'inherit',
            }}>
            Reload Page
          </button>
        </div>
      </div>
    );
  }
}