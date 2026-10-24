import { UserWithRole } from '../entities/user.entity';
import { sanitizeUser } from '../helpers/user.helper';

export type SanitizedUserWithRole = Omit<UserWithRole, 'password'>;

/**
 * Response mapper for standard admin user endpoints (`/api/v1/users`, `/api/v1/users/:id`).
 * Kept identical to current frontend expectations; modify here when `/users` response diverges.
 */
export function mapToAdminUserResponse(
  user: UserWithRole | SanitizedUserWithRole,
): SanitizedUserWithRole {
  return 'password' in user ? sanitizeUser(user) : user;
}

/**
 * Response mapper for `/api/v1/users/admin-add`.
 * Decoupled from `mapToAdminUserResponse` so `/admin-add` can evolve its response shape independently.
 */
export function mapToAdminAddedUserResponse(
  user: UserWithRole | SanitizedUserWithRole,
): SanitizedUserWithRole {
  return 'password' in user ? sanitizeUser(user) : user;
}

/**
 * Response mapper for role-scoped user endpoints (`/api/v1/users/role/:roleName`).
 * Decoupled so role-specific user responses can evolve independently.
 */
export function mapToRoleScopedUserResponse(
  user: UserWithRole | SanitizedUserWithRole,
): SanitizedUserWithRole {
  return 'password' in user ? sanitizeUser(user) : user;
}

/**
 * Response mapper for authenticated self-profile endpoints (`/api/v1/users/me`).
 * Decoupled so customer/staff self-profile responses can evolve independently.
 */
export function mapToMyProfileResponse(
  user: UserWithRole | SanitizedUserWithRole,
): SanitizedUserWithRole {
  return 'password' in user ? sanitizeUser(user) : user;
}
