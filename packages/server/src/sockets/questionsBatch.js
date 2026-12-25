const { EVENTS } = require('../config/constants');

/**
 * Batched delivery of new questions to students.
 *
 * Every question goes to every socket in its room, so N students each asking
 * once cost N² packets, each its own write. A student that lists
 * QUESTIONS_BATCH_CAP in session:join's `caps` also joins the room's batch
 * room and receives new questions as questions:questionsAdded instead. A
 * question goes out at once unless a batch already went out in the last
 * BATCH_WINDOW_MS; then it waits for the window to end and leaves with the
 * others. Rooms smaller than BATCH_MIN_ROOM_SIZE never wait, because their
 * fan-out is cheap and the window would only add latency. The teacher and
 * older students still get one questions:questionAdded per question.
 *
 * Every other questions broadcast and every state read flushes the pending
 * batch first, so each student still sees the room's revisions in order.
 */
const QUESTIONS_BATCH_CAP = 'questionsBatch';
const BATCH_WINDOW_MS = 250;
const BATCH_MIN_ROOM_SIZE = 50;

const batchRoomName = roomName => `qbatch:${roomName}`;

/**
 * Put a socket that joined a questions room in that room's batch room exactly
 * when it declared the capability. A socket that rejoins without it (the same
 * socket, now running an older client) leaves the batch room again, so it
 * goes back to questions:questionAdded instead of getting nothing.
 */
function syncQuestionsBatchRoom(socket, roomType, roomName) {
  if (roomType !== 'questions') return;
  if (socket.data.questionsBatch) socket.join(batchRoomName(roomName));
  else socket.leave(batchRoomName(roomName));
}

/**
 * Send the room's pending questions, if any, as one batch.
 */
function flushQuestionsBatch(io, room, roomName) {
  clearTimeout(room.batchTimer);
  room.batchTimer = null;
  if (room.pendingQuestions.length === 0) return;
  const questions = room.pendingQuestions;
  room.pendingQuestions = [];
  room.lastBatchAt = Date.now();
  io.to(batchRoomName(roomName)).emit(EVENTS.QUESTIONS.QUESTIONS_ADDED, { widgetId: room.widgetId, questions });
}

/**
 * Queue a new question (student copy with its rev) for the batch room.
 */
function queueQuestionForBatch(io, room, roomName, question) {
  room.pendingQuestions.push(question);
  if (room.batchTimer) return;
  const roomSize = io.sockets.adapter.rooms.get(roomName)?.size ?? 0;
  const wait = roomSize < BATCH_MIN_ROOM_SIZE ? 0 : room.lastBatchAt + BATCH_WINDOW_MS - Date.now();
  if (wait <= 0) {
    flushQuestionsBatch(io, room, roomName);
  } else {
    room.batchTimer = setTimeout(() => flushQuestionsBatch(io, room, roomName), wait);
  }
}

module.exports = {
  QUESTIONS_BATCH_CAP,
  batchRoomName,
  syncQuestionsBatchRoom,
  flushQuestionsBatch,
  queueQuestionForBatch
};
