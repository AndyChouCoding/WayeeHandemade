/**
 * Admin roles, ordered from most to least privileged. Each user holds exactly one role.
 */
export const ROLES = ['owner', 'admin', 'editor', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

/**
 * Permission registry. Each module lists its actions and the least privileged role
 * allowed to perform each one; every role above it gets it too. A permission is
 * `module:action`. To add a module, add one entry here — see docs/rbac.md.
 */
export const PERMISSION_REGISTRY = {
  studio: { read: 'viewer', update: 'admin' },
  member: { read: 'viewer', manage: 'admin' },
  audit: { read: 'admin' },
  content: { read: 'viewer', write: 'editor', publish: 'admin' },
  settings: { read: 'viewer', write: 'admin' },
  'booking-service': { read: 'viewer', write: 'admin' },
  staff: { read: 'viewer', write: 'admin' },
  schedule: { read: 'viewer', write: 'editor' },
  booking: { read: 'viewer', write: 'editor' },
  customer: { read: 'viewer', write: 'editor' },
  // Online payments are read with their booking (booking:read); refunds move money.
  payment: { refund: 'admin' },
} as const satisfies Record<string, Record<string, Role>>;

type Registry = typeof PERMISSION_REGISTRY;
export type PermissionModule = keyof Registry;
export type Permission = { [M in PermissionModule]: `${M}:${keyof Registry[M] & string}` }[PermissionModule];

export const PERMISSIONS: readonly Permission[] = Object.entries(PERMISSION_REGISTRY).flatMap(([module, actions]) =>
  Object.keys(actions).map((action) => `${module}:${action}` as Permission),
);

/** The least privileged role that holds a permission. */
export function minimumRole(permission: Permission): Role {
  const [module, action] = permission.split(':') as [PermissionModule, string];
  return (PERMISSION_REGISTRY[module] as Record<string, Role>)[action]!;
}

/** Higher is more privileged. */
const rank = (role: Role) => ROLES.length - ROLES.indexOf(role);

export function hasPermission(role: Role, permission: Permission): boolean {
  return rank(role) >= rank(minimumRole(permission));
}

const rolePermissions = {} as Record<Role, ReadonlySet<Permission>>;
for (const role of ROLES) rolePermissions[role] = new Set(PERMISSIONS.filter((p) => hasPermission(role, p)));
export const ROLE_PERMISSIONS: Readonly<Record<Role, ReadonlySet<Permission>>> = rolePermissions;

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export function isPermission(value: unknown): value is Permission {
  return typeof value === 'string' && (PERMISSIONS as readonly string[]).includes(value);
}

/**
 * Which roles each role may manage: owner > admin > editor / viewer. Nobody manages the owner
 * role from the admin UI (the owner is created with `npm run admin:create`). Members also never
 * change their own membership (enforced by the API).
 */
const MANAGEABLE_ROLES: Readonly<Record<Role, readonly Role[]>> = {
  owner: ['admin', 'editor', 'viewer'],
  admin: ['editor', 'viewer'],
  editor: [],
  viewer: [],
};

/** Whether `actor` may assign `target` to someone (or change or remove someone who holds `target`). */
export function canManageRole(actor: Role, target: Role): boolean {
  return MANAGEABLE_ROLES[actor].includes(target);
}
