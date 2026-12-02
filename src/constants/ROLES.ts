/**
 * Role constants for user role-based access control.
 * Used to determine user permissions and navigation access.
 */
export const ADMIN_ROLES: readonly string[] = ['admin'] as const;
export const SUPERVISOR_ROLES: readonly string[] = ['tenant_admin'] as const;
export const REPORT_MANAGER_ROLES: readonly string[] = ['report_manager'] as const;
export const LC_ROLES: readonly string[] = ['session_manager','org_admin'] as const;
export const MENTOR_ROLES: readonly string[] = ['mentor'] as const;
export const PARTICIPANT_ROLES: readonly string[] = ['user'] as const;
// Role titles sent by the API (not the names shown on screen)
export type RoleTitle = 'admin' | 'tenant_admin' | 'org_admin' | 'mentor' | 'report_manager' | 'user';
// Role titles that get Organisation / Position / Employee ID fields in Create/Edit User
export const ORG_DETAIL_ROLES: readonly string[] = ['supervisor', 'org_admin', 'tenant_admin', 'admin', 'mentor', 'report_manager'] as const;

export const ROLE_NAMES = {
  ADMIN: 'admin',
  LC: 'org_admin',
  SESSION_MANAGER: 'Session Manager',
  ORG_ADMIN: 'org_admin',
  PARTICIPANT: 'Participant',
  USER: 'user',
}

// Display names for role titles
export const ROLE_DISPLAY_LABELS: Record<string, string> = {
  admin: 'Admin',
  tenant_admin: 'Supervisor',
  report_manager: 'Report Manager',
  // Old LC role name renamed to Coach on screen
  org_admin: 'Coach',
  mentor: 'Support Provider',
  user: 'Participant',
};

// User-service APIs (user-role/list, user list/profile) still send "Linkage Champion"; renamed to "Coach" on screen only
const ROLE_LABEL_RENAMES: Record<string, string> = {
  'linkage champion': 'Coach',
};
export const getRoleDisplayLabel = (label?: string | null): string =>
  (label && ROLE_LABEL_RENAMES[label.trim().toLowerCase()]) || label || '';

// Entity Type
export const ENTITY_TYPE = {
  PARTICIPANT: 'participant',
}
