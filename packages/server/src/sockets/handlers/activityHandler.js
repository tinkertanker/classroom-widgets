const { EVENTS } = require('../../config/constants');
const ActivityRoom = require('../../models/ActivityRoom');
const { validators } = require('../../utils/validation');
const { logger } = require('../../utils/logger');
const { createErrorResponse, createSuccessResponse, createRateLimitResponse } = require('../../utils/errors');
const { eventRateLimiter } = require('../../middleware/socketAuth');
const { resolveRoom, resolveHostEvent, resolveParticipantSession, resolveReadableRoom } = require('./resolveHostRoom');


// Socket payloads are client-controlled; normalize to an object so property
// access on a malformed payload (null, string, number) cannot throw.
const asObject = (value) => (value && typeof value === 'object' ? value : {});

/**
 * Handle activity-related socket events
 */
module.exports = function activityHandler(io, socket, sessionManager, getCurrentSessionCode) {

  // Activity update handler (host only)
  socket.on(EVENTS.ACTIVITY.UPDATE, (data) => {
    data = asObject(data);
    logger.debug('activity:update', 'Received activity update', {
      sessionCode: data.sessionCode,
      widgetId: data.widgetId
    });

    const host = resolveHostEvent(sessionManager, socket, getCurrentSessionCode, data, 'activity', ActivityRoom,
      { tag: 'activity:update', notHost: 'Ignoring activity:update - not from host', notFound: 'Activity room not found' });
    if (!host) return;
    const { session, room, roomId } = host;

    if (data.activity) {
      if (data.activity.type && data.activity.items && data.activity.targets) {
        // Full activity update
        room.setActivity(data.activity);
      } else {
        // Partial update
        room.updateActivityData(data.activity);
      }
    }

    const stateData = {
      widgetId: data.widgetId,
      activity: room.getStudentActivity(),
      isActive: room.isActive,
      actions: room.getActions(null),
      responseCount: room.getResponseCount()
    };

    logger.debug('activity:update', 'Broadcasting activity state', { roomId: `${session.code}:${roomId}` });
    io.to(`${session.code}:${roomId}`).emit(EVENTS.ACTIVITY.STATE_UPDATE, stateData);

    session.updateActivity();
  });

  // Activity reveal handler (host only)
  socket.on(EVENTS.ACTIVITY.REVEAL, (data) => {
    data = asObject(data);
    logger.debug('activity:reveal', 'Received reveal request', {
      sessionCode: data.sessionCode,
      widgetId: data.widgetId,
      reveal: data.reveal
    });

    const host = resolveHostEvent(sessionManager, socket, getCurrentSessionCode, data, 'activity', ActivityRoom,
      { tag: 'activity:reveal', notHost: 'Ignoring - not from host', notFound: 'Activity room not found' });
    if (!host) return;
    const { session, room, roomId } = host;

    room.revealAnswers(data.reveal);

    // Broadcast revealed answers to all participants
    if (data.reveal) {
      io.to(`${session.code}:${roomId}`).emit(EVENTS.ACTIVITY.REVEALED, {
        widgetId: data.widgetId,
        correctAnswers: room.getCorrectAnswers(),
        // Typed activities send their answer items only now (see getStudentActivity)
        items: room.getStudentActivity()?.items || []
      });
    }

    session.updateActivity();
  });

  // Activity reset handler (host only)
  socket.on(EVENTS.ACTIVITY.RESET, (data) => {
    data = asObject(data);
    logger.debug('activity:reset', 'Received reset request', {
      sessionCode: data.sessionCode,
      widgetId: data.widgetId
    });

    const host = resolveHostEvent(sessionManager, socket, getCurrentSessionCode, data, 'activity', ActivityRoom,
      { tag: 'activity:reset', notHost: 'Ignoring - not from host', notFound: 'Activity room not found' });
    if (!host) return;
    const { session, room, roomId } = host;

    room.reset();

    const stateData = {
      widgetId: data.widgetId,
      activity: room.getStudentActivity(),
      isActive: room.isActive,
      actions: room.getActions(null),
      responseCount: 0,
      // Every response and the reveal were just cleared: students drop their results
      reset: true
    };

    io.to(`${session.code}:${roomId}`).emit(EVENTS.ACTIVITY.STATE_UPDATE, stateData);

    session.updateActivity();
  });

  // Student requests activity state (on join/refresh)
  socket.on(EVENTS.ACTIVITY.REQUEST_STATE, (data) => {
    const { sessionCode, widgetId } = asObject(data);

    const sessionValidation = validators.sessionCode(sessionCode);
    if (!sessionValidation.valid) {
      logger.warn('activity:requestState', sessionValidation.error);
      return;
    }

    const widgetValidation = validators.widgetId(widgetId);
    if (!widgetValidation.valid) {
      logger.warn('activity:requestState', widgetValidation.error);
      return;
    }

    const { ok, room } = resolveReadableRoom(sessionManager, socket, sessionCode, 'activity', ActivityRoom, widgetId);
    if (ok) {
      const stateData = room.getStateForStudent(socket.id);
      stateData.widgetId = widgetId;
      stateData.responseCount = room.getResponseCount();

      socket.emit(EVENTS.ACTIVITY.STATE_UPDATE, stateData);
    }
  });

  // Student submits activity answer
  socket.on(EVENTS.ACTIVITY.SUBMIT, (data, callback) => {
    const { sessionCode, widgetId, answers } = asObject(data);
    const reply = (response) => { if (callback) callback({ ...response, widgetId }); };

    logger.debug('activity:submit', 'Received submission', {
      sessionCode,
      widgetId,
      socketId: socket.id
    });

    const rateLimitResult = eventRateLimiter(socket, EVENTS.ACTIVITY.SUBMIT);
    if (!rateLimitResult.allowed) {
      reply(createRateLimitResponse(rateLimitResult.retryAfter));
      return;
    }

    // Only a student who joined this session may submit (finding 9)
    const session = resolveParticipantSession(sessionManager, socket, sessionCode, getCurrentSessionCode);
    if (!session) {
      reply(createErrorResponse('NOT_PARTICIPANT'));
      return;
    }

    const guard = resolveRoom(session, 'activity', ActivityRoom, widgetId);
    if (!guard.ok) {
      logger.warn('activity:submit', 'Activity room not found', { widgetId });
      reply(createErrorResponse('ROOM_NOT_FOUND'));
      return;
    }
    const { room } = guard;

    if (!room.isActive) {
      logger.debug('activity:submit', 'Activity is not active', { widgetId });
      reply(createErrorResponse('WIDGET_PAUSED'));
      return;
    }

    const participant = session.getParticipant(socket.id);

    const result = room.submitAnswer(socket.id, answers, id => Boolean(session.getParticipant(id)));

    if (result.success) {
      logger.debug('activity:submit', 'Submission recorded', { socketId: socket.id });

      if (callback) {
        callback(createSuccessResponse({
          widgetId,
          results: result.showFeedback ? result.results : null
        }));
      }

      // Send feedback to student if enabled
      if (result.showFeedback) {
        socket.emit(EVENTS.ACTIVITY.FEEDBACK, {
          widgetId,
          results: result.results,
          actions: room.getActions(socket.id)
        });
      }

      // Notify teacher of new response
      if (session.hostSocketId) {
        io.to(session.hostSocketId).emit(EVENTS.ACTIVITY.RESPONSE_RECEIVED, {
          widgetId,
          studentId: socket.id,
          studentName: participant.name,
          response: result.answers,
          results: result.results
        });
      }
    } else {
      reply(createErrorResponse('SUBMISSION_FAILED', result.error));
    }

    session.updateActivity();
  });

  // Student requests to retry the activity
  socket.on(EVENTS.ACTIVITY.RETRY, (data, callback) => {
    const { sessionCode, widgetId } = asObject(data);
    const reply = (response) => { if (callback) callback({ ...response, widgetId }); };

    logger.debug('activity:retry', 'Received retry request', {
      sessionCode,
      widgetId,
      socketId: socket.id
    });

    const rateLimitResult = eventRateLimiter(socket, EVENTS.ACTIVITY.RETRY);
    if (!rateLimitResult.allowed) {
      reply(createRateLimitResponse(rateLimitResult.retryAfter));
      return;
    }

    // Only a student who joined this session may retry (finding 9)
    const session = resolveParticipantSession(sessionManager, socket, sessionCode, getCurrentSessionCode);
    if (!session) {
      reply(createErrorResponse('NOT_PARTICIPANT'));
      return;
    }

    const guard = resolveRoom(session, 'activity', ActivityRoom, widgetId);
    if (!guard.ok) {
      logger.warn('activity:retry', 'Activity room not found', { widgetId });
      reply(createErrorResponse('ROOM_NOT_FOUND'));
      return;
    }
    const { room } = guard;

    // Check if retry is allowed
    if (!room.allowRetry) {
      logger.debug('activity:retry', 'Retry not allowed', { widgetId });
      reply(createErrorResponse('RETRY_NOT_ALLOWED'));
      return;
    }

    room.clearStudentResponse(socket.id);

    // Send updated state back to the student
    const stateData = room.getStateForStudent(socket.id);
    stateData.widgetId = widgetId;

    if (callback) {
      callback(createSuccessResponse({
        widgetId,
        state: stateData
      }));
    }

    socket.emit(EVENTS.ACTIVITY.RETRY_READY, {
      widgetId,
      actions: stateData.actions,
      results: null
    });

    session.updateActivity();
  });
};
