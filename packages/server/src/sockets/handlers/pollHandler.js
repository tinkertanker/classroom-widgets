const { EVENTS, TIME } = require('../../config/constants');
const PollRoom = require('../../models/PollRoom');
const { validators } = require('../../utils/validation');
const { logger } = require('../../utils/logger');
const { createErrorResponse, createSuccessResponse, createRateLimitResponse } = require('../../utils/errors');
const { eventRateLimiter } = require('../../middleware/socketAuth');
const { resolveRoom, resolveHostEvent, resolveParticipantSession, resolveReadableRoom } = require('./resolveHostRoom');

// The poll state students receive: the poll without its record of who voted.
const statePayload = (room, widgetId) => {
  const { votes, ...pollData } = room.pollData;
  return { pollData, results: room.getResults(), widgetId };
};

/**
 * Handle poll-related socket events
 */
module.exports = function pollHandler(io, socket, sessionManager, getCurrentSessionCode) {

  // Poll update handler (host only)
  socket.on(EVENTS.POLL.UPDATE, (data) => {
    logger.debug('poll:update', 'Received poll update', {
      sessionCode: data.sessionCode,
      widgetId: data.widgetId
    });

    const host = resolveHostEvent(sessionManager, socket, getCurrentSessionCode, data, 'poll', PollRoom,
      { tag: 'poll:update', notHost: 'Ignoring poll:update - not from host', notFound: 'Poll room not found' });
    if (!host) return;
    const { session, room, roomId } = host;

    // Use setPollData to ensure proper initialization
    room.setPollData(data.pollData);

    logger.debug('poll:update', 'Broadcasting poll data', { roomId: `${session.code}:${roomId}` });
    io.to(`${session.code}:${roomId}`).emit(EVENTS.POLL.STATE_UPDATE, statePayload(room, data.widgetId));

    session.updateActivity();
  });


  // Student requests poll state (on join/refresh)
  socket.on(EVENTS.POLL.REQUEST_STATE, (data) => {
    const { sessionCode, widgetId } = data;

    const sessionValidation = validators.sessionCode(sessionCode);
    if (!sessionValidation.valid) {
      logger.warn('poll:requestState', sessionValidation.error);
      return;
    }

    const widgetValidation = validators.widgetId(widgetId);
    if (!widgetValidation.valid) {
      logger.warn('poll:requestState', widgetValidation.error);
      return;
    }

    const { ok, room } = resolveReadableRoom(sessionManager, socket, sessionCode, 'poll', PollRoom, widgetId);
    if (ok) {
      socket.emit(EVENTS.POLL.STATE_UPDATE, statePayload(room, widgetId));

      // Also emit the widget's active state
      socket.emit(EVENTS.SESSION.WIDGET_STATE_CHANGED, {
        roomType: 'poll',
        widgetId: widgetId,
        isActive: room.isActive
      });
    }
  });

  // Handle session-based poll vote
  socket.on(EVENTS.POLL.VOTE, (data) => {
    const { sessionCode, widgetId, optionIndex } = data;
    logger.debug('poll:vote', 'Received vote', { sessionCode, widgetId });

    const rateLimitResult = eventRateLimiter(socket, EVENTS.POLL.VOTE);
    if (!rateLimitResult.allowed) {
      socket.emit(EVENTS.POLL.VOTE_CONFIRMED, {
        ...createRateLimitResponse(rateLimitResult.retryAfter),
        widgetId
      });
      return;
    }

    // Only a student who joined this session may vote (finding 9)
    const session = resolveParticipantSession(sessionManager, socket, sessionCode, getCurrentSessionCode);
    if (!session) {
      socket.emit(EVENTS.POLL.VOTE_CONFIRMED, {
        ...createErrorResponse('NOT_PARTICIPANT'),
        widgetId
      });
      return;
    }

    const guard = resolveRoom(session, 'poll', PollRoom, widgetId);
    if (!guard.ok) {
      logger.warn('poll:vote', 'Poll room not found', { widgetId });
      socket.emit(EVENTS.POLL.VOTE_CONFIRMED, {
        ...createErrorResponse('ROOM_NOT_FOUND'),
        widgetId
      });
      return;
    }
    const { room, roomId: pollRoomId } = guard;

    if (!room.isActive) {
      logger.debug('poll:vote', 'Poll is not active', { widgetId });
      socket.emit(EVENTS.POLL.VOTE_CONFIRMED, {
        ...createErrorResponse('WIDGET_PAUSED'),
        widgetId
      });
      return;
    }

    const optionCount = room.pollData?.options?.length || 0;
    const optionValidation = validators.pollOption(optionIndex, optionCount);
    if (!optionValidation.valid) {
      socket.emit(EVENTS.POLL.VOTE_CONFIRMED, {
        ...createErrorResponse('INVALID_INPUT', optionValidation.error),
        widgetId
      });
      return;
    }

    if (room.vote(socket.id, optionIndex)) {
      logger.debug('poll:vote', 'Vote recorded', { socketId: socket.id });
      socket.emit(EVENTS.POLL.VOTE_CONFIRMED, createSuccessResponse({ widgetId }));

      // At most one update per window for everyone, the teacher included.
      // The update names the room's own widgetId: the queued send may outlive
      // this vote, and a later vote can name the same room in another form.
      const roomName = `${session.code}:${pollRoomId}`;
      room.throttleVoteUpdate(() => {
        logger.debug('poll:vote', 'Broadcasting vote update', { roomId: roomName });
        io.to(roomName).emit(EVENTS.POLL.VOTE_UPDATE, {
          votes: room.getVoteCounts(),
          totalVotes: room.getTotalVotes(),
          widgetId: room.widgetId
        });
      }, TIME.POLL_VOTE_UPDATE_WINDOW);
    } else {
      logger.debug('poll:vote', 'Participant already voted', { socketId: socket.id });
      socket.emit(EVENTS.POLL.VOTE_CONFIRMED, {
        ...createErrorResponse('ALREADY_VOTED'),
        widgetId
      });
    }

    session.updateActivity();
  });

};
