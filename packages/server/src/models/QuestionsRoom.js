const Room = require('./Room');
const { LIMITS } = require('../config/constants');

// The highest list revision any questions room in this process has reached
let highestRev = 0;

/**
 * Room class to manage questions submissions
 */
class QuestionsRoom extends Room {
  constructor(code, widgetId = null) {
    super(code, widgetId);
    this.questions = [];
    // Bumped by one on every change students can see. It starts above every
    // revision earlier rooms reached, so a room recreated under the same widget
    // id never reuses a revision a reconnecting student still holds.
    this.rev = ++highestRev;
    this.isActive = false; // All widgets start paused by default
    // New questions waiting for the next questions:questionsAdded batch
    // (sockets/questionsBatch.js)
    this.pendingQuestions = [];
    this.batchTimer = null;
    this.lastBatchAt = 0;
  }

  getType() {
    return 'questions';
  }

  dispose() {
    clearTimeout(this.batchTimer);
    this.batchTimer = null;
    this.pendingQuestions = [];
  }

  _bumpRev() {
    this.rev++;
    highestRev = Math.max(highestRev, this.rev);
  }

  /**
   * Add a new question
   * @returns {Object|null} The created question, or null if the room is full
   */
  addQuestion(studentId, text, studentName) {
    const question = {
      id: this._generateId(),
      studentId,
      studentName: studentName || 'Anonymous',
      text,
      timestamp: Date.now(),
      answered: false
    };
    const added = this._addToList(this.questions, question, LIMITS.MAX_QUESTIONS_PER_ROOM);
    if (added) this._bumpRev();
    return added;
  }

  /**
   * Mark a question as answered
   */
  markAnswered(questionId) {
    const question = this.questions.find(q => q.id === questionId);
    if (question) {
      question.answered = true;
      this._bumpRev();
      this.updateActivity();
      return true;
    }
    return false;
  }

  /**
   * Delete a question
   */
  deleteQuestion(questionId) {
    const removed = this._removeFromList(this.questions, questionId);
    if (removed) this._bumpRev();
    return removed;
  }

  /**
   * Clear all questions
   */
  clearAllQuestions() {
    this.questions = [];
    this._bumpRev();
    this.updateActivity();
  }

  /**
   * Get all questions
   */
  getQuestions() {
    return this.questions;
  }

  /**
   * The questions as students see them: classmates' questions without who
   * asked them. The asker's name and id stay with the teacher.
   */
  getStudentQuestions() {
    return this.questions.map(QuestionsRoom.toStudentQuestion);
  }

  /**
   * One question without the asker's name or id
   */
  static toStudentQuestion({ id, text, timestamp, answered }) {
    return { id, text, timestamp, answered };
  }

  /**
   * Get question count
   */
  getQuestionCount() {
    return this.questions.length;
  }

  /**
   * Override toJSON to include questions specific data
   */
  toJSON() {
    return {
      ...super.toJSON(),
      questions: this.questions,
      questionCount: this.getQuestionCount(),
      unansweredCount: this.questions.filter(q => !q.answered).length
    };
  }

  /**
   * Students load questions with questions:requestState, so the join reply
   * does not repeat every question asked so far.
   */
  toStudentJSON() {
    const { questions, ...room } = this.toJSON();
    return room;
  }
}

module.exports = QuestionsRoom;