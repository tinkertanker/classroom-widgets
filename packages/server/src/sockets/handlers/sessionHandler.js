const { EVENTS, LIMITS } = require('../../config/constants');
const { validators } = require('../../utils/validation');
const { logger } = require('../../utils/logger');
const { clearHostDisconnectTimeout } = require('../hostDisconnectTimeouts');
const { closeRoomAndNotify } = require('../closeRoom');
const { QUESTIONS_BATCH_CAP, batchRoomName, joinQuestionsBatchRoom } = require('../questionsBatch');
const { eventRateLimiter, JOIN_MISS_EVENT } = require('../../middleware/socketAuth');
const serverConfig = require('../../config/server.config');
const { usageLog } = require('../../services/usageLog');
const PollRoom = require('../../models/PollRoom');
const { resolveHostRoom } = require('./resolveHostRoom');

const SESSION_DEBUG = process.env.SESSION_DEBUG === 'true';

/**
 * Get the server origin from socket handshake or use default
 */
function getServerOrigin(socket) {
  const origin = socket.handshake.headers.origin;
  if (origin) {
    return origin;
  }
  const host = socket.handshake.headers.host;
  if (host) {
    const protocol = socket.handshake.secure ? 'https' : 'http';
    return `${protocol}://${host}`;
  }
  return null;
}

module.exports = function sessionHandler(io, socket, sessionManager, getCurrentSessionCode) {

  // Host creates or gets existing session
  socket.on(EVENTS.SESSION.CREATE, async (data, callback) => {
    try {
      // Handle both old format (just callback) and new format (data + callback)
      if (typeof data === 'function') {
        callback = data;
        data = {};
      }

      const rateLimitResult = eventRateLimiter(socket, EVENTS.SESSION.CREATE);
      if (!rateLimitResult.allowed) {
        logger.warn('session:create', 'Rate limited');
        callback({
          success: false,
          error: 'Too many session requests. Please try again later.',
          retryAfter: rateLimitResult.retryAfter
        });
        return;
      }

      const { existingCode, hostToken, reclaimOnly } = data;

      if (sessionManager.getSession(getCurrentSessionCode())?.getParticipant(socket.id)) {
        callback({ success: false, error: 'Leave the student session before hosting' });
        return;
      }
      
      let existingSession = sessionManager.findSessionByHost(socket.id);

      // If no session found by socket.id but existingCode provided, check that
      if (!existingSession && existingCode) {
        const candidate = sessionManager.getSession(existingCode);
        if (candidate && candidate.reclaimHost(hostToken)) {
          existingSession = candidate;
          existingSession.hostSocketId = socket.id;

          // Clear host disconnected state and cancel timeout
          if (existingSession.hostDisconnectedAt) {
            existingSession.hostDisconnectedAt = null;
            clearHostDisconnectTimeout(existingCode);
          }

          // Notify students that host has reconnected
          io.to(`session:${existingSession.code}`).emit(EVENTS.SESSION.HOST_RECONNECTED);
        } else if (candidate) {
          // Session exists but the token is missing/invalid: refuse the
          // reclaim and fall through to creating a brand-new session.
          logger.warn('session:create', 'rejected host reclaim with invalid token', {
            code: existingCode,
            socketId: socket.id
          });
        }
      }
      
      // A reclaim-only request (teacher app recovering a stored session) must
      // not fall back to a new session: the teacher did not ask for one, and
      // it would sit unswept with a code on screen. Older clients omit the
      // flag and keep the fallback below.
      if (reclaimOnly && !existingSession) {
        callback({ success: false, error: 'Session not found' });
        return;
      }

      const serverOrigin = getServerOrigin(socket);
      const studentAppUrl = serverConfig.getStudentAppUrl(serverOrigin);

      if (existingSession) {
        socket.join(`session:${existingSession.code}`);

        // Rejoin all active widget rooms for the host
        existingSession.activeRooms.forEach((room, roomId) => {
          socket.join(`${existingSession.code}:${roomId}`);
        });

        callback({
          success: true,
          code: existingSession.code,
          isExisting: true,
          activeRooms: existingSession.getActiveRooms(),
          studentAppUrl,
          hostToken: existingSession.hostToken
        });
      } else {
        const session = sessionManager.createSession();
        session.hostSocketId = socket.id;
        usageLog.record({ e: 'session_start' });

        socket.join(`session:${session.code}`);
        callback({
          success: true,
          code: session.code,
          isExisting: false,
          studentAppUrl,
          hostToken: session.hostToken
        });
      }
    } catch (error) {
      console.error('Error creating session:', error);
      callback({ 
        success: false, 
        error: error.message 
      });
    }
  });
  
  // Student joins session
  socket.on(EVENTS.SESSION.JOIN, async (data) => {
    if (SESSION_DEBUG) {
      logger.info('[sessionHandler] Student joining session:', {
        code: data.code,
        name: data.name,
        studentId: data.studentId,
        socketId: socket.id
      });
    }
    
    try {
      const rateLimitResult =
        [eventRateLimiter(socket, EVENTS.SESSION.JOIN), eventRateLimiter(socket, JOIN_MISS_EVENT, { consume: false })]
          .find(result => !result.allowed);
      if (rateLimitResult) {
        socket.emit('session:joined', {
          success: false,
          error: 'Too many join attempts. Please wait a moment and try again.',
          retryAfter: rateLimitResult.retryAfter
        });
        return;
      }

      const { code, studentId } = data;
      let { name } = data;
      // Missing and whitespace-only names get the same answer; only the first
      // spends the failed-join budget.
      const missingCodeOrName = { success: false, error: 'Code and name are required' };

      if (!code || !name || typeof code !== 'string' || typeof name !== 'string') {
        eventRateLimiter(socket, JOIN_MISS_EVENT);
        socket.emit('session:joined', missingCodeOrName);
        return;
      }

      // Server-side sanitization: never trust the client to cap these.
      // Truncate rather than reject so well-meaning clients still join.
      name = name.trim().slice(0, LIMITS.MAX_STUDENT_NAME_LENGTH);
      if (!name) {
        socket.emit('session:joined', missingCodeOrName);
        return;
      }
      
      const session = sessionManager.getSession(code);
      
      if (!session) {
        if (SESSION_DEBUG) {
          logger.info('[sessionHandler] Session not found:', code);
        }
        eventRateLimiter(socket, JOIN_MISS_EVENT);
        socket.emit('session:joined', {
          success: false,
          error: 'Session not found'
        });
        return;
      }

      const currentSessionCode = getCurrentSessionCode();
      if (sessionManager.findSessionByHost(socket.id)
        || (currentSessionCode !== code && sessionManager.getSession(currentSessionCode))) {
        socket.emit('session:joined', {
          success: false,
          error: 'Leave the current session before joining another'
        });
        return;
      }
      
      if (session.getParticipantCount() >= LIMITS.MAX_PARTICIPANTS_PER_SESSION) {
        socket.emit('session:joined', {
          success: false,
          error: 'SESSION_FULL',
          message: 'Session has reached maximum participants'
        });
        return;
      }
      
      // Add participant to session. studentId is client-supplied - only
      // accept a reasonably-sized string, otherwise fall back to socket.id.
      const safeStudentId = typeof studentId === 'string' && studentId.length > 0 && studentId.length <= 100
        ? studentId
        : socket.id;
      session.addParticipant(socket.id, name, safeStudentId);
      socket.data.sessionCode = code;
      // Clients that understand questions:questionsAdded say so; older ones
      // keep receiving one questions:questionAdded per question
      socket.data.questionsBatch = Array.isArray(data.caps) && data.caps.includes(QUESTIONS_BATCH_CAP);
      usageLog.record({ e: 'student_join' });
      
      socket.join(`session:${code}`);
      
      const activeRoomsData = session.getActiveRoomsForStudents();

      // A student joining refreshes every room in the session (they join them
      // all), so an idle room is not expired right after someone joins it.
      // This only keeps rooms alive while the teacher is connected: a
      // disconnected teacher's session still closes after the reconnect grace.
      session.getActiveRoomEntries().forEach(({ room }) => room.updateActivity());

      activeRoomsData.forEach(roomData => {
        const roomName = `${code}:${session._roomKey(roomData.roomType, roomData.widgetId)}`;
        socket.join(roomName);
        joinQuestionsBatchRoom(socket, roomData.roomType, roomName);
      });

      socket.emit('session:joined', {
        success: true,
        activeRooms: activeRoomsData,
        participantId: socket.id
      });
      
      if (session.hostSocketId) {
        io.to(session.hostSocketId).emit(EVENTS.SESSION.PARTICIPANT_UPDATE, {
          count: session.getParticipantCount()
        });
      }
    } catch (error) {
      console.error('Error joining session:', error);
      socket.emit('session:joined', { 
        success: false, 
        error: 'Failed to join session' 
      });
    }
  });
  
  // Host creates a room within session
  socket.on(EVENTS.SESSION.CREATE_ROOM, async (data, callback) => {
    try {
      const { sessionCode, roomType, widgetId } = data;
      if (SESSION_DEBUG) {
        logger.info('[SessionHandler] CREATE_ROOM received:', { sessionCode, roomType, widgetId, socketId: socket.id });
      }
      const actualSessionCode = sessionCode || getCurrentSessionCode();
      const session = sessionManager.getSession(actualSessionCode);

      if (!session || !session.isHost(socket.id)) {
        if (SESSION_DEBUG) {
          logger.info('[SessionHandler] CREATE_ROOM failed: session not found or not host', {
            sessionExists: !!session,
            isHost: session ? session.isHost(socket.id) : false,
            hostSocketId: session ? session.hostSocketId : null,
            requestingSocketId: socket.id
          });
        }
        callback({ success: false, error: 'Session not found' });
        return;
      }

      // The ID keys the room and is sent to every student, so cap it as every
      // other handler does
      const widgetValidation = validators.widgetId(widgetId);
      if (!widgetValidation.valid) {
        callback({ success: false, error: widgetValidation.error });
        return;
      }
      
      const roomId = session._roomKey(roomType, widgetId);

      // Check if room already exists. Rejoining one is not a new room, so it
      // is allowed even when the session is at its room limit.
      const existingRoom = session.getRoom(roomType, widgetId);
      if (existingRoom) {
        existingRoom.updateActivity();
        socket.join(`${session.code}:${roomId}`);
        callback({ 
          success: true, 
          isExisting: true,
          roomData: existingRoom.toJSON()
        });
        return;
      }

      if (session.activeRooms.size >= LIMITS.MAX_ROOMS_PER_SESSION) {
        callback({ success: false, error: 'Maximum rooms limit reached' });
        return;
      }

      const room = session.createRoom(roomType, widgetId);
      socket.join(`${session.code}:${roomId}`);
      
      // Make all session participants join the widget room
      const socketIds = [];
      io.sockets.adapter.rooms.get(`session:${session.code}`)?.forEach(socketId => {
        socketIds.push(socketId);
      });
      
      socketIds.forEach(socketId => {
        const participantSocket = io.sockets.sockets.get(socketId);
        if (participantSocket) {
          participantSocket.join(`${session.code}:${roomId}`);
          joinQuestionsBatchRoom(participantSocket, roomType, `${session.code}:${roomId}`);
        }
      });
      
      // Notify all session participants about new room
      const sessionRoomName = `session:${session.code}`;

      // Students get the student view of the room (no question askers, link
      // submissions or activity answers); only the host gets the full room.
      // A new room is empty today, but this keeps that from being load-bearing.
      const roomCreated = { roomType, widgetId };
      io.to(sessionRoomName).except(socket.id).emit('session:roomCreated', {
        ...roomCreated,
        roomData: room.toStudentJSON()
      });
      socket.emit('session:roomCreated', { ...roomCreated, roomData: room.toJSON() });

      // Send initial state to all participants using the unified event
      io.to(`session:${session.code}`).emit(EVENTS.SESSION.WIDGET_STATE_CHANGED, {
        roomType,
        widgetId,
        isActive: room.isActive
      });

      if (typeof callback === 'function') {
        callback({
          success: true,
          isExisting: false,
          roomData: room.toJSON()
        });
      } else {
        console.error('[SessionHandler] callback is not a function:', typeof callback);
      }
    } catch (error) {
      console.error('Error creating room:', error);
      callback({
        success: false,
        error: error.message
      });
    }
  });
  
  // Host closes entire session
  socket.on(EVENTS.SESSION.CLOSE, async (data) => {
    try {
      const { sessionCode } = data;
      const session = sessionManager.getSession(sessionCode || getCurrentSessionCode());
      
      if (!session || !session.isHost(socket.id)) {
        return;
      }
      
      io.to(`session:${session.code}`).emit(EVENTS.SESSION.CLOSED);
      
      // Remove all participants from session rooms
      session.activeRooms.forEach((room, roomId) => {
        const roomNamespace = `${session.code}:${roomId}`;
        const socketsInRoom = io.sockets.adapter.rooms.get(roomNamespace);
        if (socketsInRoom) {
          socketsInRoom.forEach(socketId => {
            const s = io.sockets.sockets.get(socketId);
            if (s) {
              s.leave(roomNamespace);
              s.leave(batchRoomName(roomNamespace));
            }
          });
        }
      });
      
      // Remove all participants from session
      const sessionNamespace = `session:${session.code}`;
      const socketsInSession = io.sockets.adapter.rooms.get(sessionNamespace);
      if (socketsInSession) {
        socketsInSession.forEach(socketId => {
          const s = io.sockets.sockets.get(socketId);
          if (s) s.leave(sessionNamespace);
        });
      }
      
      sessionManager.deleteSession(session.code);
    } catch (error) {
      console.error('Error closing session:', error);
    }
  });
  
  // Host closes a room within session
  socket.on(EVENTS.SESSION.CLOSE_ROOM, async (data) => {
    if (SESSION_DEBUG) {
      logger.info('[SessionHandler] Received session:closeRoom:', data);
    }
    try {
      const { sessionCode, roomType, widgetId } = data;
      const session = sessionManager.getSession(sessionCode || getCurrentSessionCode());

      if (!session || !session.isHost(socket.id)) {
        if (SESSION_DEBUG) {
          logger.info('[SessionHandler] Cannot close room - invalid session or not host');
        }
        return;
      }

      closeRoomAndNotify(io, session, roomType, widgetId);
    } catch (error) {
      console.error('Error closing room:', error);
    }
  });
  
  socket.on(EVENTS.SESSION.UPDATE_WIDGET_STATE, async (data) => {
    if (SESSION_DEBUG) {
      logger.info('[server] Received session:updateWidgetState:', data);
    }
    try {
      const { sessionCode, roomType, widgetId, isActive } = data;
      const session = sessionManager.getSession(sessionCode || getCurrentSessionCode());

      if (!session) {
        if (SESSION_DEBUG) {
          logger.info('[server] updateWidgetState - No session found for code:', sessionCode);
        }
        return;
      }

      if (!session.isHost(socket.id)) {
        if (SESSION_DEBUG) {
          logger.info('[server] updateWidgetState - Not host:', {
            hostSocketId: session.hostSocketId,
            currentSocketId: socket.id
          });
        }
        return;
      }

      const room = session.getRoom(roomType, widgetId);
      if (!room) {
        if (SESSION_DEBUG) {
          logger.info('[server] updateWidgetState - Room not found:', { roomType, widgetId });
        }
        return;
      }

      room.isActive = isActive;
      room.updateActivity();

      const sessionRoom = `session:${session.code}`;

      // Ensure the host is in the session room
      if (!socket.rooms.has(sessionRoom)) {
        if (SESSION_DEBUG) {
          logger.info('[server] Host socket not in session room, joining now');
        }
        socket.join(sessionRoom);
      }

      const eventData = {
        roomType,
        widgetId,
        isActive
      };
      io.to(sessionRoom).emit(EVENTS.SESSION.WIDGET_STATE_CHANGED, eventData);

      session.updateActivity();
    } catch (error) {
      console.error('Error updating widget state:', error);
    }
  });
  
  // Clear a poll's votes (host only). The teacher Poll widget is the only
  // client that sends this; other rooms reset through their own events.
  socket.on('session:reset', (data) => {
    if (SESSION_DEBUG) {
      logger.info('[server] Received session:reset:', data);
    }
    try {
      const { sessionCode, widgetId } = data;
      const session = sessionManager.getSession(sessionCode || getCurrentSessionCode());

      const guard = resolveHostRoom(session, socket, 'poll', PollRoom, widgetId);
      if (!guard.ok) {
        if (SESSION_DEBUG) {
          logger.info('[server] Reset rejected:', guard.error);
        }
        return;
      }

      guard.room.reset();
      io.to(`${session.code}:${guard.roomId}`).emit(EVENTS.POLL.VOTE_UPDATE, {
        ...guard.room.getUpdateData(),
        widgetId
      });

      session.updateActivity();
    } catch (error) {
      console.error('Error handling reset:', error);
    }
  });

  // Handle orphaned room cleanup (host only)
  // Called after recovery to clean up rooms for widgets that no longer exist
  socket.on(EVENTS.SESSION.CLEANUP_ROOMS, async (data) => {
    logger.info('session:cleanupRooms', 'Received cleanup request', {
      sessionCode: data.sessionCode,
      activeWidgetIds: data.activeWidgetIds?.length
    });

    try {
      const { sessionCode, activeWidgetIds } = data;

      const sessionValidation = validators.sessionCode(sessionCode);
      if (!sessionValidation.valid) {
        logger.warn('session:cleanupRooms', sessionValidation.error);
        return;
      }

      if (!Array.isArray(activeWidgetIds)) {
        logger.warn('session:cleanupRooms', 'activeWidgetIds must be an array');
        return;
      }

      const session = sessionManager.getSession(sessionCode || getCurrentSessionCode());

      if (!session || !session.isHost(socket.id)) {
        logger.warn('session:cleanupRooms', 'Unauthorized cleanup attempt');
        return;
      }

      // Find rooms to close (rooms not in activeWidgetIds list)
      const roomsToClose = [];
      session.activeRooms.forEach((room, roomKey) => {
        // Extract widgetId from room key or room instance
        const widgetId = room.widgetId || roomKey.split(':')[1];
        if (widgetId && !activeWidgetIds.includes(widgetId)) {
          roomsToClose.push({
            roomKey,
            widgetId,
            roomType: room.getType ? room.getType() : roomKey.split(':')[0]
          });
        }
      });

      for (const roomInfo of roomsToClose) {
        logger.info('session:cleanupRooms', 'Closing orphaned room', {
          widgetId: roomInfo.widgetId,
          roomType: roomInfo.roomType
        });

        closeRoomAndNotify(io, session, roomInfo.roomType, roomInfo.widgetId);
      }

      logger.info('session:cleanupRooms', 'Cleanup complete', {
        closedRooms: roomsToClose.length
      });

      session.updateActivity();
    } catch (error) {
      logger.error('session:cleanupRooms', error);
    }
  });

};
