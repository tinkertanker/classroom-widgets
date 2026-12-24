const fs = require('fs');
const path = require('path');
const util = require('util');

class Logger {
  constructor() {
    this.options = {
      level: process.env.LOG_LEVEL || 'info',
      writeToFile: process.env.NODE_ENV === 'production',
      logDir: path.join(__dirname, '../../logs'),
      maxFileSize: 10 * 1024 * 1024, // 10MB
      rotationCheckIntervalMs: 60 * 1000
    };

    this.levels = {
      error: 0,
      warn: 1,
      info: 2,
      debug: 3
    };

    this.colors = {
      error: '\x1b[31m', // Red
      warn: '\x1b[33m',  // Yellow
      info: '\x1b[36m',  // Cyan
      debug: '\x1b[90m', // Gray
      reset: '\x1b[0m'
    };

    this.lastRotationCheck = new Map();

    if (this.options.writeToFile) {
      this.ensureLogDirectory();
    }
  }

  ensureLogDirectory() {
    if (!fs.existsSync(this.options.logDir)) {
      fs.mkdirSync(this.options.logDir, { recursive: true });
    }
  }

  getLogFilePath(level) {
    const date = new Date().toISOString().split('T')[0];
    return path.join(this.options.logDir, `${level}-${date}.log`);
  }

  formatMessage(level, message, meta = {}) {
    const timestamp = new Date().toISOString();
    const formattedMeta = Object.keys(meta).length > 0 
      ? ` ${util.inspect(meta, { depth: 3, colors: false })}` 
      : '';
    
    return `[${timestamp}] [${level.toUpperCase()}] ${message}${formattedMeta}`;
  }

  /**
   * Write to file (async; rotation check throttled to avoid per-log fs.stat).
   */
  writeToFile(level, formattedMessage) {
    if (!this.options.writeToFile) return;

    const logFile = this.getLogFilePath(level);

    const appendMessage = () => {
      fs.appendFile(logFile, formattedMessage + '\n', (error) => {
        if (error) {
          console.error(`Failed to write log file ${logFile}:`, error.message);
        }
      });
    };

    const now = Date.now();
    const lastCheck = this.lastRotationCheck.get(level) || 0;
    if (now - lastCheck < this.options.rotationCheckIntervalMs) {
      appendMessage();
      return;
    }

    this.lastRotationCheck.set(level, now);

    fs.stat(logFile, (statError, stats) => {
      if (statError || !stats) {
        appendMessage();
        return;
      }

      if (stats.size <= this.options.maxFileSize) {
        appendMessage();
        return;
      }

      const archiveFile = logFile.replace('.log', `-${Date.now()}.log`);
      fs.rename(logFile, archiveFile, (renameError) => {
        if (renameError && renameError.code !== 'ENOENT') {
          console.error(`Failed to rotate log file ${logFile}:`, renameError.message);
        }
        appendMessage();
      });
    });
  }

  log(level, message, meta = {}) {
    if (this.levels[level] > this.levels[this.options.level]) {
      return;
    }

    const formattedMessage = this.formatMessage(level, message, meta);

    if (process.env.NODE_ENV !== 'production') {
      const color = this.colors[level] || this.colors.reset;
      console.log(`${color}${formattedMessage}${this.colors.reset}`);
    } else {
      console.log(formattedMessage);
    }

    this.writeToFile(level, formattedMessage);
  }

  error(message, meta) {
    this.log('error', message, meta);
  }

  warn(message, meta) {
    this.log('warn', message, meta);
  }

  info(message, meta) {
    this.log('info', message, meta);
  }

  debug(message, meta) {
    this.log('debug', message, meta);
  }
}

const logger = new Logger();

module.exports = {
  logger
};