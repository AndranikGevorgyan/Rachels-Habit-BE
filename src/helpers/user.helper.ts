import { UserWithRole } from '../interfaces/repositories/auth.repository.interface';

export function sanitizeUser(user: UserWithRole): Omit<UserWithRole, 'password'> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { password, ...rest } = user;
  return rest;
}
