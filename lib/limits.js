/** Counts events per key in a fixed window. Used where Express middleware does not reach. */
export class Limiter {
  constructor(max, windowMs) { this.max = max; this.windowMs = windowMs; this.hits = new Map(); this.reset = Date.now() + windowMs; }
  ok(key) {
    const now = Date.now(); if (now > this.reset) { this.hits.clear(); this.reset = now + this.windowMs; }
    const n = (this.hits.get(key) || 0) + 1; this.hits.set(key, n); return n <= this.max;
  }
}
/** Counts things open at the same time. */
export class Gauge {
  constructor(maxPerKey, maxTotal) { this.maxPerKey = maxPerKey; this.maxTotal = maxTotal; this.open = new Map(); this.total = 0; }
  enter(key) { const n = this.open.get(key) || 0; if (n >= this.maxPerKey || this.total >= this.maxTotal) return false; this.open.set(key, n + 1); this.total++; return true; }
  leave(key) { const n = this.open.get(key); if (!n) return; this.total--; if (n === 1) this.open.delete(key); else this.open.set(key, n - 1); }
}
