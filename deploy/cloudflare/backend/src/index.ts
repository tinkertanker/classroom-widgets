// go.tk.sg: Express + Socket.IO backend (packages/server/Dockerfile.prod)
// running in a single Cloudflare Container.
//
// Sessions live in the Node process's memory, so every request, from every
// client, must reach the same instance: one Durable Object named "main",
// backed by one container (max_instances: 1 in wrangler.jsonc).
import { Container } from '@cloudflare/containers';

interface Env {
  BACKEND: DurableObjectNamespace<Backend>;
  // vars
  CORS_ORIGINS: string;
  STUDENT_APP_URL: string;
  SHORTIO_DOMAIN: string;
  SHORTIO_BASE_URL: string;
  USAGE_TIMEZONE: string;
  USAGE_RETENTION_DAYS: string;
  // secrets (wrangler secret put)
  SHORTIO_API_KEY?: string;
  ADMIN_TOKEN?: string;
  ADMIN_SESSION_SECRET?: string;
}

const INSTANCE_NAME = 'main';
const ENV_FINGERPRINT_KEY = 'envFingerprint';

export class Backend extends Container<Env> {
  defaultPort = 3001;
  // Rooms live up to MAX_ROOM_AGE (12h), so only stop after a whole idle
  // half-day. Connected Socket.IO clients ping every 25s, which counts as
  // activity, so the container never sleeps during a class.
  sleepAfter = '12h';
  enableInternet = true; // Short.io API calls

  constructor(ctx: DurableObjectState<{}>, env: Env) {
    super(ctx, env);
    const secrets = {
      SHORTIO_API_KEY: env.SHORTIO_API_KEY,
      ADMIN_TOKEN: env.ADMIN_TOKEN,
      ADMIN_SESSION_SECRET: env.ADMIN_SESSION_SECRET,
    };
    this.envVars = {
      NODE_ENV: 'production',
      PORT: '3001',
      CORS_ORIGINS: env.CORS_ORIGINS,
      STUDENT_APP_URL: env.STUDENT_APP_URL,
      SHORTIO_DOMAIN: env.SHORTIO_DOMAIN,
      SHORTIO_BASE_URL: env.SHORTIO_BASE_URL,
      // Ephemeral: the container disk is wiped on every restart or deploy.
      USAGE_LOG_DIR: '/data/usage',
      USAGE_TIMEZONE: env.USAGE_TIMEZONE,
      USAGE_RETENTION_DAYS: env.USAGE_RETENTION_DAYS,
      // The Worker below replaces X-Forwarded-For with exactly one entry, the
      // client address Cloudflare saw, so the server trusts one hop.
      TRUST_PROXY: '1',
      // Unset secrets are left out rather than passed as empty strings.
      ...Object.fromEntries(Object.entries(secrets).filter(([, v]) => v)),
    } as Record<string, string>;
  }

  // envVars only reach the container when it starts, and a running container
  // survives Worker deploys and secret changes. So on the first request after
  // this object (re)starts, compare a hash of envVars with the one the running
  // container was started with, and restart the container if they differ.
  private envCheck?: Promise<void>;

  override async fetch(request: Request): Promise<Response> {
    this.envCheck ??= this.restartIfEnvChanged().catch((error) => {
      this.envCheck = undefined;
      throw error;
    });
    await this.envCheck;
    return super.fetch(request);
  }

  private async restartIfEnvChanged(): Promise<void> {
    const env = this.envVars ?? {};
    const sorted = Object.keys(env).sort().map((k) => [k, env[k]]);
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify(sorted)),
    );
    const fingerprint = [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    if ((await this.ctx.storage.get<string>(ENV_FINGERPRINT_KEY)) === fingerprint) return;

    // Record the new fingerprint only once the old container has exited, so a
    // container still running with old secrets is retried on the next request.
    if (this.ctx.container?.running) {
      await this.stop();
      await this.waitForExit(60);
    }
    if (this.ctx.container?.running) {
      await this.destroy();
      await this.waitForExit(20);
    }
    if (this.ctx.container?.running) {
      throw new Error('Container did not stop after an env change; will retry');
    }
    await this.ctx.storage.put(ENV_FINGERPRINT_KEY, fingerprint);
  }

  private async waitForExit(polls: number): Promise<void> {
    for (let i = 0; i < polls && this.ctx.container?.running; i++) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

// Student app files that Cloudflare's edge may cache, and for how long. Vite puts
// a content hash in every /student/assets/ name (JS, CSS, fonts), so a deploy
// changes the names and old entries are never requested again. The favicons
// keep their names, so they only stay a day. index.html is never cached: it
// comes from the container every time, with helmet's headers.
function edgeCacheControl(url: URL): string | undefined {
  if (url.search) return undefined;
  if (url.pathname.startsWith('/student/assets/')) return 'public, max-age=31536000, immutable';
  if (url.pathname === '/student/favicon.svg' || url.pathname === '/student/favicon.ico') {
    return 'public, max-age=86400';
  }
  return undefined;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    // Every student downloads the same files at class start; serve them from
    // this colo's cache instead of the one 1/4-vCPU container.
    const url = new URL(request.url);
    const cacheControl = request.method === 'GET' ? edgeCacheControl(url) : undefined;
    if (cacheControl) {
      const hit = await caches.default.match(request);
      if (hit) return hit;
    }

    // Never forward a client-supplied X-Forwarded-For: the server reads the
    // last TRUST_PROXY entries for per-IP rate limits. CF-Connecting-IP is set
    // by Cloudflare's edge (and survives the service binding from the web
    // Worker for /admin), so it is the one trustworthy client address.
    const headers = new Headers(request.headers);
    const clientIp = request.headers.get('cf-connecting-ip');
    if (clientIp) headers.set('x-forwarded-for', clientIp);
    else headers.delete('x-forwarded-for');
    headers.set('x-forwarded-proto', url.protocol.replace(':', ''));
    // Cache an uncompressed copy; Cloudflare compresses it for each client.
    if (cacheControl) headers.delete('accept-encoding');

    // Covers plain HTTP, Socket.IO polling and WebSocket upgrades alike;
    // Container.fetch proxies the WebSocket when the container accepts it.
    // The hint only matters when the object is first created: keep it (and so
    // the container) in Southeast Asia, where the classrooms are, instead of
    // wherever the first request after deploy happens to come from.
    const response = await env.BACKEND.getByName(INSTANCE_NAME, { locationHint: 'apac-se' })
      .fetch(new Request(request, { headers }));

    // The server answers an unknown /student/ path with index.html (200,
    // text/html), so cache only a real file.
    const contentType = response.headers.get('content-type') ?? '';
    if (!cacheControl || response.status !== 200 || contentType.startsWith('text/html')) {
      return response;
    }
    const cacheable = new Response(response.body, response);
    cacheable.headers.set('cache-control', cacheControl);
    ctx.waitUntil(caches.default.put(request, cacheable.clone()));
    return cacheable;
  },
} satisfies ExportedHandler<Env>;
