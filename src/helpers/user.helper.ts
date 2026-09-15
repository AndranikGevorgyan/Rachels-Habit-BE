import { UserWithRole } from '../interfaces/repositories/auth.repository.interface';

export function sanitizeUser(user: UserWithRole): Omit<UserWithRole, 'password'> {
  const { password, ...rest } = user;
  return rest;
}
