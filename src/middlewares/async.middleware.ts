import { Request, Response, NextFunction, RequestHandler } from 'express';

export const catchAsync = <P, ResBody, ReqBody, ReqQuery>(
  fn: (
    req: Request<P, ResBody, ReqBody, ReqQuery>,
    res: Response<ResBody>,
    next: NextFunction,
  ) => Promise<unknown>,
): RequestHandler => {
  return (req, res, next) => {
    fn(req as unknown as Request<P, ResBody, ReqBody, ReqQuery>, res, next).catch(next);
  };
};
