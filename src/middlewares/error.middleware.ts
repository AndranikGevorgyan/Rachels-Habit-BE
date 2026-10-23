import { ErrorRequestHandler } from 'express';
import { AppError, ValidationError } from '../shared/errors/app-error';
import { ZodError } from 'zod';
import { logger } from '../shared/logger';
import { env } from '../config/env';

import multer from 'multer';

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  // Handle Multer upload errors
  if (err instanceof multer.MulterError) {
    res.status(400).json({
      status: 'error',
      message:
        err.code === 'LIMIT_FILE_SIZE'
          ? 'File too large. Maximum allowed file size is 25MB.'
          : err.message,
    });
    return;
  }

  // Handle JSON parsing errors from body-parser
  if (err instanceof SyntaxError && 'status' in err && err.status === 400 && 'body' in err) {
    res.status(400).json({
      status: 'error',
      message: 'Invalid JSON payload passed.',
      ...(env.NODE_ENV !== 'production' && { detail: err.message }),
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      status: 'error',
      message: 'Validation failed',
      errors: err.errors,
    });
    return;
  }
  if (err instanceof AppError) {
    const errorResponse: Record<string, unknown> = {
      status: 'error',
      message: err.message,
    };

    if ('code' in err) {
      errorResponse.code = (err as Record<string, unknown>).code;
    }
    if ('data' in err) {
      errorResponse.data = (err as Record<string, unknown>).data;
    }

    if (err instanceof ValidationError) {
      errorResponse.errors = err.errors;
    }

    res.status(err.statusCode).json(errorResponse);
    return;
  }

  // Log unexpected errors
  logger.error(`💥 Unexpected Error: ${(err as Error).message}`, { stack: err.stack });

  res.status(500).json({
    status: 'error',
    message:
      env.NODE_ENV === 'production' ? 'Internal server error occurred' : (err as Error).message,
    ...(env.NODE_ENV !== 'production' && { stack: err.stack }),
  });
};
