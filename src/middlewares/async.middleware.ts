/* eslint-disable @typescript-eslint/no-explicit-any */
import { Request, Response, NextFunction, RequestHandler } from 'express';

export const catchAsync = (
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fn: (
    req: Request<any, any, any, any, any>,
    res: Response<any, any>,
    next: NextFunction,
  ) => Promise<any>,
): RequestHandler => {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
};
