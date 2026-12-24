const { EVENTS, TIME } = require('../config/constants');
const { logger } = require('../utils/logger');

// Track host disconnect timeouts (sessionCode -> timeoutId)
const hostDisconnectTimeouts = new Map();

const SOCKET_DEBUG = process.env.SOCKET_DEBUG === 'true';

/**
 * Start a timeout to close session if host doesn't reconnect
 */
function startHostDisconnectTimeout(io, sessionManager, sessionCode) {
  clearHostDisconnectTimeout(sessionCode);

  const timeoutId = setTimeout(() => {
    const session = sessionManager.getSession(sessionCode);
    if (session && session.isHostDisconnected()) {
      logger.info(`Host reconnect timeout expired for session ${sessionCode}, closing session`);

      io.to(`session:${sessionCode}`).emit(EVENTS.SESSION.CLOSED);

      sessionManager.deleteSession(sessionCode);
    }
    hostDisconnectTimeouts.delete(sessionCode);
  }, TIME.HOST_RECONNECT_GRACE);

  hostDisconnectTimeouts.set(sessionCode, timeoutId);
  if (SOCKET_DEBUG) {
    logger.info(`Started ${TIME.HOST_RECONNECT_GRACE / 1000}s timeout for session ${sessionCode}`);
  }
}

/**
 * Cancel host disconnect timeout (called when host reconnects)
 */
function clearHostDisconnectTimeout(sessionCode) {
  const timeoutId = hostDisconnectTimeouts.get(sessionCode);
  if (timeoutId) {
    clearTimeout(timeoutId);
    hostDisconnectTimeouts.delete(sessionCode);
    if (SOCKET_DEBUG) {
      logger.info(`Cleared host disconnect timeout for session ${sessionCode}`);
    }
  }
}

module.exports = {
  startHostDisconnectTimeout,
  clearHostDisconnectTimeout
};
