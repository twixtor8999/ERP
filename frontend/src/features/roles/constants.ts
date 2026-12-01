import { navigationItems } from "@/config/navigation.config";

export interface AssignedUserSummary {
  id: string;
  full_name: string;
  phone?: string | null;
  email?: string | null;
  is_active: boolean;
}

export interface RoleItem {
  id: string;
  name: string;
  slug: string;
  description: string;
  is_system: boolean;
  user_count: number;
  assigned_users?: AssignedUserSummary[];
  permission_count: number;
  screen_permissions?: string[];
}

export const ASSIGNABLE_SCREENS = navigationItems.flatMap((item) => {
  if (item.href === "/orders" && item.children?.length) {
    return [
      {
        code: `screen:${item.href}`,
        title: `${item.title} (All Tabs)`,
        href: item.href,
      },
      ...item.children.map((child) => ({
        code: `screen:${child.href}`,
        title: `${item.title}: ${child.title}`,
        href: child.href,
      })),
    ];
  }
  return [
    {
      code: `screen:${item.href}`,
      title: item.title,
      href: item.href,
    },
  ];
});

let _rolesMemCache: { orgId: string; roles: RoleItem[]; ts: number } | null = null;

export function getCachedRoles(orgId: string): RoleItem[] | null {
  if (_rolesMemCache && _rolesMemCache.orgId === orgId) {
    return _rolesMemCache.roles;
  }
  return null;
}

export function setCachedRoles(orgId: string, roles: RoleItem[]): void {
  _rolesMemCache = { orgId, roles, ts: Date.now() };
}

export function clearCachedRoles(): void {
  _rolesMemCache = null;
}
