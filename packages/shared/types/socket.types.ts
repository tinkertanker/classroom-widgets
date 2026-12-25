/**
 * Socket Event Types
 *
 * Comprehensive TypeScript types for all Socket.IO events used in the application.
 * Follows the event naming convention: namespace:action
 *
 * @see docs/SOCKET_EVENTS.md for detailed event flow documentation
 */

// ============================================================================
// Session Management Events
// ============================================================================

export interface SessionCreateData {
  // Optional: reclaim an existing session as host (requires hostToken)
  existingCode?: string;
  // Secret issued in the SessionCreatedResponse; required to reclaim a session
  hostToken?: string;
  // Only reclaim: answer { success: false, error: 'Session not found' } instead
  // of creating a new session when existingCode cannot be reclaimed
  reclaimOnly?: boolean;
}

/**
 * A room as the server serialises it (Room#toJSON): the fields every room
 * carries, plus widget-specific data that each widget reads for itself.
 */
export interface RoomSnapshot {
  code?: string;
  widgetId?: string;
  type?: string;
  isActive?: boolean;
  participantCount?: number;
  createdAt?: number;
  lastActivity?: number;
  [key: string]: unknown;
}

/** A live room as Session.getActiveRooms() lists it */
export interface ActiveRoomInfo {
  roomType: RoomType;
  widgetId?: string;
  room: RoomSnapshot;
}

export type SessionCreatedResponse = {
  success: true;
  code: string;
  isExisting?: boolean;
  // Secret token the host must present to reclaim this session
  hostToken?: string;
  studentAppUrl?: string;
  activeRooms?: ActiveRoomInfo[];
} | {
  success: false;
  error: string;
  // Temporary rejection; milliseconds until the session:create budget resets
  retryAfter?: number;
};

export interface SessionJoinData {
  code: string;
  name: string;
  studentId: string;
}

export interface SessionJoinedResponse {
  success: boolean;
  // Present on success; each room is in its student-facing form (Room#toStudentJSON)
  activeRooms?: ActiveRoomInfo[];
  participantId?: string;
  error?: string;
  message?: string;
  // Rate-limited: milliseconds until another join attempt is allowed
  retryAfter?: number;
}

export interface SessionParticipantUpdateData {
  count: number;
  roomType?: string;
  widgetId?: string;
}

export interface SessionCloseData {
  sessionCode: string;
}

// ============================================================================
// Room (Widget) Management Events
// ============================================================================

export type RoomType = 'poll' | 'linkShare' | 'rtfeedback' | 'questions' | 'handout' | 'activity';

export interface SessionCreateRoomData {
  sessionCode: string;
  roomType: RoomType;
  widgetId: string;
}

export interface SessionCreateRoomResponse {
  success: boolean;
  isExisting?: boolean;
  error?: string;
  roomData?: RoomSnapshot; // Sent for both new and existing rooms
}

export interface SessionRoomCreatedData {
  roomType: RoomType;
  widgetId: string;
  roomData: RoomSnapshot; // The new room as room.toJSON() returns it
}

export interface SessionCloseRoomData {
  sessionCode: string;
  roomType: RoomType;
  widgetId: string;
}

export interface SessionRoomClosedData {
  roomType: RoomType;
  widgetId: string;
}

export interface SessionUpdateWidgetStateData {
  sessionCode: string;
  roomType: RoomType;
  widgetId: string;
  isActive: boolean;
}

export interface SessionWidgetStateChangedData {
  roomType: RoomType;
  widgetId: string;
  isActive: boolean;
}

// ============================================================================
// Poll Widget Events
// ============================================================================

export interface PollData {
  question: string;
  options: string[];
  isActive?: boolean;
}

export interface PollResults {
  votes: Record<number, number>; // optionIndex -> vote count
  totalVotes: number;
  participantCount: number;
}

export interface SessionPollUpdateData {
  sessionCode: string;
  widgetId: string;
  pollData: PollData;
}

export interface PollDataUpdateData {
  pollData: PollData; // Vote counts travel in results, not pollData
  results: PollResults;
  widgetId: string;
}

export interface SessionPollVoteData {
  sessionCode: string;
  widgetId: string;
  optionIndex: number;
}

export interface SessionPollVoteConfirmedResponse {
  success: boolean;
  widgetId: string;
  error?: string;
}

export interface PollVoteUpdateData {
  votes: Record<number, number>;
  totalVotes: number;
  widgetId: string;
}

export interface PollRequestStateData {
  sessionCode: string;
  widgetId: string;
}

// ============================================================================
// Link Share Widget Events
// ============================================================================

export interface LinkSubmission {
  id: string;
  studentName: string;
  content: string;
  isLink: boolean;
  // Older servers sent only this; it mirrors content for links, else null
  link: string | null;
  timestamp: number;
}

export interface SessionLinkShareSubmitData {
  sessionCode: string;
  widgetId: string;
  studentName: string;
  content?: string;
  link?: string; // Legacy clients
}

export interface SessionLinkShareSubmittedResponse {
  success: boolean;
  error?: string | { code: string; message: string };
}

export interface LinkShareNewSubmissionData extends LinkSubmission {
  widgetId: string;
}

export interface SessionLinkShareDeleteData {
  sessionCode: string;
  widgetId: string;
  submissionId: string;
}

export interface SessionLinkShareSetAcceptModeData {
  sessionCode: string;
  widgetId: string;
  acceptMode: 'links' | 'all';
}

export interface LinkShareSubmissionDeletedData {
  submissionId: string;
  widgetId: string;
}

export interface LinkShareRequestStateData {
  sessionCode: string;
  widgetId: string;
}

export interface LinkShareStateChangedData {
  isActive: boolean;
  widgetId: string;
  // Present in the reply to a state request
  acceptMode?: 'links' | 'all';
}

// ============================================================================
// RT Feedback Widget Events
// ============================================================================

export interface SessionRTFeedbackSubmitData {
  sessionCode: string;
  widgetId: string;
  value: number; // 1-5 scale
  // Set when the student re-sends a value after a reconnect. The server then
  // refuses it if responses were cleared since resetEpoch, the clear count
  // the student last saw. A freshly chosen value is always accepted.
  replay?: boolean;
  resetEpoch?: number;
}

export interface SessionRTFeedbackSubmittedResponse {
  success: boolean;
  error?: string;
  widgetId?: string;
  resetEpoch?: number;
  // A replayed value was refused because responses were cleared after it was chosen
  stale?: boolean;
}

export interface RTFeedbackStateUpdateData {
  isActive: boolean;
  widgetId: string;
  // How many times responses were cleared; present in the reply to a state request
  resetEpoch?: number;
}

export interface RTFeedbackUpdateData {
  understanding: number[]; // Response count for each step of the scale
  totalResponses: number;
  widgetId: string;
}

export interface SessionRTFeedbackResetData {
  sessionCode: string;
  widgetId: string;
}

// ============================================================================
// Questions Widget Events
// ============================================================================

export interface Question {
  id: string;
  /** Teacher copy only: students never receive who asked a question */
  studentId?: string;
  /** Teacher copy only: students never receive who asked a question */
  studentName?: string;
  text: string;
  timestamp: number;
  answered: boolean;
}

export interface SessionQuestionsSubmitData {
  sessionCode: string;
  widgetId: string;
  question: string; // Note: field name is 'question' not 'text'
  studentName: string;
}

export interface SessionQuestionsSubmittedResponse {
  success: boolean;
  questionId?: string;
  error?: string | { code: string; message: string };
}

export interface QuestionsNewQuestionData extends Question {
  widgetId: string;
  /** The room's list revision after this change (absent from older servers) */
  rev?: number;
}

export interface SessionQuestionsMarkAnsweredData {
  sessionCode: string;
  widgetId: string;
  questionId: string;
}

export interface QuestionsQuestionAnsweredData {
  questionId: string;
  widgetId: string;
  rev?: number;
}

export interface SessionQuestionsDeleteData {
  sessionCode: string;
  widgetId: string;
  questionId: string;
}

export interface QuestionsQuestionDeletedData {
  questionId: string;
  widgetId: string;
  rev?: number;
}

export interface SessionLinkShareClearAllData {
  sessionCode: string;
  widgetId: string;
}

export interface SessionQuestionsClearAllData {
  sessionCode: string;
  widgetId: string;
}

export interface QuestionsAllClearedData {
  widgetId: string;
  rev?: number;
}

/**
 * questions:stateUpdate. `unchanged` (with no `questions`) answers a read whose
 * `sinceRev` matched the room's current `rev`.
 */
export interface QuestionsStateUpdateData {
  isActive: boolean;
  questions?: Question[];
  rev?: number;
  unchanged?: boolean;
  widgetId: string;
}

// ============================================================================
// Handout Widget Events
// ============================================================================

export interface HandoutItem {
  id: string;
  content: string;
  isLink: boolean;
  timestamp: number;
}

export interface SessionHandoutAddData {
  sessionCode: string;
  widgetId: string;
  content: string;
}

export interface SessionHandoutDeleteData {
  sessionCode: string;
  widgetId: string;
  itemId: string;
}

export interface HandoutItemAddedData {
  id: string;
  content: string;
  isLink: boolean;
  timestamp: number;
  widgetId: string;
}

export interface HandoutItemDeletedData {
  itemId: string;
  widgetId: string;
}

export interface HandoutStateUpdateData {
  items: HandoutItem[];
  isActive: boolean;
  widgetId: string;
}

export interface HandoutRequestStateData {
  sessionCode: string;
  widgetId: string;
}

// ============================================================================
// Activity Widget Events
// ============================================================================

import type {
  ActivityDefinition,
  ActivityAction,
  ActivityResults,
  StudentAnswers,
  ActivityItem
} from './activity.types';

export interface SessionActivityUpdateData {
  sessionCode: string;
  widgetId: string;
  activity: Partial<ActivityDefinition>;
}

export interface SessionActivityRevealData {
  sessionCode: string;
  widgetId: string;
  reveal: boolean;
}

export interface SessionActivityResetData {
  sessionCode: string;
  widgetId: string;
}

export interface SessionActivitySubmitData {
  sessionCode: string;
  widgetId: string;
  answers: StudentAnswers;
}

export interface ActivityStateUpdateData {
  widgetId: string;
  activity: ActivityDefinition;
  isActive: boolean;
  actions: ActivityAction[];
  responseCount: number;
  /** Set when the teacher reset the activity: every response and the reveal were cleared */
  reset?: boolean;
  /** Only in the reply to one student's state request: their results and the reveal */
  results?: ActivityResults | null;
  correctAnswers?: Record<string, string> | null;
}

export interface ActivityFeedbackData {
  widgetId: string;
  results: ActivityResults;
  actions: ActivityAction[];
}

export interface ActivityRevealedData {
  widgetId: string;
  correctAnswers: Record<string, string>;
  /** Every item, including typed answers withheld from students until the reveal */
  items?: ActivityItem[];
}

export interface ActivityResponseReceivedData {
  widgetId: string;
  studentId: string;
  studentName: string;
  response: StudentAnswers;
  results: ActivityResults;
}

export interface SessionActivitySubmittedResponse {
  success: boolean;
  widgetId: string;
  results?: ActivityResults;
  error?: string;
}

export interface SessionActivityRetryData {
  sessionCode: string;
  widgetId: string;
}

export interface SessionActivityRetryResponse {
  success: boolean;
  widgetId?: string;
  error?: string;
}

/** Sent to a student once their response is cleared and they may submit again */
export interface ActivityRetryReadyData {
  widgetId: string;
  actions: ActivityAction[];
  results: null;
}

export interface ActivityRequestStateData {
  sessionCode: string;
  widgetId: string;
}

// ============================================================================
// Generic Widget Events
// ============================================================================

export interface SessionResetData {
  sessionCode: string;
  widgetId: string;
}

// ============================================================================
// Socket Event Map (for type-safe event handling)
// ============================================================================

export interface ServerToClientEvents {
  // Session events
  'session:joined': (data: SessionJoinedResponse) => void;
  'session:participantUpdate': (data: SessionParticipantUpdateData) => void;
  'session:roomCreated': (data: SessionRoomCreatedData) => void;
  'session:roomClosed': (data: SessionRoomClosedData) => void;
  'session:widgetStateChanged': (data: SessionWidgetStateChangedData) => void;
  'session:closed': () => void;
  'session:hostDisconnected': () => void;
  'session:hostReconnected': () => void;

  // Poll events
  'poll:stateUpdate': (data: PollDataUpdateData) => void;
  'poll:voteUpdate': (data: PollVoteUpdateData) => void;
  'session:poll:voteConfirmed': (data: SessionPollVoteConfirmedResponse) => void;

  // Link Share events
  'linkShare:stateUpdate': (data: LinkShareStateChangedData) => void;
  'linkShare:submissionAdded': (data: LinkShareNewSubmissionData) => void;
  'linkShare:submissionDeleted': (data: LinkShareSubmissionDeletedData) => void;
  'linkShare:allCleared': (data: { widgetId: string }) => void;
  'session:linkShare:submitted': (data: SessionLinkShareSubmittedResponse) => void;

  // RT Feedback events
  'rtfeedback:stateUpdate': (data: RTFeedbackStateUpdateData) => void;
  'rtfeedback:dataUpdate': (data: RTFeedbackUpdateData) => void;
  'session:rtfeedback:submitted': (data: SessionRTFeedbackSubmittedResponse) => void;

  // Questions events
  'questions:stateUpdate': (data: QuestionsStateUpdateData) => void;
  'questions:questionAdded': (data: QuestionsNewQuestionData) => void;
  'questions:questionAnswered': (data: QuestionsQuestionAnsweredData) => void;
  'questions:questionDeleted': (data: QuestionsQuestionDeletedData) => void;
  'questions:allCleared': (data: QuestionsAllClearedData) => void;
  'session:questions:submitted': (data: SessionQuestionsSubmittedResponse) => void;

  // Handout events
  'handout:stateUpdate': (data: HandoutStateUpdateData) => void;
  'handout:itemAdded': (data: HandoutItemAddedData) => void;
  'handout:itemDeleted': (data: HandoutItemDeletedData) => void;

  // Activity events
  'activity:stateUpdate': (data: ActivityStateUpdateData) => void;
  'activity:feedback': (data: ActivityFeedbackData) => void;
  'activity:revealed': (data: ActivityRevealedData) => void;
  'activity:responseReceived': (data: ActivityResponseReceivedData) => void;
  'activity:retryReady': (data: ActivityRetryReadyData) => void;
}

/** Request state data for RT Feedback */
export interface RTFeedbackRequestStateData {
  sessionCode: string;
  widgetId: string;
}

/** Request state data for Questions */
export interface QuestionsRequestStateData {
  sessionCode: string;
  widgetId: string;
  /** The list revision the reader already holds; a match gets `unchanged` */
  sinceRev?: number;
}

/** Data for session:cleanupRooms event */
export interface SessionCleanupRoomsData {
  sessionCode: string;
  activeWidgetIds: string[];
}

export interface ClientToServerEvents {
  // Session events
  'session:create': (data: SessionCreateData, callback: (response: SessionCreatedResponse) => void) => void;
  'session:join': (data: SessionJoinData, callback: (response: SessionJoinedResponse) => void) => void;
  'session:close': (data: SessionCloseData) => void;
  'session:createRoom': (data: SessionCreateRoomData, callback: (response: SessionCreateRoomResponse) => void) => void;
  'session:closeRoom': (data: SessionCloseRoomData) => void;
  'session:updateWidgetState': (data: SessionUpdateWidgetStateData) => void;
  'session:reset': (data: SessionResetData) => void;
  'session:cleanupRooms': (data: SessionCleanupRoomsData) => void;

  // Poll events
  'session:poll:update': (data: SessionPollUpdateData) => void;
  'session:poll:vote': (data: SessionPollVoteData, callback: (response: SessionPollVoteConfirmedResponse) => void) => void;
  'poll:requestState': (data: PollRequestStateData) => void;

  // Link Share events
  'session:linkShare:submit': (data: SessionLinkShareSubmitData, callback?: (response: SessionLinkShareSubmittedResponse) => void) => void;
  'session:linkShare:delete': (data: SessionLinkShareDeleteData) => void;
  'session:linkShare:clearAll': (data: SessionLinkShareClearAllData) => void;
  'session:linkShare:setAcceptMode': (data: SessionLinkShareSetAcceptModeData) => void;
  'linkShare:requestState': (data: LinkShareRequestStateData) => void;

  // RT Feedback events
  'session:rtfeedback:submit': (data: SessionRTFeedbackSubmitData, callback: (response: SessionRTFeedbackSubmittedResponse) => void) => void;
  'session:rtfeedback:reset': (data: SessionRTFeedbackResetData) => void;
  'rtfeedback:requestState': (data: RTFeedbackRequestStateData) => void;

  // Questions events
  'session:questions:submit': (data: SessionQuestionsSubmitData, callback?: (response: SessionQuestionsSubmittedResponse) => void) => void;
  'session:questions:markAnswered': (data: SessionQuestionsMarkAnsweredData) => void;
  'session:questions:delete': (data: SessionQuestionsDeleteData) => void;
  'session:questions:clearAll': (data: SessionQuestionsClearAllData) => void;
  'questions:requestState': (data: QuestionsRequestStateData) => void;

  // Handout events
  'session:handout:add': (data: SessionHandoutAddData) => void;
  'session:handout:delete': (data: SessionHandoutDeleteData) => void;
  'handout:requestState': (data: HandoutRequestStateData) => void;

  // Activity events
  'session:activity:update': (data: SessionActivityUpdateData) => void;
  'session:activity:reveal': (data: SessionActivityRevealData) => void;
  'session:activity:reset': (data: SessionActivityResetData) => void;
  'session:activity:submit': (data: SessionActivitySubmitData, callback: (response: SessionActivitySubmittedResponse) => void) => void;
  'session:activity:retry': (data: SessionActivityRetryData, callback: (response: SessionActivityRetryResponse) => void) => void;
  'activity:requestState': (data: ActivityRequestStateData) => void;
}

// ============================================================================
// Helper Types
// ============================================================================

/**
 * Extract event names from event map
 */
export type ServerEventName = keyof ServerToClientEvents;
export type ClientEventName = keyof ClientToServerEvents;

/**
 * Get data type for a specific event
 */
export type ServerEventData<T extends ServerEventName> = Parameters<ServerToClientEvents[T]>[0];
export type ClientEventData<T extends ClientEventName> = Parameters<ClientToServerEvents[T]>[0];
