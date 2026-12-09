const { EVENTS } = require('../../config/constants');
const { eventRateLimiter } = require('../../middleware/socketAuth');
const { usageLog, normaliseClientEvent } = require('../../services/usageLog');

/**
 * Teacher app usage events (app opened, widget added) for the admin usage
 * dashboard. Fire-and-forget: no acknowledgement, and malformed or
 * rate-limited events are dropped silently.
 */
module.exports = function usageHandler(io, socket) {
  socket.on(EVENTS.USAGE.TRACK, (data) => {
    if (!eventRateLimiter(socket, EVENTS.USAGE.TRACK).allowed) return;
    const event = normaliseClientEvent(data);
    if (!event) return;
    // Marks this connection as an open teacher app for the live figures,
    // which are kept even when the log itself is off.
    // One app_open per connection: a repeat would only inflate the counts.
    if (event.e === 'app_open' && socket.data.usageClientId) return;
    if (event.e === 'app_open' || event.e === 'app_resume') socket.data.usageClientId = event.c;
    // A reconnect gets a fresh server-side socket, so the client re-identifies
    // it with app_resume; the visit was already counted by its app_open.
    if (event.e !== 'app_resume') usageLog.record(event);
  });
};
