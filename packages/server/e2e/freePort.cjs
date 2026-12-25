// Shared by scripts/run-e2e.js and e2e/stateAccess.cjs: asks the OS for a free
// loopback port.
const net = require('node:net');

module.exports = function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
};
