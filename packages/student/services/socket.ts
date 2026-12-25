import { io, Socket } from 'socket.io-client';

// Start on polling and upgrade, as socket.io-client does by default, until a
// WebSocket has worked on this device. From then on, start on WebSocket: one
// upgrade request per connect instead of about five polling requests through
// the backend Worker and the container.
//
// A WebSocket-first attempt must reach the Socket.IO namespace connect within
// 4 s. If the WebSocket is refused, hangs, or closes, errors or stalls after
// the Engine.IO handshake, the device forgets it and this socket reconnects on
// polling with the default 20 s timeout, never falling back to the WebSocket
// mid-connect. An opening that fails fast on both transports before the
// handshake (refused, or the device is offline) only switches this socket to
// polling: the device keeps the WebSocket, so an outage does not cost a
// healthy device its preference. A WebSocket is only learned again from an
// upgrade that finishes within 3 s of the connection opening, so a slow one is
// not retried on every connect. socket.io-client otherwise reconnects forever
// (1-5 s backoff).
const WEBSOCKET_OK_KEY = 'classroom-widgets:student-websocket-ok';
// Leaves the join form's 15 s deadline at least 9.5 s for polling after a
// failed WebSocket attempt (4 s plus up to 1.5 s of reconnect backoff).
const WEBSOCKET_FIRST_DEADLINE_MS = 4000;
const QUICK_UPGRADE_MS = 3000;
const DEFAULT_TIMEOUT_MS = 20000;

const readWebsocketOk = (): boolean => {
  try {
    return localStorage.getItem(WEBSOCKET_OK_KEY) === '1';
  } catch {
    return false;
  }
};

let websocketOk = readWebsocketOk();

const storeWebsocketOk = (ok: boolean) => {
  websocketOk = ok;
  try {
    if (ok) localStorage.setItem(WEBSOCKET_OK_KEY, '1');
    else localStorage.removeItem(WEBSOCKET_OK_KEY);
  } catch {
    // Storage blocked: remember for this page only.
  }
};

// A new object every call: socket.io-client keeps the options object it is
// given and the code below changes it.
const connectOptions = (websocketFirst: boolean) => websocketFirst
  ? { transports: ['websocket', 'polling'], tryAllTransports: true, timeout: WEBSOCKET_FIRST_DEADLINE_MS }
  : { transports: ['polling', 'websocket'], tryAllTransports: false, timeout: DEFAULT_TIMEOUT_MS };

export const getSocket = (): Socket => {
  let websocketFirst = websocketOk;
  const socket = io(websocketFirst ? connectOptions(true) : {});
  const manager = socket.io;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  // Per connection attempt
  let handshaken = false;
  let namespaceConnected = false;
  let quickUpgrade = false;

  // Applies to this socket's later reconnects.
  const useWebsocketFirst = (ok: boolean) => {
    websocketFirst = ok;
    Object.assign(manager.opts, connectOptions(ok));
    manager.timeout(manager.opts.timeout as number);
  };
  const forgetWebsocket = () => {
    clearTimeout(deadline);
    storeWebsocketOk(false);
    useWebsocketFirst(false);
  };
  const learnWebsocket = () => {
    if (websocketFirst || !quickUpgrade || !namespaceConnected) return;
    storeWebsocketOk(true);
    useWebsocketFirst(true);
  };
  const startAttempt = () => {
    handshaken = false;
    namespaceConnected = false;
    quickUpgrade = false;
    clearTimeout(deadline);
    if (!websocketFirst) return;
    deadline = setTimeout(() => {
      forgetWebsocket();
      // Stalled after the Engine.IO handshake: close it so the reconnect starts
      // on polling. Before the handshake, the manager's own timeout does this.
      if (manager.engine?.readyState === 'open') manager.engine.close();
    }, WEBSOCKET_FIRST_DEADLINE_MS);
  };

  startAttempt();
  manager.on('reconnect_attempt', startAttempt);
  manager.on('open', () => {
    handshaken = true;
    const engine = manager.engine;
    // Started on WebSocket but opened over polling: the WebSocket was refused.
    if (websocketFirst && engine.transport.name !== 'websocket') forgetWebsocket();
    const openedAt = Date.now();
    engine.once('upgrade', () => {
      quickUpgrade = Date.now() - openedAt <= QUICK_UPGRADE_MS;
      learnWebsocket();
    });
  });
  // An opening that failed before the Engine.IO handshake ends in `error`, not
  // `close`. A timeout means the WebSocket hangs here. An error after the
  // handshake but before the namespace connect means the WebSocket was reached
  // and then broke (an invalid frame or an error from a proxy).
  manager.on('error', (error) => {
    if (!websocketFirst || namespaceConnected) return;
    if (error.message === 'timeout' || handshaken) {
      forgetWebsocket();
    } else {
      clearTimeout(deadline);
      useWebsocketFirst(false);
    }
  });
  manager.on('close', (reason) => {
    // Leave: socket.close() is not a WebSocket failure.
    if (reason === 'forced close') clearTimeout(deadline);
    // Closed before the namespace connect: the WebSocket does not work here.
    else if (websocketFirst && !namespaceConnected) forgetWebsocket();
  });
  socket.on('connect', () => {
    namespaceConnected = true;
    clearTimeout(deadline);
    if (websocketFirst) storeWebsocketOk(true);
    else learnWebsocket();
  });
  return socket;
};
