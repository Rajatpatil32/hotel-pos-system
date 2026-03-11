/**
 * applyTheme.js
 * Reads tenant theme object (saved by SuperAdmin) and
 * injects CSS custom property overrides onto :root.
 * Call this once on login and whenever theme changes.
 */

const STYLE_ID = 'hpos-tenant-theme';

export function applyTheme(theme) {
  // Remove any previously injected tenant theme
  const existing = document.getElementById(STYLE_ID);
  if (existing) existing.remove();

  // If no theme or empty, reset to default — done
  if (!theme || typeof theme !== 'object') return;

  const {
    primary, primaryLt, primaryDk, accent,
    navBg, topBar, topBarText, pageBg, surface,
    brandName, brandEmoji,
    fontDisplay, fontBody,
    borderRadius,
  } = theme;

  // Build CSS var overrides
  const vars = [];

  if (primary)     vars.push(`--blue:        ${primary}`);
  if (primaryLt)   vars.push(`--blue-lt:     ${primaryLt}`);
  if (primaryDk)   vars.push(`--blue-dk:     ${primaryDk}`);
  if (accent)      vars.push(`--blue-ult:    ${accent}`);
  if (navBg)       vars.push(`--navy:        ${navBg}`,
                              `--navy2:       ${navBg}`,
                              `--navy3:       ${navBg}`);
  if (topBar)      vars.push(`--topbar-bg:   ${topBar}`);
  if (topBarText)  vars.push(`--topbar-text: ${topBarText}`);
  if (pageBg)      vars.push(`--bg:          ${pageBg}`);
  if (surface)     vars.push(`--surface:     ${surface}`);
  if (borderRadius) vars.push(`--r-md:        ${borderRadius}px`,
                               `--r-sm:        ${Math.max(0, Number(borderRadius) - 4)}px`,
                               `--r-lg:        ${Math.min(28, Number(borderRadius) + 4)}px`,
                               `--r-xl:        ${Math.min(32, Number(borderRadius) + 8)}px`);

  // Derived alpha vars from primary
  if (primary) {
    vars.push(
      `--blue-s10:  ${hexToRgba(primary, 0.10)}`,
      `--blue-s15:  ${hexToRgba(primary, 0.15)}`,
      `--blue-s06:  ${hexToRgba(primary, 0.06)}`,
      `--blue-glow: ${hexToRgba(primary, 0.22)}`,
      `--sh-blue:   0 4px 20px ${hexToRgba(primary, 0.25)}`,
      `--sh-blue-lg:0 8px 36px ${hexToRgba(primary, 0.32)}`
    );
  }

  if (vars.length === 0) return;

  // Inject font link if custom fonts selected
  if (fontDisplay || fontBody) {
    const fonts = [fontDisplay, fontBody].filter(Boolean).map(f => f.replace(/ /g, '+')).join('&family=');
    const linkId = 'hpos-tenant-fonts';
    let link = document.getElementById(linkId);
    if (!link) {
      link = document.createElement('link');
      link.id = linkId;
      link.rel = 'stylesheet';
      document.head.appendChild(link);
    }
    link.href = `https://fonts.googleapis.com/css2?family=${fonts}:wght@400;500;600;700&display=swap`;
  }

  // Font overrides
  if (fontBody)    vars.push(`--font-body:   '${fontBody}', sans-serif`);
  if (fontDisplay) vars.push(`--font-display:'${fontDisplay}', sans-serif`);

  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `:root {\n  ${vars.join(';\n  ')};\n}`;

  // Also apply topbar background directly since topbar uses inline navy var
  if (navBg || topBar) {
    const topbarRule = `.topbar { background: ${navBg || topBar} !important; }`;
    const sidebarRule = `.sidebar { background: ${navBg} !important; }`;
    style.textContent += `\n${navBg ? sidebarRule : ''}\n${topBar ? topbarRule.replace('topbar-bg', topBar) : ''}`;
  }

  document.head.appendChild(style);
}

export function resetTheme() {
  const el = document.getElementById(STYLE_ID);
  if (el) el.remove();
  const fontEl = document.getElementById('hpos-tenant-fonts');
  if (fontEl) fontEl.remove();
}

// Convert #RRGGBB to rgba(r,g,b,a)
function hexToRgba(hex, alpha) {
  const h = hex.replace('#', '');
  const r = parseInt(h.substring(0, 2), 16);
  const g = parseInt(h.substring(2, 4), 16);
  const b = parseInt(h.substring(4, 6), 16);
  if (isNaN(r) || isNaN(g) || isNaN(b)) return `rgba(0,87,255,${alpha})`;
  return `rgba(${r},${g},${b},${alpha})`;
}