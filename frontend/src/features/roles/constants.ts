import { navigationItems } from "@/config/navigation.config";

export interface AssignedUserSummary {
  id: string;
  full_name: string;
  phone?: string | null;
  email?: string | null;
  is_active: boolean;
  branch_ids?: string[];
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

export const SETTLEMENT_ACTION_CODES = {
  SETTLEMENT_EXPORT: "action:/settlements:export",
  SETTLEMENT_SAVE: "action:/settlements:save_settlement",
  DENOMINATION_EXPORT: "action:/denomination-report:export",
  DENOMINATION_COUNT: "action:/denomination-report:count_denomination",
} as const;

export const CUSTOMER_ACTION_CODES = {
  SAVE_CUSTOMER: "action:/customers?tab=new:save_customer",
  LIST_EXPORT: "action:/customers?tab=list:export",
  LIST_DELETE: "action:/customers?tab=list:delete_customer",
  MANAGE_ROUTES: "action:/customers?tab=routes:manage_routes",
} as const;

export const PURCHASE_ACTION_CODES = {
  NEW_PURCHASE: "action:/purchases?tab=list:new_purchase",
  LIST_EXPORT: "action:/purchases?tab=list:export",
  LIST_DELETE: "action:/purchases?tab=list:delete_purchase",
  AUTO_PO_GENERATE: "action:/purchases?tab=autopo:generate_po",
  MANAGE_RETURN: "action:/purchases?tab=returns:manage_return",
  SAVE_VENDOR: "action:/purchases?tab=vendor:save_vendor",
  DELETE_VENDOR: "action:/purchases?tab=vendor:delete_vendor",
} as const;

export const EXPENSE_ACTION_CODES = {
  ADD_EXPENSE: "action:/expenses?tab=expenses:add_expense",
  EXPENSE_EXPORT: "action:/expenses?tab=expenses:export",
  DELETE_EXPENSE: "action:/expenses?tab=expenses:delete_expense",
  INWARD_EXPORT: "action:/expenses?tab=inward:export",
} as const;

export const EMPLOYEE_ACTION_CODES = {
  SAVE_EMPLOYEE: "action:/employees?tab=list:save_employee",
  DELETE_EMPLOYEE: "action:/employees?tab=list:delete_employee",
  LIST_EXPORT: "action:/employees?tab=list:export",
  SAVE_ATTENDANCE: "action:/employees?tab=attendance:save_attendance",
  ATT_LIST_EXPORT: "action:/employees?tab=att-list:export",
  PRINT_SALARY_SLIP: "action:/employees?tab=salary:print_slip",
  SAVE_OFFER_LETTER: "action:/employees?tab=offers:save_letter",
  DELETE_OFFER_LETTER: "action:/employees?tab=offers:delete_letter",
} as const;

export const PRODUCT_ACTION_CODES = {
  SAVE_SKU: "action:/products?tab=list:save_sku",
  DELETE_SKU: "action:/products?tab=list:delete_sku",
  PRINT_BARCODE: "action:/products?tab=list:print_barcode",
  LIST_EXPORT: "action:/products?tab=list:export",
  CREATE_SAVE_SKU: "action:/products?tab=create:save_sku",
  AGING_EXPORT: "action:/products?tab=aging:export",
  MARGIN_EXPORT: "action:/products?tab=margin:export",
  CATEGORIES_EXPORT: "action:/products?tab=categories:export",
} as const;

export const CRM_REPORT_ACTION_CODES = {
  SALES_EXPORT: "action:/crm-report?tab=sales:export",
  ORDER_TOTAL_EXPORT: "action:/crm-report?tab=order-total:export",
  ORDER_STATUS_EXPORT: "action:/crm-report?tab=order-status:export",
  CANCELLED_EXPORT: "action:/crm-report?tab=cancelled:export",
  TEAM_EXPORT: "action:/crm-report?tab=team:export",
} as const;

export const INCENTIVE_ACTION_CODES = {
  SKU_SAVE: "action:/incentives?tab=sku:save",
  SKU_DELETE: "action:/incentives?tab=sku:delete",
  SALES_SAVE: "action:/incentives?tab=sales:save",
  SALES_DELETE: "action:/incentives?tab=sales:delete",
  CUSTOMER_SAVE: "action:/incentives?tab=customer:save",
  CUSTOMER_DELETE: "action:/incentives?tab=customer:delete",
  NEW_CUSTOMER_SAVE: "action:/incentives?tab=new-customer:save",
  NEW_CUSTOMER_DELETE: "action:/incentives?tab=new-customer:delete",
  VILLAGE_SAVE: "action:/incentives?tab=village:save",
  VILLAGE_DELETE: "action:/incentives?tab=village:delete",
  ORDER_SAVE: "action:/incentives?tab=order:save",
  ORDER_DELETE: "action:/incentives?tab=order:delete",
  STATUS_EXPORT: "action:/incentives?tab=status:export",
  REPORT_EXPORT: "action:/incentives?tab=report:export",
  POSTER_PRINT: "action:/incentives?tab=poster:print",
} as const;

export const PNL_ACTION_CODES = {
  PL_EXPORT: "action:/p-and-l?tab=pl:export",
  PLO_EXPORT: "action:/p-and-l?tab=plo:export",
  PLC_EXPORT: "action:/p-and-l?tab=plc:export",
  PLV_EXPORT: "action:/p-and-l?tab=plv:export",
  PLS_SAVE_PARTNER: "action:/p-and-l?tab=pls:save_partner",
  PLS_DELETE_PARTNER: "action:/p-and-l?tab=pls:delete_partner",
  PLS_EXPORT: "action:/p-and-l?tab=pls:export",
  PLI_EXPORT: "action:/p-and-l?tab=pli:export",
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
  "/settlements": [
    { code: SETTLEMENT_ACTION_CODES.SETTLEMENT_EXPORT, title: "Export" },
    { code: SETTLEMENT_ACTION_CODES.SETTLEMENT_SAVE, title: "Save Settlement / Count" },
  ],
  "/denomination-report": [
    { code: SETTLEMENT_ACTION_CODES.DENOMINATION_EXPORT, title: "Export Excel" },
    { code: SETTLEMENT_ACTION_CODES.DENOMINATION_COUNT, title: "Count / Edit Denomination" },
  ],
  "/customers?tab=new": [
    { code: CUSTOMER_ACTION_CODES.SAVE_CUSTOMER, title: "Save Customer" },
  ],
  "/customers?tab=list": [
    { code: CUSTOMER_ACTION_CODES.LIST_EXPORT, title: "Export" },
    { code: CUSTOMER_ACTION_CODES.LIST_DELETE, title: "Delete Customer" },
  ],
  "/customers?tab=routes": [
    { code: CUSTOMER_ACTION_CODES.MANAGE_ROUTES, title: "Create Route / Assign CRM" },
  ],
  "/purchases?tab=list": [
    { code: PURCHASE_ACTION_CODES.NEW_PURCHASE, title: "New Purchase" },
    { code: PURCHASE_ACTION_CODES.LIST_EXPORT, title: "Export" },
    { code: PURCHASE_ACTION_CODES.LIST_DELETE, title: "Delete Purchase" },
  ],
  "/purchases?tab=autopo": [
    { code: PURCHASE_ACTION_CODES.AUTO_PO_GENERATE, title: "Generate Auto PO" },
  ],
  "/purchases?tab=returns": [
    { code: PURCHASE_ACTION_CODES.MANAGE_RETURN, title: "Create / Approve Return" },
  ],
  "/purchases?tab=vendor": [
    { code: PURCHASE_ACTION_CODES.SAVE_VENDOR, title: "Add / Edit Vendor" },
    { code: PURCHASE_ACTION_CODES.DELETE_VENDOR, title: "Delete Vendor" },
  ],
  "/expenses?tab=expenses": [
    { code: EXPENSE_ACTION_CODES.ADD_EXPENSE, title: "Add Expense" },
    { code: EXPENSE_ACTION_CODES.EXPENSE_EXPORT, title: "Export" },
    { code: EXPENSE_ACTION_CODES.DELETE_EXPENSE, title: "Delete Expense" },
  ],
  "/expenses?tab=inward": [
    { code: EXPENSE_ACTION_CODES.INWARD_EXPORT, title: "Export" },
  ],
  "/employees?tab=list": [
    { code: EMPLOYEE_ACTION_CODES.SAVE_EMPLOYEE, title: "Add / Edit Employee" },
    { code: EMPLOYEE_ACTION_CODES.DELETE_EMPLOYEE, title: "Delete Employee" },
    { code: EMPLOYEE_ACTION_CODES.LIST_EXPORT, title: "Export" },
  ],
  "/employees?tab=attendance": [
    { code: EMPLOYEE_ACTION_CODES.SAVE_ATTENDANCE, title: "Save Attendance" },
  ],
  "/employees?tab=att-list": [
    { code: EMPLOYEE_ACTION_CODES.ATT_LIST_EXPORT, title: "Export Excel" },
  ],
  "/employees?tab=salary": [
    { code: EMPLOYEE_ACTION_CODES.PRINT_SALARY_SLIP, title: "Print / Save PDF" },
  ],
  "/employees?tab=offers": [
    { code: EMPLOYEE_ACTION_CODES.SAVE_OFFER_LETTER, title: "Create / Update Letter" },
    { code: EMPLOYEE_ACTION_CODES.DELETE_OFFER_LETTER, title: "Delete Letter" },
  ],
  "/products?tab=list": [
    { code: PRODUCT_ACTION_CODES.SAVE_SKU, title: "Create / Edit SKU" },
    { code: PRODUCT_ACTION_CODES.LIST_EXPORT, title: "Export" },
  ],
  "/products?tab=create": [
    { code: PRODUCT_ACTION_CODES.CREATE_SAVE_SKU, title: "Save SKU" },
  ],
  "/products?tab=aging": [
    { code: PRODUCT_ACTION_CODES.AGING_EXPORT, title: "Export" },
  ],
  "/products?tab=margin": [
    { code: PRODUCT_ACTION_CODES.MARGIN_EXPORT, title: "Export" },
  ],
  "/products?tab=categories": [
    { code: PRODUCT_ACTION_CODES.CATEGORIES_EXPORT, title: "Export" },
  ],
  "/crm-report?tab=sales": [
    { code: CRM_REPORT_ACTION_CODES.SALES_EXPORT, title: "Export" },
  ],
  "/crm-report?tab=order-status": [
    { code: CRM_REPORT_ACTION_CODES.ORDER_STATUS_EXPORT, title: "Export" },
  ],
  "/crm-report?tab=team": [
    { code: CRM_REPORT_ACTION_CODES.TEAM_EXPORT, title: "Export" },
  ],
  "/incentives?tab=sku": [
    { code: INCENTIVE_ACTION_CODES.SKU_SAVE, title: "Save / Edit Target" },
    { code: INCENTIVE_ACTION_CODES.SKU_DELETE, title: "Delete Target" },
  ],
  "/incentives?tab=sales": [
    { code: INCENTIVE_ACTION_CODES.SALES_SAVE, title: "Save / Edit Target" },
    { code: INCENTIVE_ACTION_CODES.SALES_DELETE, title: "Delete Target" },
  ],
  "/incentives?tab=customer": [
    { code: INCENTIVE_ACTION_CODES.CUSTOMER_SAVE, title: "Save / Edit Target" },
    { code: INCENTIVE_ACTION_CODES.CUSTOMER_DELETE, title: "Delete Target" },
  ],
  "/incentives?tab=new-customer": [
    { code: INCENTIVE_ACTION_CODES.NEW_CUSTOMER_SAVE, title: "Save / Edit Target" },
    { code: INCENTIVE_ACTION_CODES.NEW_CUSTOMER_DELETE, title: "Delete Target" },
  ],
  "/incentives?tab=village": [
    { code: INCENTIVE_ACTION_CODES.VILLAGE_SAVE, title: "Save / Edit Target" },
    { code: INCENTIVE_ACTION_CODES.VILLAGE_DELETE, title: "Delete Target" },
  ],
  "/incentives?tab=order": [
    { code: INCENTIVE_ACTION_CODES.ORDER_SAVE, title: "Save / Edit Target" },
    { code: INCENTIVE_ACTION_CODES.ORDER_DELETE, title: "Delete Target" },
  ],
  "/incentives?tab=status": [
    { code: INCENTIVE_ACTION_CODES.STATUS_EXPORT, title: "Export" },
  ],
  "/incentives?tab=report": [
    { code: INCENTIVE_ACTION_CODES.REPORT_EXPORT, title: "Export" },
  ],
  "/incentives?tab=poster": [
    { code: INCENTIVE_ACTION_CODES.POSTER_PRINT, title: "Print / Save PDF" },
  ],
  "/p-and-l?tab=pl": [
    { code: PNL_ACTION_CODES.PL_EXPORT, title: "Export" },
  ],
  "/p-and-l?tab=plo": [
    { code: PNL_ACTION_CODES.PLO_EXPORT, title: "Export" },
  ],
  "/p-and-l?tab=plc": [
    { code: PNL_ACTION_CODES.PLC_EXPORT, title: "Export" },
  ],
  "/p-and-l?tab=plv": [
    { code: PNL_ACTION_CODES.PLV_EXPORT, title: "Export" },
  ],
  "/p-and-l?tab=pls": [
    { code: PNL_ACTION_CODES.PLS_SAVE_PARTNER, title: "Manage Partners & %" },
    { code: PNL_ACTION_CODES.PLS_EXPORT, title: "Export" },
  ],
  "/p-and-l?tab=pli": [
    { code: PNL_ACTION_CODES.PLI_EXPORT, title: "Export" },
  ],
};

export interface AssignableScreen {
  code: string;
  title: string;
  href: string;
  children?: AssignableScreenChild[];
}

export const ASSIGNABLE_SCREENS: AssignableScreen[] = [
  ...navigationItems.map((item) => {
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
  }),
  {
    code: "screen:/crm",
    title: "CRM Telecaller Portal",
    href: "/crm",
  },
];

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
