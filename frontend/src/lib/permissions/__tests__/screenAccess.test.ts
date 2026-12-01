import { describe, expect, it } from "vitest";
import {
  canAccessRoute,
  getAllowedNavItems,
  getSafeLandingRoute,
  hasVisibleSidebar,
} from "../screenAccess";

describe("screenAccess fail-closed RBAC", () => {
  it("hides all sidebar items and blocks admin routes when non-admin role has 0 screen:* permissions", () => {
    const emptyStaff = {
      role: "employee",
      permissions: ["employees.employee.view"],
    };

    expect(getAllowedNavItems(emptyStaff)).toEqual([]);
    expect(hasVisibleSidebar(emptyStaff)).toBe(false);
    expect(getSafeLandingRoute(emptyStaff)).toBeNull();
    expect(canAccessRoute(emptyStaff, "/home")).toBe(false);
    expect(canAccessRoute(emptyStaff, "/orders")).toBe(false);
    expect(canAccessRoute(emptyStaff, "/roles")).toBe(false);
  });

  it("confines CRM/Telecaller users strictly to /crm and hides admin sidebar", () => {
    const crmUser = {
      role: "crm_executive",
      permissions: [
        "crm.activity.manage",
        "screen:/home", // even if misconfigured, CRM stays confined to /crm
      ],
    };

    expect(getAllowedNavItems(crmUser)).toEqual([]);
    expect(hasVisibleSidebar(crmUser)).toBe(false);
    expect(getSafeLandingRoute(crmUser)).toBe("/crm");
    expect(canAccessRoute(crmUser, "/crm")).toBe(true);
    expect(canAccessRoute(crmUser, "/home")).toBe(false);
    expect(canAccessRoute(crmUser, "/dashboard")).toBe(false);
    expect(canAccessRoute(crmUser, "/orders")).toBe(false);
    expect(canAccessRoute(crmUser, "/roles")).toBe(false);
  });

  it("restricts Auditor / CA strictly to granted screen:/ca-reports and screen:/reports", () => {
    const caUser = {
      role: "auditor_ca",
      permissions: [
        "reports.financial.view",
        "screen:/ca-reports",
        "screen:/reports",
      ],
    };

    const nav = getAllowedNavItems(caUser);
    expect(nav.map((i) => i.href)).toEqual(["/reports", "/ca-reports"]);
    expect(hasVisibleSidebar(caUser)).toBe(true);
    expect(getSafeLandingRoute(caUser)).toBe("/ca-reports");
    expect(canAccessRoute(caUser, "/ca-reports")).toBe(true);
    expect(canAccessRoute(caUser, "/reports")).toBe(true);
    expect(canAccessRoute(caUser, "/profile")).toBe(true);
    expect(canAccessRoute(caUser, "/p-and-l")).toBe(false);
    expect(canAccessRoute(caUser, "/orders")).toBe(false);
    expect(canAccessRoute(caUser, "/roles")).toBe(false);
  });

  it("allows delivery role into /deliveries while hiding admin sidebar when no screen:* is granted", () => {
    const driver = {
      role: "delivery_person",
      permissions: ["orders.order.view"],
    };

    expect(getAllowedNavItems(driver)).toEqual([]);
    expect(hasVisibleSidebar(driver)).toBe(false);
    expect(getSafeLandingRoute(driver)).toBe("/deliveries");
    expect(canAccessRoute(driver, "/deliveries")).toBe(true);
    expect(canAccessRoute(driver, "/home")).toBe(false);
    expect(canAccessRoute(driver, "/orders")).toBe(false);
  });

  it("grants full sidebar and route access to wildcard/admin roles", () => {
    const owner = { role: "business_owner", permissions: ["reports.sales.view"] };
    const superAdmin = { role: "super_admin", permissions: ["*"] };

    expect(getAllowedNavItems(owner).length).toBeGreaterThan(20);
    expect(hasVisibleSidebar(owner)).toBe(true);
    expect(canAccessRoute(owner, "/roles")).toBe(true);
    expect(canAccessRoute(superAdmin, "/deleted-records")).toBe(true);
  });
});
