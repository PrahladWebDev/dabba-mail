// Light or dark. Runs in the head, before the page is drawn, so a dark page never flashes white.
// Follows the device until someone uses the button. After that, their choice is kept in this browser.
(() => {
  const KEY = 'dabba-theme', root = document.documentElement, device = matchMedia('(prefers-color-scheme: dark)');
  const saved = () => { try { const t = localStorage.getItem(KEY); return t === 'dark' || t === 'light' ? t : null; } catch { return null; } };
  function show(theme) {
    root.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0d1524' : '#cfe3f1');
    document.getElementById('theme')?.setAttribute('aria-pressed', String(theme === 'dark'));
  }
  const now = () => show(saved() || (device.matches ? 'dark' : 'light'));
  now();
  document.addEventListener('DOMContentLoaded', () => {
    show(root.dataset.theme);
    document.getElementById('theme')?.addEventListener('click', () => {
      const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(KEY, next); } catch { /* private mode: lasts until the next page */ }
      show(next);
    });
  });
  device.addEventListener('change', () => { if (!saved()) now(); });
  addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) now(); });      // other open tabs
})();
