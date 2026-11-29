import type { User } from '../../users/domain/user';

export type AuditActor = Pick<User, 'id' | 'role'> &
  Partial<Pick<User, 'fullName' | 'firstName' | 'username' | 'email'>>;
