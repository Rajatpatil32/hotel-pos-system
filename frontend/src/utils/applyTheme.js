/**
 * applyTheme.js
 * Reads tenant theme object (saved by SuperAdmin) and
 * injects CSS custom property overrides onto :root.
 * Call this once on login and whenever theme changes.
 */

const STYLE_ID = 'hpos-tenant-theme';

// Sanitize CSS values — strip anything that could break out of a CSS declaration
function sanitizeCSS(val) {
  if (typeof val !== 'string') return '';
  // Remove characters that could inject new rules or escape context
  return val.replace(/[;{}\\<>"'`()]/g, '').trim().slice(0, 100);
}

// Validate that a value looks like a CSS color (#hex, rgb, rgba, named)
function isValidColor(val) {
  if (!val || typeof val !== 'string') return false;
  return /^(#[0-9a-fA-F]{3,8}|rgba?\([\d\s,.%]+\)|[a-zA-Z]{3,20})$/.test(val.trim());
}

// Validate font name (letters, digits, spaces only)
function isValidFont(val) {
  if (!val || typeof val !== 'string') return false;
  return /^[a-zA-Z0-9 ]+$/.test(val.trim()) && val.trim().length <= 60;
}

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

  // Build CSS var overrides — all values are sanitized
  const vars = [];

  if (isValidColor(primary))     vars.push(`--blue:        ${sanitizeCSS(primary)}`);
  if (isValidColor(primaryLt))   vars.push(`--blue-lt:     ${sanitizeCSS(primaryLt)}`);
  if (isValidColor(primaryDk))   vars.push(`--blue-dk:     ${sanitizeCSS(primaryDk)}`);
  if (isValidColor(accent))      vars.push(`--blue-ult:    ${sanitizeCSS(accent)}`);
  if (isValidColor(navBg))       vars.push(`--navy:        ${sanitizeCSS(navBg)}`,
                              `--navy2:       ${sanitizeCSS(navBg)}`,
                              `--navy3:       ${sanitizeCSS(navBg)}`);
  if (isValidColor(topBar))      vars.push(`--topbar-bg:   ${sanitizeCSS(topBar)}`);
  if (isValidColor(topBarText))  vars.push(`--topbar-text: ${sanitizeCSS(topBarText)}`);
  if (isValidColor(pageBg))      vars.push(`--bg:          ${sanitizeCSS(pageBg)}`);
  if (isValidColor(surface))     vars.push(`--surface:     ${sanitizeCSS(surface)}`);
  if (borderRadius && Number.isFinite(Number(borderRadius))) {
    const br = Math.max(0, Math.min(32, Number(borderRadius)));
    vars.push(`--r-md:        ${br}px`,
              `--r-sm:        ${Math.max(0, br - 4)}px`,
              `--r-lg:        ${Math.min(28, br + 4)}px`,
              `--r-xl:        ${Math.min(32, br + 8)}px`);
  }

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

  // Inject font link if custom fonts selected (validated)
  const safeDisplay = isValidFont(fontDisplay) ? fontDisplay.trim() : null;
  const safeBody    = isValidFont(fontBody) ? fontBody.trim() : null;
  if (safeDisplay || safeBody) {
    const fonts = [safeDisplay, safeBody].filter(Boolean).map(f => f.replace(/ /g, '+')).join('&family=');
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
  if (safeBody)    vars.push(`--font-body:   '${safeBody}', sans-serif`);
  if (safeDisplay) vars.push(`--font-display:'${safeDisplay}', sans-serif`);

  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `:root {\n  ${vars.join(';\n  ')};\n}`;

  // Also apply topbar background directly since topbar uses inline navy var
  if (isValidColor(navBg) || isValidColor(topBar)) {
    const safeNavBg = isValidColor(navBg) ? sanitizeCSS(navBg) : null;
    const safeTopBar = isValidColor(topBar) ? sanitizeCSS(topBar) : null;
    const topbarRule = `.topbar { background: ${safeNavBg || safeTopBar} !important; }`;
    const sidebarRule = `.sidebar { background: ${safeNavBg} !important; }`;
    style.textContent += `\n${safeNavBg ? sidebarRule : ''}\n${safeTopBar ? topbarRule : ''}`;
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