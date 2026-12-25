const fs = require('fs');
const path = require('path');

// Writes each generated file under root whose contents changed. With --check it
// writes nothing, and exits 1 listing the stale files after staleMessage.
function writeGeneratedFiles(root, contents, staleMessage) {
  const check = process.argv.includes('--check');
  const stale = [];
  for (const [relative, content] of Object.entries(contents)) {
    const file = path.join(root, relative);
    // A Windows checkout with core.autocrlf turns LF into CRLF; that is not a change.
    const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : null;
    if (current === content) continue;
    if (check) {
      stale.push(relative);
    } else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
      console.log(`Wrote ${relative}`);
    }
  }
  if (stale.length > 0) {
    console.error(`${staleMessage}:\n  ${stale.join('\n  ')}`);
    process.exit(1);
  }
}

module.exports = { writeGeneratedFiles };
