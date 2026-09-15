import { ErrorRequestHandler } from 'express';
import { AppError, ValidationError } from '../shared/errors/app-error';
import { ZodError } from 'zod';
import { logger } from '../shared/logger';
import { env } from '../config/env';

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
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
      message: (err as Error).message,
    };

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
