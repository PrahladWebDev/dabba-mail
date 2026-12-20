import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as Haptics from 'expo-haptics';
import { io, type Socket } from 'socket.io-client';
import * as api from './api';
import { ApiError, type MailBrief } from './api';
import { API_URL, DEFAULT_DOMAIN, DEFAULT_HOURS, MAX_BOXES } from './config';
import { cleanName, NAME_HELP } from './names';
import { clearKeys, getJSON, setJSON } from './storage';

export type Live = 'connecting' | 'live' | 'reconnecting';
export type Box = { n: string; label: string };
type Hint = { text: string; bad: boolean };
type Result = { ok: boolean; message: string };

type Store = {
  ready: boolean; name: string; mails: MailBrief[]; domain: string; hours: number; hint: Hint; live: Live; seen: Set<string>;
  boxes: Box[]; boxMails: Record<string, MailBrief[] | null>; boxError: Record<string, string>; recent: string[]; alerts: boolean;
  say: (text: string, bad?: boolean) => void;
  openInbox: (name: string) => Promise<void>;
  fresh: () => Promise<void>;
  refresh: () => Promise<boolean>;
  clearAll: () => Promise<void>;
  dropMail: (id: string) => void;
  markSeen: (id: string) => void;
  noteTtl: (ms: number) => void;
  setAlerts: (on: boolean) => void;
  addBox: (name: string, label?: string) => Result;
  randomBox: (label?: string) => Promise<Result>;
  removeBox: (name: string) => void;
  labelBox: (name: string, label: string) => void;
  reloadBox: (name: string) => Promise<void>;
  resetLocalData: () => Promise<void>;
};

const Ctx = createContext<Store | null>(null);
export const useMail = (): Store => {
  const s = useContext(Ctx);
  if (!s) throw new Error('useMail must be used inside MailProvider');
  return s;
};
function useLatest<T>(value: T) { const r = useRef(value); r.current = value; return r; }
const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');

export function MailProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [name, setNameState] = useState('');
  const [mails, setMails] = useState<MailBrief[]>([]);
  const [domain, setDomain] = useState(DEFAULT_DOMAIN);
  const [hours, setHours] = useState(DEFAULT_HOURS);
  const [hint, setHint] = useState<Hint>({ text: '', bad: false });
  const [live, setLive] = useState<Live>('connecting');
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [boxMails, setBoxMails] = useState<Record<string, MailBrief[] | null>>({});
  const [boxError, setBoxError] = useState<Record<string, string>>({});
  const [recent, setRecent] = useState<string[]>([]);
  const [alerts, setAlertsState] = useState(true);

  const nameRef = useRef('');
  const socketRef = useRef<Socket | null>(null);
  const boxesRef = useLatest(boxes), boxMailsRef = useLatest(boxMails), alertsRef = useLatest(alerts), hoursRef = useLatest(hours);

  const say = useCallback((text: string, bad = false) => setHint({ text, bad }), []);
  const setName = (n: string) => { nameRef.current = n; setNameState(n); };

  // ── the open inbox ──
  const loadCurrent = useCallback(async (): Promise<{ ok: boolean; status?: number; message?: string }> => {
    const mine = nameRef.current;
    if (!mine) return { ok: false };
    try {
      const d = await api.getInbox(mine);
      if (mine !== nameRef.current) return { ok: true };
      setMails(d.mails);
      const dom = d.address.split('@')[1];
      if (dom) setDomain(dom);
      return { ok: true };
    } catch (e) {
      if (mine === nameRef.current) say(msg(e), true);
      return { ok: false, status: e instanceof ApiError ? e.status : 0, message: msg(e) };
    }
  }, [say]);

  const remember = useCallback((n: string) => {
    setRecent((old) => { const next = [n, ...old.filter((x) => x !== n)].slice(0, 5); void setJSON('dabba-recent', next); return next; });
    void setJSON('dabba-last', n);
  }, []);

  const openInbox = useCallback(async (next: string) => {
    const n = cleanName(next);
    if (!n) { say(NAME_HELP, true); return; }
    if (n === nameRef.current) { await loadCurrent(); return; }
    const before = nameRef.current;
    setName(n); setMails([]); setSeen(new Set()); say('');
    const res = await loadCurrent();
    if (nameRef.current !== n) return;
    if (!res.ok && res.status === 403) {
      // reserved name: go back to the previous inbox and say why
      if (before) { await openInbox(before); say(res.message || 'This name is not available.', true); }
      else { setName(''); }
      return;
    }
    if (res.ok) remember(n);
  }, [loadCurrent, remember, say]);

  const fresh = useCallback(async () => {
    try { await openInbox((await api.getRandom()).name); } catch (e) { say(msg(e), true); }
  }, [openInbox, say]);

  const refresh = useCallback(async () => (await loadCurrent()).ok, [loadCurrent]);

  const clearAll = useCallback(async () => {
    try { await api.clearInbox(nameRef.current); setMails([]); } catch (e) { say(msg(e), true); }
  }, [say]);

  const dropMail = useCallback((id: string) => setMails((m) => m.filter((x) => x.id !== id)), []);
  const markSeen = useCallback((id: string) => setSeen((s) => (s.has(id) ? s : new Set(s).add(id))), []);
  const noteTtl = useCallback((ms: number) => { const h = Math.round(ms / 3_600_000); if (h > 0 && h !== hoursRef.current) setHours(h); }, [hoursRef]);
  const setAlerts = useCallback((on: boolean) => { setAlertsState(on); void setJSON('dabba-alerts', on); }, []);

  // ── My inboxes ──
  const saveBoxes = useCallback((next: Box[]) => { setBoxes(next); void setJSON('dabba-boxes', next); }, []);
  const removeBox = useCallback((n: string) => {
    saveBoxes(boxesRef.current.filter((b) => b.n !== n));
    setBoxMails((p) => { const { [n]: _gone, ...rest } = p; return rest; });
  }, [boxesRef, saveBoxes]);
  const reloadBox = useCallback(async (n: string) => {
    try {
      const d = await api.getInbox(n);
      setBoxMails((p) => ({ ...p, [n]: d.mails }));
      setBoxError((p) => { if (!p[n]) return p; const { [n]: _x, ...rest } = p; return rest; });
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) { removeBox(n); say(e.message, true); return; }
      setBoxError((p) => ({ ...p, [n]: msg(e) }));
    }
  }, [removeBox, say]);
  const addBox = useCallback((raw: string, label = ''): Result => {
    const n = cleanName(raw);
    if (!n) return { ok: false, message: NAME_HELP };
    if (boxesRef.current.some((b) => b.n === n)) return { ok: false, message: `${n} is already here.` };
    if (boxesRef.current.length >= MAX_BOXES) return { ok: false, message: `You can watch ${MAX_BOXES} inboxes. Remove one first.` };
    saveBoxes([...boxesRef.current, { n, label }]);
    setBoxMails((p) => ({ ...p, [n]: null }));
    void reloadBox(n);
    return { ok: true, message: `${n} added.` };
  }, [boxesRef, reloadBox, saveBoxes]);
  const randomBox = useCallback(async (label = ''): Promise<Result> => {
    try { return addBox((await api.getRandom()).name, label); } catch (e) { return { ok: false, message: msg(e) }; }
  }, [addBox]);
  const labelBox = useCallback((n: string, label: string) => saveBoxes(boxesRef.current.map((b) => (b.n === n ? { ...b, label: label.slice(0, 30) } : b))), [boxesRef, saveBoxes]);

  const resetLocalData = useCallback(async () => {
    await clearKeys(['dabba-boxes', 'dabba-recent', 'dabba-last']);
    setBoxes([]); setBoxMails({}); setBoxError({}); setRecent([]);
  }, []);

  // ── start up ──
  useEffect(() => {
    (async () => {
      const [last, rec, saved, al] = await Promise.all([
        getJSON<string>('dabba-last', ''), getJSON<string[]>('dabba-recent', []), getJSON<Box[]>('dabba-boxes', []), getJSON<boolean>('dabba-alerts', true)
      ]);
      const list = (Array.isArray(saved) ? saved : []).filter((b) => cleanName(b?.n) === b?.n).slice(0, MAX_BOXES).map((b) => ({ n: b.n, label: String(b.label || '').slice(0, 30) }));
      setBoxes(list); setRecent(Array.isArray(rec) ? rec.filter((x) => typeof x === 'string').slice(0, 5) : []); setAlertsState(al !== false);
      setBoxMails(Object.fromEntries(list.map((b) => [b.n, null])));
      list.forEach((b) => void reloadBox(b.n));
      setReady(true);
      if (last) await openInbox(last);
      if (!nameRef.current) await fresh();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── live updates: one socket, watching the open inbox plus the saved ones (the server allows 10 names) ──
  const watchNow = useCallback(() => {
    const list = [...new Set([nameRef.current, ...boxesRef.current.map((b) => b.n)])].filter(Boolean).slice(0, 10);
    if (socketRef.current?.connected) socketRef.current.emit('watch', list);
  }, [boxesRef]);

  useEffect(() => {
    const s = io(API_URL, { transports: ['websocket', 'polling'], reconnectionDelayMax: 8000 });
    socketRef.current = s;
    s.on('connect', () => { setLive('live'); watchNow(); void loadCurrent(); boxesRef.current.forEach((b) => void reloadBox(b.n)); });
    const off = () => setLive('reconnecting');
    s.on('disconnect', off); s.on('connect_error', off);
    s.on('mail', (m: MailBrief, n: string) => {
      if (n === nameRef.current) {
        setMails((old) => (old.some((x) => x.id === m.id) ? old : [m, ...old]));
        if (alertsRef.current) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      if (boxesRef.current.some((b) => b.n === n)) {
        const cur = boxMailsRef.current[n];
        if (!cur) void reloadBox(n);
        else if (!cur.some((x) => x.id === m.id)) setBoxMails((p) => ({ ...p, [n]: [m, ...(p[n] || [])] }));
      }
    });
    s.on('changed', (n: string) => { if (n === nameRef.current) void loadCurrent(); if (boxesRef.current.some((b) => b.n === n)) void reloadBox(n); });
    return () => { s.close(); socketRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (ready) watchNow(); }, [ready, name, boxes, watchNow]);

  // coming back to the app, and a safety poll while the live connection is down
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active') return;
      const s = socketRef.current; if (s && !s.connected) s.connect();
      void loadCurrent(); boxesRef.current.forEach((b) => void reloadBox(b.n));
    });
    return () => sub.remove();
  }, [boxesRef, loadCurrent, reloadBox]);
  useEffect(() => {
    if (live === 'live') return;
    const t = setInterval(() => { if (AppState.currentState === 'active') { void loadCurrent(); boxesRef.current.forEach((b) => void reloadBox(b.n)); } }, 15_000);
    return () => clearInterval(t);
  }, [live, boxesRef, loadCurrent, reloadBox]);

  // mail deletes itself on the server after the keep time, so the list does the same
  useEffect(() => {
    const t = setInterval(() => {
      const limit = Date.now() - hoursRef.current * 3_600_000;
      setMails((old) => (old.some((m) => m.at <= limit) ? old.filter((m) => m.at > limit) : old));
    }, 60_000);
    return () => clearInterval(t);
  }, [hoursRef]);

  const value: Store = {
    ready, name, mails, domain, hours, hint, live, seen, boxes, boxMails, boxError, recent, alerts,
    say, openInbox, fresh, refresh, clearAll, dropMail, markSeen, noteTtl, setAlerts, addBox, randomBox, removeBox, labelBox, reloadBox, resetLocalData
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
