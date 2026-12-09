const { EVENTS, LIMITS } = require('../config/constants');
const { logger } = require('../utils/logger');
const {
  createWindowCounter,
  getClientIp,
  stopRateLimiterCleanup
} = require('./rateLimit');

/**
 * Socket authentication middleware
 */
const socketAuth = (sessionManager) => {
  return (socket, next) => {
    socket.clientIP = getClientIp(socket.handshake.headers, socket.handshake.address);

    // Validate connection limits
    const currentStats = sessionManager.getStats();
    if (currentStats.totalParticipants >= LIMITS.MAX_TOTAL_PARTICIPANTS) {
      return next(new Error('Server is at capacity. Please try again later.'));
    }

    next();
  };
};

const JOIN_MISS_EVENT = 'session:join:miss';

// Widget state reads (every <roomType>:requestState), per socket and per room.
// The student app reads a card on mount and again after each rejoin (two per
// reconnect), so a join plus a reconnect stays well inside this; a burst from
// one socket is cut off after 10 reads of a room per 5 seconds. Kept on the
// socket by resolveHostRoom's spendReadBudget, not in the shared limiter.
const STATE_READ_LIMIT = Object.freeze({ windowMs: 5000, max: 10 });

/**
 * Event-specific rate limits
 * Defines limits per event type to prevent abuse.
 *
 * `scope: 'ip'` counts across every connection from the same client IP so a
 * client cannot escape the limit by reconnecting; the default scope is the
 * individual socket connection.
 */
const EVENT_RATE_LIMITS = {
  // Session creation / host reclaim - 30 per minute per IP. Legitimate hosts
  // create one session (plus the odd reconnect); this stops a single client
  // from filling MAX_SESSIONS with orphan sessions.
  [EVENTS.SESSION.CREATE]: { windowMs: 60_000, max: 30, scope: 'ip' },

  // Session join - 10 per 10 seconds per connection (slows code guessing)
  [EVENTS.SESSION.JOIN]: { windowMs: 10_000, max: 10 },

  // Failed joins (unknown code) - 60 per minute per IP, so reconnecting does
  // not reset the guessing budget. Successful joins never consume it.
  [JOIN_MISS_EVENT]: { windowMs: 60_000, max: 60, scope: 'ip' },

  // Poll voting - 2 requests per second (prevent rapid vote changes)
  [EVENTS.POLL.VOTE]: { windowMs: 1000, max: 2 },

  // Link submissions - 3 requests per 5 seconds
  [EVENTS.LINK_SHARE.SUBMIT]: { windowMs: 5000, max: 3 },

  // RT Feedback - 5 requests per 500ms (allow smooth slider updates)
  [EVENTS.RT_FEEDBACK.SUBMIT]: { windowMs: 500, max: 5 },

  // Question submissions - 2 requests per 3 seconds
  [EVENTS.QUESTIONS.SUBMIT]: { windowMs: 3000, max: 2 },

  // Activity answers - 3 per 2 seconds (each submit evaluates the payload)
  [EVENTS.ACTIVITY.SUBMIT]: { windowMs: 2000, max: 3 },

  // Activity retry - 2 per 2 seconds
  [EVENTS.ACTIVITY.RETRY]: { windowMs: 2000, max: 2 },

  // Teacher app usage events (app open, widget added) - 300 per minute per IP,
  // so reconnecting cannot reset the budget and pad counts. The budget is
  // shared by every teacher behind one school network address.
  [EVENTS.USAGE.TRACK]: { windowMs: 60_000, max: 300, scope: 'ip' }
};

/**
 * Rate limiting middleware factory
 * Creates a per-event rate limiter that tracks requests per client.
 *
 * Fails closed: an event with no entry in EVENT_RATE_LIMITS is rejected (and
 * logged once) so a typo or missing config can never silently disable a limit.
 */
const createEventRateLimiter = (limits = EVENT_RATE_LIMITS) => {
  const counters = new Map();
  const warnedEvents = new Set();

  const counterFor = (eventName, limit) => {
    if (!counters.has(eventName)) {
      counters.set(eventName, createWindowCounter(limit));
    }
    return counters.get(eventName);
  };

  /**
   * Check if a request should be rate limited
   * @param {Socket} socket - The socket making the request
   * @param {string} eventName - The event name being requested
   * @param {{ consume?: boolean }} [options] - `consume: false` only inspects the window
   * @returns {{ allowed: boolean, retryAfter?: number }} - Whether request is allowed
   */
  return (socket, eventName, options) => {
    const limit = limits[eventName];
    if (!limit) {
      if (!warnedEvents.has(eventName)) {
        warnedEvents.add(eventName);
        logger.error('eventRateLimiter', `No rate limit configured for event "${eventName}"; rejecting`);
      }
      return { allowed: false, retryAfter: 1000 };
    }

    const clientKey = limit.scope === 'ip'
      ? `ip:${socket.clientIP}`
      : `${socket.clientIP}-${socket.id}`;

    return counterFor(eventName, limit)(clientKey, options);
  };
};

// Create singleton rate limiter instance
const eventRateLimiter = createEventRateLimiter();

module.exports = {
  socketAuth,
  eventRateLimiter,
  createEventRateLimiter,
  EVENT_RATE_LIMITS,
  JOIN_MISS_EVENT,
  STATE_READ_LIMIT,
  stopRateLimiterCleanup
};
