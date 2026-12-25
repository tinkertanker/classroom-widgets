const { EVENTS } = require('../../config/constants');
const QuestionsRoom = require('../../models/QuestionsRoom');
const { validators } = require('../../utils/validation');
const { logger } = require('../../utils/logger');
const { createErrorResponse, createSuccessResponse, createRateLimitResponse } = require('../../utils/errors');
const { eventRateLimiter } = require('../../middleware/socketAuth');
const { resolveRoom, resolveHostEvent, resolveParticipantSession, resolveReadableRoom } = require('./resolveHostRoom');
const { batchRoomName, flushQuestionsBatch, queueQuestionForBatch } = require('../questionsBatch');

/**
 * Handle questions related socket events
 */
module.exports = function questionsHandler(io, socket, sessionManager, getCurrentSessionCode) {

  // Student submits a question
  socket.on(EVENTS.QUESTIONS.SUBMIT, (data, callback) => {
    // New clients own the per-request callback. Keep event replies for older
    // clients, whose payload and response contract are unchanged.
    const respond = response => typeof callback === 'function'
      ? callback(response) : socket.emit(EVENTS.QUESTIONS.SUBMITTED, response);
    // Check rate limit
    const rateLimitResult = eventRateLimiter(socket, EVENTS.QUESTIONS.SUBMIT);
    if (!rateLimitResult.allowed) {
      respond(createRateLimitResponse(rateLimitResult.retryAfter));
      return;
    }

    // Only a student who joined this session may ask (finding 9)
    const session = resolveParticipantSession(sessionManager, socket, data.sessionCode, getCurrentSessionCode);
    if (!session) {
      respond(createErrorResponse('NOT_PARTICIPANT'));
      return;
    }

    // Validate widget ID
    const widgetValidation = validators.widgetId(data.widgetId);
    if (!widgetValidation.valid) {
      respond(createErrorResponse('INVALID_INPUT', widgetValidation.error));
      return;
    }

    const guard = resolveRoom(session, 'questions', QuestionsRoom, data.widgetId);
    if (!guard.ok) {
      respond(createErrorResponse('ROOM_NOT_FOUND'));
      return;
    }
    const { room, roomId: questionsRoomId } = guard;

    // Check if questions are being accepted
    if (!room.isActive) {
      respond(createErrorResponse('WIDGET_PAUSED'));
      return;
    }

    // Validate question text
    const questionValidation = validators.question(data.question);
    if (!questionValidation.valid) {
      respond(createErrorResponse('INVALID_INPUT', questionValidation.error));
      return;
    }

    const participant = session.getParticipant(socket.id);

    // Validate student name if provided
    if (data.studentName) {
      const nameValidation = validators.studentName(data.studentName);
      if (!nameValidation.valid) {
        respond(createErrorResponse('INVALID_INPUT', nameValidation.error));
        return;
      }
    }
    // Store the trimmed text the validators measured, so padding with
    // whitespace cannot smuggle an oversized question or name past them.
    const studentName = data.studentName ? data.studentName.trim() : participant.name;

    // Add the question
    const question = room.addQuestion(
      socket.id,
      data.question.trim(),
      studentName
    );

    if (!question) {
      respond(createErrorResponse('ROOM_FULL'));
      return;
    }

    // Send confirmation to student
    respond(createSuccessResponse({ questionId: question.id }));

    // Students see every question in the room, but not who asked it; only
    // the teacher receives the asker's name and id. Students that take
    // batches get the question through the batch room instead.
    const roomName = `${session.code}:${questionsRoomId}`;
    const studentQuestion = { ...QuestionsRoom.toStudentQuestion(question), rev: room.rev };
    queueQuestionForBatch(io, room, roomName, studentQuestion);
    const legacyQuestion = { ...studentQuestion, widgetId: data.widgetId };
    if (session.hostSocketId) {
      io.to(roomName).except([session.hostSocketId, batchRoomName(roomName)])
        .emit(EVENTS.QUESTIONS.QUESTION_ADDED, legacyQuestion);
      io.to(session.hostSocketId).emit(EVENTS.QUESTIONS.QUESTION_ADDED, {
        ...legacyQuestion,
        studentId: question.studentId,
        studentName: question.studentName
      });
    } else {
      io.to(roomName).except(batchRoomName(roomName)).emit(EVENTS.QUESTIONS.QUESTION_ADDED, legacyQuestion);
    }

    session.updateActivity();
  });

  // Host marks question as answered
  socket.on(EVENTS.QUESTIONS.MARK_ANSWERED, (data) => {
    const host = resolveHostEvent(sessionManager, socket, getCurrentSessionCode, data, 'questions', QuestionsRoom,
      { tag: 'questions:markAnswered', notHost: 'Unauthorized attempt' });
    if (!host) return;
    const { session, room, roomId: questionsRoomId } = host;

    if (room.markAnswered(data.questionId)) {
      flushQuestionsBatch(io, room, `${session.code}:${questionsRoomId}`);
      io.to(`${session.code}:${questionsRoomId}`).emit(EVENTS.QUESTIONS.QUESTION_ANSWERED, {
        questionId: data.questionId,
        widgetId: data.widgetId,
        rev: room.rev
      });
    }

    session.updateActivity();
  });

  // Host deletes a question
  socket.on(EVENTS.QUESTIONS.DELETE, (data) => {
    const host = resolveHostEvent(sessionManager, socket, getCurrentSessionCode, data, 'questions', QuestionsRoom,
      { tag: 'questions:delete', notHost: 'Unauthorized attempt' });
    if (!host) return;
    const { session, room, roomId: questionsRoomId } = host;

    if (room.deleteQuestion(data.questionId)) {
      flushQuestionsBatch(io, room, `${session.code}:${questionsRoomId}`);
      io.to(`${session.code}:${questionsRoomId}`).emit(EVENTS.QUESTIONS.QUESTION_DELETED, {
        questionId: data.questionId,
        widgetId: data.widgetId,
        rev: room.rev
      });
    }

    session.updateActivity();
  });

  // Host clears all questions
  socket.on(EVENTS.QUESTIONS.CLEAR_ALL, (data) => {
    const host = resolveHostEvent(sessionManager, socket, getCurrentSessionCode, data, 'questions', QuestionsRoom,
      { tag: 'questions:clearAll', notHost: 'Unauthorized attempt' });
    if (!host) return;
    const { session, room, roomId: questionsRoomId } = host;

    flushQuestionsBatch(io, room, `${session.code}:${questionsRoomId}`);
    room.clearAllQuestions();

    io.to(`${session.code}:${questionsRoomId}`).emit(EVENTS.QUESTIONS.ALL_CLEARED, {
      widgetId: data.widgetId,
      rev: room.rev
    });

    session.updateActivity();
  });

  // Student requests questions state (on join/refresh)
  socket.on(EVENTS.QUESTIONS.REQUEST_STATE, (data) => {
    const { sessionCode, widgetId, sinceRev } = data;

    // Validate input
    const sessionValidation = validators.sessionCode(sessionCode);
    if (!sessionValidation.valid) {
      logger.warn('questions:requestState', sessionValidation.error);
      return;
    }

    const widgetValidation = validators.widgetId(widgetId);
    if (!widgetValidation.valid) {
      logger.warn('questions:requestState', widgetValidation.error);
      return;
    }

    const { ok, room } = resolveReadableRoom(sessionManager, socket, sessionCode, 'questions', QuestionsRoom, widgetId);
    if (ok) {
      const session = sessionManager.getSession(sessionCode);
      // Send any pending batch first: arriving after this reply, it would
      // repeat revisions the reply already covers and look like a gap
      flushQuestionsBatch(io, room, `${sessionCode}:${session._roomKey('questions', widgetId)}`);
      // The reader already holds this revision of the list (a reconnect with
      // no missed changes): confirm it instead of resending every question.
      if (sinceRev === room.rev) {
        socket.emit(EVENTS.QUESTIONS.STATE_UPDATE, { isActive: room.isActive, unchanged: true, rev: room.rev, widgetId });
        return;
      }
      socket.emit(EVENTS.QUESTIONS.STATE_UPDATE, {
        isActive: room.isActive,
        rev: room.rev,
        questions: session.isHost(socket.id) ? room.getQuestions() : room.getStudentQuestions(),
        widgetId: widgetId
      });
    }
  });

};
