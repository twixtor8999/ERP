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

export const VEHICLE_ACTION_CODES = {
  ADD_VEHICLE: "action:/vehicles?tab=new:add_vehicle",
  EDIT_VEHICLE: "action:/vehicles?tab=list:edit_vehicle",
  TRIPS_EDIT: "action:/vehicles?tab=trips:edit_trip",
  TRIPS_PRINT: "action:/vehicles?tab=trips:print_trip_sheet",
  TRIPS_EXPORT: "action:/vehicles?tab=trips:export",
  CREATE_TRIP: "action:/vehicles?tab=create-trip:create_trip",
  SAVE_DIESEL_RATE: "action:/vehicles?tab=diesel:save_diesel_rate",
} as const;

export const INVENTORY_ACTION_CODES = {
  MOVEMENT_EXPORT: "action:/inventory?tab=movement:export",
  REALTIME_SAVE_ADJUSTMENT: "action:/inventory?tab=realtime:save_adjustment",
  REALTIME_EXPORT: "action:/inventory?tab=realtime:export",
  AUDIT_SUBMIT: "action:/inventory?tab=audit:submit_audit",
  AUDIT_REPORT_EXPORT: "action:/inventory?tab=report:export_excel",
  PHYSICAL_APPROVE: "action:/inventory?tab=physical:approve_audit",
  LIVESALES_EXPORT: "action:/inventory?tab=livesales:export",
  SUPER_AUDIT_APPROVE: "action:/super-stock-audit:approve_closing_stock",
  SUPER_AUDIT_EXPORT: "action:/super-stock-audit:export",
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
  "/vehicles?tab=new": [
    { code: VEHICLE_ACTION_CODES.ADD_VEHICLE, title: "Add Vehicle" },
  ],
  "/vehicles?tab=list": [
    { code: VEHICLE_ACTION_CODES.EDIT_VEHICLE, title: "Edit Vehicle" },
  ],
  "/vehicles?tab=trips": [
    { code: VEHICLE_ACTION_CODES.TRIPS_EDIT, title: "Edit Trip" },
    { code: VEHICLE_ACTION_CODES.TRIPS_PRINT, title: "Print Trip Sheet" },
    { code: VEHICLE_ACTION_CODES.TRIPS_EXPORT, title: "Export" },
  ],
  "/vehicles?tab=create-trip": [
    { code: VEHICLE_ACTION_CODES.CREATE_TRIP, title: "Create Trip & Dispatch" },
  ],
  "/vehicles?tab=diesel": [
    { code: VEHICLE_ACTION_CODES.SAVE_DIESEL_RATE, title: "Save Diesel Rate" },
  ],
  "/inventory?tab=movement": [
    { code: INVENTORY_ACTION_CODES.MOVEMENT_EXPORT, title: "Export" },
  ],
  "/inventory?tab=realtime": [
    { code: INVENTORY_ACTION_CODES.REALTIME_SAVE_ADJUSTMENT, title: "Save Adjustment" },
    { code: INVENTORY_ACTION_CODES.REALTIME_EXPORT, title: "Export" },
  ],
  "/inventory?tab=audit": [
    { code: INVENTORY_ACTION_CODES.AUDIT_SUBMIT, title: "Submit Audit" },
  ],
  "/inventory?tab=report": [
    { code: INVENTORY_ACTION_CODES.AUDIT_REPORT_EXPORT, title: "Export Excel" },
  ],
  "/inventory?tab=physical": [
    { code: INVENTORY_ACTION_CODES.PHYSICAL_APPROVE, title: "Approve Stock Audit" },
  ],
  "/inventory?tab=livesales": [
    { code: INVENTORY_ACTION_CODES.LIVESALES_EXPORT, title: "Export" },
  ],
  "/super-stock-audit": [
    { code: INVENTORY_ACTION_CODES.SUPER_AUDIT_APPROVE, title: "Approve as Closing Stock" },
    { code: INVENTORY_ACTION_CODES.SUPER_AUDIT_EXPORT, title: "Export" },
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
  if (item.children?.length) {
    const validChildren = item.children.filter((c) => c.href && !c.href.startsWith("#"));
    if (validChildren.length > 0) {
      base.children = validChildren.map((child) => ({
        code: `screen:${child.href}`,
        title: child.title,
        href: child.href,
        actions: CHILD_ACTIONS_BY_HREF[child.href],
      }));
    }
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
