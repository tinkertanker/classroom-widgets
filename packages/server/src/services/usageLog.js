const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { logger } = require('../utils/logger');

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;
const NEWLINE = 0x0a;
const READ_CHUNK_BYTES = 64 * 1024;

// Events the teacher app may report. Server-side events (session_start,
// student_join) are recorded directly and never accepted from clients.
const CLIENT_EVENTS = new Set(['app_open', 'app_resume', 'widget_add']);
const SURFACES = new Set(['web', 'desktop']);
// Random IDs minted by the teacher app; the pattern also keeps them inert in a JSON line.
const ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;
// WidgetType enum keys, e.g. POLL or TRAFFIC_LIGHT: no empty underscore segments.
const WIDGET_PATTERN = /^(?=.{1,40}$)[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;

/**
 * Reduce a client `usage:track` payload to the fields the log stores, or
 * null if it is malformed. Anything else in the payload is discarded.
 */
function normaliseClientEvent(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const { event, clientId, visitId, widget, surface } = payload;
  if (!CLIENT_EVENTS.has(event)) return null;
  if (typeof clientId !== 'string' || !ID_PATTERN.test(clientId)) return null;
  if (typeof visitId !== 'string' || !ID_PATTERN.test(visitId)) return null;

  const normalised = { e: event, c: clientId, v: visitId };
  if (event === 'widget_add') {
    if (typeof widget !== 'string' || !WIDGET_PATTERN.test(widget)) return null;
    normalised.w = widget;
  }
  if (SURFACES.has(surface)) normalised.s = surface;
  return normalised;
}

const shiftDay = (dayKey, days) =>
  new Date(Date.parse(`${dayKey}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

const emptyDay = (date) => ({
  date,
  appOpens: 0,
  widgetAdds: 0,
  sessions: 0,
  studentJoins: 0,
  clients: new Set(),
  visits: new Set(),
  surfaces: { web: new Set(), desktop: new Set() },
  widgets: new Map()
});

function addEvent(day, event) {
  switch (event.e) {
    case 'session_start':
      day.sessions++;
      return;
    case 'student_join':
      day.studentJoins++;
      return;
    case 'app_open':
      day.appOpens++;
      if (SURFACES.has(event.s)) day.surfaces[event.s].add(event.c);
      break;
    case 'widget_add': {
      day.widgetAdds++;
      const widget = day.widgets.get(event.w) || { adds: 0, clients: new Set() };
      widget.adds++;
      widget.clients.add(event.c);
      day.widgets.set(event.w, widget);
      break;
    }
    default:
      return;
  }
  day.clients.add(event.c);
  day.visits.add(event.v);
}

/**
 * Append-only usage log: one JSON line per event in a file per local day.
 *
 * Deliberately small so it runs on a free-tier VM with no database: past
 * days are immutable, so each is read once and its aggregate cached, and
 * today's aggregate is kept and extended with the lines appended since the
 * last summary. Logging is off unless a directory is configured
 * (USAGE_LOG_DIR).
 */
class UsageLog {
  constructor({ dir, timeZone = 'UTC', retentionDays = 400, now = Date.now, recentLimit = 25 } = {}) {
    this.dir = dir || null;
    this.enabled = Boolean(this.dir);
    this.retentionDays = Math.max(1, Math.floor(retentionDays) || 400);
    this.now = now;
    try {
      this.dayFormat = new Intl.DateTimeFormat('en-CA', {
        timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
      });
      this.timeZone = timeZone;
    } catch {
      // A typo in an analytics setting must not stop the classroom server.
      logger.warn('usageLog', `Unknown time zone "${timeZone}"; using UTC`);
      this.dayFormat = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit'
      });
      this.timeZone = 'UTC';
    }
    this.writeChain = Promise.resolve();
    this.dirReady = null;
    this.pastDays = new Map();
    this.today = null;
    this.todayRead = Promise.resolve();
    this.pruneHandle = null;
    // A short in-memory feed for the dashboard's live view, kept even when
    // the log itself is off. It holds no device or visit IDs.
    this.recentLimit = recentLimit;
    this.recentEvents = [];
  }

  dayKey(timestamp) {
    const parts = Object.fromEntries(this.dayFormat.formatToParts(timestamp).map(p => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  fileFor(dayKey) {
    return path.join(this.dir, `${dayKey}.jsonl`);
  }

  ensureDir() {
    this.dirReady = this.dirReady || fs.promises.mkdir(this.dir, { recursive: true }).catch((error) => {
      this.dirReady = null;
      throw error;
    });
    return this.dirReady;
  }

  /** Newest first. */
  recent() {
    return this.recentEvents.slice().reverse();
  }

  /** Queue an event for writing. Never throws; failures are logged. */
  record(event) {
    const t = this.now();
    const { e, w, s } = event;
    this.recentEvents.push({ t, e, ...(w ? { w } : {}), ...(s ? { s } : {}) });
    if (this.recentEvents.length > this.recentLimit) this.recentEvents.shift();
    if (!this.enabled) return;
    const line = `${JSON.stringify({ t, ...event })}\n`;
    const file = this.fileFor(this.dayKey(t));
    this.writeChain = this.writeChain
      .then(() => this.ensureDir())
      .then(() => fs.promises.appendFile(file, line))
      .catch((error) => logger.error('usageLog', 'Failed to write usage event', { message: error.message }));
  }

  flush() {
    return this.writeChain;
  }

  async readDay(dayKey) {
    const day = emptyDay(dayKey);
    let stream;
    try {
      stream = fs.createReadStream(this.fileFor(dayKey), { encoding: 'utf8' });
      for await (const line of readline.createInterface({ input: stream, crlfDelay: Infinity })) {
        let event;
        try {
          event = JSON.parse(line);
        } catch {
          continue; // A line cut short by a crash.
        }
        if (event && typeof event === 'object') addEvent(day, event);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        logger.error('usageLog', 'Failed to read usage log', { dayKey, message: error.message });
      }
    } finally {
      stream?.destroy();
    }
    return day;
  }

  /**
   * Today's aggregate, parsing only the bytes appended since the last call.
   * Reads one at a time so overlapping summaries never count a line twice.
   */
  readToday(dayKey) {
    this.todayRead = this.todayRead.then(() => this.readTodayIncrement(dayKey));
    return this.todayRead;
  }

  async readTodayIncrement(dayKey) {
    if (this.today?.dayKey !== dayKey) this.today = { dayKey, day: emptyDay(dayKey), offset: 0, ino: null };
    const today = this.today;
    const reset = () => Object.assign(today, { day: emptyDay(dayKey), offset: 0, ino: null });
    let handle;
    try {
      handle = await fs.promises.open(this.fileFor(dayKey), 'r');
      const { size, ino } = await handle.stat();
      // Start over if the file was replaced, shrank, or was rewritten so the
      // last line already counted no longer ends where it did.
      if (today.offset > 0) {
        const byte = Buffer.alloc(1);
        const unchanged = ino === today.ino && size >= today.offset &&
          (await handle.read(byte, 0, 1, today.offset - 1)).bytesRead === 1 && byte[0] === NEWLINE;
        if (!unchanged) reset();
      }
      today.ino = ino;

      // Whole lines only: a line still being written is read again next time,
      // which also keeps multi-byte characters intact. Reading in chunks
      // yields to classroom sockets between them.
      const chunk = Buffer.allocUnsafe(READ_CHUNK_BYTES);
      let pending = Buffer.alloc(0);
      let position = today.offset;
      while (position < size) {
        const { bytesRead } = await handle.read(chunk, 0, Math.min(chunk.length, size - position), position);
        if (bytesRead === 0) break;
        position += bytesRead;
        const data = Buffer.concat([pending, chunk.subarray(0, bytesRead)]);
        const end = data.lastIndexOf(NEWLINE) + 1;
        pending = data.subarray(end);
        for (const line of data.toString('utf8', 0, end).split('\n')) {
          let event;
          try {
            event = JSON.parse(line);
          } catch {
            continue; // The empty string after the last newline, or a line cut short by a crash.
          }
          if (event && typeof event === 'object') addEvent(today.day, event);
        }
        today.offset = position - pending.length;
      }
    } catch (error) {
      if (error.code === 'ENOENT') {
        reset();
      } else {
        logger.error('usageLog', 'Failed to read usage log', { dayKey, message: error.message });
      }
    } finally {
      await handle?.close().catch(() => {});
    }
    return today.day;
  }

  async getDay(dayKey, today) {
    if (dayKey === today) return this.readToday(dayKey);
    if (!this.pastDays.has(dayKey)) {
      this.pastDays.set(dayKey, await this.readDay(dayKey));
    }
    return this.pastDays.get(dayKey);
  }

  /** Aggregate the last `days` local days, ending today. */
  async summarise({ days } = {}) {
    const requested = Number.parseInt(days, 10);
    const span = Number.isNaN(requested)
      ? this.retentionDays
      : Math.min(this.retentionDays, Math.max(1, requested));
    const today = this.dayKey(this.now());
    const from = shiftDay(today, -(span - 1));
    const base = { enabled: this.enabled, timeZone: this.timeZone, retentionDays: this.retentionDays, from, to: today };
    if (!this.enabled) return base;

    await this.flush();
    const current = await this.aggregate(from, span, today);
    // Counted now: a later summary can add to today's aggregate while this
    // one waits for the previous window.
    const dayCounts = current.days.map(day => ({
      date: day.date,
      appOpens: day.appOpens,
      visits: day.visits.size,
      uniqueClients: day.clients.size,
      widgetAdds: day.widgetAdds,
      sessions: day.sessions,
      studentJoins: day.studentJoins
    }));
    // The equal-length window just before this one, for comparison, but only
    // when retention still covers all of it.
    const previousFrom = shiftDay(from, -span);
    const previous = span * 2 <= this.retentionDays
      ? { from: previousFrom, to: shiftDay(from, -1), totals: (await this.aggregate(previousFrom, span, today)).totals }
      : null;

    return {
      ...base,
      days: dayCounts,
      totals: current.totals,
      widgets: current.widgets,
      previous
    };
  }

  async aggregate(from, span, today) {
    const days = [];
    for (let i = 0; i < span; i++) {
      days.push(await this.getDay(shiftDay(from, i), today));
    }

    const clients = new Set();
    const visits = new Set();
    const surfaces = { web: new Set(), desktop: new Set() };
    const widgets = new Map();
    const counts = { appOpens: 0, widgetAdds: 0, sessions: 0, studentJoins: 0 };

    for (const day of days) {
      for (const key of Object.keys(counts)) counts[key] += day[key];
      day.clients.forEach(c => clients.add(c));
      day.visits.forEach(v => visits.add(v));
      day.surfaces.web.forEach(c => surfaces.web.add(c));
      day.surfaces.desktop.forEach(c => surfaces.desktop.add(c));
      day.widgets.forEach(({ adds, clients: widgetClients }, name) => {
        const widget = widgets.get(name) || { adds: 0, clients: new Set() };
        widget.adds += adds;
        widgetClients.forEach(c => widget.clients.add(c));
        widgets.set(name, widget);
      });
    }

    return {
      days,
      totals: {
        appOpens: counts.appOpens,
        visits: visits.size,
        uniqueClients: clients.size,
        webClients: surfaces.web.size,
        desktopClients: surfaces.desktop.size,
        widgetAdds: counts.widgetAdds,
        sessions: counts.sessions,
        studentJoins: counts.studentJoins
      },
      widgets: Array.from(widgets, ([widget, { adds, clients: widgetClients }]) => ({
        widget, adds, uniqueClients: widgetClients.size
      })).sort((a, b) => b.adds - a.adds || a.widget.localeCompare(b.widget))
    };
  }

  /** Delete day files older than the retention window. */
  async prune() {
    if (!this.enabled) return;
    const oldestKept = shiftDay(this.dayKey(this.now()), -(this.retentionDays - 1));
    for (const key of this.pastDays.keys()) {
      if (key < oldestKept) this.pastDays.delete(key);
    }
    let names;
    try {
      names = await fs.promises.readdir(this.dir);
    } catch (error) {
      if (error.code !== 'ENOENT') logger.error('usageLog', 'Failed to list usage logs', { message: error.message });
      return;
    }
    for (const name of names) {
      const match = DAY_FILE.exec(name);
      if (match && match[1] < oldestKept) {
        await fs.promises.unlink(path.join(this.dir, name)).catch((error) =>
          logger.error('usageLog', 'Failed to delete expired usage log', { name, message: error.message }));
      }
    }
  }

  startPruning() {
    if (!this.enabled || this.pruneHandle) return;
    this.prune();
    this.pruneHandle = setInterval(() => this.prune(), DAY_MS);
    this.pruneHandle.unref?.();
  }

  stopPruning() {
    clearInterval(this.pruneHandle);
    this.pruneHandle = null;
  }
}

// Shared instance configured from the environment, like the logger.
const usageLog = new UsageLog({
  dir: process.env.USAGE_LOG_DIR?.trim(),
  timeZone: process.env.USAGE_TIMEZONE?.trim() || 'UTC',
  retentionDays: Number(process.env.USAGE_RETENTION_DAYS) || 400
});

module.exports = { UsageLog, usageLog, normaliseClientEvent };
