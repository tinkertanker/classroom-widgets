const { EVENTS } = require('../config/constants');
const {
  startHostDisconnectTimeout
} = require('./hostDisconnectTimeouts');
const { installSafeSocketEvents } = require('./safeSocketEvents');
const { closeRoomAndNotify } = require('./closeRoom');
const { logger } = require('../utils/logger');

const sessionHandler = require('./handlers/sessionHandler');
const pollHandler = require('./handlers/pollHandler');
const linkShareHandler = require('./handlers/linkShareHandler');
const rtFeedbackHandler = require('./handlers/rtFeedbackHandler');
const questionsHandler = require('./handlers/questionsHandler');
const handoutHandler = require('./handlers/handoutHandler');
const activityHandler = require('./handlers/activityHandler');
const adminHandler = require('./handlers/adminHandler');
const usageHandler = require('./handlers/usageHandler');

const SOCKET_DEBUG = process.env.SOCKET_DEBUG === 'true';

/**
 * Setup all socket handlers
 */
function setupSocketHandlers(io, sessionManager) {
  // Idle rooms are closed like any other: the teacher and students are told.
  sessionManager.setRoomExpiryHandler((session, roomType, widgetId) =>
    closeRoomAndNotify(io, session, roomType, widgetId));

  io.on('connection', (socket) => {
    if (SOCKET_DEBUG) {
      logger.info(`Socket connected: ${socket.id}`);
    }

    // All event payloads are client-controlled; make sure a handler that
    // throws on a malformed payload logs instead of crashing the process.
    installSafeSocketEvents(socket);

    // Only the join handler can establish a validated participant identity.
    const getCurrentSessionCode = () => socket.data.sessionCode;

    sessionHandler(io, socket, sessionManager, getCurrentSessionCode);
    pollHandler(io, socket, sessionManager, getCurrentSessionCode);
    linkShareHandler(io, socket, sessionManager, getCurrentSessionCode);
    rtFeedbackHandler(io, socket, sessionManager, getCurrentSessionCode);
    questionsHandler(io, socket, sessionManager, getCurrentSessionCode);
    handoutHandler(io, socket, sessionManager, getCurrentSessionCode);
    activityHandler(io, socket, sessionManager, getCurrentSessionCode);
    adminHandler(io, socket, sessionManager);
    usageHandler(io, socket);

    socket.on('disconnect', () => {
      if (SOCKET_DEBUG) {
        logger.info(`Socket disconnected: ${socket.id}`);
      }

      // Hosts never emit session:join, so the tracked code is only set for
      // participants; fall back to the session this socket hosts so that
      // create-only connections are reaped too.
      const currentSessionCode = getCurrentSessionCode();
      const session = (currentSessionCode && sessionManager.getSession(currentSessionCode))
        || sessionManager.findSessionByHost(socket.id);

      if (session) {
        if (session.hostSocketId === socket.id) {
          logger.info(`Host disconnected from session ${session.code}`);

          session.hostDisconnectedAt = Date.now();

          // Notify all students that the teacher has disconnected
          io.to(`session:${session.code}`).emit(EVENTS.SESSION.HOST_DISCONNECTED);

          // Start timeout to close session if host doesn't reconnect
          startHostDisconnectTimeout(io, sessionManager, session.code);
        } else {
          // The student's feedback leaves with them; note which feedback
          // rooms change so the teacher's chart can be refreshed.
          const changedFeedbackRooms = session.getActiveRoomEntries()
            .filter(({ room }) => room.feedbackData instanceof Map && room.feedbackData.has(socket.id));

          session.removeParticipant(socket.id);

          if (session.hostSocketId) {
            for (const { widgetId, room } of changedFeedbackRooms) {
              io.to(session.hostSocketId).emit(EVENTS.RT_FEEDBACK.DATA_UPDATE, {
                ...room.getAggregatedFeedback(),
                widgetId
              });
            }
          }
          
          // Notify host of participant disconnect
          if (session.hostSocketId) {
            io.to(session.hostSocketId).emit(EVENTS.SESSION.PARTICIPANT_UPDATE, {
              count: session.getParticipantCount()
            });
          }
        }
      }
    });
  });
}

module.exports = {
  setupSocketHandlers
};
