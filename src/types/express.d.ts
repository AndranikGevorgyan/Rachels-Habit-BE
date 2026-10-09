declare namespace Express {
  export interface Request {
    user?: {
      id: string;
      role: string;
      permissions?: string[];
      email?: string;
    };
  }
}
