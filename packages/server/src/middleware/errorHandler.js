class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

class AuthorizationError extends AppError {
  constructor(message = 'Not authorized') {
    super(message, 403, 'FORBIDDEN');
  }
}

/**
 * Express error handler middleware
 */
const expressErrorHandler = (err, req, res, next) => {
  const { statusCode = 500, message, code = 'INTERNAL_ERROR' } = err;
  
  if (!err.isOperational) {
    logError(err, { 
      method: req.method, 
      url: req.url, 
      ip: req.ip 
    });
  }
  
  res.status(statusCode).json({
    success: false,
    error: {
      message: err.isOperational ? message : 'Internal server error',
      code
    }
  });
};

/**
 * Global uncaught exception handler
 */
const setupGlobalErrorHandlers = () => {
  process.on('uncaughtException', (error) => {
    console.error('Uncaught Exception:', error);
    logError(error, { type: 'uncaughtException' });
    
    setTimeout(() => {
      process.exit(1);
    }, 1000);
  });
  
  process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
    logError(reason instanceof Error ? reason : new Error(String(reason)), { type: 'unhandledRejection' });
  });
};

const logError = (error, context = {}) => {
  const errorLog = {
    timestamp: new Date().toISOString(),
    message: error.message,
    stack: error.stack,
    code: error.code,
    context,
    ...( error.isOperational ? { operational: true } : {})
  };
  
  if (process.env.NODE_ENV === 'production') {
    console.error('Error Log:', JSON.stringify(errorLog));
  } else {
    console.error('Error Log:', errorLog);
  }
};

const asyncHandler = (fn) => {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};

module.exports = {
  AuthorizationError,
  expressErrorHandler,
  setupGlobalErrorHandlers,
  asyncHandler
};