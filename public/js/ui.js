// Small helpers shared by the My inboxes and API playground pages.
export const $ = (id) => document.getElementById(id);
export const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v); } e.append(...kids.filter(Boolean)); return e; };
export const keep = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
export const cleanName = (s) => { const n = String(s).trim().toLowerCase().split('@')[0].split('+')[0]; return /^[a-z0-9](?:[a-z0-9]|[._-](?=[a-z0-9])){2,39}$/.test(n) ? n : null; };
/** Copies text and shows it on the button for a moment. */
export async function copy(text, button, done = 'Copied') {
  const was = button.dataset.label ||= button.textContent; let ok = true;
  try { await navigator.clipboard.writeText(text); }
  catch { const t = el('textarea', { readonly: '' }); t.value = text; document.body.append(t); t.select(); ok = document.execCommand('copy'); t.remove(); }
  button.textContent = ok ? done : 'Could not copy'; clearTimeout(button.timer); button.timer = setTimeout(() => { button.textContent = was; }, 1600);
}
