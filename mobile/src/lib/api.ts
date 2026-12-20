import { API_URL } from './config';

export type SenderStatus = 'verified' | 'unverified' | 'fake' | 'unknown';
export type Address = { name: string; address: string };
export type MailBrief = {
  id: string; at: number; from: Address; subject: string; code: string | null; preview: string; files: number; sender: string | null;
};
export type Sender = { status: SenderStatus; domain: string; spf: string; dkim: string; dmarc: string; policy: string };
export type DesignFacts = { bytes: number; images: number; imagesWithoutAlt: number; hasText: boolean; cut: boolean };
export type Mail = {
  id: string; at: number; from: Address; subject: string; text: string; code: string | null; links: string[];
  files: { name: string; type: string; size: number }[]; headers: string; sender?: Sender | null; design: DesignFacts | null;
  hasHtml: boolean; hasSource: boolean; expiresAt: number;
};

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

async function call<T>(path: string, method: 'GET' | 'DELETE' = 'GET'): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  let r: Response;
  try {
    r = await fetch(`${API_URL}/api${path}`, { method, headers: method === 'DELETE' ? { 'X-Dabba': '1' } : {}, signal: ctrl.signal });
  } catch {
    throw new ApiError('You seem to be offline. Check your connection.', 0);
  } finally {
    clearTimeout(timer);
  }
  const d = (await r.json().catch(() => ({}))) as { hint?: string };
  if (!r.ok) {
    throw new ApiError(
      d.hint || (r.status === 429 ? 'Too many requests. Wait a minute, then try again.' : r.status === 404 ? 'This mail is gone. It was deleted or it expired.' : 'The server has a problem right now. Try again in a minute.'),
      r.status
    );
  }
  return d as T;
}

const enc = encodeURIComponent;
export const getRandom = () => call<{ name: string; address: string }>('/random');
export const getInbox = (name: string) => call<{ inbox: string; address: string; mails: MailBrief[] }>(`/inbox/${enc(name)}`);
export const getMail = (name: string, id: string) => call<Mail>(`/inbox/${enc(name)}/${enc(id)}`);
export const getSource = (name: string, id: string) => call<{ html: string; bytes: number; cut: boolean }>(`/inbox/${enc(name)}/${enc(id)}/source`);
/** The mail's own design as JSON. Needs the /design route from the server patch (lib/web.js). */
export const getDesign = (name: string, id: string) => call<{ html: string; css: string }>(`/inbox/${enc(name)}/${enc(id)}/design`);
export const deleteMail = (name: string, id: string) => call<{ deleted: number }>(`/inbox/${enc(name)}/${enc(id)}`, 'DELETE');
export const clearInbox = (name: string) => call<{ deleted: number }>(`/inbox/${enc(name)}`, 'DELETE');
