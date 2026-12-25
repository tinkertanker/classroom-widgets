import fs from 'node:fs';
import path from 'node:path';

// Dev-only. The dev server serves every source module separately, and the
// browser finds a module's imports only after fetching it, so a page waits one
// network round trip per level of its import graph (about ten for /about).
// Each page reports the modules it loaded; the next load of that page lists them
// as modulepreload links in its HTML, so the browser fetches them all at once.
// Production builds already emit their own preload hints and skip this plugin.

const REPORT_PATH = '/__dev-module-preload';
const MAX_URLS = 1000;

// Runs in the page. Reports same-origin scripts that loaded successfully,
// including the ones preloaded from the last report. Chrome marks imported and
// modulepreloaded modules as "other". It reads the page before the app runs,
// because a first visit to / rewrites the URL to /about.
const reporter = `(() => {
  const page = location.pathname + location.search;
  const report = () => {
    const urls = performance.getEntriesByType('resource')
      .filter((e) => ['script', 'link', 'other'].includes(e.initiatorType)
        && e.name.startsWith(location.origin + '/')
        // Safari has no responseStatus; failed requests there report a size of 0.
        && ('responseStatus' in e ? e.responseStatus === 200 : e.transferSize > 0 || e.decodedBodySize > 0)
        && !/\\.(?:png|jpe?g|webp|gif|svg|ico|woff2?|json|mp4|webmanifest)$/.test(new URL(e.name).pathname))
      .map((e) => e.name.slice(location.origin.length));
    navigator.sendBeacon(${JSON.stringify(REPORT_PATH)}, JSON.stringify({ page, urls }));
  };
  addEventListener('load', () => setTimeout(report, 3000), { once: true });
  addEventListener('pagehide', report, { once: true });
})();`;

// The page reports its preloaded modules too, even ones it no longer imports.
// Keep only the reported modules that the HTML's entry scripts still reach
// through imports between reported modules, so a removed import drops out.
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

export default function devModulePreload() {
  let file;
  let manifest = {};
  let saveTimer;
  // Per page, the scripts its HTML loads: Vite's client plus its module entries.
  const entries = new Map();

  return {
    name: 'dev-module-preload',
    apply: 'serve',
    configResolved(config) {
      file = path.join(config.cacheDir, 'dev-module-preload.json');
      try {
        manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch {
        manifest = {};
      }
    },
    configureServer(server) {
      server.middlewares.use(REPORT_PATH, (req, res) => {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', async () => {
          res.statusCode = 204;
          res.end();
          let report;
          try {
            report = JSON.parse(body);
          } catch {
            return;
          }
          if (typeof report?.page !== 'string' || !Array.isArray(report.urls)) return;
          // Only root-relative paths: they end up as href attributes in the HTML.
          // Drop the hot-update timestamp; transformIndexHtml adds the current one,
          // so an edited module is not preloaded at its old URL forever.
          const urls = [...new Set(report.urls
            .filter((url) => typeof url === 'string' && url.startsWith('/') && !url.startsWith('//'))
            .map((url) => url.replace(/([?&])t=\d+(&|$)/, (_m, sep, next) => (next ? sep : ''))))]
            .slice(0, MAX_URLS);
          // Without this server's HTML for the page (it restarted since), the
          // list cannot be checked, so keep the old one.
          const pageEntries = entries.get(report.page);
          if (!pageEntries) return;
          manifest[report.page] = await stillImported(server, pageEntries, urls);
          clearTimeout(saveTimer);
          saveTimer = setTimeout(() => {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, JSON.stringify(manifest));
          }, 500);
        });
      });
    },
    async transformIndexHtml(html, ctx) {
      const page = (ctx.originalUrl ?? ctx.path).split('#')[0];
      entries.set(page, new Set(['/@vite/client',
        ...[...html.matchAll(/<script\b[^>]*\bsrc="(\/[^"]*)"/g)].map(([, src]) => src)]));
      const graph = ctx.server?.environments.client.moduleGraph;
      const hrefs = await Promise.all((manifest[page] ?? []).map(async (url) => {
        // Match the URL Vite's import rewriting uses: `?t=<ts>` goes first.
        const timestamp = (await graph?.getModuleByUrl(url))?.lastHMRTimestamp;
        if (!timestamp) return url;
        const [pathname, search] = url.split('?');
        return `${pathname}?t=${timestamp}${search ? `&${search}` : ''}`;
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
