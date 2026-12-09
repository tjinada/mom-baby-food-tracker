import { Request, Response, NextFunction } from 'express';

export class AppError extends Error {
  statusCode: number;
  isOperational: boolean;

  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = true;

    Error.captureStackTrace(this, this.constructor);
  }
}

// Common error factories
export const BadRequestError = (message: string) => new AppError(message, 400);
export const UnauthorizedError = (message = 'Unauthorized') => new AppError(message, 401);
export const ForbiddenError = (message = 'Forbidden') => new AppError(message, 403);
export const NotFoundError = (message = 'Not found') => new AppError(message, 404);
export const ConflictError = (message: string) => new AppError(message, 409);
export const InternalError = (message = 'Internal server error') => new AppError(message, 500);

export const errorHandler = (
  err: Error | AppError,
  _req: Request,
  res: Response,
  _next: NextFunction
) => {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      status: 'error',
      message: err.message,
    });
  }

  // Handle bad ObjectIds
  if (err.name === 'CastError') {
    return res.status(400).json({ status: 'error', message: 'Invalid id' });
  }

  // Handle mongoose validation errors
  if (err.name === 'ValidationError') {
    return res.status(400).json({
      status: 'error',
      message: 'Validation error',
      errors: err.message,
    });
  }

  // Handle mongoose duplicate key errors
  if (err.name === 'MongoServerError' && (err as { code?: number }).code === 11000) {
    return res.status(409).json({
      status: 'error',
      message: 'Duplicate key error - resource already exists',
    });
  }

  // Log unexpected errors
  console.error('Unexpected error:', err);

  // Don't expose internal errors in production
  const message = process.env.NODE_ENV === 'production' 
    ? 'Internal server error' 
    : err.message;

  return res.status(500).json({
    status: 'error',
    message,
    ...(process.env.NODE_ENV !== 'production' && { stack: err.stack }),
  });
};

// Async handler wrapper to catch promise rejections
export const asyncHandler = (
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
) => {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};
