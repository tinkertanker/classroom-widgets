import { io, Socket } from 'socket.io-client';

// Start on WebSocket, like the teacher app: one upgrade request per connect
// instead of about five polling requests through the backend Worker and the
// container. tryAllTransports falls back to polling when the WebSocket is
// refused. A network that lets it hang gives no error, so after a timed-out
// attempt start on polling, as the default client does, with the default 20 s
// timeout. The 8 s first timeout leaves room for that inside the join form's
// 15 s. socket.io-client otherwise reconnects forever (1-5 s backoff).
export const getSocket = (): Socket => {
  const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true, timeout: 8000 });
  socket.on('connect_error', (error) => {
    if (error.message !== 'timeout') return;
    socket.io.opts.transports = ['polling', 'websocket'];
    socket.io.timeout(20000);
  });
  return socket;
};
