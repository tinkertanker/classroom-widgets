// In-page render/persistence probe, installed with addInitScript before React loads.
// A fake React DevTools hook receives every commit (production React 18 still calls
// onCommitFiberRoot); each commit we walk the fibers that were re-rendered
// (PerformedWork flag, skipping subtrees whose child pointer was reused) and count
// renders per component name. Also counts JSON.stringify calls/chars and
// localStorage.setItem writes/chars, and records long tasks.
export function renderProbe() {
  const P = {
    commits: 0, renders: 0, mounts: 0, byName: {},
    stringifyCalls: 0, stringifyChars: 0, stringifyMs: 0, bigStringify: 0,
    lsWrites: 0, lsChars: 0, longTasks: [],
    reset() {
      this.commits = 0; this.renders = 0; this.mounts = 0; this.byName = {};
      this.stringifyCalls = 0; this.stringifyChars = 0; this.stringifyMs = 0; this.bigStringify = 0;
      this.lsWrites = 0; this.lsChars = 0; this.longTasks = [];
    },
    snapshot() {
      const top = Object.entries(this.byName).sort((a, b) => b[1] - a[1]).slice(0, 60);
      return {
        commits: this.commits, renders: this.renders, mounts: this.mounts,
        stringifyCalls: this.stringifyCalls, stringifyKB: this.stringifyChars / 1024, stringifyMs: this.stringifyMs, bigStringify: this.bigStringify,
        lsWrites: this.lsWrites, lsKB: this.lsChars / 1024,
        longTasks: this.longTasks.length, longTaskMs: this.longTasks.reduce((s, d) => s + d, 0),
        top,
      };
    },
  };
  window.__rp = P;
  const COMP = new Set([0, 1, 11, 14, 15]);
  const nameOf = (t) => {
    if (!t) return '?';
    if (typeof t === 'function') return t.displayName || t.name || 'anon';
    if (t.displayName) return t.displayName;
    if (t.render) return t.render.displayName || t.render.name || 'forwardRef';
    if (t.type) return nameOf(t.type);
    return '?';
  };
  const bump = (f) => {
    const n = nameOf(f.type);
    P.byName[n] = (P.byName[n] || 0) + 1;
  };
  const countMount = (start) => {
    const stack = [start];
    while (stack.length) {
      const f = stack.pop();
      if (!f) continue;
      if (COMP.has(f.tag)) P.mounts++;
      if (f.child) stack.push(f.child);
      if (f !== start && f.sibling) stack.push(f.sibling);
    }
  };
  const walk = (root) => {
    const stack = [root.child];
    while (stack.length) {
      const f = stack.pop();
      if (!f) continue;
      if (f.sibling) stack.push(f.sibling);
      const prev = f.alternate;
      if (!prev) {
        // countMount must not follow this fiber's siblings (already pushed)
        if (COMP.has(f.tag)) P.mounts++;
        let c = f.child;
        while (c) { countMount(c); c = c.sibling; }
        continue;
      }
      if (COMP.has(f.tag) && (f.flags & 1)) {
        P.renders++;
        bump(f);
      }
      if (f.child && f.child !== prev.child) stack.push(f.child);
    }
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, isDisabled: false, renderers: new Map(),
    inject(renderer) { this.renderers.set(1, renderer); return 1; },
    onCommitFiberRoot(_id, root) {
      P.commits++;
      try { walk(root.current); } catch (e) { P.walkError = String(e); }
    },
    onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, checkDCE() {},
    on() {}, off() {}, emit() {}, sub() { return () => {}; },
  };
  const origStringify = JSON.stringify;
  JSON.stringify = function (...args) {
    const t0 = performance.now();
    const out = origStringify.apply(this, args);
    P.stringifyMs += performance.now() - t0;
    P.stringifyCalls++;
    if (typeof out === 'string') {
      P.stringifyChars += out.length;
      if (out.length > 10000) P.bigStringify++;
    }
    return out;
  };
  const origSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    P.lsWrites++;
    P.lsChars += String(v).length;
    return origSet.call(this, k, v);
  };
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) P.longTasks.push(e.duration);
    }).observe({ type: 'longtask', buffered: true });
  } catch {}
  // Frame recorder
  P.recordFrames = (ms) => new Promise((done) => {
    const stamps = [];
    const start = performance.now();
    const tick = (t) => { stamps.push(t); if (t - start < ms) requestAnimationFrame(tick); else done(stamps); };
    requestAnimationFrame(tick);
  });
  P.frameStart = () => {
    P._frames = [];
    P._framesOn = true;
    const tick = (t) => { P._frames.push(t); if (P._framesOn) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  };
  P.frameStop = () => {
    P._framesOn = false;
    const s = P._frames;
    const gaps = [];
    for (let i = 1; i < s.length; i++) gaps.push(s[i] - s[i - 1]);
    gaps.sort((a, b) => a - b);
    const q = (p) => (gaps.length ? gaps[Math.min(gaps.length - 1, Math.floor(p * gaps.length))] : null);
    return { frames: s.length, frameP50: q(0.5), frameP95: q(0.95), frameMax: gaps.length ? gaps[gaps.length - 1] : null, framesOver50: gaps.filter((g) => g > 50).length };
  };
}
