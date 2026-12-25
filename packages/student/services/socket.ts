import { io, Manager, Socket } from 'socket.io-client';

// Start on polling and upgrade, as socket.io-client does by default, until
// a WebSocket has worked on this device. From then on, start on WebSocket:
// one upgrade request per connect instead of about five polling requests
// through the backend Worker and the container. A network that refuses or
// hangs the WebSocket costs at most one short attempt. After that the device
// forgets the WebSocket and starts on polling again, and the WebSocket is only
// tried as an upgrade, which never holds up a connect. socket.io-client
// otherwise reconnects forever (1-5 s backoff).
const WEBSOCKET_OK_KEY = 'classroom-widgets:student-websocket-ok';
// Leaves the join form's 15 s deadline at least 9.5 s for polling after a
// hung WebSocket (4 s plus up to 1.5 s of reconnect backoff).
const WEBSOCKET_FIRST_TIMEOUT_MS = 4000;
const DEFAULT_TIMEOUT_MS = 20000;

const readWebsocketOk = (): boolean => {
  try {
    return localStorage.getItem(WEBSOCKET_OK_KEY) === '1';
  } catch {
    return false;
  }
};

let websocketOk = readWebsocketOk();

const websocketFirstOptions = {
  transports: ['websocket', 'polling'],
  tryAllTransports: true,
  timeout: WEBSOCKET_FIRST_TIMEOUT_MS,
};
const pollingFirstOptions = {
  transports: ['polling', 'websocket'],
  tryAllTransports: false,
  timeout: DEFAULT_TIMEOUT_MS,
};

// Remembers the outcome for this device and applies it to this socket's
// later reconnects.
const rememberWebsocket = (manager: Manager, ok: boolean) => {
  websocketOk = ok;
  try {
    if (ok) localStorage.setItem(WEBSOCKET_OK_KEY, '1');
    else localStorage.removeItem(WEBSOCKET_OK_KEY);
  } catch {
    // Storage blocked: remember for this page only.
  }
  const options = ok ? websocketFirstOptions : pollingFirstOptions;
  manager.opts.transports = options.transports;
  manager.opts.tryAllTransports = options.tryAllTransports;
  manager.timeout(options.timeout);
};

export const getSocket = (): Socket => {
  const socket = io(websocketOk ? websocketFirstOptions : {});
  const manager = socket.io;
  manager.on('open', () => {
    const engine = manager.engine;
    if (engine.transport.name === 'websocket') {
      rememberWebsocket(manager, true);
      return;
    }
    // Started on WebSocket but connected over polling: it was refused.
    if (manager.opts.tryAllTransports) rememberWebsocket(manager, false);
    engine.once('upgrade', () => rememberWebsocket(manager, true));
  });
  socket.on('connect_error', (error) => {
    // A WebSocket-first attempt that timed out: the WebSocket hangs here.
    if (error.message === 'timeout' && manager.opts.tryAllTransports) rememberWebsocket(manager, false);
  });
  return socket;
};
