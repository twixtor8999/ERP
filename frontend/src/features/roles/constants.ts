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

const SUBTAB_PARENT_HREFS = new Set(["/orders", "/vehicles", "/inventory"]);

export interface AssignableScreenAction {
  code: string;
  title: string;
}

export interface AssignableScreenChild {
  code: string;
  title: string;
  href: string;
  actions?: AssignableScreenAction[];
}

export const PACKING_ACTION_CODES = {
  MOVE_TO_INVOICE: "action:/orders?tab=packing:move_to_invoice",
  CANCEL_ORDER: "action:/orders?tab=packing:cancel_order",
  PRINT_DUPLICATE: "action:/orders?tab=packing:print_duplicate",
} as const;

export const INVOICE_ACTION_CODES = {
  BACK_TO_PACKING: "action:/orders?tab=invoice:back_to_packing",
  PRINT_AND_DISPATCH: "action:/orders?tab=invoice:print_and_dispatch",
} as const;

export const DISPATCH_ACTION_CODES = {
  DUPLICATE_PRINT: "action:/orders?tab=dispatch:duplicate_print",
  MOVE_TO_DELIVERY: "action:/orders?tab=dispatch:move_to_delivery",
} as const;

export const DELIVERY_ACTION_CODES = {
  BACK_TO_DISPATCH: "action:/orders?tab=delivery:back_to_dispatch",
  DUPLICATE_PRINT: "action:/orders?tab=delivery:duplicate_print",
  MARK_DELIVERED: "action:/orders?tab=delivery:mark_delivered",
  PAYMENT: "action:/orders?tab=delivery:payment",
} as const;

const CHILD_ACTIONS_BY_HREF: Record<string, AssignableScreenAction[]> = {
  "/orders?tab=packing": [
    { code: PACKING_ACTION_CODES.MOVE_TO_INVOICE, title: "Move to Invoice" },
    { code: PACKING_ACTION_CODES.CANCEL_ORDER, title: "Cancel Order" },
    { code: PACKING_ACTION_CODES.PRINT_DUPLICATE, title: "Print / Duplicate" },
  ],
  "/orders?tab=invoice": [
    { code: INVOICE_ACTION_CODES.BACK_TO_PACKING, title: "Back to Packing" },
    { code: INVOICE_ACTION_CODES.PRINT_AND_DISPATCH, title: "Print & Dispatch" },
  ],
  "/orders?tab=dispatch": [
    { code: DISPATCH_ACTION_CODES.DUPLICATE_PRINT, title: "Duplicate Print" },
    { code: DISPATCH_ACTION_CODES.MOVE_TO_DELIVERY, title: "Move to Delivery" },
  ],
  "/orders?tab=delivery": [
    { code: DELIVERY_ACTION_CODES.BACK_TO_DISPATCH, title: "Back to Dispatch" },
    { code: DELIVERY_ACTION_CODES.DUPLICATE_PRINT, title: "Duplicate Print" },
    { code: DELIVERY_ACTION_CODES.MARK_DELIVERED, title: "Mark Delivered" },
    { code: DELIVERY_ACTION_CODES.PAYMENT, title: "Payment" },
  ],
};

export interface AssignableScreen {
  code: string;
  title: string;
  href: string;
  children?: AssignableScreenChild[];
}

export const ASSIGNABLE_SCREENS: AssignableScreen[] = navigationItems.map((item) => {
  const base: AssignableScreen = {
    code: `screen:${item.href}`,
    title: item.title,
    href: item.href,
  };
  if (SUBTAB_PARENT_HREFS.has(item.href) && item.children?.length) {
    base.children = item.children.map((child) => ({
      code: `screen:${child.href}`,
      title: child.title,
      href: child.href,
      actions: CHILD_ACTIONS_BY_HREF[child.href],
    }));
  }
  return base;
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
