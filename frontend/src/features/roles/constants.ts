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

export const ASSIGNABLE_SCREENS = navigationItems.map((item) => ({
  code: `screen:${item.href}`,
  title: item.title,
  href: item.href,
}));
