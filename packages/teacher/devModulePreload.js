import fs from 'node:fs';
import path from 'node:path';

// Dev-only. The dev server serves every source module separately, and the
// browser finds a module's imports only after fetching it, so a page waits one
// network round trip per level of its import graph (about ten for /about).
// Each page reports the modules it loaded at startup; the next load of that page
// lists them as modulepreload links in its HTML, so the browser fetches them all
// at once. Production builds already emit their own preload hints.

const REPORT_PATH = '/__dev-module-preload';
const MAX_BODY_BYTES = 256 * 1024;
const MAX_URLS = 1000;
const MAX_URL_LENGTH = 1000;
const MAX_PAGES = 100;
// A hinted load reports its preloads as loaded even when it no longer needs
// them, such as a widget the last session opened. Every so often a page loads
// without hints, and its report replaces the list with what it really needed.
const RELEARN_EVERY = 10;

// Runs in the page before the app. Reports same-origin scripts that loaded
// during startup. Chrome marks imported and modulepreloaded modules as "other".
// It reads the page first because a first visit to / rewrites the URL to /about,
// and enlarges the timing buffer because the board loads over 250 modules.
const reporter = `(() => {
  const page = location.pathname + location.search;
  performance.setResourceTimingBufferSize(2000);
  addEventListener('load', () => setTimeout(() => {
    const urls = performance.getEntriesByType('resource')
      .filter((e) => {
        const url = new URL(e.name);
        return ['script', 'link', 'other'].includes(e.initiatorType)
          && url.origin === location.origin
          // Safari has no responseStatus; count a request that returned a body.
          && ('responseStatus' in e ? e.responseStatus === 200 : e.decodedBodySize > 0)
          // Assets imported from JavaScript carry ?import and are modules too.
          && (/[?&]import\\b/.test(url.search)
            || !/\\.(?:png|jpe?g|webp|gif|svg|ico|woff2?|json|mp4|webmanifest)$/.test(url.pathname));
      })
      .map((e) => e.name.slice(location.origin.length));
    fetch(${JSON.stringify(REPORT_PATH)}, { method: 'POST', body: JSON.stringify({ page, urls }) }).catch(() => {});
  }, 3000), { once: true });
})();`;

// Keep only the reported modules that the page's entry scripts still reach
// through imports between reported modules, so a removed import drops out and
// URLs that are not modules of this app are never written into the HTML.
async function stillImported(server, entries, urls) {
  const graph = server.environments.client.moduleGraph;
  const resolve = (url) => graph.getModuleByUrl(url).catch(() => undefined);
  const mods = await Promise.all(urls.map(resolve));
  const reported = new Set(mods.filter(Boolean));
  const reached = new Set();
  const queue = (await Promise.all([...entries].map(resolve))).filter((mod) => reported.has(mod));
  while (queue.length) {
    const mod = queue.pop();
    if (reached.has(mod)) continue;
    reached.add(mod);
    for (const next of mod.importedModules) if (reported.has(next)) queue.push(next);
  }
  return urls.filter((_url, i) => reached.has(mods[i]));
}

// Keeps at most MAX_PAGES keys, dropping the least recently set.
function setBounded(map, key, value) {
  map.delete(key);
  map.set(key, value);
  if (map.size > MAX_PAGES) map.delete(map.keys().next().value);
}

// Drains an oversized body without keeping it, so the connection stays usable.
function readBody(req) {
  return new Promise((resolve) => {
    let chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) chunks = undefined;
      chunks?.push(chunk);
    });
    req.on('end', () => resolve(chunks && Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolve(undefined));
  });
}

// A page's list, from a report or the saved file, or undefined when malformed.
function parseUrls(urls) {
  if (!Array.isArray(urls) || urls.length > MAX_URLS) return undefined;
  // Drop Vite's hot-update timestamp; transformIndexHtml adds the current one,
  // so an edited module is not preloaded at its old URL.
  return [...new Set(urls
    .filter((url) => typeof url === 'string' && url.startsWith('/') && url.length <= MAX_URL_LENGTH)
    .map((url) => url.replace(/([?&])t=\d{13}(&|$)/, (_m, sep, next) => (next ? sep : ''))))];
}

function parseReport(body) {
  try {
    const report = JSON.parse(body);
    const urls = parseUrls(report?.urls);
    if (typeof report?.page !== 'string' || !report.page.startsWith('/') || !urls) return undefined;
    return { page: report.page, urls };
  } catch {
    return undefined;
  }
}

// Browsers send Sec-Fetch-Site only in secure contexts, so plain-HTTP network
// addresses fall back to comparing Origin with Host.
function isSameOrigin(req) {
  const site = req.headers['sec-fetch-site'];
  if (site) return site === 'same-origin';
  try {
    return new URL(req.headers.origin).host === req.headers.host;
  } catch {
    return false;
  }
}

export default function devModulePreload() {
  let file;
  // Page → module URLs it loaded at startup.
  const manifest = new Map();
  // Page → the scripts its HTML loads: Vite's client plus its module entries.
  const entries = new Map();
  // Page → hinted loads since it last loaded without hints.
  const hintedLoads = new Map();
  // Page → number of its latest report, so a slower older report loses.
  const reportSeq = new Map();
  let lastSeq = 0;
  let saveTimer;

  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      // Best effort: losing the file only costs one slow load per page.
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(manifest)));
        fs.renameSync(`${file}.tmp`, file);
      } catch {
        // Ignore: the lists stay in memory.
      }
    }, 500);
  };

  return {
    name: 'dev-module-preload',
    apply: (_config, { command }) => command === 'serve' && !process.env.VITEST,
    configResolved(config) {
      file = path.join(config.cacheDir, 'dev-module-preload.json');
      try {
        for (const [page, urls] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))) {
          const valid = parseUrls(urls);
          if (page.startsWith('/') && valid) setBounded(manifest, page, valid);
        }
      } catch {
        // No saved lists yet.
      }
    },
    configureServer(server) {
      server.httpServer?.once('close', () => clearTimeout(saveTimer));
      server.middlewares.use(REPORT_PATH, async (req, res, next) => {
        // Only this app's own pages report; other sites cannot write lists.
        if (req.method !== 'POST' || !isSameOrigin(req)) return next();
        const body = await readBody(req);
        res.statusCode = 204;
        res.end();
        const report = body && parseReport(body);
        // Without this server's HTML for the page (it restarted since), the
        // list cannot be checked, so keep the old one.
        const pageEntries = report && entries.get(report.page);
        if (!pageEntries) return;
        const seq = ++lastSeq;
        setBounded(reportSeq, report.page, seq);
        const urls = await stillImported(server, pageEntries, report.urls);
        if (reportSeq.get(report.page) !== seq) return;
        setBounded(manifest, report.page, urls);
        save();
      });
    },
    async transformIndexHtml(html, ctx) {
      if (!ctx.server) return undefined;
      const page = (ctx.originalUrl ?? ctx.path).split('#')[0];
      setBounded(entries, page, new Set(['/@vite/client',
        ...[...html.matchAll(/<script\b[^>]*\bsrc="(\/[^"]*)"/g)].map(([, src]) => src)]));
      const loads = (hintedLoads.get(page) ?? 0) + 1;
      const relearn = loads >= RELEARN_EVERY;
      setBounded(hintedLoads, page, relearn ? 0 : loads);
      const graph = ctx.server.environments.client.moduleGraph;
      const hrefs = relearn ? [] : await Promise.all((manifest.get(page) ?? []).map(async (url) => {
        // Match the URL Vite's import rewriting uses: `?t=<ts>` goes first.
        const timestamp = (await graph.getModuleByUrl(url).catch(() => undefined))?.lastHMRTimestamp;
        if (!timestamp) return url;
        const query = url.indexOf('?');
        return query < 0 ? `${url}?t=${timestamp}` : `${url.slice(0, query)}?t=${timestamp}&${url.slice(query + 1)}`;
      }));
      return [
        ...hrefs.map((href) => ({
          tag: 'link',
          attrs: { rel: 'modulepreload', href },
          injectTo: 'head',
        })),
        { tag: 'script', children: reporter, injectTo: 'body' },
      ];
    },
  };
}
