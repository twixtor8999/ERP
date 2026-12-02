import { navigationItems, type NavItem } from "@/config/navigation.config";

export interface ScreenAccessUser {
  role?: string | null;
  permissions?: string[] | null;
  dashboardRoute?: string | null;
}

const WILDCARD_ADMIN_ROLES = new Set([
  "super_admin",
  "business_owner",
  "org_admin",
]);

/**
 * Alias routes that belong to a parent navigation screen permission.
 */
const SCREEN_ROUTE_ALIASES: Record<string, string[]> = {
  "/inventory": ["/super-stock-audit"],
  "/settlements": ["/denomination-report", "/settlement"],
  "/pos": ["/place-order", "/billing"],
  "/callings": ["/crm?view=callings"],
  "/profile": ["/my-profile"],
};

export function normalizeRoleSlug(role?: string | null): string {
  return (role || "")
    .trim()
    .toLowerCase()
    .replace(/[-\s/]+/g, "_");
}

export function isWildcardAdmin(user?: ScreenAccessUser | null): boolean {
  if (!user) return false;
  const perms = user.permissions || [];
  if (perms.includes("*")) return true;
  return WILDCARD_ADMIN_ROLES.has(normalizeRoleSlug(user.role));
}

export function isCrmOnlyRole(user?: ScreenAccessUser | null): boolean {
  if (!user) return false;
  const role = normalizeRoleSlug(user.role);
  return role.includes("crm") || role.includes("telecaller");
}

export function isDeliveryRole(user?: ScreenAccessUser | null): boolean {
  if (!user) return false;
  const role = normalizeRoleSlug(user.role);
  return role.includes("delivery") || role.includes("driver");
}

export function getGrantedScreenRoutes(user?: ScreenAccessUser | null): string[] {
  if (!user) return [];
  const perms = user.permissions || [];
  const routes: string[] = [];
  for (const perm of perms) {
    if (typeof perm === "string" && perm.startsWith("screen:")) {
      const route = perm.slice("screen:".length).trim();
      if (route && !routes.includes(route)) {
        routes.push(route);
      }
    }
  }
  return routes;
}

/**
 * Fail-closed navigation filter.
 * - Wildcard admins (`*`, `super_admin`, `business_owner`, `org_admin`) see all items.
 * - CRM-only users never see admin navigation items.
 * - All other roles strictly see ONLY items explicitly granted via `screen:*` permissions.
 *   If they have 0 `screen:*` permissions, returns `[]` (never falls back to all items).
 */
export function getAllowedNavItems(
  user?: ScreenAccessUser | null,
  items: NavItem[] = navigationItems
): NavItem[] {
  if (!user) return [];
  if (isCrmOnlyRole(user)) return [];
  if (isWildcardAdmin(user)) return items;

  const grantedRoutes = getGrantedScreenRoutes(user);
  if (grantedRoutes.length === 0) {
    return [];
  }

  return items
    .map((item) => {
      if (grantedRoutes.includes(item.href)) {
        return item;
      }
      if (item.children?.length) {
        const allowedChildren = item.children.filter((c) =>
          grantedRoutes.includes(c.href)
        );
        if (allowedChildren.length > 0) {
          return { ...item, children: allowedChildren };
        }
      }
      return null;
    })
    .filter((item): item is NavItem => item !== null);
}

/**
 * Returns `null` when the user has full access to all tabs under `basePath`
 * (wildcard admin or `screen:<basePath>`), or the list of specifically granted
 * tab keys (e.g. `["delivery"]`) when restricted to sub-tabs.
 */
export function getAllowedSubTabs(
  user?: ScreenAccessUser | null,
  basePath: string = "/orders"
): string[] | null {
  if (!user) return [];
  if (isWildcardAdmin(user)) return null;

  const grantedRoutes = getGrantedScreenRoutes(user);
  if (grantedRoutes.includes(basePath)) {
    return null;
  }

  const prefix = `${basePath}?tab=`;
  const tabs: string[] = [];
  for (const route of grantedRoutes) {
    if (route.startsWith(prefix)) {
      const tab = route.slice(prefix.length).trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
      if (tab && !tabs.includes(tab)) {
        tabs.push(tab);
      }
    }
  }
  return tabs;
}

export function getAllowedOrdersTabs(
  user?: ScreenAccessUser | null
): string[] | null {
  return getAllowedSubTabs(user, "/orders");
}

export function hasVisibleSidebar(user?: ScreenAccessUser | null): boolean {
  return getAllowedNavItems(user).length > 0;
}

export function getSafeLandingRoute(user?: ScreenAccessUser | null): string | null {
  if (!user) return "/login";
  if (isCrmOnlyRole(user)) return "/crm";
  if (isWildcardAdmin(user)) return "/home";

  const grantedRoutes = getGrantedScreenRoutes(user);
  if (grantedRoutes.length > 0) {
    return grantedRoutes[0] ?? null;
  }

  if (isDeliveryRole(user)) {
    return "/deliveries";
  }

  return null;
}

function normalizePathname(pathname: string): string {
  const clean = (pathname.split("?")[0] ?? "").trim();
  if (clean.length > 1 && clean.endsWith("/")) {
    return clean.slice(0, -1);
  }
  return clean || "/";
}

function routeMatchesScreen(pathname: string, grantedRoute: string): boolean {
  const target = normalizePathname(pathname);
  const base = normalizePathname(grantedRoute);

  if (target === base) return true;
  if (base !== "/" && target.startsWith(`${base}/`)) return true;

  const aliases = SCREEN_ROUTE_ALIASES[base] || [];
  for (const alias of aliases) {
    const cleanAlias = normalizePathname(alias);
    if (target === cleanAlias || target.startsWith(`${cleanAlias}/`)) {
      return true;
    }
  }

  return false;
}

/**
 * Fail-closed route authorization check.
 * - CRM-only users are strictly confined to `/crm` routes and NEVER allowed into admin routes.
 * - Wildcard admins are allowed on all authenticated routes.
 * - Other roles are allowed ONLY on routes matching their `screen:*` permissions
 *   (or `/deliveries` for delivery roles, and `/profile` when they have at least one granted screen).
 */
export function canAccessRoute(
  user?: ScreenAccessUser | null,
  pathname: string = "/"
): boolean {
  if (!user) return false;
  const target = normalizePathname(pathname);

  if (isCrmOnlyRole(user)) {
    return target === "/crm" || target.startsWith("/crm/");
  }

  if (isWildcardAdmin(user)) {
    return true;
  }

  if (isDeliveryRole(user) && (target === "/deliveries" || target.startsWith("/deliveries/"))) {
    return true;
  }

  const grantedRoutes = getGrantedScreenRoutes(user);
  if (grantedRoutes.length === 0) {
    return false;
  }

  if (target === "/profile" || target === "/my-profile") {
    return true;
  }

  if (target === "/dashboard" || target.startsWith("/dashboard/")) {
    return grantedRoutes.some((r) => r === "/dashboard" || r.startsWith("/dashboard/"));
  }

  return grantedRoutes.some((route) => routeMatchesScreen(target, route));
}

export function hasActionPermission(
  user: ScreenAccessUser | null | undefined,
  actionCode: string
): boolean {
  if (isWildcardAdmin(user)) return true;
  return (user?.permissions || []).includes(actionCode);
}
