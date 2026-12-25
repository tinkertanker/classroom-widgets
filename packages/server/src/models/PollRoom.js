const Room = require('./Room');

/**
 * Room class to manage poll sessions
 */
class PollRoom extends Room {
  constructor(code, widgetId = null) {
    super(code, widgetId);
    this.pollData = {
      question: '',
      options: [],
      votes: {}
    };
    // Track who has voted by socket ID
    this.voters = new Set();
  }

  getType() {
    return 'poll';
  }

  /**
   * Set poll data and manage vote reset logic
   */
  setPollData(pollData) {
    // Votes are counted here. A host copy of them can be stale (a teacher
    // widget restored from a recovery snapshot re-sends it), so ignore it.
    const { votes: _clientVotes, ...data } = pollData || {};

    // Only reset votes if options changed or if votes don't exist
    const shouldResetVotes = !this.pollData.votes || 
                           (data.options && JSON.stringify(data.options) !== JSON.stringify(this.pollData.options));
    
    this.pollData = {
      ...this.pollData,
      ...data
    };
    
    // Initialize or reset vote counts if needed. A new set of options is a new
    // poll, so everyone who voted on the old one may vote again.
    if (shouldResetVotes) {
      this.voters.clear();
      this.pollData.votes = {};
      if (this.pollData.options) {
        this.pollData.options.forEach((_, index) => {
          this.pollData.votes[index] = 0;
        });
      }
    }
    
    this.updateActivity();
  }

  vote(participantId, optionIndex) {
    if (!this.isActive) return false;
    
    if (this.voters.has(participantId)) return false;

    // Record vote. Only own keys count - inherited keys like 'constructor'
    // would pass an `!== undefined` check and corrupt counts to NaN.
    if (Object.prototype.hasOwnProperty.call(this.pollData.votes, optionIndex)) {
      this.pollData.votes[optionIndex]++;
      this.voters.add(participantId);
      this.updateActivity();
      return true;
    }
    return false;
  }

  clearVotes() {
    this.voters.clear();

    if (this.pollData.options) {
      this.pollData.votes = {};
      this.pollData.options.forEach((_, index) => {
        this.pollData.votes[index] = 0;
      });
    }
    
    this.updateActivity();
  }

  getResults() {
    return {
      question: this.pollData.question,
      options: this.pollData.options,
      votes: this.pollData.votes || {},
      totalVotes: this.getTotalVotes(),
      participantCount: this.participants.size
    };
  }
  
  getVoteCounts() {
    return this.pollData.votes || {};
  }
  
  getTotalVotes() {
    return Object.values(this.pollData.votes || {}).reduce((a, b) => a + b, 0);
  }

  reset() {
    this.clearVotes();
  }
  
  /**
   * Get update data for emitting after reset
   */
  getUpdateData() {
    return {
      votes: {},
      totalVotes: 0
    };
  }

  toJSON() {
    return {
      ...super.toJSON(),
      pollData: this.pollData,
      results: this.getResults()
    };
  }
}

module.exports = PollRoom;