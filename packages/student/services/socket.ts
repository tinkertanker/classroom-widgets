import { io, Socket } from 'socket.io-client';

// socket.io-client's defaults already reconnect forever (1-5 s backoff, 20 s connect timeout).
export const getSocket = (): Socket => io();
