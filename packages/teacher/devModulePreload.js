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
        && e.responseStatus === 200
        && !/\\.(?:png|jpe?g|webp|gif|svg|ico|woff2?|json|mp4|webmanifest)$/.test(new URL(e.name).pathname))
      .map((e) => e.name.slice(location.origin.length));
    navigator.sendBeacon(${JSON.stringify(REPORT_PATH)}, JSON.stringify({ page, urls }));
  };
  addEventListener('load', () => setTimeout(report, 3000), { once: true });
  addEventListener('pagehide', report, { once: true });
})();`;

export default function devModulePreload() {
  let file;
  let manifest = {};
  let saveTimer;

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
        req.on('end', () => {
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
          manifest[report.page] = urls;
          clearTimeout(saveTimer);
          saveTimer = setTimeout(() => {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, JSON.stringify(manifest));
          }, 500);
        });
      });
    },
    async transformIndexHtml(_html, ctx) {
      const page = (ctx.originalUrl ?? ctx.path).split('#')[0];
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
