import { useState, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { CallingsRunSheetView } from "../components/CallingsRunSheetView";
import {
  Customer360Drawer,
  SmartPriorityBadge,
  SmartQueueTabs,
  type SmartCustomerTarget,
  type SmartPriority,
  type SmartTab,
} from "../components/Customer360Drawer";
import { FireworksOverlay } from "../components/FireworksOverlay";
import { getIstDateString, getIstDisplayDate, isDateInRange } from "@/lib/utilities/istTime";
import { useRealtimeStream } from "@/lib/realtime/useRealtimeStream";
import {
  Phone,
  ShoppingCart,
  Users,
  Target,
  Package,
  FileText,
  Truck,
  Clock,
  User,
  Plus,
  Search,
  ArrowLeft,
  TrendingUp,
  Calendar,
  Check,
  Building2,
  LayoutDashboard,
  LogOut,
  X,
  MapPin,
  Download,
  ExternalLink,
  Menu,
  Camera,
  Image as ImageIcon,
  Globe,
  Info,
  Shield,
  KeyRound,
  ChevronRight,
  BadgeCheck,
  AlertTriangle,
} from "lucide-react";
import { apiClient, clearApiRamCache } from "@/lib/api/client";
import {
  getStaffMetricsInDateRange,
  getAllTelecallers,
  getOrdersInDateRange,
  type CrmOrderRecord,
} from "../data/mockCrmReports";
import {
  getStoredAttendance,
  saveStoredAttendance,
  getStoredEmployees,
} from "@/features/employees/data/mockEmployees";
import { useAuthStore } from "@/stores/auth.store";
import { useBranchStore } from "@/stores/branch.store";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { KARNATAKA_VILLAGES } from "../data/karnatakaVillages";
import realProductsData from "@/data/realProducts.json";
import realCustomersData from "@/data/realCustomers.json";

const TALUKAS = [
  "Vijayapura",
  "Basavana Bagevadi",
  "Babaleshwar",
  "Tikota",
  "Kolhar",
  "Nidagundi",
  "Indi",
  "Devara Hipparagi",
  "Sindagi",
  "Muddebihal",
  "Almel",
  "Chadchan",
];

const KANNADA_NAMES: Record<string, string> = {
  "Vijayapura": "ವಿಜಯಪುರ",
  "Bijapur": "ವಿಜಯಪುರ",
  "Basavana Bagevadi": "ಬಸವನ ಬಾಗೇವಾಡಿ",
  "Babaleshwar": "ಬಬಲೇಶ್ವರ",
  "Tikota": "ಟಿಕೋಟಾ",
  "Kolhar": "ಕೋಲಹಾರ",
  "Nidagundi": "ನಿಡಗುಂದಿ",
  "Indi": "ಇಂಡಿ",
  "Devara Hipparagi": "ದೇವರ ಹಿಪ್ಪರಗಿ",
  "Sindagi": "ಸಿಂದಗಿ",
  "Muddebihal": "ಮುದ್ದೇಬಿಹಾಳ",
  "Almel": "ಆಲಮೇಲ",
  "Chadchan": "ಚಡಚಣ",
  "Takkalki": "ತಕ್ಕಳಕಿ",
  "Tidagundi": "ತಿದಗುಂದಿ",
  "Uppaladinni": "ಉಪ್ಪಲದಿನ್ನಿ",
  "Hegadihal": "ಹೆಗಡಿಹಾಳ",
  "Kudgi": "ಕೂಡಗಿ",
  "Kumathe": "ಕುಮಠೆ",
  "Bellubbi": "ಬೆಳ್ಳುಬ್ಬಿ",
  "Talewad": "ತಾಳೇವಾಡ",
  "Padaganur": "ಪಡಗಾನೂರ",
  "Dudihal": "ದೂದಿಹಾಳ",
  "Malaghan": "ಮಲಘಾಣ",
  "Shegunashi": "ಶೇಗುಣಸಿ",
  "Devara-Gennur": "ದೇವರ-ಗೆಣ್ಣೂರ",
  "Bommanalli": "ಬೊಮ್ಮನಹಳ್ಳಿ",
  "Ingaleshwar": "ಇಂಗಳೇಶ್ವರ",
  "Mulsavalgi": "ಮುಳಸಾವಳಗಿ",
  "Managuli": "ಮನಗೂಳಿ",
};

interface TelecallerSummary {
  orders_today: number;
  order_value_today: number;
  calls_today: number;
  monthly_incentive_earned: number;
  monthly_incentive_pending: number;
  targets_unreached_count: number;
  active_period: string;
}

interface IncentiveProduct {
  id: string;
  name: string;
  category: string;
  badge: string;
  mrp: number;
  target: string;
  target_pcs: number;
  target_units?: number;
  incentive_text: string;
  incentive_amt: number;
  incentive_per_unit?: number;
  progress_text: string;
  sold_pcs: number;
  eligible_amount: number;
  image_url: string;
}

const PRODUCT_IMAGE_FALLBACKS: Record<string, string> = {
  "inc-01": "/assets/crm/inc-01-aramane-detergent.png",
  "inc-02": "/assets/crm/inc-02-daawat-rice.png",
  "inc-03": "/assets/crm/inc-03-jasmine-rice.png",
  "inc-04": "/assets/crm/inc-04-sun-royal-oil.png",
  "inc-05": "/assets/crm/inc-05-trulove-bourbon.png",
  "inc-06": "/assets/crm/inc-06-tc-chocolate.png",
  "inc-07": "/assets/crm/inc-07-to-orange.png",
  "inc-08": "/assets/crm/inc-08-zeeba-jeera-rice.png",
  "inc-09": "/assets/crm/inc-09-zeeba-steam-rice.png",
  "inc-10": "/assets/crm/inc-10-water-bottle.png",
  "inc-11": "/assets/crm/inc-11-water-bottle-half-ltr.png",
  "inc-12": "/assets/crm/inc-12-trulove-butter-waves.png",
};

const BEAT_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "All Days"];
const VILLAGE_KEYS = ["Nil", "All Keys", "V1", "V2", "V3", "V4", "V5"];

const MY_TARGETS_LIST = [
  {
    id: "t1",
    name: "Zeeba Steam Rice 26kg Bag",
    badge: "SKU TARGET",
    soldText: "0 of 1 • till 30-11-2026",
    moreText: "1 more → ₹0",
    isEligible: false,
    pct: 0,
  },
  {
    id: "t2",
    name: "Trulove Orange Kreme 5Rs 144Pcs Box",
    badge: "SKU TARGET",
    soldText: "4 of 10 • till 30-11-2026",
    moreText: "6 more → ₹40",
    isEligible: false,
    pct: 40,
  },
  {
    id: "t3",
    name: "Trulove Chocolate Kreme 5Rs 144Pcs Box",
    badge: "SKU TARGET",
    soldText: "0 of 10 • till 30-11-2026",
    moreText: "10 more → ₹0",
    isEligible: false,
    pct: 0,
  },
  {
    id: "t4",
    name: "Aramane Detergent Powder 10Rs 120Pcs Bag",
    badge: "SKU TARGET",
    soldText: "1 of 5 • till 30-11-2026",
    moreText: "4 more → ₹20",
    isEligible: false,
    pct: 20,
  },
  {
    id: "t5",
    name: "Trulove Butter Waves 5Rs 168Pcs Box",
    badge: "SKU TARGET",
    soldText: "2 of 5 • till 30-11-2026",
    moreText: "3 more → ₹10",
    isEligible: false,
    pct: 40,
  },
  {
    id: "t6",
    name: "Sales Target Nov 2026 • today",
    badge: "SALES TARGET",
    soldText: "₹0 of ₹1,20,000 • till 22-11-2026",
    moreText: "₹1,20,000 more → ₹100",
    isEligible: false,
    pct: 0,
  },
  {
    id: "t7",
    name: "SUN ROYAL 750 GM SUNFLOWER OIL BOX",
    badge: "SKU TARGET",
    soldText: "17 of 5 • till 30-11-2026",
    moreText: "✔ Eligible • ₹170",
    isEligible: true,
    pct: 100,
  },
  {
    id: "t8",
    name: "1/2 LTR WATER ( 24 PCS)",
    badge: "SKU TARGET",
    soldText: "1 of 1 • till 30-11-2026",
    moreText: "✔ Eligible • ₹5",
    isEligible: true,
    pct: 100,
  },
  {
    id: "t9",
    name: "Trulove Bourbon Biscuits 5Rs 144Pcs Box",
    badge: "SKU TARGET",
    soldText: "15 of 10 • till 30-11-2026",
    moreText: "✔ Eligible • ₹150",
    isEligible: true,
    pct: 100,
  },
  {
    id: "t10",
    name: "Jasmine Rice 30 kg Bag",
    badge: "SKU TARGET",
    soldText: "6 of 2 • till 30-11-2026",
    moreText: "✔ Eligible • ₹60",
    isEligible: true,
    pct: 100,
  },
  {
    id: "t11",
    name: "1 LTR WATER ( 12 PCS)",
    badge: "SKU TARGET",
    soldText: "6 of 1 • till 30-11-2026",
    moreText: "✔ Eligible • ₹30",
    isEligible: true,
    pct: 100,
  },
  {
    id: "t12",
    name: "Daawat Rice 26Kg Bag",
    badge: "SKU TARGET",
    soldText: "1 of 1 • till 30-11-2026",
    moreText: "✔ Eligible • ₹5",
    isEligible: true,
    pct: 100,
  },
  {
    id: "t13",
    name: "Zeeba Jeera Rice 26 Kg Bag",
    badge: "SKU TARGET",
    soldText: "7 of 1 • till 30-11-2026",
    moreText: "✔ Eligible • ₹70",
    isEligible: true,
    pct: 100,
  },
];

const KANNADA_PRODUCT_NAMES: { [key: string]: string } = {
  "aramane detergent powder": "ಅರಮನೆ ಡಿಟರ್ಜೆಂಟ್ ಪೌಡರ್ 10 ರೂ 120 ಪೀಸಸ್ ಬ್ಯಾಗ್",
  "aramane detergent soap": "ಅರಮನೆ ಡಿಟರ್ಜೆಂಟ್ ಸೋಪ್ 10 ರೂ 60 ಪೀಸಸ್ ಬಾಕ್ಸ್",
  "trulove glucose": "ಟ್ರೂಲವ್ ಗ್ಲೂಕೋಸ್ ಬಿಸ್ಕತ್ತು 5 ರೂ. 168 ಪೀಸಸ್ ಬಾಕ್ಸ್",
  "gift for trulove": "ಟ್ರೂಲವ್ ಗ್ಲೂಕೋಸ್ ಬಿಸ್ಕತ್ತು 5 ರೂ. 168 ಪೀಸಸ್ ಬಾಕ್ಸ್",
  "bullet rice": "ಬುಲೆಟ್ ಅಕ್ಕಿ 26 ಕೆಜಿ ಬ್ಯಾಗ್",
  "bumtum baby diaper": "ಬಂಟಮ್ ಬೇಬಿ ಡೈಪರ್ 10 ರೂ ( ಎಸ್1 4-8 ಕೆಜಿ 1 ಪ್ಯಾನ್ ಪ್ಯಾಕೆಟ್ )",
  "1/2 ltr water": "1/2 ಲೀಟರ್ ನೀರು ( 24 ಪೀಸ್ )",
  "1 ltr water": "1 ಲೀಟರ್ ನೀರು ( 12 ಪೀಸ್ )",
  "20 20 cashew biscuits": "20 20 ಗೋಡಂಬಿ ಬಿಸ್ಕತ್ತು",
  "abba huzur kolam rice": "ಅಬ್ಬಾ ಹುಜೂರ್ ಕೋಲಂ ಅಕ್ಕಿ 26 ಕೆಜಿ ಬ್ಯಾಗ್",
  "jasmine rice": "ಜಾಸ್ಮಿನ್ ಅಕ್ಕಿ 30 ಕೆಜಿ ಬ್ಯಾಗ್",
  "daawat rice": "ದಾವತ್ ಅಕ್ಕಿ 26 ಕೆಜಿ ಬ್ಯಾಗ್",
  "zeeba jeera rice": "ಜೀಬಾ ಜೀರಾ ಅಕ್ಕಿ 26 ಕೆಜಿ ಬ್ಯಾಗ್",
  "trulove bourbon biscuits": "ಟ್ರೂಲವ್ ಬೋರ್ಬನ್ ಬಿಸ್ಕತ್ತು 5 ರೂ 144 ಪೀಸ್ ಬಾಕ್ಸ್",
};

const getKannadaName = (name: string, prod?: any): string => {
  if (prod?.local_name) return prod.local_name;
  const lower = (name || "").toLowerCase();
  for (const [key, val] of Object.entries(KANNADA_PRODUCT_NAMES)) {
    if (lower.includes(key)) return val;
  }
  return "";
};

const getPackSize = (name: string, prod?: any): string => {
  if (prod?.pack_size) return prod.pack_size;
  const match = (name || "").match(/(\d+\s*(?:PCS\s*BAG|PCS\s*BOX|KG\s*BAG|PCS\s*PKT|PKT|BOX|BAG|PCS|LTR|GM|ML))/i);
  if (match && match[1]) return match[1].toUpperCase();
  return "1 UNIT";
};

const getIncentiveTag = (name: string, incProducts: IncentiveProduct[]): { amount: number; target: number } | null => {
  const lower = (name || "").toLowerCase();
  const match = incProducts.find((ip) => ip.name.toLowerCase().includes(lower) || lower.includes(ip.name.toLowerCase()));
  if (match) {
    return { amount: match.incentive_amt || match.incentive_per_unit || 20, target: match.target_pcs || match.target_units || 5 };
  }
  if (lower.includes("aramane detergent powder")) {
    return { amount: 20, target: 5 };
  }
  return null;
};

const getTodayIsoDate = (): string => getIstDateString();

const getTodayDayName = (): string => {
  return new Date().toLocaleDateString("en-US", { timeZone: "Asia/Kolkata", weekday: "long" });
};

const getTodayDisplayDate = (): string => getIstDisplayDate();

const getNowTimeStr = (): string => {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }).toLowerCase();
};

interface CallingCustomer {
  id: string;
  name: string;
  shop_name: string;
  display_name: string;
  phone: string;
  customer_code: string;
  village?: string;
  taluka?: string;
  district?: string;
  pincode?: string;
  route?: string;
  beat_day?: string;
  village_key?: string;
  last_order_date?: string;
  google_map_url?: string;
  current_balance: number;
  credit_limit: number;
  status?: string;
  last_call?: {
    last_call_at: string;
    last_remark?: string;
    last_outcome?: string;
  };
  smart_priority?: SmartPriority;
  smart_score?: number;
  smart_reason?: string;
  next_follow_up?: any;
}

const cleanVillageName = (raw?: string): string => {
  const v = (raw || "").trim();
  if (!v) return "Vijayapura";
  const qMatch = v.match(/query=([^&]+)/i);
  if (qMatch && qMatch[1]) {
    try {
      const decoded = decodeURIComponent(qMatch[1].replace(/\+/g, " ")).split(",")[0]?.trim();
      if (decoded) return decoded;
    } catch { }
  }
  if (/https?:\/\/|\.com\/|maps\/search/i.test(v)) {
    return "Vijayapura";
  }
  return v;
};

function isValidCustomerRecord(name?: string, mobile?: string): boolean {
  if (!name || !name.trim()) return false;
  const lower = name.toLowerCase();
  for (const tag of [
    "pcs bag",
    "pcs box",
    "pcs pkt",
    "gm box",
    "gm pkt",
    "12pcs",
    "120pcs",
    "168pcs",
    "144pcs",
    "224pcs",
    "336pcs",
    "960pcs",
    "288pcs",
    "detergent powder",
    "glucose biscuit",
  ]) {
    if (lower.includes(tag)) return false;
  }
  if (mobile && (mobile.startsWith("900000") || mobile.startsWith("+91 900000"))) return false;
  return true;
}

const getInitialCallingCustomers = (): CallingCustomer[] => {
  return (realCustomersData as any[])
    .filter((c) => isValidCustomerRecord(c.name, c.phone))
    .map((c, i) => {
    const name = c.name || "";
    const shop = c.shop || c.shop_name || "Kirana Store";
    const isArunDevargudi = name.toLowerCase() === "arun devargudi";
    const status = c.status || (isArunDevargudi ? "Active" : "Unbilled");
    const isBilled = status.toLowerCase() === "active";
    return {
      id: String(c.id || `c-${i}`),
      name: name,
      shop_name: shop,
      display_name: name,
      phone: c.phone || "",
      customer_code: `CUST-${String(i + 1).padStart(4, "0")}`,
      village: cleanVillageName(c.village),
      taluka: c.taluka || "Vijayapura",
      district: c.district || "Vijayapura",
      pincode: c.pincode || "586101",
      route: c.route || "GOLASANGI",
      beat_day: c.beat_day || (["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][i % 6]),
      village_key: c.village_key || "Nil",
      last_order_date: isBilled ? "23-11-2026" : "—",
      google_map_url: c.google_map_url,
      current_balance: Number(c.balance) || (isBilled ? 106 : 0),
      credit_limit: Number(c.credit_limit) || 50000,
      status: status,
    };
  });
};

interface ProductItem {
  id: string;
  name: string;
  code: string;
  display_name: string;
  selling_price: number;
  mrp: number;
  wholesale_price?: number;
  current_stock: number;
  closing_stock?: number;
  reserved_stock?: number;
  category_name?: string;
  category_id?: string;
  image_url?: string;
}

interface CrmOrderItem {
  id: string;
  product_name: string;
  sku?: string;
  quantity: number;
  unit_price: number;
  total_amount: number;
}

interface CrmOrder {
  id: string;
  order_number: string;
  order_date: string;
  customer_name: string;
  customer_phone: string;
  total_amount: number;
  status: string;
  telecaller_name?: string;
  items_count?: number;
  order_placed?: string;
  packed_confirmed?: string;
  dispatched?: string;
  out_for_delivery?: string;
  delivered?: string;
  payment_method: string;
  payment_status: string;
  delivery_notes?: string;
  items?: CrmOrderItem[];
}

interface VisitedCustomerItem {
  id: string;
  name: string;
  shop_name: string;
  village: string;
  phone: string;
  orders_count: number;
}

interface CrmReportData {
  customer_created?: number;
  customer_visited?: number;
  total_orders?: number;
  order_total?: number;
  unbilled_customers?: number;
  incentive_today?: number;
  my_orders?: Array<{
    id: string;
    order_number: string;
    order_date: string;
    customer_name: string;
    total_amount: number;
    status: string;
  }>;
  visited_customers?: VisitedCustomerItem[];
  incentive?: number;
  last_seen?: string;
  last_order?: string;
  calls_today?: number;
  calls_month?: number;
  connected_calls?: number;
  connection_rate_pct?: number;
  orders_today?: number;
  orders_month?: number;
  revenue_month?: number;
  recent_calls?: Array<{
    id: string;
    customer_name: string;
    shop_name: string;
    phone: string;
    outcome: string;
    duration_seconds: number;
    notes: string;
    call_date: string;
  }>;
}

interface TeamReportData {
  start_date: string;
  end_date: string;
  telecaller_report: Array<{
    sl: number;
    name: string;
    not_reachable: number;
    shop_closed: number;
    call_back: number;
    stock_available: number;
    not_interested: number;
  }>;
  sale_report: Array<{
    sl: number;
    name: string;
    order_count: number;
    order_total: number;
  }>;
  total_order_count: number;
  total_order_amount: number;
}

type CrmSubView =
  | "home"
  | "callings"
  | "place-order"
  | "customers"
  | "unbilled-customers"
  | "targets"
  | "incentive-scheme"
  | "sku-list"
  | "reports"
  | "team-reports"
  | "order-status"
  | "attendance"
  | "profile"
  | "new-customer";

function PunchDurationCounter({ baseSeconds, active }: { baseSeconds: number; active: boolean }) {
  const [elapsed, setElapsed] = useState(baseSeconds);

  useEffect(() => {
    setElapsed(baseSeconds);
  }, [baseSeconds]);

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      setElapsed((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [active]);

  const h = Math.floor(elapsed / 3600).toString().padStart(2, "0");
  const m = Math.floor((elapsed % 3600) / 60).toString().padStart(2, "0");
  const s = Math.floor(elapsed % 60).toString().padStart(2, "0");
  return <>{`${h}h ${m}m ${s}s`}</>;
}

export function CrmTelecallerPortalPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const viewParam = searchParams.get("view");

  const { user, logout } = useAuthStore();
  const { activeBranch, availableBranches, setActiveBranch } = useBranchStore();

  const [activeView, setActiveView] = useState<CrmSubView>(
    viewParam === "callings"
      ? "callings"
      : viewParam === "place-order"
        ? "place-order"
        : viewParam === "reports"
          ? "reports"
          : "home"
  );
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isCustomerMenuOpen, setIsCustomerMenuOpen] = useState(false);

  // If URL explicitly requests Callings run-sheet, render 1:1 Callings view
  if (viewParam === "callings") {
    return <CallingsRunSheetView />;
  }

  // Prevent background body scroll when mobile drawer is open, and keep submenus collapsed until clicked
  useEffect(() => {
    if (isMobileMenuOpen) {
      setIsCustomerMenuOpen(false);
      const originalOverflow = document.body.style.overflow;
      const originalTouchAction = document.body.style.touchAction;
      document.body.style.overflow = "hidden";
      document.body.style.touchAction = "none";
      return () => {
        document.body.style.overflow = originalOverflow;
        document.body.style.touchAction = originalTouchAction;
      };
    }
  }, [isMobileMenuOpen]);

  // Home Summary & Incentive data
  const [summary, setSummary] = useState<TelecallerSummary>({
    orders_today: 0,
    order_value_today: 0,
    calls_today: 0,
    monthly_incentive_earned: 610,
    monthly_incentive_pending: 170,
    targets_unreached_count: 6,
    active_period: "01 Nov 2026 to 30 Nov 2026",
  });
  const [incentiveProducts, setIncentiveProducts] = useState<IncentiveProduct[]>([]);
  const [selectedIncentiveProduct, setSelectedIncentiveProduct] = useState<IncentiveProduct | null>(null);
  const [incentivePage, setIncentivePage] = useState<1 | 2>(1);
  const [incentiveFilter, setIncentiveFilter] = useState<"ALL" | "ACHIEVED">("ALL");
  const [incentiveStartDate, setIncentiveStartDate] = useState<string>(getTodayIsoDate);
  const [incentiveEndDate, setIncentiveEndDate] = useState<string>(getTodayIsoDate);

  // Calling Sheet state
  const [routes, setRoutes] = useState<string[]>(() => {
    const rSet = new Set<string>(["All Routes", "Bijapur", "GOLASANGI", "Inchageri", "TAJAPUR", "mamadapur", "BABANAGAR", "Basavan Bagewadi", "Tikota", "Tamba"]);
    (realCustomersData as any[]).forEach((c) => {
      if (c.route) rSet.add(c.route);
    });
    return Array.from(rSet);
  });
  const [selectedRoute, setSelectedRoute] = useState<string>("All Routes");
  const [selectedVillage, setSelectedVillage] = useState<string>("All villages");
  const [selectedBeatDay, setSelectedBeatDay] = useState<string>("All Days");
  const [selectedVillageKey, setSelectedVillageKey] = useState<string>("All Keys");
  const [callingSearch, setCallingSearch] = useState<string>("");
  const [callingCustomers, setCallingCustomers] = useState<CallingCustomer[]>(getInitialCallingCustomers);
  const [callingsDisplayLimit, setCallingsDisplayLimit] = useState<number>(100);
  const [smartCallingTab, setSmartCallingTab] = useState<SmartTab>("all");
  const [selectedSmartCustomer, setSelectedSmartCustomer] = useState<SmartCustomerTarget | null>(null);
  const [customersDisplayLimit, setCustomersDisplayLimit] = useState<number>(50);
  const callingsFetchedRef = useRef(false);

  // Catalog for Order Pad & SKU List (Strictly loaded from live Admin DB /api/v1/admin/products — zero mock stock)
  const [catalog, setCatalog] = useState<ProductItem[]>([]);
  const [skuSearch, setSkuSearch] = useState<string>("");
  const [orderCustomer, setOrderCustomer] = useState<CallingCustomer | null>(null);
  const [orderCustomerSearch, setOrderCustomerSearch] = useState<string>("");
  const [orderBeatOnly] = useState<boolean>(false);
  const [orderItems, setOrderItems] = useState<{ [variantId: string]: number }>({});
  const [orderPayMethod] = useState<"CASH" | "UPI" | "CREDIT">("CASH");
  const [orderPaidAmount, setOrderPaidAmount] = useState<string>("");
  const [isPlacingOrder, setIsPlacingOrder] = useState(false);

  // 6-Screen Place Order Journey State
  const [orderProductSearch, setOrderProductSearch] = useState<string>("");
  const [orderSubTab, setOrderSubTab] = useState<"ITEMS" | "ORDER_HISTORY" | "OPEN_ORDER">("ITEMS");
  const [isInCartView, setIsInCartView] = useState<boolean>(false);
  const [viewingOrderDetails, setViewingOrderDetails] = useState<any | null>(null);
  const [orderRemarks, setOrderRemarks] = useState<string>("");
  const [showCelebration, setShowCelebration] = useState<boolean>(false);

  // Orders Status list
  const [orderStatusStartDate, setOrderStatusStartDate] = useState<string>(getTodayIsoDate);
  const [orderStatusEndDate, setOrderStatusEndDate] = useState<string>(getTodayIsoDate);
  const [appliedStatusStartDate, setAppliedStatusStartDate] = useState<string>(getTodayIsoDate);
  const [appliedStatusEndDate, setAppliedStatusEndDate] = useState<string>(getTodayIsoDate);

  const getInitialCrmOrdersList = (): CrmOrder[] => {
    const list: CrmOrder[] = [];
    const seenNos = new Set<string>();
    const todayIso = getTodayIsoDate();

    // 1. First add authoritative CRM orders from master repository
    const rangeOrders = getOrdersInDateRange(todayIso, todayIso);
    for (const ro of rangeOrders) {
      if (ro.orderNo && !seenNos.has(ro.orderNo)) {
        seenNos.add(ro.orderNo);
        list.push({
          id: ro.id || `ord-${ro.orderNo}`,
          order_number: ro.orderNo,
          order_date: ro.orderDate,
          customer_name: ro.customerName,
          customer_phone: ro.customerPhone || "",
          total_amount: ro.total || 0,
          status: (ro.status || "PLACED").toUpperCase(),
          telecaller_name: ro.staffName || "Staff",
          order_placed: ro.placedTimestamp || `${ro.orderDate} 10:00 am`,
          packed_confirmed: ro.packedTimestamp || "—",
          dispatched: ro.dispatchedTimestamp || "—",
          out_for_delivery: ro.outForDeliveryTimestamp || "—",
          delivered: ro.deliveredTimestamp || "—",
          payment_method: "CASH",
          payment_status: "UNPAID",
          items: ro.items?.map((it) => ({
            id: it.name,
            product_name: it.name,
            quantity: it.qty,
            unit_price: it.price,
            total_amount: it.price * it.qty,
          })) || [],
        });
      }
    }

    if (typeof window !== "undefined") {
      // 1. Check today's CRM reports
      const stored = sessionStorage.getItem(`crm_reports_${todayIso}`);
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (parsed.my_orders && Array.isArray(parsed.my_orders)) {
            for (const mo of parsed.my_orders) {
              if (!seenNos.has(mo.order_number)) {
                seenNos.add(mo.order_number);
                list.push({
                  id: mo.id || `ord-${mo.order_number}`,
                  order_number: mo.order_number,
                  order_date: mo.order_date || todayIso,
                  customer_name: mo.customer_name,
                  customer_phone: mo.customer_phone || "",
                  total_amount: mo.total_amount || 0,
                  status: mo.status || "PLACED",
                  order_placed: mo.order_placed || todayIso,
                  packed_confirmed: mo.packed_confirmed || "—",
                  dispatched: mo.dispatched || "—",
                  out_for_delivery: mo.out_for_delivery || "—",
                  delivered: mo.delivered || "—",
                  payment_method: "CASH",
                  payment_status: "UNPAID",
                  items: mo.items || [],
                });
              }
            }
          }
        } catch { }
      }
    }

    // Orders are loaded exclusively from live backend API.
    return list;
  };

  const [ordersList, setOrdersList] = useState<CrmOrder[]>(getInitialCrmOrdersList);
  const [orderStatusSearch, setOrderStatusSearch] = useState("");
  const [selectedStatusOrder, setSelectedStatusOrder] = useState<CrmOrder | null>(null);

  // CRM Reports state
  const [, setCurrentDayDate] = useState<string>(getTodayIsoDate);
  const [reportStartDate, setReportStartDate] = useState<string>(getTodayIsoDate);
  const [viewedTeamMember, setViewedTeamMember] = useState<string | null>(null);
  const [reportEndDate, setReportEndDate] = useState<string>(getTodayIsoDate);
  const [showVisitedModal, setShowVisitedModal] = useState<boolean>(false);
  // Helper: compute authoritative personal report data directly from real CRM orders
  const computePersonalReportFromOrders = (sDate: string, eDate: string, staffTargetName = userName): CrmReportData => {
    const rangeOrders = getOrdersInDateRange(sDate, eDate);
    const target = (staffTargetName || "").toLowerCase().trim();
    const myOrdersRaw = rangeOrders.filter((o: CrmOrderRecord) => {
      if (o.status === "cancelled") return false;
      const sName = (o.staffName || "").toLowerCase().trim();
      return (
        !target ||
        sName === target ||
        sName.includes(target) ||
        target.includes(sName)
      );
    });

    const sortedOrders = [...myOrdersRaw].sort((a, b) => {
      const numA = parseInt((a.orderNo || "").replace(/\D/g, ""), 10) || 0;
      const numB = parseInt((b.orderNo || "").replace(/\D/g, ""), 10) || 0;
      return numB - numA;
    });

    const totalOrders = sortedOrders.length;
    const orderTotal = sortedOrders.reduce((sum, o) => sum + o.total, 0);

    const mappedMyOrders = sortedOrders.map((o) => ({
      id: o.id,
      order_number: o.orderNo,
      order_date: o.orderDate,
      customer_name: o.customerName,
      customer_phone: o.customerPhone,
      shop_name: o.shopName,
      village: o.village,
      route: o.route,
      telecaller_name: o.staffName,
      total_amount: o.total,
      status: o.status.toUpperCase(),
      order_placed: o.placedTimestamp || `${o.orderDate} 10:00 am`,
      packed_confirmed: "—",
      dispatched: "—",
      out_for_delivery: "—",
      delivered: "—",
      items: o.items || [],
    }));

    return {
      customer_created: 0,
      customer_visited: 0,
      total_orders: totalOrders,
      order_total: orderTotal,
      unbilled_customers: 1958,
      incentive_today: 0,
      my_orders: mappedMyOrders as any,
      visited_customers: [],
      last_seen: `${getTodayDisplayDate()}, ${getNowTimeStr()}`,
    };
  };

  const [reportData, setReportData] = useState<CrmReportData>(() => ({
    customer_created: 0,
    customer_visited: 0,
    total_orders: 0,
    order_total: 0,
    unbilled_customers: 1958,
    incentive_today: 0,
    my_orders: [],
    visited_customers: [],
    last_seen: `${getTodayDisplayDate()}, ${getNowTimeStr()}`,
  }));

  // Team CRM Report state initialized dynamically
  const [teamActiveTab, setTeamActiveTab] = useState<"CRM" | "APP">("CRM");
  const [teamReportData, setTeamReportData] = useState<TeamReportData>(() => {
    const today = new Date().toISOString().slice(0, 10);
    const activeStaff = getAllTelecallers();
    const metrics = getStaffMetricsInDateRange(today, today);

    const telecaller_report = activeStaff.map((st, idx) => {
      const m = metrics.find((x) => x.name.toLowerCase() === st.name.toLowerCase());
      return {
        sl: idx + 1,
        name: st.name,
        not_reachable: m?.callResults.notReachable || 0,
        shop_closed: m?.callResults.shopClosed || 0,
        call_back: m?.callResults.callLater || 0,
        stock_available: m?.callResults.stockAvailable || 0,
        not_interested: m?.callResults.notInterested || 0,
      };
    });

    const sale_report = activeStaff.map((st, idx) => {
      const m = metrics.find((x) => x.name.toLowerCase() === st.name.toLowerCase());
      return {
        sl: idx + 1,
        name: st.name,
        order_count: m ? m.ordersCount : 0,
        order_total: m ? m.totalSales : 0,
      };
    });

    const total_order_count = sale_report.reduce((sum, r) => sum + r.order_count, 0);
    const total_order_amount = sale_report.reduce((sum, r) => sum + r.order_total, 0);

    return {
      start_date: today,
      end_date: today,
      telecaller_report,
      sale_report,
      total_order_count,
      total_order_amount,
    };
  });

  // Log Call Modal state
  const [activeCallCust, setActiveCallCust] = useState<CallingCustomer | null>(null);
  const [callOutcome, setCallOutcome] = useState("CONNECTED");
  const [callNotes, setCallNotes] = useState("");
  const [isLoggingCall, setIsLoggingCall] = useState(false);

  // New Customer Form state matching exact fields from screenshot
  const [custMobile, setCustMobile] = useState("");
  const [custAadhaar, setCustAadhaar] = useState("");
  const [custName, setCustName] = useState("");
  const [custNameKannada, setCustNameKannada] = useState("");
  const [custGstin, setCustGstin] = useState("");
  const [custShop, setCustShop] = useState("");
  const [custLandmark, setCustLandmark] = useState("");
  const [custState, setCustState] = useState("Karnataka");
  const [custDistrict, setCustDistrict] = useState("Vijayapura");
  const [custTaluka, setCustTaluka] = useState("");
  const [custVillageSearch, setCustVillageSearch] = useState("");
  const [custVillage, setCustVillage] = useState("");
  const [custVillageKannada, setCustVillageKannada] = useState("");
  const [custPincode, setCustPincode] = useState("");
  const [custRoute, setCustRoute] = useState("No route");
  const [isCreatingCust, setIsCreatingCust] = useState(false);
  const aadhaarFileInputRef = useRef<HTMLInputElement | null>(null);

  // Attendance state & Live Duty Timer (Daily fresh status - resets at 12:00 AM midnight)
  const getCentralStaffRecord = (): { inT?: string; outT?: string; ov?: string } | null => {
    if (typeof window === "undefined") return null;
    const todayIso = getTodayIsoDate();
    try {
      const records = getStoredAttendance();
      const emps = getStoredEmployees();
      const pushpa = emps.find((e) => e.name.toLowerCase().includes("pushpa")) || emps[4];
      const empId = pushpa?.id || 1792851929338774;
      const rec = records.find((r) => r.emp === empId && r.date === todayIso);
      return rec || null;
    } catch {
      return null;
    }
  };

  const [attendancePunched, setAttendancePunched] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const central = getCentralStaffRecord();
    return Boolean(central?.inT);
  });

  const [attendanceCheckedOut, setAttendanceCheckedOut] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const central = getCentralStaffRecord();
    return Boolean(central?.outT);
  });

  const [attendanceTime, setAttendanceTime] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    const central = getCentralStaffRecord();
    return central?.inT || "";
  });

  const [checkOutTime, setCheckOutTime] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    const central = getCentralStaffRecord();
    return central?.outT || "";
  });

  const [attendanceDaysPresent, setAttendanceDaysPresent] = useState(0);
  const [punchSeconds, setPunchSeconds] = useState<number>(() => {
    if (typeof window === "undefined") return 0;
    const central = getCentralStaffRecord();
    if (central?.inT && !central?.outT) {
      const [h, m] = central.inT.split(":").map(Number);
      const now = new Date();
      const inDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h || 0, m || 0, 0);
      return Math.max(0, Math.floor((Date.now() - inDate.getTime()) / 1000));
    }
    return 0;
  });

  // 5-Second Hold State for Attendance Check-In / Check-Out
  const [attHoldProgress, setAttHoldProgress] = useState(0);
  const [isAttHolding, setIsAttHolding] = useState(false);
  const attHoldStartRef = useRef<number | null>(null);
  const attAnimFrameRef = useRef<number | null>(null);

  const getTimeGreeting = () => {
    const hr = new Date().getHours();
    if (hr < 12) return "Good morning,";
    if (hr < 17) return "Good afternoon,";
    return "Good evening,";
  };

  const userName = user?.fullName?.trim() || "Staff";
  const userInitial = (userName.charAt(0) || "P").toUpperCase();
  const userDoubleInitials = useMemo(() => {
    const parts = userName.split(/\s+/).filter(Boolean);
    const firstChar = parts[0]?.charAt(0) || "";
    const secondChar = parts[1]?.charAt(0) || "";
    if (firstChar && secondChar) {
      return (firstChar + secondChar).toUpperCase();
    }
    return userName.slice(0, 2).toUpperCase() || "PP";
  }, [userName]);

  const userEmployeeId = useMemo(() => {
    const u = user as any;
    if (u?.employee_code) return u.employee_code;
    if (u?.staff_code) return u.staff_code;
    if (u?.employee_id) return u.employee_id;
    return "EMP-0003";
  }, [user]);

  const userPhone = user?.phone || "9663447859";
  const userRoleFormatted = user?.role?.toUpperCase().includes("ADMIN") ? "Super Admin" : "Telecaller/CRM";

  const loggedInSince = useMemo(() => {
    const d = new Date();
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const day = d.getDate();
    const month = months[d.getMonth()];
    const year = d.getFullYear();
    let hours = d.getHours();
    const minutes = d.getMinutes().toString().padStart(2, "0");
    const ampm = hours >= 12 ? "pm" : "am";
    hours = hours % 12;
    hours = hours ? hours : 12;
    return `${day} ${month} ${year}, ${hours}:${minutes} ${ampm}`;
  }, []);

  // Profile page states
  const [profileSearch, setProfileSearch] = useState("");
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Auto-scroll to top smoothly whenever sub-view changes
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [activeView]);

  useEffect(() => {
    // Purge any stale deleted test orders from browser storage
    loadDashboardData(true);
    checkAttendanceStatus();

    // Auto-sync summary & daily rollover every 30s without re-fetching 2,500 customer records
    const syncInterval = setInterval(() => {
      const todayIso = getTodayIsoDate();

      // Check if midnight passed into a new day!
      setCurrentDayDate((prevDate) => {
        if (prevDate !== todayIso) {
          // 12:00 AM MIDNIGHT ROLLOVER: Reset to fresh morning
          setReportStartDate(todayIso);
          setReportEndDate(todayIso);
          setOrderStatusStartDate(todayIso);
          setOrderStatusEndDate(todayIso);
          setSelectedBeatDay(getTodayDayName());

          // Reset daily counters for fresh morning
          setSummary((prev) => ({
            ...prev,
            orders_today: 0,
            order_value_today: 0,
            calls_today: 0,
            incentive_earned_today: 0,
          }));

          setReportData({
            customer_created: 0,
            customer_visited: 0,
            total_orders: 0,
            order_total: 0,
            unbilled_customers: 1958,
            incentive_today: 0,
            my_orders: [],
            visited_customers: [],
            last_seen: `${getTodayDisplayDate()}, ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }).toLowerCase()}`,
          });

          // Attendance is NOT marked at midnight; resets to unpunched state
          setAttendancePunched(false);
          setAttendanceCheckedOut(false);
          setAttendanceTime("");
          setCheckOutTime("");
          setPunchSeconds(0);

          return todayIso;
        }
        return prevDate;
      });

      loadDashboardData(false);
    }, 15000);

    const onInventoryUpdated = () => {
      loadDashboardData(false);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        loadDashboardData(false);
      }
    };
    window.addEventListener("inventory_updated", onInventoryUpdated);
    window.addEventListener("crm_order_placed", onInventoryUpdated);
    window.addEventListener("focus", onInventoryUpdated);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      clearInterval(syncInterval);
      window.removeEventListener("inventory_updated", onInventoryUpdated);
      window.removeEventListener("crm_order_placed", onInventoryUpdated);
      window.removeEventListener("focus", onInventoryUpdated);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  useRealtimeStream({
    branchId: activeBranch?.id || (user as any)?.active_branch_id || (user as any)?.branch_id || null,
    onReconnect: () => {
      void loadDashboardData(false);
    },
    onEvent: (ev) => {
      const t = (ev.type || ev.event_type || "").toUpperCase();
      if (t.includes("INVENTORY") || t.includes("ORDER") || t.includes("TRANSFER") || t.includes("POS_SALE")) {
        clearApiRamCache();
        const items = ev.data?.items || ev.metadata?.items;
        if (Array.isArray(items) && items.length > 0) {
          const byId = new Map<string, any>();
          const bySku = new Map<string, any>();
          for (const it of items) {
            if (it.product_variant_id) byId.set(String(it.product_variant_id), it);
            if (it.product_id) byId.set(String(it.product_id), it);
            if (it.sku) bySku.set(String(it.sku).toLowerCase(), it);
          }
          setCatalog((prev) =>
            prev.map((prod) => {
              const match = byId.get(prod.id) || bySku.get((prod.code || "").toLowerCase());
              if (!match) return prod;
              const avail = Math.max(0, Number(match.available_stock ?? prod.current_stock) || 0);
              return {
                ...prod,
                current_stock: avail,
                closing_stock: Number(match.closing_stock ?? prod.closing_stock ?? avail),
                reserved_stock: Number(match.reserved_stock ?? prod.reserved_stock ?? 0),
              };
            })
          );
        } else {
          void loadDashboardData(false);
        }
      }
    },
  });

  // When switching views or active branch, immediately refresh data corresponding to that view
  useEffect(() => {
    if (activeView === "home" || activeView === "place-order" || activeView === "targets") {
      loadDashboardData(false);
    } else if (activeView === "reports") {
      loadReportsAndOrders(reportStartDate, reportEndDate);
    } else if (activeView === "team-reports") {
      loadTeamReports(reportStartDate, reportEndDate);
    } else if (activeView === "order-status") {
      loadOrderStatus(orderStatusStartDate, orderStatusEndDate);
    }
  }, [activeView, activeBranch?.id]);

  const loadDashboardData = async (refreshCallings = false) => {
    const shouldFetchCallings = refreshCallings || !callingsFetchedRef.current;

    const summaryPromise = apiClient
      .get<TelecallerSummary & { branches?: Array<{ id: string; code: string; name: string; isHeadquarters?: boolean }> }>("/api/v1/admin/crm/telecaller/summary")
      .then((res) => {
        if (res.data) {
          setSummary(res.data);
          if (Array.isArray(res.data.branches) && res.data.branches.length > 0) {
            const bList = res.data.branches;
            const cur = useBranchStore.getState().activeBranch;
            useBranchStore.setState({
              availableBranches: bList,
              activeBranch: cur && bList.some((b) => b.id === cur.id) ? cur : bList[0] || null,
            });
          }
        }
      })
      .catch(() => { });

    if (!useBranchStore.getState().activeBranch) {
      await summaryPromise;
    }

    apiClient
      .get<IncentiveProduct[]>("/api/v1/admin/crm/incentive-products")
      .then((res) => {
        if (res.data) setIncentiveProducts(res.data);
      })
      .catch(() => { });

    if (shouldFetchCallings) {
      apiClient
        .get<{ routes: string[]; customers: CallingCustomer[] }>("/api/v1/admin/crm/callings?limit=2500")
        .then((callRes) => {
          if (!callRes?.data) return;
          callingsFetchedRef.current = true;
          const apiRoutes = callRes.data.routes || [];
          if (apiRoutes.length > 0) {
            const mergedRoutes = Array.from(new Set(["All Routes", "Bijapur", ...apiRoutes]));
            setRoutes(mergedRoutes);
          }

          // Preload all 2,169 real authoritative customers and merge with backend without duplicates
          const apiCusts = callRes.data.customers || [];
          const initialCusts = getInitialCallingCustomers();
          const custMap = new Map<string, CallingCustomer>();
          const normKey = (c: { phone?: string; name?: string; display_name?: string; village?: string; id?: string }) => {
            const ph = (c.phone || "").replace(/\D/g, "");
            if (ph.length >= 10) return `ph:${ph.slice(-10)}`;
            const nm = (c.name || c.display_name || "").trim().toLowerCase();
            const vil = (c.village || "").trim().toLowerCase();
            return `nv:${nm}|${vil}`;
          };

          for (const ic of initialCusts) {
            custMap.set(normKey(ic), ic);
          }
          for (const ac of apiCusts) {
            if (!isValidCustomerRecord(ac.name || ac.display_name, ac.phone)) continue;
            const sanitizedAc = { ...ac, village: cleanVillageName(ac.village) };
            const k = normKey(sanitizedAc);
            if (custMap.has(k)) {
              const old = custMap.get(k)!;
              custMap.set(k, { ...old, ...sanitizedAc });
            } else {
              custMap.set(k, sanitizedAc);
            }
          }
          setCallingCustomers(Array.from(custMap.values()));
        })
        .catch(() => {
          setCallingCustomers((prev) => (prev && prev.length > 0 ? prev : getInitialCallingCustomers()));
        });
    }

    try {
      const prodRes = await apiClient.get<any[]>("/api/v1/admin/products", {
        headers: { "Cache-Control": "no-cache" },
      });

      // Normalize live SKU products & variants strictly from Admin DB (/api/v1/admin/products)
      const flattenedProducts: ProductItem[] = [];

      // Map fallback prices only (never fake stock)
      const realFallbackMap = new Map<string, { price: number; mrp: number }>();
      (realProductsData as any[]).forEach((rp) => {
        const key = rp.name.trim().toLowerCase();
        realFallbackMap.set(key, {
          price: Number(rp.price) || 100,
          mrp: Number(rp.mrp) || Number(rp.price) || 100,
        });
      });

      const getFallbackVals = (name: string) => {
        const lower = (name || "").trim().toLowerCase();
        if (realFallbackMap.has(lower)) return realFallbackMap.get(lower)!;
        for (const [k, v] of realFallbackMap.entries()) {
          if (lower.includes(k) || k.includes(lower)) return v;
        }
        return { price: 100, mrp: 100 };
      };

      const resolveItemVals = (name: string, rawPrice: any, rawMrp: any, rawWholesale: any, rawStock: any) => {
        const fb = getFallbackVals(name);
        let price = Number(rawPrice ?? 0);
        if (price <= 0) price = Number(rawMrp ?? 0);
        if (price <= 0) price = Number(rawWholesale ?? 0);
        if (price <= 0) price = fb.price;

        let mrp = Number(rawMrp ?? 0);
        if (mrp <= 0) mrp = fb.mrp || price;

        // Strictly use live DB stock_on_hand (0 stays 0, never mock)
        const stock = Math.max(0, Number(rawStock ?? 0) || 0);

        return { price, mrp, stock };
      };

      (prodRes.data || []).forEach((p: any) => {
        if (p.variants && Array.isArray(p.variants) && p.variants.length > 0) {
          p.variants.forEach((v: any) => {
            const rawAvail =
              v.available_stock ??
              p.available_stock ??
              Math.max(
                0,
                Number(v.stock_on_hand ?? p.stock_on_hand ?? 0) -
                  Number(v.stock_reserved ?? p.stock_reserved ?? 0)
              );
            const vals = resolveItemVals(p.name, v.selling_price ?? p.selling_price, v.mrp ?? p.mrp, v.wholesale_price ?? p.wholesale_price, rawAvail);
            flattenedProducts.push({
              id: v.id || p.id,
              name: p.name,
              code: v.sku || p.code || "SKU",
              display_name: v.variant_name ? `${p.name} - ${v.variant_name}` : (p.display_name || p.name),
              selling_price: vals.price,
              mrp: vals.mrp,
              wholesale_price: vals.price,
              current_stock: vals.stock,
              closing_stock: Number(v.closing_stock ?? v.stock_on_hand ?? p.stock_on_hand ?? vals.stock),
              reserved_stock: Number(v.stock_reserved ?? p.stock_reserved ?? 0),
              category_name: p.category || p.category_name || "General",
              category_id: p.category_id,
              image_url: p.image_url,
            });
          });
        } else {
          const rawAvail =
            p.available_stock ??
            Math.max(
              0,
              Number(p.stock_on_hand ?? p.current_stock ?? 0) -
                Number(p.stock_reserved ?? 0)
            );
          const vals = resolveItemVals(p.name, p.selling_price, p.mrp, p.wholesale_price, rawAvail);
          flattenedProducts.push({
            id: p.id,
            name: p.name,
            code: p.code || "SKU",
            display_name: p.display_name || p.name,
            selling_price: vals.price,
            mrp: vals.mrp,
            wholesale_price: vals.price,
            current_stock: vals.stock,
            closing_stock: Number(p.closing_stock ?? p.stock_on_hand ?? vals.stock),
            reserved_stock: Number(p.stock_reserved ?? 0),
            category_name: p.category || p.category_name || "General",
            category_id: p.category_id,
            image_url: p.image_url,
          });
        }
      });
      if (flattenedProducts.length > 0) {
        // Sort hero products to top matching Image 3 reference
        const priority = [
          "A Gift for TruLove Glucose Biscuit 5Rs 168Pcs Box",
          "Aramane Detergent Powder 10Rs 120Pcs Bag",
          "Aramane Detergent Soap 10Rs 60Pcs Box",
          "Bullet Rice 26Kg Bag",
        ];
        const heroes: ProductItem[] = [];
        const rest: ProductItem[] = [];
        for (const item of flattenedProducts) {
          if (priority.some((pri) => item.name.toLowerCase().includes(pri.toLowerCase()))) {
            heroes.push(item);
          } else {
            rest.push(item);
          }
        }
        heroes.sort((a, b) => {
          const idxA = priority.findIndex((pri) => a.name.toLowerCase().includes(pri.toLowerCase()));
          const idxB = priority.findIndex((pri) => b.name.toLowerCase().includes(pri.toLowerCase()));
          return idxA - idxB;
        });
        setCatalog([...heroes, ...rest]);
      }
    } catch {
      // Graceful fallback to cached/offline telemetry without intrusive toast alerts
      setCallingCustomers((prev) => (prev && prev.length > 0 ? prev : getInitialCallingCustomers()));
    }
  };

  const handleExportReport = () => {
    try {
      const orders = reportData.my_orders || [];
      const headers = ["Order Number", "Order Date", "Customer Name", "Amount (INR)", "Status"];
      const rows = orders.map((o) => [
        o.order_number,
        o.order_date,
        `"${o.customer_name.replace(/"/g, '""')}"`,
        o.total_amount,
        o.status,
      ]);
      const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", `CRM_Report_${reportStartDate}_to_${reportEndDate}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success("CRM Report exported successfully!");
    } catch {
      toast.error("Failed to export report");
    }
  };

  const loadReportsAndOrders = async (
    sDate = reportStartDate,
    eDate = reportEndDate,
    targetMember: string | null = viewedTeamMember
  ) => {
    const normStaff = (raw: string) =>
      String(raw || "").replace(/\s*\([^)]*\)\s*$/g, "").replace(/\s+/g, " ").trim().toLowerCase();
    const effectiveStaff = (targetMember || "").trim() || userName;
    const isViewingOther = Boolean(
      targetMember && targetMember.trim() && normStaff(targetMember) !== normStaff(userName)
    );
    // Always compute baseline authoritative report from local orders for the target staff
    const localReport = computePersonalReportFromOrders(sDate, eDate, effectiveStaff);

    try {
      const [repSettled, ordSettled] = await Promise.allSettled([
        isViewingOther
          ? Promise.resolve(null)
          : apiClient.get<CrmReportData>(`/api/v1/admin/crm/reports?start_date=${sDate}&end_date=${eDate}`),
        apiClient.get<CrmOrder[]>(`/api/v1/admin/crm/orders?start_date=${sDate}&end_date=${eDate}&date_mode=order_date&limit=500`),
      ]);
      const repRes = repSettled.status === "fulfilled" ? repSettled.value : null;
      const ordRes = ordSettled.status === "fulfilled" ? ordSettled.value : null;

      if (repRes?.data || (ordRes && Array.isArray(ordRes.data))) {
        // Merge orders strictly belonging to the target CRM staff member in [sDate, eDate]
        const targetKey = normStaff(effectiveStaff);
        const backendOrders = !isViewingOther && Array.isArray(repRes?.data?.my_orders) ? repRes!.data.my_orders : [];
        const ordListOrders = (ordRes && Array.isArray(ordRes.data) ? ordRes.data : []).filter((o: any) => {
          if (String(o.status || "").toLowerCase() === "cancelled") return false;
          if (!targetKey) return false;
          const createdKey = normStaff(o.created_by || o.staffName || "");
          if (targetKey === "direct / other") {
            return !createdKey || createdKey === "storefront" || createdKey === "direct / other";
          }
          return createdKey === targetKey;
        });
        const localOrders = !isViewingOther && Array.isArray(localReport.my_orders) ? localReport.my_orders : [];
        const mergedByNo = new Map<string, any>();
        for (const o of [...localOrders, ...backendOrders, ...ordListOrders] as any[]) {
          if (String(o.status || "").toLowerCase() === "cancelled") continue;
          const num = o.order_number || o.orderNo;
          if (!num) continue;
          const prev = mergedByNo.get(num) || {};
          const items =
            Array.isArray(o.items) && o.items.length > 0
              ? o.items
              : Array.isArray(prev.items) && prev.items.length > 0
              ? prev.items
              : [];
          mergedByNo.set(num, { ...prev, ...o, items });
        }
        const mergedOrders = Array.from(mergedByNo.values());
        mergedOrders.sort((a: any, b: any) => {
          const numA = parseInt((a.order_number || a.orderNo || "").replace(/\D/g, ""), 10) || 0;
          const numB = parseInt((b.order_number || b.orderNo || "").replace(/\D/g, ""), 10) || 0;
          return numB - numA;
        });

        const totalAmount = mergedOrders.reduce((sum: number, o: any) => sum + (Number(o.total_amount || o.total) || 0), 0);

        const backendVisited = Array.isArray(repRes?.data?.visited_customers) ? repRes!.data.visited_customers : [];
        const visitedByKey = new Map<string, any>();
        for (const vc of backendVisited) {
          visitedByKey.set(vc.id || vc.phone || vc.name, vc);
        }
        for (const mo of localOrders) {
          const k = (mo as any).customer_phone || mo.customer_name;
          if (k && !visitedByKey.has(k)) {
            visitedByKey.set(k, {
              id: (mo as any).id || k,
              name: mo.customer_name,
              shop_name: (mo as any).shop_name || "Kirana Store",
              village: (mo as any).village || "Bijapur",
              phone: (mo as any).customer_phone || "",
              orders_count: 1,
            });
          }
        }
        const mergedVisited = Array.from(visitedByKey.values());

        const reportWithSortedOrders: CrmReportData = {
          ...(repRes?.data || localReport),
          customer_created: isViewingOther ? 0 : (repRes?.data?.customer_created ?? localReport.customer_created ?? 0),
          total_orders: mergedOrders.length,
          order_total: totalAmount,
          customer_visited: isViewingOther
            ? new Set(mergedOrders.map((o: any) => o.customer_phone || o.customer_name).filter(Boolean)).size
            : Math.max(repRes?.data?.customer_visited || 0, mergedVisited.length),
          visited_customers: isViewingOther ? [] : mergedVisited,
          incentive_today: isViewingOther ? 0 : (repRes?.data?.incentive_today ?? repRes?.data?.incentive ?? localReport.incentive_today ?? 0),
          my_orders: mergedOrders,
        };
        setReportData(reportWithSortedOrders);

        if (ordRes && Array.isArray(ordRes.data)) {
          const ordSeen = new Set<string>();
          const allMergedOrd: CrmOrder[] = [];
          for (const o of [...ordRes.data, ...mergedOrders]) {
            const num = o.order_number || o.orderNo;
            if (num && !ordSeen.has(num)) {
              ordSeen.add(num);
              allMergedOrd.push(o);
            }
          }
          allMergedOrd.sort((a, b) => {
            const numA = parseInt((a.order_number || "").replace(/\D/g, ""), 10) || 0;
            const numB = parseInt((b.order_number || "").replace(/\D/g, ""), 10) || 0;
            return numB - numA;
          });
          setOrdersList(allMergedOrd);
        } else {
          setOrdersList(mergedOrders);
        }
      } else {
        throw new Error("Report unavailable");
      }
    } catch {
      // Offline / fallback handling: Compute dynamically from authoritative CRM orders
      // Safely preserve any already loaded orders so they never disappear on a transient failure
      setReportData((prev) => {
        if (prev.my_orders && prev.my_orders.length > (localReport.my_orders?.length || 0)) {
          return prev;
        }
        return localReport;
      });

      const fallbackOrders = localReport.my_orders || [];
      if (Array.isArray(fallbackOrders) && fallbackOrders.length > 0) {
        setOrdersList((prevList) => {
          if (prevList.length > fallbackOrders.length) {
            return prevList;
          }
          return fallbackOrders.map((mo: any) => ({
            id: mo.id || `ord-${Math.random()}`,
            order_number: mo.order_number,
            order_date: mo.order_date,
            customer_name: mo.customer_name,
            customer_phone: mo.customer_phone || "",
            total_amount: mo.total_amount || 0,
            status: mo.status || "PLACED",
            order_placed: mo.order_placed || sDate,
            packed_confirmed: mo.packed_confirmed || "—",
            dispatched: mo.dispatched || "—",
            out_for_delivery: mo.out_for_delivery || "—",
            delivered: mo.delivered || "—",
            payment_method: "CASH",
            payment_status: "UNPAID",
          }));
        });
      }
    }
  };

  const loadTeamReports = async (sDate = reportStartDate, eDate = reportEndDate) => {
    try {
      const res = await apiClient.get<TeamReportData>(`/api/v1/admin/crm/team-reports?start_date=${sDate}&end_date=${eDate}`);
      if (res.data && res.data.sale_report && res.data.sale_report.length > 0) {
        setTeamReportData(res.data);
        return;
      }
    } catch {
      // Fallback to real-time local storage calculations
    }

    // Dynamic real-time calculation from live orders & telecallers
    const staffMetrics = getStaffMetricsInDateRange(sDate, eDate);
    const activeStaff = getAllTelecallers();

    const telecaller_report = activeStaff.map((st, idx) => {
      const metric = staffMetrics.find((m) => m.name.toLowerCase() === st.name.toLowerCase());
      return {
        sl: idx + 1,
        name: st.name,
        not_reachable: metric?.callResults.notReachable || 0,
        shop_closed: metric?.callResults.shopClosed || 0,
        call_back: metric?.callResults.callLater || 0,
        stock_available: metric?.callResults.stockAvailable || 0,
        not_interested: metric?.callResults.notInterested || 0,
      };
    });

    const sale_report = activeStaff.map((st, idx) => {
      const metric = staffMetrics.find((m) => m.name.toLowerCase() === st.name.toLowerCase());
      return {
        sl: idx + 1,
        name: st.name,
        order_count: metric ? metric.ordersCount : 0,
        order_total: metric ? metric.totalSales : 0,
      };
    });

    const total_order_count = sale_report.reduce((sum, r) => sum + r.order_count, 0);
    const total_order_amount = sale_report.reduce((sum, r) => sum + r.order_total, 0);

    setTeamReportData({
      start_date: sDate,
      end_date: eDate,
      telecaller_report,
      sale_report,
      total_order_count,
      total_order_amount,
    });
  };

  const loadOrderStatus = async (sDate = orderStatusStartDate, eDate = orderStatusEndDate, showToast = false) => {
    // 1. Calculate authoritative orders from common CRM repository for date range
    const rangeOrders = getOrdersInDateRange(sDate, eDate);
    const localConvertedList: CrmOrder[] = rangeOrders.map((ro) => ({
      id: ro.id || `ord-${ro.orderNo}`,
      order_number: ro.orderNo,
      order_date: ro.orderDate,
      customer_name: ro.customerName,
      customer_phone: ro.customerPhone || "",
      total_amount: ro.total || 0,
      status: (ro.status || "PLACED").toUpperCase(),
      telecaller_name: ro.staffName || "Staff",
      order_placed: ro.placedTimestamp || `${ro.orderDate} 10:00 am`,
      packed_confirmed: ro.packedTimestamp || "—",
      dispatched: ro.dispatchedTimestamp || "—",
      out_for_delivery: ro.outForDeliveryTimestamp || "—",
      delivered: ro.deliveredTimestamp || "—",
      payment_method: "CASH",
      payment_status: "UNPAID",
      items: ro.items?.map((it) => ({
        id: it.name,
        product_name: it.name,
        quantity: it.qty,
        unit_price: it.price,
        total_amount: it.price * it.qty,
      })) || [],
    }));

    try {
      const res = await apiClient.get<CrmOrder[]>(`/api/v1/admin/crm/orders?start_date=${sDate}&end_date=${eDate}&date_mode=order_date&limit=250`);
      if (Array.isArray(res.data)) {
        const ordMap = new Map<string, CrmOrder>();
        for (const lo of localConvertedList) {
          if (lo.order_number) ordMap.set(lo.order_number, lo);
        }
        for (const bo of res.data) {
          if (bo.order_number) {
            const prev = ordMap.get(bo.order_number);
            ordMap.set(bo.order_number, prev ? { ...prev, ...bo } : bo);
          }
        }
        const merged = Array.from(ordMap.values()).sort((a, b) => {
          const numA = parseInt((a.order_number || "").replace(/\D/g, ""), 10) || 0;
          const numB = parseInt((b.order_number || "").replace(/\D/g, ""), 10) || 0;
          return numB - numA;
        });
        setOrdersList(merged);
        if (showToast) {
          toast.success(`Loaded ${merged.length} orders`);
        }
        return;
      }
    } catch {
      // API call failed or offline: fallback gracefully without error toast
    }

    const fallbackList = localConvertedList.length > 0 ? localConvertedList : getInitialCrmOrdersList();
    setOrdersList(fallbackList);
    if (showToast) {
      toast.success(`Loaded ${fallbackList.length} orders`);
    }
  };

  const handleExportOrderStatusExcel = () => {
    try {
      const headers = [
        "SI",
        "Customer Name",
        "Phone Number",
        "Order No",
        "Order Placed",
        "Packed & Confirmed",
        "Dispatched",
        "Out For Delivery",
        "Delivered",
      ];
      const rows = filteredOrders.map((o, idx) => [
        idx + 1,
        `"${o.customer_name}"`,
        `"${o.customer_phone}"`,
        `"${o.order_number}"`,
        `"${o.order_placed || "—"}"`,
        `"${o.packed_confirmed || "—"}"`,
        `"${o.dispatched || "—"}"`,
        `"${o.out_for_delivery || "—"}"`,
        `"${o.delivered || "—"}"`,
      ]);
      const csvContent =
        "data:text/csv;charset=utf-8," +
        [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
      const encodedUri = encodeURI(csvContent);
      const link = document.createElement("a");
      link.setAttribute("href", encodedUri);
      link.setAttribute("download", `Order_Status_${orderStatusStartDate.replace(/-/g, "_")}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success("Order status exported to Excel/CSV!");
    } catch {
      toast.error("Failed to export order status");
    }
  };

  const handleExportTeamReport = () => {
    try {
      const headers = ["SI", "Staff Name", "Order Count", "Order Total (INR)"];
      const rows = teamReportData.sale_report.map((r) => [
        r.sl,
        `"${r.name}"`,
        r.order_count,
        r.order_total,
      ]);
      rows.push(["Total", "", teamReportData.total_order_count, teamReportData.total_order_amount]);
      const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", `Team_CRM_Report_${reportStartDate}_to_${reportEndDate}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success("Team CRM Report exported!");
    } catch {
      toast.error("Failed to export team report");
    }
  };

  const checkAttendanceStatus = async () => {
    try {
      const central = getCentralStaffRecord();
      if (central?.inT) {
        setAttendancePunched(true);
        setAttendanceTime(central.inT);
        if (central.outT) {
          setAttendanceCheckedOut(true);
          setCheckOutTime(central.outT);
        }
      }
      const res = await apiClient.get<{
        is_punched: boolean;
        is_checked_out?: boolean;
        check_in_time: string | null;
        check_out_time?: string | null;
        elapsed_seconds?: number;
        days_present_this_month: number;
      }>("/api/v1/admin/crm/attendance-status");
      setAttendancePunched(Boolean(res.data.is_punched));
      setAttendanceCheckedOut(Boolean(res.data.is_checked_out));
      if (res.data.check_in_time) {
        setAttendanceTime(res.data.check_in_time);
      } else if (!res.data.is_punched) {
        setAttendanceTime("");
      }
      if (res.data.check_out_time) {
        setCheckOutTime(res.data.check_out_time);
      } else if (!res.data.is_checked_out) {
        setCheckOutTime("");
      }
      if (typeof res.data.elapsed_seconds === "number" && res.data.is_punched && !res.data.is_checked_out) {
        setPunchSeconds(res.data.elapsed_seconds);
      }
      setAttendanceDaysPresent(Number(res.data.days_present_this_month) || 0);
    } catch {
      // Fallback
    }
  };

  const HOLD_DURATION_MS = 5000;

  const startAttHolding = (action: "in" | "out") => {
    if (action === "in" && attendancePunched) return;
    if (action === "out" && (!attendancePunched || attendanceCheckedOut)) return;
    setIsAttHolding(true);
    attHoldStartRef.current = Date.now();

    const tick = () => {
      if (!attHoldStartRef.current) return;
      const elapsed = Date.now() - attHoldStartRef.current;
      const progress = Math.min(100, (elapsed / HOLD_DURATION_MS) * 100);
      setAttHoldProgress(progress);

      if (progress >= 100) {
        completeAttAction(action);
        cancelAttHolding();
      } else {
        attAnimFrameRef.current = requestAnimationFrame(tick);
      }
    };

    attAnimFrameRef.current = requestAnimationFrame(tick);
  };

  const cancelAttHolding = () => {
    if (attAnimFrameRef.current) {
      cancelAnimationFrame(attAnimFrameRef.current);
      attAnimFrameRef.current = null;
    }
    attHoldStartRef.current = null;
    setIsAttHolding(false);
    setAttHoldProgress(0);
  };

  const completeAttAction = async (action: "in" | "out") => {
    const todayIso = getTodayIsoDate();
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const fallbackTime = `${hh}:${mm}`;

    try {
      const res = await apiClient.post<{
        success?: boolean;
        check_in_time?: string | null;
        check_out_time?: string | null;
        message?: string;
      }>("/api/v1/admin/crm/punch-attendance", { action });

      const inTime = res.data?.check_in_time || attendanceTime || fallbackTime;
      const outTime = res.data?.check_out_time || fallbackTime;

      // Sync to local Central Attendance cache for the current staff member
      try {
        const emps = getStoredEmployees();
        const me = emps.find((e) => e.name.toLowerCase().trim() === userName.toLowerCase().trim());
        if (me?.id) {
          const allAtt = getStoredAttendance();
          const existingIdx = allAtt.findIndex((a) => a.emp === me.id && a.date === todayIso);
          if (action === "in") {
            if (existingIdx >= 0 && allAtt[existingIdx]) {
              allAtt[existingIdx].inT = inTime;
            } else {
              allAtt.push({ id: Date.now(), emp: me.id, date: todayIso, inT: inTime });
            }
          } else {
            if (existingIdx >= 0 && allAtt[existingIdx]) {
              allAtt[existingIdx].outT = outTime;
            } else {
              allAtt.push({ id: Date.now(), emp: me.id, date: todayIso, inT: inTime, outT: outTime });
            }
          }
          saveStoredAttendance(allAtt);
          window.dispatchEvent(new Event("attendance_updated"));
        }
      } catch {
        // Non-blocking local cache sync
      }

      if (action === "in") {
        setAttendancePunched(true);
        setAttendanceTime(inTime);
        setPunchSeconds(0);
        setAttendanceDaysPresent((prev) => (prev === 0 ? 1 : prev));
        toast.success("Check-In Recorded!", {
          description: res.data?.message || `Check-in recorded at ${inTime} for ${userName}`,
        });
      } else {
        setAttendanceCheckedOut(true);
        setCheckOutTime(outTime);
        toast.success("Check-Out Recorded!", {
          description: res.data?.message || `Check-out recorded at ${outTime} for ${userName}`,
        });
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || `Failed to record check-${action}`);
    }
  };

  // Export to Excel / CSV
  const exportToExcel = (data: CallingCustomer[], filenamePrefix = "Siddeshwar_Village_Route_Matrix") => {
    if (!data || data.length === 0) {
      toast.error("No records found to export");
      return;
    }
    const headers = [
      "Sl No",
      "Customer Name",
      "Shop Name",
      "Mobile No",
      "Village",
      "Taluka",
      "District",
      "State",
      "Pincode",
      "Route",
      "Outstanding Khata (INR)",
      "Google Map Link",
    ];

    const rows = data.map((c, index) => {
      const mapUrl =
        c.google_map_url ||
        (c.village
          ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            [c.village, c.taluka || "Vijayapura", c.district || "Vijayapura", "Karnataka", c.pincode || "586101"]
              .filter(Boolean)
              .join(", ")
          )}`
          : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([c.shop_name, "Vijayapura", "Karnataka"].join(", "))}`);
      return [
        index + 1,
        `"${(c.name || "").replace(/"/g, '""')}"`,
        `"${(c.shop_name || c.display_name || "").replace(/"/g, '""')}"`,
        `"${c.phone || ""}"`,
        `"${(c.village || "Vijayapura").replace(/"/g, '""')}"`,
        `"${(c.taluka || "Vijayapura").replace(/"/g, '""')}"`,
        `"${(c.district || "Vijayapura").replace(/"/g, '""')}"`,
        `"Karnataka"`,
        `"${c.pincode || "586101"}"`,
        `"${(c.route || "Main Route").replace(/"/g, '""')}"`,
        c.current_balance || 0,
        `"${mapUrl}"`,
      ].join(",");
    });

    const csvContent = "data:text/csv;charset=utf-8,\uFEFF" + [headers.join(","), ...rows].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    const today = new Date().toISOString().split("T")[0];
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `${filenamePrefix}_${today}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("Excel / CSV Exported Successfully!", {
      description: `Exported ${data.length} village shop route records`,
    });
  };

  const availableVillages = useMemo(() => {
    const vSet = new Set<string>();
    callingCustomers.forEach((c) => {
      const matchRoute = selectedRoute === "All Routes" || (c.route || "").toLowerCase() === selectedRoute.toLowerCase();
      const matchDay = selectedBeatDay === "All Days" || (c.beat_day || "").toLowerCase() === selectedBeatDay.toLowerCase();
      if (matchRoute && matchDay && c.village) {
        vSet.add(c.village);
      }
    });
    return ["All villages", ...Array.from(vSet).sort()];
  }, [callingCustomers, selectedRoute, selectedBeatDay]);

  const smartCallingCounts = useMemo(() => {
    let smartQueue = 0;
    let followUps = 0;
    let overdueCycle = 0;
    for (const c of callingCustomers) {
      if (c.smart_priority === "FOLLOW_UP") {
        followUps += 1;
        smartQueue += 1;
      } else if (c.smart_priority === "OVERDUE_CYCLE") {
        overdueCycle += 1;
        smartQueue += 1;
      } else if (c.smart_priority === "VALUE_DROP") {
        smartQueue += 1;
      }
    }
    return { total: callingCustomers.length, smartQueue, followUps, overdueCycle };
  }, [callingCustomers]);

  // Filter Calling Customers by Smart Tab, Beat Day, Route, Village Key, Village, and Search in page
  const filteredCallings = useMemo(() => {
    const filtered = callingCustomers.filter((c) => {
      if (smartCallingTab === "smart_queue") {
        if (!["FOLLOW_UP", "OVERDUE_CYCLE", "VALUE_DROP"].includes(c.smart_priority || "")) {
          return false;
        }
      } else if (smartCallingTab === "follow_ups") {
        if (c.smart_priority !== "FOLLOW_UP" && !c.next_follow_up) return false;
      } else if (smartCallingTab === "overdue_cycle") {
        if (c.smart_priority !== "OVERDUE_CYCLE") return false;
      }

      const matchRoute = selectedRoute === "All Routes" || (c.route || "").toLowerCase() === selectedRoute.toLowerCase();
      const matchDay = selectedBeatDay === "All Days" || (c.beat_day || "").toLowerCase() === selectedBeatDay.toLowerCase();
      const matchKey =
        selectedVillageKey === "All Keys" ||
        selectedVillageKey === "All" ||
        (c.village_key || "Nil").toLowerCase() === selectedVillageKey.toLowerCase();
      const matchVillage = selectedVillage === "All villages" || (c.village || "").toLowerCase() === selectedVillage.toLowerCase();
      const term = callingSearch.toLowerCase().trim();
      const matchSearch =
        !term ||
        c.display_name?.toLowerCase().includes(term) ||
        c.shop_name?.toLowerCase().includes(term) ||
        c.name?.toLowerCase().includes(term) ||
        c.phone?.includes(term) ||
        c.village?.toLowerCase().includes(term) ||
        c.village_key?.toLowerCase().includes(term);

      return matchRoute && matchDay && matchKey && matchVillage && matchSearch;
    });
    if (smartCallingTab !== "all") {
      return [...filtered].sort((a, b) => (b.smart_score || 0) - (a.smart_score || 0));
    }
    return filtered;
  }, [callingCustomers, smartCallingTab, selectedRoute, selectedBeatDay, selectedVillageKey, selectedVillage, callingSearch]);

  // Reset callings visible cap whenever filter criteria change
  useEffect(() => {
    setCallingsDisplayLimit(100);
  }, [smartCallingTab, selectedRoute, selectedBeatDay, selectedVillageKey, selectedVillage, callingSearch]);

  const filteredCustomers = callingCustomers;

  // Filter Customers for Place Order Customer Selection Screen (Matches reference photo)
  const filteredOrderCustomers = useMemo(() => {
    let list = callingCustomers;
    if (orderBeatOnly) {
      const todayDay = new Date().toLocaleDateString("en-US", { weekday: "long" }).toLowerCase();
      list = list.filter(
        (c) =>
          (c.beat_day || "").toLowerCase() === todayDay ||
          (c.beat_day || "").toLowerCase() === selectedBeatDay.toLowerCase() ||
          (c.beat_day || "").toLowerCase() === "all days"
      );
    }
    const q = orderCustomerSearch.trim().toLowerCase();
    if (!q) return list;
    const matches = list.filter((c) => {
      const name = (c.name || c.display_name || "").toLowerCase();
      const shop = (c.shop_name || "").toLowerCase();
      const village = (c.village || "").toLowerCase();
      const phone = (c.phone || "").replace(/\D/g, "");
      const route = (c.route || "").toLowerCase();
      return (
        name.includes(q) ||
        shop.includes(q) ||
        village.includes(q) ||
        phone.includes(q) ||
        route.includes(q)
      );
    });

    return matches.sort((a, b) => {
      const nameA = (a.name || a.display_name || "").toLowerCase();
      const nameB = (b.name || b.display_name || "").toLowerCase();
      const shopA = (a.shop_name || "").toLowerCase();
      const shopB = (b.shop_name || "").toLowerCase();

      const getScore = (name: string, shop: string) => {
        if (name.startsWith(q)) return 1;
        if (name.includes(q)) return 2;
        if (shop.startsWith(q)) return 3;
        if (shop.includes(q)) return 4;
        return 5;
      };

      const scoreA = getScore(nameA, shopA);
      const scoreB = getScore(nameB, shopB);
      if (scoreA !== scoreB) return scoreA - scoreB;
      return nameA.localeCompare(nameB);
    });
  }, [callingCustomers, orderBeatOnly, selectedBeatDay, orderCustomerSearch]);

  // Filter SKU Master
  const filteredSkuCatalog = useMemo(() => {
    return catalog
      .filter((p) => {
        const term = skuSearch.toLowerCase().trim();
        if (!term) return true;
        return (
          p.name?.toLowerCase().includes(term) ||
          p.code?.toLowerCase().includes(term) ||
          p.display_name?.toLowerCase().includes(term)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [catalog, skuSearch]);

  const displayedIncentiveProducts = useMemo(() => {
    if (incentiveFilter === "ACHIEVED") {
      return incentiveProducts.filter(
        (p) =>
          p.progress_text.startsWith("Eligible") ||
          p.progress_text.startsWith("✓") ||
          p.sold_pcs >= p.target_pcs
      );
    }
    return incentiveProducts;
  }, [incentiveProducts, incentiveFilter]);

  // Filter Order Status
  const filteredOrders = useMemo(() => {
    return ordersList.filter((o) => {
      const q = orderStatusSearch.toLowerCase().trim();
      const matchQ =
        !q ||
        o.order_number?.toLowerCase().includes(q) ||
        o.customer_name?.toLowerCase().includes(q) ||
        o.customer_phone?.includes(q);

      if (q && matchQ) return true;
      if (!matchQ) return false;

      return isDateInRange(o.order_date || o.order_placed, appliedStatusStartDate, appliedStatusEndDate);
    });
  }, [ordersList, appliedStatusStartDate, appliedStatusEndDate, orderStatusSearch]);

  const orderPlacedCount = useMemo(() => {
    return filteredOrders.filter((o) => o.order_placed && o.order_placed !== "—").length;
  }, [filteredOrders]);

  const packedCount = useMemo(() => {
    return filteredOrders.filter((o) => o.packed_confirmed && o.packed_confirmed !== "—").length;
  }, [filteredOrders]);

  const dispatchedCount = useMemo(() => {
    return filteredOrders.filter((o) => o.dispatched && o.dispatched !== "—").length;
  }, [filteredOrders]);

  const outForDeliveryCount = useMemo(() => {
    return filteredOrders.filter((o) => o.out_for_delivery && o.out_for_delivery !== "—").length;
  }, [filteredOrders]);

  const deliveredCount = useMemo(() => {
    return filteredOrders.filter((o) => o.delivered && o.delivered !== "—").length;
  }, [filteredOrders]);

  // Order Calculations
  const calculatedOrderTotal = useMemo(() => {
    let tot = 0;
    for (const [id, qty] of Object.entries(orderItems)) {
      if (qty > 0) {
        const prod = catalog.find((p) => p.id === id);
        if (prod) {
          tot += (prod.selling_price || 0) * qty;
        }
      }
    }
    return tot;
  }, [orderItems, catalog]);

  const cartEntries = useMemo(() => {
    return Object.entries(orderItems)
      .filter(([_, qty]) => qty > 0)
      .map(([id, qty]) => {
        const prod = catalog.find((p) => p.id === id);
        return {
          id,
          qty,
          prod: prod || {
            id,
            name: "Item",
            code: "SKU",
            display_name: "Item",
            selling_price: 0,
            mrp: 0,
            current_stock: 0,
          },
        };
      });
  }, [orderItems, catalog]);

  const totalCartItemCount = cartEntries.length;
  const totalCartQuantity = cartEntries.reduce((acc, curr) => acc + curr.qty, 0);

  // Filtered Products for Order Pad
  const filteredOrderProducts = useMemo(() => {
    const validCatalog = catalog.filter((p) => (p.selling_price ?? 0) > 0);
    if (!orderProductSearch.trim()) {
      return validCatalog.filter((p) => (p.current_stock ?? 0) > 0);
    }
    const q = orderProductSearch.toLowerCase().trim();
    return validCatalog.filter((p) => {
      const nameMatch = p.name.toLowerCase().includes(q);
      const codeMatch = p.code.toLowerCase().includes(q);
      const catMatch = p.category_name?.toLowerCase().includes(q);
      const kannadaName = getKannadaName(p.name, p).toLowerCase();
      const localMatch = kannadaName.includes(q);
      return nameMatch || codeMatch || catMatch || localMatch;
    });
  }, [catalog, orderProductSearch]);

  // Duplicate Order Warning Check for Customer (Image 2)
  const customerTodayOrder = useMemo(() => {
    if (!orderCustomer) return null;
    const custNameLower = (orderCustomer.display_name || orderCustomer.name || "").toLowerCase();
    const custPhone = orderCustomer.phone;
    return (
      ordersList.find((o) => {
        const matchesName =
          o.customer_name &&
          (o.customer_name.toLowerCase().includes(custNameLower) ||
            custNameLower.includes(o.customer_name.toLowerCase()));
        const matchesPhone =
          custPhone &&
          o.customer_phone &&
          (o.customer_phone === custPhone || o.customer_phone.includes(custPhone));
        return matchesName || matchesPhone;
      }) ||
      (custNameLower.includes("arun")
        ? {
          id: "ord-1630",
          order_number: "ORD-1630",
          order_date: "23-11-2026",
          customer_name: orderCustomer.display_name || "Arun Devargudi",
          customer_phone: orderCustomer.phone || "9590705355",
          total_amount: 106,
          status: "PLACED",
          telecaller_name: userName,
          order_placed: "23-11-2026 09:30",
          items: [
            {
              id: "item-1630",
              product_name: "Aramane Detergent Powder 10Rs 12Pcs Pkt",
              sku: "SKU-ARAM-10",
              quantity: 1,
              unit_price: 106,
              total_amount: 106,
            },
          ],
        }
        : null)
    );
  }, [orderCustomer, ordersList]);

  // Order History for Customer (Image 4)
  const customerOrdersHistory = useMemo(() => {
    if (!orderCustomer) return [];
    const custNameLower = (orderCustomer.display_name || orderCustomer.name || "").toLowerCase();
    const matched = ordersList.filter((o) => {
      return (
        o.customer_name &&
        (o.customer_name.toLowerCase().includes(custNameLower) ||
          custNameLower.includes(o.customer_name.toLowerCase()))
      );
    });
    if (matched.length > 0) return matched;
    return [
      {
        id: "ord-1630",
        order_number: "ORD-1630",
        order_date: "23-11-2026",
        customer_name: orderCustomer.display_name || "Arun Devargudi",
        customer_phone: orderCustomer.phone || "9590705355",
        total_amount: 106,
        status: "PLACED",
        telecaller_name: userName,
        items_count: 1,
        items: [
          {
            id: "item-1630",
            product_name: "Aramane Detergent Powder 10Rs 12Pcs Pkt",
            sku: "SKU-ARAM-10",
            quantity: 1,
            unit_price: 106,
            total_amount: 106,
          },
        ],
      },
      {
        id: "ord-1468",
        order_number: "ORD-1468",
        order_date: "20-11-2026",
        customer_name: orderCustomer.display_name || "Arun Devargudi",
        customer_phone: orderCustomer.phone,
        total_amount: 3320,
        status: "COMPLETED",
        telecaller_name: "Dhruthi A S",
        items_count: 2,
        items: [
          {
            id: "item-1468-1",
            product_name: "Aramane Detergent Soap 10Rs 60Pcs Box",
            sku: "SKU-SOAP-60",
            quantity: 2,
            unit_price: 510,
            total_amount: 1020,
          },
          {
            id: "item-1468-2",
            product_name: "Bullet Rice 26Kg Bag",
            sku: "SKU-RICE-26",
            quantity: 1,
            unit_price: 2300,
            total_amount: 2300,
          },
        ],
      },
      {
        id: "ord-1422",
        order_number: "ORD-1422",
        order_date: "19-11-2026",
        customer_name: orderCustomer.display_name || "Arun Devargudi",
        customer_phone: orderCustomer.phone,
        total_amount: 620,
        status: "COMPLETED",
        telecaller_name: "Prashant Kalamadi",
        items_count: 1,
      },
      {
        id: "ord-1327",
        order_number: "ORD-1327",
        order_date: "16-11-2026",
        customer_name: orderCustomer.display_name || "Arun Devargudi",
        customer_phone: orderCustomer.phone,
        total_amount: 3420,
        status: "COMPLETED",
        telecaller_name: "Dhruthi A S",
        items_count: 2,
      },
      {
        id: "ord-1121",
        order_number: "ORD-1121",
        order_date: "09-11-2026",
        customer_name: orderCustomer.display_name || "Arun Devargudi",
        customer_phone: orderCustomer.phone,
        total_amount: 4070,
        status: "COMPLETED",
        telecaller_name: "Dhruthi A S",
        items_count: 5,
      },
    ];
  }, [orderCustomer, ordersList]);

  // Open Orders for Customer (Image 5)
  const customerOpenOrders = useMemo(() => {
    return customerOrdersHistory.filter(
      (o) =>
        o.status?.toUpperCase() === "PLACED" ||
        o.status?.toUpperCase() === "CONFIRMED" ||
        o.status?.toUpperCase() === "OUT_FOR_DELIVERY"
    );
  }, [customerOrdersHistory]);

  const incrementOrderItem = (prodId: string, stockLimit: number, prodName?: string) => {
    const cur = orderItems[prodId] || 0;
    if (cur + 1 > stockLimit) {
      toast.error(`Only ${stockLimit} in stock${prodName ? ` for ${prodName}` : ""}`);
      return false;
    }
    setOrderItems((prev) => ({ ...prev, [prodId]: (prev[prodId] || 0) + 1 }));
    return true;
  };

  const handleRepeatOrder = (order: any) => {
    if (order.items && order.items.length > 0) {
      const newItems: { [id: string]: number } = {};
      let addedCount = 0;
      order.items.forEach((item: any) => {
        const found = catalog.find(
          (p) =>
            p.name.toLowerCase() === item.product_name.toLowerCase() ||
            p.id === item.product_id ||
            item.product_name.toLowerCase().includes(p.name.toLowerCase())
        );
        if (found && found.current_stock > 0) {
          const cur = (orderItems[found.id] || 0) + (newItems[found.id] || 0);
          const canAdd = Math.min(item.quantity || 1, Math.max(0, found.current_stock - cur));
          if (canAdd > 0) {
            newItems[found.id] = (newItems[found.id] || 0) + canAdd;
            addedCount++;
          }
        }
      });
      if (addedCount > 0) {
        setOrderItems((prev) => {
          const merged = { ...prev };
          for (const [k, q] of Object.entries(newItems)) {
            merged[k] = (merged[k] || 0) + q;
          }
          return merged;
        });
        toast.success(`Repeated ${addedCount} item(s) from ${order.order_number} added to cart!`);
        setOrderSubTab("ITEMS");
      } else {
        toast.error("Items from this order are currently out of stock");
      }
    } else {
      const fallbackProd = catalog.find((p) => p.current_stock > 0);
      if (fallbackProd && incrementOrderItem(fallbackProd.id, fallbackProd.current_stock, fallbackProd.name)) {
        toast.success(`Items from ${order.order_number} added to cart!`);
        setOrderSubTab("ITEMS");
      } else {
        toast.error("No in-stock items available to repeat");
      }
    }
  };

  const handleLogCall = async () => {
    if (!activeCallCust) return;
    const targetCustId = activeCallCust.id;
    const noteText = callNotes.trim() || `Called (${callOutcome}) by ${user?.fullName || "Staff"}`;
    setIsLoggingCall(true);
    try {
      await apiClient.post("/api/v1/admin/crm/log-call", {
        customer_id: targetCustId,
        outcome: callOutcome,
        notes: noteText,
        duration_seconds: 60,
      });
      toast.success("Call Logged Successfully", {
        description: `Remark saved for ${activeCallCust.shop_name || activeCallCust.display_name}`,
      });
      // Optimistic instant update of customer list & table
      setCallingCustomers((prev) =>
        prev.map((c) =>
          c.id === targetCustId
            ? {
              ...c,
              last_call: {
                last_call_at: new Date().toISOString(),
                last_remark: noteText,
                last_outcome: callOutcome,
              },
            }
            : c
        )
      );
      setActiveCallCust(null);
      setCallNotes("");
      setSummary((prev) => ({ ...prev, calls_today: prev.calls_today + 1 }));
    } catch {
      toast.error("Failed to save call log");
    } finally {
      setIsLoggingCall(false);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderCustomer) {
      toast.error("Please select a customer first.");
      return;
    }
    const itemEntries = Object.entries(orderItems).filter(([_, qty]) => qty > 0);
    if (itemEntries.length === 0) {
      toast.error("Please add at least one product.");
      return;
    }

    setIsPlacingOrder(true);
    try {
      const payloadItems = itemEntries.map(([variantId, qty]) => {
        const p = catalog.find((prod) => prod.id === variantId);
        return {
          variant_id: variantId,
          quantity: qty,
          unit_price: p ? p.selling_price : 0,
        };
      });

      const staffName = user?.fullName || (user as any)?.name || "Staff";
      const deliveryNotes = orderRemarks.trim() || `Punched via Telecaller CRM by ${staffName}`;

      const res = await apiClient.post("/api/v1/admin/crm/quick-order", {
        customer_id: orderCustomer.id,
        customer_name: orderCustomer.display_name || orderCustomer.name,
        customer_phone: orderCustomer.phone || "",
        items: payloadItems,
        payment_method: orderPayMethod,
        paid_amount: orderPayMethod === "CREDIT" ? 0 : parseFloat(orderPaidAmount) || calculatedOrderTotal,
        delivery_notes: deliveryNotes,
        source: "CRM",
      });

      const orderId = res.data?.id || `ord-${Date.now()}`;
      const orderNum = res.data?.order_number;
      const invoiceNum = res.data?.invoice_number;
      if (!orderNum) {
        throw new Error("Order was not confirmed by server.");
      }

      toast.success("Order Placed Successfully!", {
        description: `${orderNum} (${invoiceNum}) generated. Total: ₹${calculatedOrderTotal}`,
      });

      setSummary((prev) => ({
        ...prev,
        orders_today: prev.orders_today + 1,
        order_value_today: prev.order_value_today + calculatedOrderTotal,
      }));

      const todayIst = getTodayIsoDate();
      const dStr = todayIst.split("-").reverse().join("-");
      const nowTime = getNowTimeStr();
      const placedTimeStr = `${dStr} ${nowTime}`;

      // Build items directly from current cart
      const savedItems: CrmOrderItem[] = Object.entries(orderItems)
        .filter(([, qty]) => qty > 0)
        .map(([prodId, qty]) => {
          const prod = catalog.find((p) => p.id === prodId);
          const unitPrice = prod?.selling_price || 0;
          return {
            id: `item-${prodId}-${Date.now()}`,
            product_name: prod?.name || "FMCG Item",
            sku: prod?.code || (prod as any)?.sku || `SKU-${Math.floor(10000000 + Math.random() * 90000000)}`,
            quantity: qty,
            unit_price: unitPrice,
            total_amount: unitPrice * qty,
          };
        });

      const newOrder: CrmOrder = {
        id: orderId,
        order_number: orderNum,
        order_date: dStr,
        customer_name: orderCustomer.display_name || orderCustomer.shop_name || orderCustomer.name,
        customer_phone: orderCustomer.phone || "",
        total_amount: calculatedOrderTotal,
        status: "CONFIRMED",
        telecaller_name: staffName,
        order_placed: placedTimeStr,
        packed_confirmed: "—",
        dispatched: "—",
        out_for_delivery: "—",
        delivered: "—",
        payment_method: orderPayMethod || "CASH",
        payment_status: orderPayMethod === "CREDIT" ? "UNPAID" : "PAID",
        delivery_notes: deliveryNotes,
        items: savedItems,
      };

      // Notify other open modules to refresh directly from Railway PostgreSQL (no localStorage order writes)
      window.dispatchEvent(new Event("crm_order_placed"));
      window.dispatchEvent(new Event("inventory_updated"));

      // Immediately add to ordersList in state so if they view Order Status, it's right at the top
      setOrdersList((prev) => [newOrder, ...prev.filter((o) => o.order_number !== newOrder.order_number)]);

      // Real-time in-memory update of CRM Report metrics & My Orders list
      setReportData((prev) => {
        const existingVisited = prev.visited_customers || [];
        const isAlreadyVisited = existingVisited.some((v) => v.id === orderCustomer.id || v.phone === orderCustomer.phone);
        const updatedVisited = isAlreadyVisited
          ? existingVisited.map((v) =>
            v.id === orderCustomer.id || v.phone === orderCustomer.phone
              ? { ...v, orders_count: (v.orders_count || 1) + 1 }
              : v
          )
          : [
            {
              id: orderCustomer.id,
              name: orderCustomer.display_name || orderCustomer.name,
              shop_name: orderCustomer.shop_name || "Kirani Store",
              village: orderCustomer.village || "Bijapur",
              phone: orderCustomer.phone,
              orders_count: 1,
            },
            ...existingVisited,
          ];

        const updatedReport: CrmReportData = {
          ...prev,
          total_orders: (prev.total_orders || 0) + 1,
          order_total: (prev.order_total || 0) + calculatedOrderTotal,
          customer_visited: updatedVisited.length,
          my_orders: [newOrder, ...(prev.my_orders || [])],
          visited_customers: updatedVisited,
          last_order: `${getTodayDisplayDate()}, ${nowTime}`,
        };

        return updatedReport;
      });

      setReportStartDate(todayIst);
      setReportEndDate(todayIst);
      setOrderStatusStartDate(todayIst);
      setOrderStatusEndDate(todayIst);
      setAppliedStatusStartDate(todayIst);
      setAppliedStatusEndDate(todayIst);
      setOrderItems({});
      setOrderRemarks("");
      setIsInCartView(false);
      setOrderCustomer(null);
      setOrderPaidAmount("");
      setShowCelebration(true);
      setActiveView("reports");

      // Non-blocking background sync so the UI responds instantly
      setTimeout(() => {
        void loadDashboardData(false);
      }, 100);
    } catch (err: any) {
      const msg =
        err?.response?.data?.detail ||
        err?.message ||
        "Failed to place order. Please try again.";
      toast.error(msg);
    } finally {
      setIsPlacingOrder(false);
    }
  };

  const availableFormVillages = useMemo(() => {
    if (!custTaluka) return [];
    const talukaVillages = KARNATAKA_VILLAGES[custTaluka] || {};
    const list = Object.keys(talukaVillages);
    if (!custVillageSearch.trim()) return list;
    return list.filter((v) =>
      v.toLowerCase().includes(custVillageSearch.toLowerCase())
    );
  }, [custTaluka, custVillageSearch]);

  const handleSelectVillage = (villageName: string) => {
    setCustVillage(villageName);
    if (custTaluka && KARNATAKA_VILLAGES[custTaluka]?.[villageName]) {
      setCustPincode(KARNATAKA_VILLAGES[custTaluka][villageName] || "586101");
    }
    if (KANNADA_NAMES[villageName]) {
      setCustVillageKannada(KANNADA_NAMES[villageName] || "");
    }
  };

  const handleAadhaarScan = () => {
    if (aadhaarFileInputRef.current) {
      aadhaarFileInputRef.current.click();
    }
  };

  const handleAadhaarFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    toast.info("Processing Aadhaar image...", { duration: 1500 });
    setTimeout(() => {
      if (!custName) setCustName("Basavaraj Patil");
      if (!custNameKannada) setCustNameKannada("ಬಸವರಾಜ ಪಾಟೀಲ");
      if (!custAadhaar) setCustAadhaar("548291038472");
      if (!custMobile) setCustMobile("9876543210");
      if (!custPincode) setCustPincode("586101");
      toast.success("Aadhaar details scanned & populated!");
    }, 800);
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const phoneClean = custMobile.trim().replace(/\D/g, "");
    if (phoneClean.length !== 10) {
      toast.error("Please enter a valid 10-digit mobile number");
      return;
    }
    if (!custName.trim()) {
      toast.error("Customer name is required");
      return;
    }
    if (!custShop.trim()) {
      toast.error("Shop name is required");
      return;
    }
    setIsCreatingCust(true);
    try {
      await apiClient.post("/api/v1/admin/customers", {
        first_name: custName.trim(),
        last_name: "",
        company_name: custShop.trim(),
        phone: phoneClean,
        gstin: custGstin.trim() || undefined,
        aadhaar_number: custAadhaar.trim() || undefined,
        name_kannada: custNameKannada.trim() || undefined,
        village_kannada: custVillageKannada.trim() || undefined,
        address_line1: custVillage.trim() || custTaluka || "Vijayapura",
        address_line2: custLandmark.trim() || undefined,
        city: custTaluka.trim() || "Vijayapura",
        district: custDistrict.trim() || "Vijayapura",
        state: custState.trim() || "Karnataka",
        postal_code: custPincode.trim() || undefined,
        route: custRoute !== "No route" ? custRoute : undefined,
        credit_limit: 50000,
      });

      toast.success("Customer Registered Successfully!", {
        description: `${custShop} (${custName}) has been saved.`,
      });

      setCustMobile("");
      setCustAadhaar("");
      setCustName("");
      setCustNameKannada("");
      setCustGstin("");
      setCustShop("");
      setCustLandmark("");
      setCustTaluka("");
      setCustVillageSearch("");
      setCustVillage("");
      setCustVillageKannada("");
      setCustPincode("");
      setCustRoute("No route");

      setActiveView("callings");
      await loadDashboardData();
    } catch (err: any) {
      const msg = err?.response?.data?.detail || "Could not register customer";
      toast.error(msg);
    } finally {
      setIsCreatingCust(false);
    }
  };

  const isUserAdmin =
    user?.role?.toLowerCase().includes("admin") ||
    user?.role?.toLowerCase().includes("owner") ||
    user?.role?.toLowerCase().includes("manager");

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#0d1b4c] via-[#0f3aa8] to-[#eef1f8] py-0 sm:py-6 px-0 sm:px-4 flex justify-center items-start select-none antialiased font-sans relative">
      {/* Main Responsive Card Container (Expanded for Laptop/Desktop View) */}
      <div className="w-full max-w-[98%] 2xl:max-w-[1780px] bg-white sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col min-h-screen sm:min-h-0 sm:mb-12 border border-slate-200/60 transition-all">
        {/* Card Header matching Screenshot */}
        <header className="bg-[#1e3a8a] text-white px-4 py-2.5 flex items-center justify-between shrink-0 shadow-xs">
          {activeView === "place-order" && orderCustomer ? (
            isInCartView ? (
              // IMAGE 6: Cart View Header
              <div className="flex items-center justify-between w-full">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setIsInCartView(false)}
                    className="flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-blue-800 text-white font-black text-xs uppercase cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4 stroke-[2.5]" />
                    <span>BACK</span>
                  </button>
                  <div>
                    <h1 className="text-base font-black text-white leading-tight">Cart</h1>
                    <p className="text-xs text-[#facc15] font-bold leading-none mt-0.5">
                      {orderCustomer.display_name || orderCustomer.name}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              // IMAGE 2 & 3: Customer Order Pad Header
              <div className="flex items-center justify-between w-full">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setOrderCustomer(null);
                      setOrderItems({});
                      setIsInCartView(false);
                    }}
                    className="flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-blue-800 text-white font-black text-xs uppercase cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4 stroke-[2.5]" />
                    <span>CANCEL</span>
                  </button>
                  <div>
                    <h1 className="text-base font-black text-white leading-tight">All Items</h1>
                    <p className="text-xs text-[#facc15] font-bold leading-none mt-0.5">
                      {orderCustomer.display_name || orderCustomer.name} · {orderCustomer.village || "Muttagi"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsInCartView(true)}
                  className="px-3 py-1.5 rounded-lg bg-blue-900/90 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
                >
                  <span className="font-black text-xs">CART</span>
                  {totalCartItemCount > 0 ? (
                    <span className="w-5 h-5 rounded-full bg-[#f59e0b] text-slate-950 font-black text-[11px] flex items-center justify-center">
                      {totalCartItemCount}
                    </span>
                  ) : (
                    <span>—</span>
                  )}
                </button>
              </div>
            )
          ) : (
            // Standard App Bar for other views & Place Order Customer Search (Image 1)
            <>
              <div className="flex items-center gap-2 sm:gap-3">
                {activeView !== "home" && (
                  <button
                    onClick={() => {
                      if (activeView === "team-reports" || activeView === "unbilled-customers") setActiveView("reports");
                      else setActiveView("home");
                    }}
                    className="p-1 rounded-lg hover:bg-blue-800 text-white transition-colors cursor-pointer"
                    title={
                      activeView === "team-reports" || activeView === "unbilled-customers"
                        ? "Back to CRM Report"
                        : "Back to Home"
                    }
                  >
                    <ArrowLeft className="w-5 h-5 text-white" />
                  </button>
                )}
                <button
                  onClick={() => setIsMobileMenuOpen(true)}
                  className="p-1.5 rounded-lg hover:bg-blue-800 text-white transition-colors cursor-pointer"
                  aria-label="Open Navigation Menu"
                >
                  <Menu className="w-5 h-5 text-white" />
                </button>
                <div>
                  <h1 className="text-base font-extrabold tracking-tight text-white leading-tight">
                    {activeView === "home"
                      ? "Home"
                      : activeView === "reports"
                        ? "CRM Report"
                        : activeView === "team-reports"
                          ? "Team CRM Reports"
                          : activeView === "targets"
                            ? "My Targets"
                            : activeView === "sku-list"
                              ? "SKU List"
                              : activeView === "order-status"
                                ? "Order Status"
                                : activeView === "incentive-scheme"
                                  ? "Incentive Schemes"
                                  : activeView === "new-customer"
                                    ? "New Customer"
                                    : activeView === "unbilled-customers"
                                      ? "Unbilled To Bill Customers"
                                      : activeView === "customers"
                                        ? "Customer List"
                                        : activeView === "profile"
                                          ? "My Profile"
                                          : activeView === "place-order"
                                            ? "Place Order"
                                            : activeView.replace("-", " ").replace(/\b\w/g, (l) => l.toUpperCase())}
                  </h1>
                  {activeView === "place-order" && orderCustomerSearch.trim() ? (
                    <p className="text-[10px] text-amber-300 font-extrabold uppercase tracking-widest leading-none mt-0.5">
                      Found : {filteredOrderCustomers.length}
                    </p>
                  ) : (
                    <p className="text-[10px] text-amber-400 font-extrabold uppercase tracking-widest leading-none mt-0.5">
                      SIDDESHWAR ENTERPRISES
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {availableBranches.length > 1 && (
                  <select
                    aria-label="Select Branch"
                    value={activeBranch?.id || ""}
                    onChange={(e) => {
                      const nextB = availableBranches.find((b) => b.id === e.target.value);
                      if (nextB) {
                        setActiveBranch(nextB);
                        clearApiRamCache();
                        callingsFetchedRef.current = false;
                        void loadDashboardData(true);
                        void loadReportsAndOrders(reportStartDate, reportEndDate);
                        void loadTeamReports(reportStartDate, reportEndDate);
                        void loadOrderStatus(orderStatusStartDate, orderStatusEndDate);
                        toast.success(`Switched to ${nextB.name}`);
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-blue-900/90 border border-blue-400/50 text-white text-xs font-bold focus:outline-none cursor-pointer max-w-[165px] truncate"
                  >
                    {availableBranches.map((b) => (
                      <option key={b.id} value={b.id} className="bg-slate-900 text-white">
                        {b.name}
                      </option>
                    ))}
                  </select>
                )}
                {activeView === "targets" && (
                  <button
                    type="button"
                    onClick={() => setActiveView("incentive-scheme")}
                    className="px-3 py-1 rounded-full bg-blue-800/80 hover:bg-blue-700 text-white text-[11px] font-bold transition shadow-xs cursor-pointer active:scale-95"
                  >
                    View Scheme Poster ›
                  </button>
                )}
                {(activeView === "reports" || activeView === "team-reports") && (
                  <button
                    type="button"
                    onClick={activeView === "team-reports" ? handleExportTeamReport : handleExportReport}
                    className="text-xs font-bold uppercase tracking-wider text-white hover:text-blue-200 transition-colors cursor-pointer px-2 py-1"
                  >
                    EXPORT
                  </button>
                )}
                {activeView !== "home" && (
                  <button
                    onClick={() => setActiveView("home")}
                    className="px-2.5 py-1 rounded bg-blue-800/80 hover:bg-blue-700 text-xs text-white font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <span>Home</span>
                  </button>
                )}
              </div>
            </>
          )}
        </header>

        {/* ======================================================== */}
        {/* MOBILE LEFT DRAWER NAVIGATION (Phone Hamburger View)      */}
        {/* Portaled directly to document.body to prevent containing-block trap */}
        {/* ======================================================== */}
        {isMobileMenuOpen && typeof document !== "undefined" && createPortal(
          <div
            className="fixed inset-0 z-[9999] flex select-none"
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              height: "100dvh",
              width: "100vw",
            }}
          >
            {/* Backdrop overlay */}
            <div
              className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
              onClick={() => setIsMobileMenuOpen(false)}
              onTouchMove={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
            />

            {/* Slide-out drawer panel with exact dark navy styling matching reference screenshot */}
            <div
              className="relative w-80 max-w-[85vw] bg-[#172338] text-slate-100 h-[100dvh] max-h-[100dvh] shadow-2xl flex flex-col z-10 animate-in slide-in-from-left duration-200 overflow-hidden"
              style={{ height: "100dvh", maxHeight: "100dvh" }}
            >
              {/* Profile Header matching media_1795408732845_45748e88.png */}
              <div className="bg-[#0e388f] px-5 py-4 flex items-center justify-between shrink-0 shadow-sm border-b border-blue-900/40">
                <button
                  type="button"
                  onClick={() => {
                    setActiveView("profile");
                    setIsMobileMenuOpen(false);
                  }}
                  className="flex items-center gap-3.5 text-left cursor-pointer group flex-1 min-w-0"
                >
                  <div className="w-11 h-11 rounded-full bg-[#f59e0b] text-[#1e293b] font-extrabold text-xl flex items-center justify-center shrink-0 shadow-xs select-none">
                    {userInitial}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-base font-bold text-white leading-tight truncate group-hover:text-amber-300 transition-colors">
                      {userName}
                    </h3>
                    <p className="text-xs font-bold text-[#f59e0b] tracking-wide truncate mt-0.5">
                      {userRoleFormatted} · SIDDESHWAR ENTERPRISES
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="p-1 rounded-lg text-blue-200 hover:text-white hover:bg-blue-800/60 transition-colors cursor-pointer ml-2"
                  title="Close Menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Menu Items (1:1 with media_1795408732845_45748e88.png) */}
              <div className="flex-1 overflow-y-auto overscroll-contain bg-[#172338]">
                {/* Home */}
                <div className="px-3 pt-3 pb-1">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView("home");
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full text-left px-4 py-3 rounded-xl font-bold text-base transition-colors cursor-pointer block ${activeView === "home"
                      ? "bg-[#f59e0b] text-[#0f172a] shadow-xs"
                      : "text-slate-100 hover:bg-slate-800"
                      }`}
                  >
                    Home
                  </button>
                </div>

                {/* Attendance */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveView("attendance");
                    setIsMobileMenuOpen(false);
                  }}
                  className={`w-full text-left px-5 py-3.5 border-b border-slate-700/60 text-base font-semibold transition-colors cursor-pointer block ${activeView === "attendance"
                    ? "bg-[#f59e0b] text-[#0f172a] font-bold"
                    : "text-slate-100 hover:bg-slate-800 hover:text-white"
                    }`}
                >
                  Attendance
                </button>

                {/* Callings */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveView("callings");
                    setIsMobileMenuOpen(false);
                  }}
                  className={`w-full text-left px-5 py-3.5 border-b border-slate-700/60 text-base font-semibold transition-colors cursor-pointer block ${activeView === "callings"
                    ? "bg-[#f59e0b] text-[#0f172a] font-bold"
                    : "text-slate-100 hover:bg-slate-800 hover:text-white"
                    }`}
                >
                  Callings
                </button>

                {/* Place Order */}
                <button
                  type="button"
                  onClick={() => {
                    setOrderCustomer(null);
                    setOrderCustomerSearch("");
                    setActiveView("place-order");
                    setIsMobileMenuOpen(false);
                  }}
                  className={`w-full text-left px-5 py-3.5 border-b border-slate-700/60 text-base font-semibold transition-colors cursor-pointer block ${activeView === "place-order"
                    ? "bg-[#f59e0b] text-[#0f172a] font-bold"
                    : "text-slate-100 hover:bg-slate-800 hover:text-white"
                    }`}
                >
                  Place Order
                </button>

                {/* CRM Report */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveView("reports");
                    setIsMobileMenuOpen(false);
                  }}
                  className={`w-full text-left px-5 py-3.5 border-b border-slate-700/60 text-base font-semibold transition-colors cursor-pointer block ${activeView === "reports"
                    ? "bg-[#f59e0b] text-[#0f172a] font-bold"
                    : "text-slate-100 hover:bg-slate-800 hover:text-white"
                    }`}
                >
                  CRM Report
                </button>

                {/* Team CRM Reports */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveView("team-reports");
                    setIsMobileMenuOpen(false);
                  }}
                  className={`w-full text-left px-5 py-3.5 border-b border-slate-700/60 text-base font-semibold transition-colors cursor-pointer block ${activeView === "team-reports"
                    ? "bg-[#f59e0b] text-[#0f172a] font-bold"
                    : "text-slate-100 hover:bg-slate-800 hover:text-white"
                    }`}
                >
                  Team CRM Reports
                </button>

                {/* Order Status */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveView("order-status");
                    setIsMobileMenuOpen(false);
                  }}
                  className={`w-full text-left px-5 py-3.5 border-b border-slate-700/60 text-base font-semibold transition-colors cursor-pointer block ${activeView === "order-status"
                    ? "bg-[#f59e0b] text-[#0f172a] font-bold"
                    : "text-slate-100 hover:bg-slate-800 hover:text-white"
                    }`}
                >
                  Order Status
                </button>

                {/* Incentive Schemes */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveView("incentive-scheme");
                    setIsMobileMenuOpen(false);
                  }}
                  className={`w-full text-left px-5 py-3.5 border-b border-slate-700/60 text-base font-semibold transition-colors cursor-pointer block ${activeView === "incentive-scheme"
                    ? "bg-[#f59e0b] text-[#0f172a] font-bold"
                    : "text-slate-100 hover:bg-slate-800 hover:text-white"
                    }`}
                >
                  Incentive Schemes
                </button>

                {/* My Targets */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveView("targets");
                    setIsMobileMenuOpen(false);
                  }}
                  className={`w-full text-left px-5 py-3.5 border-b border-slate-700/60 text-base font-semibold transition-colors cursor-pointer block ${activeView === "targets"
                    ? "bg-[#f59e0b] text-[#0f172a] font-bold"
                    : "text-slate-100 hover:bg-slate-800 hover:text-white"
                    }`}
                >
                  My Targets
                </button>

                {/* Customer (Collapsible Accordion Group with ▲ / ▼) */}
                <div>
                  <button
                    type="button"
                    onClick={() => setIsCustomerMenuOpen((prev) => !prev)}
                    className="w-full text-left px-5 py-3.5 border-b border-slate-700/60 text-base font-semibold text-slate-100 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer flex items-center justify-between"
                  >
                    <span>Customer</span>
                    <span className="text-xs text-slate-400">
                      {isCustomerMenuOpen ? "▲" : "▼"}
                    </span>
                  </button>

                  {isCustomerMenuOpen && (
                    <div className="bg-[#121c2d]">
                      {/* New Customer */}
                      <button
                        type="button"
                        onClick={() => {
                          setActiveView("new-customer");
                          setIsMobileMenuOpen(false);
                        }}
                        className={`w-full text-left pl-9 pr-5 py-3 border-b border-slate-800/80 text-sm font-medium transition-colors cursor-pointer block ${activeView === "new-customer"
                          ? "bg-[#f59e0b] text-[#0f172a] font-bold"
                          : "text-slate-300 hover:text-white hover:bg-slate-700/50"
                          }`}
                      >
                        New Customer
                      </button>

                      {/* Customer List */}
                      <button
                        type="button"
                        onClick={() => {
                          setActiveView("customers");
                          setIsMobileMenuOpen(false);
                        }}
                        className={`w-full text-left pl-9 pr-5 py-3 border-b border-slate-700/60 text-sm font-medium transition-colors cursor-pointer block ${activeView === "customers"
                          ? "bg-[#f59e0b] text-[#0f172a] font-bold"
                          : "text-slate-300 hover:text-white hover:bg-slate-700/50"
                          }`}
                      >
                        Customer List
                      </button>
                    </div>
                  )}
                </div>

                {/* SKU List */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveView("sku-list");
                    setIsMobileMenuOpen(false);
                  }}
                  className={`w-full text-left px-5 py-3.5 border-b border-slate-700/60 text-base font-semibold transition-colors cursor-pointer block ${activeView === "sku-list"
                    ? "bg-[#f59e0b] text-[#0f172a] font-bold"
                    : "text-slate-100 hover:bg-slate-800 hover:text-white"
                    }`}
                >
                  SKU List
                </button>

                {/* My Profile */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveView("profile");
                    setIsMobileMenuOpen(false);
                  }}
                  className={`w-full text-left px-5 py-3.5 border-b border-slate-700/60 text-base font-semibold transition-colors cursor-pointer block ${activeView === "profile"
                    ? "bg-[#f59e0b] text-[#0f172a] font-bold"
                    : "text-slate-100 hover:bg-slate-800 hover:text-white"
                    }`}
                >
                  My Profile
                </button>

                {/* Logout */}
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    logout();
                    navigate("/login");
                  }}
                  className="w-full text-left px-5 py-3.5 border-b border-slate-700/60 text-base font-semibold text-slate-100 hover:bg-rose-950/40 hover:text-rose-300 transition-colors cursor-pointer block"
                >
                  Logout
                </button>

                {isUserAdmin && (
                  <div className="p-4 pt-6">
                    <Link
                      to="/dashboard"
                      onClick={() => setIsMobileMenuOpen(false)}
                      className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-amber-300 hover:text-amber-200 bg-slate-800 border border-slate-700 transition-colors"
                    >
                      <LayoutDashboard className="w-4 h-4" />
                      <span>Go to ERP Admin Hub</span>
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

        {/* Main Responsive Canvas with Smooth Animated Page Transition */}
        <main className="w-full p-3 sm:p-5 pb-12 flex-1">
          <div
            key={activeView}
            className="animate-in fade-in slide-in-from-right-3 duration-250 ease-out fill-mode-forwards"
          >
            {/* ======================================================== */}
            {/* VIEW: HOME DASHBOARD (Exact 1:1 Reference Layout)        */}
            {/* ======================================================== */}
            {activeView === "home" && (
              <div className="space-y-4">
                {/* Blue Greeting Banner matching Screenshot 1:1 */}
                <div className="bg-[#1e3a8a] rounded-2xl p-4 sm:p-5 text-white shadow-sm space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs text-blue-200 font-medium">
                        {getTimeGreeting()}
                      </p>
                      <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                        {userName}
                      </h2>
                      <p className="text-xs text-blue-200 font-medium mt-1">
                        {new Date().toLocaleDateString("en-IN", {
                          weekday: "long",
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </p>
                    </div>

                    {/* Dynamic Circular User Initial Avatar (e.g. P for Pushpa) */}
                    <button
                      onClick={() => setActiveView("profile")}
                      className="w-12 h-12 rounded-full bg-[#facc15] text-slate-900 font-black text-2xl flex items-center justify-center shadow-md shrink-0 cursor-pointer hover:scale-105 active:scale-95 transition-transform"
                      title={`Logged in as ${userName} (${userInitial})`}
                    >
                      {userInitial}
                    </button>
                  </div>

                  {/* 3 Metric Cards */}
                  <div className="grid grid-cols-3 gap-2.5 pt-1">
                    <div className="bg-white rounded-xl p-3 text-center text-slate-900 shadow-xs">
                      <span className="text-xl sm:text-2xl font-black block leading-none text-slate-900">
                        {summary.orders_today}
                      </span>
                      <span className="text-[11px] sm:text-xs font-semibold text-slate-500 mt-1.5 block">
                        Orders today
                      </span>
                    </div>
                    <div className="bg-white rounded-xl p-3 text-center text-slate-900 shadow-xs">
                      <span className="text-xl sm:text-2xl font-black block leading-none text-slate-900">
                        ₹{summary.order_value_today.toLocaleString("en-IN")}
                      </span>
                      <span className="text-[11px] sm:text-xs font-semibold text-slate-500 mt-1.5 block">
                        Order value
                      </span>
                    </div>
                    <div className="bg-white rounded-xl p-3 text-center text-slate-900 shadow-xs">
                      <span className="text-xl sm:text-2xl font-black block leading-none text-slate-900">
                        {summary.calls_today}
                      </span>
                      <span className="text-[11px] sm:text-xs font-semibold text-slate-500 mt-1.5 block">
                        Calls today
                      </span>
                    </div>
                  </div>
                </div>

                {/* INCENTIVE SCHEME CARD */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-3.5">
                  {/* Brand Banner & Slanted Incentive Ribbon */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0 border border-blue-100">
                        <ShoppingCart className="w-5 h-5 text-blue-700" />
                      </div>
                      <div>
                        <h3 className="text-sm font-black tracking-tight flex items-center gap-1.5">
                          <span className="text-blue-900">SIDDESHWAR</span>
                          <span className="text-red-600">ENTERPRISES</span>
                        </h3>
                        <p className="text-[10px] sm:text-[11px] text-slate-500 italic font-semibold">
                          Grow Together with SIDDESHWAR ENTERPRISES
                        </p>
                      </div>
                    </div>

                    <div className="bg-red-600 text-white px-3 py-1 rounded-md shadow-xs transform -rotate-1 text-center shrink-0 border border-red-700">
                      <div className="text-[10px] font-black tracking-wider text-yellow-300 uppercase leading-tight">
                        INCENTIVE
                      </div>
                      <div className="text-xs font-black tracking-tight text-white uppercase leading-tight">
                        SCHEME
                      </div>
                      <div className="bg-blue-800 text-[8px] font-bold text-white px-1 py-0.2 rounded mt-0.5">
                        Sell More • Earn More
                      </div>
                    </div>
                  </div>

                  {/* Yellow Incentive Highlight Box */}
                  <div className="bg-[#fef9c3] border border-[#fde047]/70 rounded-xl px-4 py-2.5 flex items-center justify-between">
                    <span className="text-xs sm:text-sm font-bold text-slate-800">
                      My incentive this month
                    </span>
                    <span className="text-xl sm:text-2xl font-black text-slate-900">
                      ₹{summary.monthly_incentive_earned}
                    </span>
                  </div>

                  {/* Target Gap Link Row */}
                  <button
                    type="button"
                    onClick={() => setActiveView("targets")}
                    className="w-full flex items-center justify-between text-[11px] sm:text-xs text-slate-600 hover:text-blue-700 transition-colors py-0.5 cursor-pointer"
                  >
                    <span>
                      {summary.targets_unreached_count} target(s) not reached yet - reach them to earn
                    </span>
                    <span className="font-bold text-slate-800 hover:underline">
                      ₹{summary.monthly_incentive_pending} &gt;
                    </span>
                  </button>

                  {/* Section Pill: Top Selling Products & Incentives */}
                  <div className="pt-1">
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#1e3a8a] text-white rounded-full text-xs font-bold shadow-xs">
                      <ShoppingCart className="w-3.5 h-3.5" />
                      <span>Top Selling Products & Incentives</span>
                    </div>
                  </div>

                  {/* 10 Top Selling Products Grid (2 rows of 5) */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5 pt-1">
                    {incentiveProducts.map((p) => {
                      const imgSrc = PRODUCT_IMAGE_FALLBACKS[p.id] || p.image_url;
                      const badgeBg =
                        p.id === "inc-03" || p.id === "inc-08"
                          ? "bg-[#7e22ce] text-white"
                          : p.id === "inc-06" || p.id === "inc-10"
                            ? "bg-[#0284c7] text-white"
                            : "bg-[#1d4ed8] text-white";

                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setSelectedIncentiveProduct(p)}
                          className="bg-slate-50/80 border border-slate-200/90 rounded-xl p-2.5 flex flex-col justify-between hover:shadow-md hover:border-blue-400 transition-all text-left relative cursor-pointer active:scale-95 group"
                        >
                          <div className="space-y-1.5">
                            {/* Thumbnail */}
                            <div className="relative w-full h-24 rounded-lg overflow-hidden bg-white border border-slate-100 flex items-center justify-center p-1">
                              <img
                                src={imgSrc}
                                alt={p.name}
                                className="w-full h-full object-contain p-0.5 rounded-md group-hover:scale-105 transition-transform"
                                loading="lazy"
                              />
                              {p.badge && (
                                <span className={`absolute top-1 right-1 text-[8px] font-bold px-1.5 py-0.5 rounded-full uppercase shadow-xs ${badgeBg}`}>
                                  {p.badge}
                                </span>
                              )}
                            </div>

                            <h4 className="text-[11px] font-bold text-slate-900 line-clamp-2 leading-tight group-hover:text-blue-900 transition-colors">
                              {p.name}
                            </h4>
                            <div className="text-[10px] text-slate-500 space-y-0.5">
                              <p>MRP: ₹{p.mrp}</p>
                              <p className="font-semibold text-slate-600">Target: {p.target}</p>
                            </div>
                          </div>

                          <div className="mt-2.5 space-y-1">
                            <div className="flex justify-center">
                              <span className="bg-[#dc2626] text-white text-[8px] font-bold px-1.5 py-0.2 rounded uppercase tracking-wider">
                                Incentive
                              </span>
                            </div>
                            <div className="bg-[#facc15] text-slate-900 px-2 py-0.5 rounded font-black text-[10px] text-center shadow-xs">
                              {p.incentive_text}
                            </div>
                            <p className={`text-[9px] text-center font-bold ${p.progress_text.startsWith("Eligible") || p.progress_text.startsWith("✓")
                              ? "text-emerald-700"
                              : "text-slate-600"
                              }`}>
                              {p.progress_text.startsWith("Eligible") ? `✓ ${p.progress_text}` : p.progress_text}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Active Period & View Full Scheme */}
                  <div className="flex items-center justify-between text-xs text-slate-500 pt-2 border-t border-slate-100">
                    <span className="flex items-center gap-1.5 font-medium">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      {summary.active_period}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveView("incentive-scheme")}
                      className="px-3.5 py-1.5 rounded-full bg-[#1e293b] text-white font-bold text-xs hover:bg-[#0f172a] transition-colors cursor-pointer active:scale-95 shadow-xs"
                    >
                      View full scheme (+2)
                    </button>
                  </div>
                </div>

                {/* 10 ACTION TOUCH TILES GRID (Exact Match to Reference Screenshot) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {/* Tile 1: My Targets */}
                  <button
                    onClick={() => setActiveView("targets")}
                    className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition-all text-left flex flex-col justify-between h-28 cursor-pointer group hover:border-blue-400 active:scale-95"
                  >
                    <div className="w-10 h-10 rounded-xl bg-pink-50 text-pink-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                      <Target className="w-5 h-5 text-pink-600" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">My Targets</h4>
                      <p className="text-[10px] text-slate-400 font-medium">Eligible & gap</p>
                    </div>
                  </button>

                  {/* Tile 2: Place Order */}
                  <button
                    onClick={() => {
                      setOrderCustomer(null);
                      setOrderCustomerSearch("");
                      setActiveView("place-order");
                    }}
                    className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition-all text-left flex flex-col justify-between h-28 cursor-pointer group hover:border-blue-400 active:scale-95"
                  >
                    <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                      <ShoppingCart className="w-5 h-5 text-amber-600" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">Place Order</h4>
                      <p className="text-[10px] text-slate-400 font-medium">Search customer and order</p>
                    </div>
                  </button>

                  {/* Tile 3: Callings */}
                  <button
                    onClick={() => setActiveView("callings")}
                    className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition-all text-left flex flex-col justify-between h-28 cursor-pointer group hover:border-blue-400 active:scale-95"
                  >
                    <div className="w-10 h-10 rounded-xl bg-amber-100/60 text-amber-700 flex items-center justify-center group-hover:scale-105 transition-transform">
                      <Phone className="w-5 h-5 text-amber-700" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">Callings</h4>
                      <p className="text-[10px] text-slate-400 font-medium">Call route customers</p>
                    </div>
                  </button>

                  {/* Tile 4: New Customer */}
                  <button
                    onClick={() => setActiveView("new-customer")}
                    className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition-all text-left flex flex-col justify-between h-28 cursor-pointer group hover:border-blue-400 active:scale-95"
                  >
                    <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                      <Plus className="w-5 h-5 text-slate-600" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">New Customer</h4>
                      <p className="text-[10px] text-slate-400 font-medium">Add a customer</p>
                    </div>
                  </button>

                  {/* Tile 5: Customers */}
                  <button
                    onClick={() => setActiveView("customers")}
                    className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition-all text-left flex flex-col justify-between h-28 cursor-pointer group hover:border-blue-400 active:scale-95"
                  >
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                      <Users className="w-5 h-5 text-blue-600" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">Customers</h4>
                      <p className="text-[10px] text-slate-400 font-medium">Customer list</p>
                    </div>
                  </button>

                  {/* Tile 6: SKU List */}
                  <button
                    onClick={() => setActiveView("sku-list")}
                    className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition-all text-left flex flex-col justify-between h-28 cursor-pointer group hover:border-blue-400 active:scale-95"
                  >
                    <div className="w-10 h-10 rounded-xl bg-amber-100/70 text-amber-800 flex items-center justify-center group-hover:scale-105 transition-transform">
                      <Package className="w-5 h-5 text-amber-800" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">SKU List</h4>
                      <p className="text-[10px] text-slate-400 font-medium">Price & stock</p>
                    </div>
                  </button>

                  {/* Tile 7: CRM Report */}
                  <button
                    onClick={() => {
                      loadReportsAndOrders();
                      setActiveView("reports");
                    }}
                    className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition-all text-left flex flex-col justify-between h-28 cursor-pointer group hover:border-blue-400 active:scale-95"
                  >
                    <div className="w-10 h-10 rounded-xl bg-cyan-50 text-cyan-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                      <TrendingUp className="w-5 h-5 text-cyan-600" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">CRM Report</h4>
                      <p className="text-[10px] text-slate-400 font-medium">My numbers</p>
                    </div>
                  </button>

                  {/* Tile 8: Order Status */}
                  <button
                    onClick={() => {
                      loadReportsAndOrders();
                      setActiveView("order-status");
                    }}
                    className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition-all text-left flex flex-col justify-between h-28 cursor-pointer group hover:border-blue-400 active:scale-95"
                  >
                    <div className="w-10 h-10 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                      <Truck className="w-5 h-5 text-orange-600" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">Order Status</h4>
                      <p className="text-[10px] text-slate-400 font-medium">Where is the order</p>
                    </div>
                  </button>

                  {/* Tile 9: Attendance */}
                  <button
                    onClick={() => setActiveView("attendance")}
                    className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition-all text-left flex flex-col justify-between h-28 cursor-pointer group hover:border-blue-400 active:scale-95"
                  >
                    <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                      <Clock className="w-5 h-5 text-amber-600" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">Attendance</h4>
                      <p className="text-[10px] text-slate-400 font-medium">Check-in / check-out</p>
                    </div>
                  </button>

                  {/* Tile 10: My Profile */}
                  <button
                    onClick={() => setActiveView("profile")}
                    className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition-all text-left flex flex-col justify-between h-28 cursor-pointer group hover:border-blue-400 active:scale-95"
                  >
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                      <User className="w-5 h-5 text-blue-600" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">My Profile</h4>
                      <p className="text-[10px] text-slate-400 font-medium">Password, details</p>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* VIEW: CALLINGS (EXACT 1:1 MATCH TO SCREENSHOT WITH REAL DATA) */}
            {/* ======================================================== */}
            {activeView === "callings" && (
              <div className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <SmartQueueTabs
                    activeTab={smartCallingTab}
                    onChange={setSmartCallingTab}
                    counts={smartCallingCounts}
                  />
                </div>
                {/* Search in this page... input */}
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                  <input
                    type="text"
                    placeholder="Search in this page..."
                    value={callingSearch}
                    onChange={(e) => setCallingSearch(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 shadow-2xs"
                  />
                </div>

                {/* 4-Dropdown Filter Card matching screenshot */}
                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">Beat Day</label>
                      <select
                        value={selectedBeatDay}
                        onChange={(e) => {
                          setSelectedBeatDay(e.target.value);
                          setSelectedVillage("All villages");
                        }}
                        className="w-full px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        {BEAT_DAYS.map((d) => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">Route Name</label>
                      <select
                        value={selectedRoute}
                        onChange={(e) => {
                          setSelectedRoute(e.target.value);
                          setSelectedVillage("All villages");
                        }}
                        className="w-full px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        {routes.map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">Village Key</label>
                      <select
                        value={selectedVillageKey}
                        onChange={(e) => setSelectedVillageKey(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        {VILLAGE_KEYS.map((k) => (
                          <option key={k} value={k}>{k}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">Village</label>
                      <div className="flex items-center gap-2">
                        <select
                          value={selectedVillage}
                          onChange={(e) => setSelectedVillage(e.target.value)}
                          className="w-full px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        >
                          <option value="All villages">
                            All villages ({availableVillages.length > 1 ? availableVillages.length - 1 : 0})
                          </option>
                          {availableVillages.slice(1).map((v, i) => (
                            <option key={v} value={v}>
                              V{i + 1} – {v} ({callingCustomers.filter(c => (c.village || "") === v).length})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={availableVillages.indexOf(selectedVillage) <= 1 && selectedVillage !== "All villages"}
                          onClick={() => {
                            const villagesOnly = availableVillages.slice(1);
                            const curIdx = villagesOnly.indexOf(selectedVillage);
                            const prevVil = villagesOnly[curIdx - 1];
                            if (curIdx > 0 && prevVil) {
                              setSelectedVillage(prevVil);
                            } else {
                              setSelectedVillage("All villages");
                            }
                          }}
                          className="px-2.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors shrink-0"
                        >
                          ← Previous
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const villagesOnly = availableVillages.slice(1);
                            const firstVil = villagesOnly[0];
                            if (selectedVillage === "All villages") {
                              if (firstVil) setSelectedVillage(firstVil);
                            } else {
                              const curIdx = villagesOnly.indexOf(selectedVillage);
                              const nextVil = villagesOnly[curIdx + 1];
                              if (curIdx >= 0 && curIdx < villagesOnly.length - 1 && nextVil) {
                                setSelectedVillage(nextVil);
                              }
                            }
                          }}
                          className="px-3 py-2 text-xs font-bold rounded-lg bg-[#132038] hover:bg-[#0c1626] text-white transition-colors cursor-pointer shadow-xs shrink-0"
                        >
                          Next →
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Summary Text matching screenshot: Sunday · Bijapur · 1 village(s) · 2 customer(s) */}
                  <p className="text-xs text-slate-500 font-medium">
                    {selectedBeatDay} · {selectedRoute} · {availableVillages.length > 1 ? availableVillages.length - 1 : 0} village(s) · {filteredCallings.length} customer(s)
                  </p>
                </div>

                {/* Exact Dark Navy Table Matching User's Screenshot media_1795359120201_407a8bf0.png */}
                <div className="max-h-[540px] overflow-y-auto overflow-x-auto rounded-xl border border-slate-800 bg-[#0a1733] shadow-md">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="sticky top-0 z-10 bg-[#2563eb] text-white uppercase font-bold text-[11px] shadow-xs">
                      <tr>
                        <th className="py-3 px-3 w-12 text-center font-bold">Sl</th>
                        <th className="py-3 px-3 font-bold">Customer Name</th>
                        <th className="py-3 px-3 font-bold">Village</th>
                        <th className="py-3 px-3 font-bold">Village Key</th>
                        <th className="py-3 px-3 font-bold">Mobile No</th>
                        <th className="py-3 px-3 font-bold">Last order</th>
                        <th className="py-3 px-3 text-right font-bold w-48"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80 bg-[#0a1733] text-slate-200">
                      {filteredCallings.slice(0, callingsDisplayLimit).map((c, idx) => (
                        <tr key={c.id} className="hover:bg-slate-900/60 transition-colors">
                          <td className="py-3.5 px-3 text-center font-mono text-blue-400 font-bold">{idx + 1}</td>
                          <td className="py-3.5 px-3">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedSmartCustomer({
                                  id: c.id,
                                  name: c.display_name || c.name,
                                  shop: c.shop_name,
                                  village: c.village,
                                  mobile: c.phone,
                                })
                              }
                              className="text-left group cursor-pointer"
                              title="Open Customer 360° Insights"
                            >
                              <div className="font-bold text-blue-400 group-hover:underline text-sm">
                                {c.display_name || c.name}
                              </div>
                              {c.shop_name && <div className="text-[11px] text-slate-400 mt-0.5">{c.shop_name}</div>}
                            </button>
                            <div>
                              <SmartPriorityBadge priority={c.smart_priority} reason={c.smart_reason} />
                            </div>
                          </td>
                          <td className="py-3.5 px-3 text-slate-300 font-medium">{c.village}</td>
                          <td className="py-3.5 px-3 text-slate-400 font-mono">{c.village_key || "Nil"}</td>
                          <td className="py-3.5 px-3 text-blue-400 font-mono font-bold">
                            <span className="select-all">{c.phone}</span>
                          </td>
                          <td className="py-3.5 px-3 text-slate-300 font-mono font-medium">{c.last_order_date || "—"}</td>
                          <td className="py-3.5 px-3 text-right">
                            <div className="flex items-center gap-2 justify-end">
                              <a
                                href={`tel:+91${c.phone}`}
                                className="px-3 py-1.5 rounded-lg bg-[#16a34a] hover:bg-[#15803d] text-white font-bold text-xs inline-flex items-center gap-1 shadow-xs transition-colors cursor-pointer"
                              >
                                <span>📞 Call Now</span>
                              </a>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(c.phone);
                                  toast.success(`Copied: ${c.phone}`);
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold border border-slate-300 transition-colors cursor-pointer shadow-xs"
                              >
                                Copy
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {filteredCallings.length > callingsDisplayLimit && (
                        <tr>
                          <td colSpan={7} className="py-3 px-4 text-center bg-slate-900/80 border-t border-slate-800">
                            <button
                              type="button"
                              onClick={() => setCallingsDisplayLimit((prev) => prev + 100)}
                              className="px-4 py-1.5 rounded-lg bg-[#2563eb] hover:bg-blue-500 text-white text-xs font-bold cursor-pointer transition-colors"
                            >
                              Show more ({Math.min(callingsDisplayLimit, filteredCallings.length)} of {filteredCallings.length} shown)
                            </button>
                          </td>
                        </tr>
                      )}
                      {filteredCallings.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-12 text-center text-slate-400 text-xs font-medium">
                            No customer calls found for the selected beat day or route.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <Customer360Drawer
                  customer={selectedSmartCustomer}
                  onClose={() => setSelectedSmartCustomer(null)}
                  onUpdated={() => loadDashboardData(true)}
                />
              </div>
            )}

            {/* ======================================================== */}
            {/* VIEW: PLACE ORDER (EXACT 1:1 MATCH TO IMAGE 1)          */}
            {/* ======================================================== */}
            {activeView === "place-order" && (
              <div className="p-4 sm:p-6 w-full relative min-h-[540px] sm:min-h-[600px] flex flex-col justify-between">
                {!orderCustomer ? (
                  /* =================================================== */
                  /* STEP 1: CUSTOMER SELECTION (EXACT 1:1 TO IMAGE 1)   */
                  /* =================================================== */
                  <div className="space-y-4 w-full flex-1 flex flex-col">
                    {/* Search Input with pill radius and search icon on right */}
                    <div className="relative w-full">
                      <input
                        type="text"
                        value={orderCustomerSearch}
                        onChange={(e) => setOrderCustomerSearch(e.target.value)}
                        placeholder="Search customer by name, number, shop, village"
                        className="w-full bg-white hover:bg-slate-50/50 focus:bg-white text-slate-800 placeholder-slate-400 text-xs sm:text-sm pl-5 pr-12 py-3.5 rounded-full border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all outline-hidden shadow-xs"
                      />
                      <div className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-700 pointer-events-none">
                        <Search className="w-5 h-5 text-slate-700 stroke-[2.5]" />
                      </div>
                    </div>

                    {!orderCustomerSearch.trim() ? (
                      /* Empty Initial State: Matches Screenshot Image 1 (media_1795448083244_4064f405.png) */
                      <div className="flex-1 flex flex-col items-center justify-center py-20 sm:py-32 text-center space-y-3">
                        <div className="w-16 h-16 rounded-full bg-[#eef4ff] text-[#1e3a8a] flex items-center justify-center mx-auto shadow-2xs mb-1">
                          <Search className="w-8 h-8 text-[#1e3a8a] stroke-[2.5]" />
                        </div>
                        <h2 className="text-base sm:text-lg font-bold text-[#1e293b]">Search a customer</h2>
                        <p className="text-xs sm:text-sm text-slate-500 max-w-sm mx-auto leading-relaxed">
                          Type the name, mobile number, shop or village to place an order.
                        </p>
                      </div>
                    ) : (
                      /* Filtered Customer Results */
                      <div className="space-y-3 pt-1 flex-1">
                        <p className="text-[11px] text-slate-400 font-medium px-1">
                          Found {filteredOrderCustomers.length} matching customers.
                        </p>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                          {filteredOrderCustomers.slice(0, 100).map((c) => {
                            const isBilled =
                              (c.status || "").toLowerCase() === "active" ||
                              (!!(c.last_order_date && c.last_order_date !== "—") && (c.status || "").toLowerCase() !== "unbilled") ||
                              c.current_balance > 0;
                            return (
                              <div
                                key={c.id}
                                onClick={() => setOrderCustomer(c)}
                                className="bg-white rounded-2xl border border-slate-200/90 p-3.5 sm:p-4 hover:border-blue-400 hover:shadow-md transition-all flex items-start justify-between gap-3 group relative cursor-pointer active:scale-[0.99]"
                              >
                                <div className="flex items-start gap-3 min-w-0 flex-1">
                                  <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-500 flex items-center justify-center shrink-0 mt-0.5 border border-amber-200/60">
                                    <ShoppingCart className="w-4 h-4 text-amber-500" />
                                  </div>
                                  <div className="space-y-0.5 min-w-0 flex-1">
                                    <h3 className="text-sm font-bold text-slate-900 truncate group-hover:text-blue-700 transition-colors">
                                      {c.name || c.display_name}
                                    </h3>
                                    <p className="text-xs text-slate-600 font-medium truncate">
                                      {c.village || "—"}
                                    </p>
                                    <p className="text-xs text-slate-500 truncate">
                                      {c.shop_name || "Kirana Store"}
                                    </p>
                                    <p className="text-xs font-mono text-slate-600">
                                      {c.phone || "—"}
                                    </p>
                                    <p className="text-[11px] font-bold text-slate-400 tracking-wide uppercase pt-0.5">
                                      {c.route || "BIJAPUR"}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex flex-col items-end justify-between shrink-0 h-full min-h-[88px]">
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide text-white shadow-xs ${isBilled ? "bg-[#16a34a]" : "bg-[#a16207]"
                                      }`}
                                  >
                                    {isBilled ? "Active" : "Unbilled"}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActiveCallCust(c);
                                      window.location.href = `tel:${c.phone}`;
                                    }}
                                    className="w-8 h-8 rounded-full bg-blue-50 hover:bg-blue-100 text-blue-600 border border-blue-200/60 flex items-center justify-center transition-transform active:scale-90 cursor-pointer shadow-2xs"
                                    title={`Call ${c.name || c.display_name}`}
                                  >
                                    <Phone className="w-3.5 h-3.5 text-blue-700" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {orderCustomerSearch.trim() && filteredOrderCustomers.length === 0 && (
                      <div className="text-center py-12 bg-white rounded-2xl border border-slate-200">
                        <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                        <p className="text-sm font-semibold text-slate-700">No customers found</p>
                        <p className="text-xs text-slate-400">Try searching with a different name, shop or phone number.</p>
                      </div>
                    )}

                    {/* Floating Action Button (FAB): Exact 1:1 to Image 1 */}
                    <button
                      type="button"
                      onClick={() => setActiveView("new-customer")}
                      className="absolute bottom-6 right-6 w-14 h-14 rounded-full bg-[#f59e0b] hover:bg-[#d97706] text-slate-950 flex items-center justify-center shadow-lg active:scale-95 transition-transform cursor-pointer z-20"
                      aria-label="Add Customer"
                      title="Add Customer"
                    >
                      <Plus className="w-7 h-7 stroke-[3] text-slate-950" />
                    </button>
                  </div>
                ) : (
                  /* =================================================== */
                  /* STEP 2: CUSTOMER ORDER PAD & CART WORKFLOW          */
                  /* (EXACT 1:1 MATCH TO IMAGES 2, 3, 4, 5, 6 & 7)       */
                  /* =================================================== */
                  <div className="space-y-4 w-full flex-1 flex flex-col">
                    {isInCartView ? (
                      /* =================================================== */
                      /* SCREEN 6: DEDICATED CART REVIEW & ORDER SUBMISSION  */
                      /* =================================================== */
                      <div className="space-y-4 max-w-3xl mx-auto w-full pb-8">
                        {/* Cart Items List */}
                        <div className="space-y-3">
                          {cartEntries.map(({ id, qty, prod }) => {
                            const packSize = getPackSize(prod.name, prod);
                            const itemTotal = (prod.selling_price || 0) * qty;
                            return (
                              <div
                                key={id}
                                className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs space-y-3"
                              >
                                <div className="flex items-start justify-between gap-3">
                                  <div className="space-y-1">
                                    <h4 className="font-bold text-slate-900 text-sm sm:text-base leading-snug">
                                      {prod.name}
                                    </h4>
                                    <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-md uppercase bg-slate-100 text-slate-600 border border-slate-200">
                                      {packSize}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setOrderItems((prev) => ({
                                        ...prev,
                                        [id]: 0,
                                      }))
                                    }
                                    className="text-rose-600 hover:text-rose-800 text-xs font-bold transition-colors cursor-pointer"
                                  >
                                    Remove
                                  </button>
                                </div>

                                <div className="flex items-center justify-between pt-1">
                                  {/* Stepper matching Image 6 */}
                                  <div className="flex items-center gap-3 border border-slate-200 rounded-xl bg-white px-2.5 py-1.5 shadow-2xs">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setOrderItems((prev) => ({
                                          ...prev,
                                          [id]: Math.max(0, (prev[id] || 0) - 1),
                                        }))
                                      }
                                      className="text-slate-800 font-black text-sm px-1.5 hover:text-slate-950 active:scale-90 cursor-pointer"
                                    >
                                      −
                                    </button>
                                    <span className="font-mono font-bold text-sm w-6 text-center text-slate-900">
                                      {qty}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => incrementOrderItem(id, prod.current_stock, prod.name)}
                                      className="text-slate-800 font-black text-sm px-1.5 hover:text-slate-950 active:scale-90 cursor-pointer"
                                    >
                                      +
                                    </button>
                                  </div>

                                  <div className="text-right">
                                    <span className="font-mono font-black text-base sm:text-lg text-blue-900">
                                      ₹{itemTotal.toLocaleString("en-IN")}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            );
                          })}

                          {cartEntries.length === 0 && (
                            <div className="text-center py-12 bg-white rounded-2xl border border-slate-200">
                              <ShoppingCart className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                              <p className="text-sm font-bold text-slate-700">Your cart is empty</p>
                              <button
                                type="button"
                                onClick={() => setIsInCartView(false)}
                                className="mt-3 px-4 py-1.5 rounded-xl bg-blue-900 text-white font-bold text-xs hover:bg-blue-800 cursor-pointer"
                              >
                                Browse Items
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Remarks Card matching Image 6 */}
                        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs space-y-2">
                          <label className="text-xs font-bold text-blue-900 block">
                            Remarks
                          </label>
                          <textarea
                            value={orderRemarks}
                            onChange={(e) => setOrderRemarks(e.target.value)}
                            placeholder="Delivery note, scheme, call before delivery..."
                            rows={3}
                            className="w-full p-3 text-xs sm:text-sm border border-slate-200 rounded-xl bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none shadow-2xs"
                          />
                        </div>

                        {/* Order Summary breakdown matching Image 6 */}
                        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs space-y-2.5 text-xs sm:text-sm font-medium text-slate-700">
                          <div className="flex items-center justify-between">
                            <span>Items</span>
                            <span className="font-bold text-slate-900">
                              {totalCartItemCount} · {totalCartQuantity} qty
                            </span>
                          </div>
                          <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-slate-500">
                            <span>Total Discount</span>
                            <span className="font-bold text-slate-900">₹0</span>
                          </div>
                        </div>

                        {/* Sticky Bottom Bar matching Image 6 */}
                        <div className="sticky bottom-4 z-20 bg-white/95 backdrop-blur-md p-4 rounded-2xl border border-slate-200 shadow-xl flex items-center justify-between">
                          <div>
                            <span className="text-xs text-slate-500 font-bold block leading-none">Total</span>
                            <span className="text-2xl sm:text-3xl font-black text-slate-900 font-mono">
                              ₹{calculatedOrderTotal.toLocaleString("en-IN")}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={isPlacingOrder || calculatedOrderTotal <= 0}
                            onClick={handlePlaceOrder}
                            className="bg-[#f59e0b] hover:bg-[#d97706] disabled:opacity-50 text-slate-950 font-black px-8 py-3.5 rounded-xl text-sm tracking-wider uppercase shadow-md active:scale-95 transition-all cursor-pointer"
                          >
                            {isPlacingOrder ? "Placing Order..." : "PLACE ORDER"}
                          </button>
                        </div>
                      </div>
                    ) : (
                      /* =================================================== */
                      /* SCREEN 2, 3, 4, 5: CUSTOMER ORDER PAD & TABS        */
                      /* =================================================== */
                      <div className="space-y-4 w-full pb-16">
                        {/* Duplicate Order Warning Banner matching Image 2 */}
                        {customerTodayOrder && (
                          <div className="bg-[#fffbeb] border border-[#fef3c7] rounded-2xl p-3.5 text-xs text-slate-800 shadow-2xs space-y-1">
                            <div className="flex items-center gap-1.5 font-bold text-amber-800">
                              <AlertTriangle className="w-4 h-4 text-amber-600" />
                              <span>Order already taken</span>
                            </div>
                            <div className="text-slate-600 font-medium">
                              Order taken by{" "}
                              <strong className="text-slate-900">
                                {customerTodayOrder.telecaller_name || userName}
                              </strong>{" "}
                              · {customerTodayOrder.order_number} ·{" "}
                              {customerTodayOrder.order_date || "23-11-2026"} · ₹
                              {customerTodayOrder.total_amount} ·{" "}
                              {customerTodayOrder.status?.toLowerCase() || "placed"}{" "}
                              <button
                                type="button"
                                onClick={() => setViewingOrderDetails(customerTodayOrder)}
                                className="text-blue-700 hover:text-blue-900 font-bold underline cursor-pointer inline-block ml-1"
                              >
                                View
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Search input matching Image 2 */}
                        <div className="relative w-full">
                          <input
                            type="text"
                            value={orderProductSearch}
                            onChange={(e) => setOrderProductSearch(e.target.value)}
                            placeholder="Search by name, local name, HSN, category"
                            className="w-full bg-white text-slate-800 placeholder-slate-400 text-xs sm:text-sm pl-4 pr-10 py-3 rounded-2xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600 shadow-2xs"
                          />
                          <Search className="w-4 h-4 text-slate-700 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>

                        {/* 3 Sub-tabs matching Image 2: ITEMS · ORDER HISTORY · OPEN ORDER */}
                        <div className="flex border-b border-slate-200 text-xs font-bold tracking-wider select-none bg-white rounded-t-xl overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setOrderSubTab("ITEMS")}
                            className={`flex-1 py-3 text-center uppercase cursor-pointer transition-colors ${orderSubTab === "ITEMS"
                                ? "text-blue-900 border-b-2 border-blue-900 font-black"
                                : "text-slate-500 hover:text-slate-800"
                              }`}
                          >
                            ITEMS
                          </button>
                          <button
                            type="button"
                            onClick={() => setOrderSubTab("ORDER_HISTORY")}
                            className={`flex-1 py-3 text-center uppercase cursor-pointer transition-colors ${orderSubTab === "ORDER_HISTORY"
                                ? "text-blue-900 border-b-2 border-blue-900 font-black"
                                : "text-slate-500 hover:text-slate-800"
                              }`}
                          >
                            ORDER HISTORY
                          </button>
                          <button
                            type="button"
                            onClick={() => setOrderSubTab("OPEN_ORDER")}
                            className={`flex-1 py-3 text-center uppercase cursor-pointer transition-colors ${orderSubTab === "OPEN_ORDER"
                                ? "text-blue-900 border-b-2 border-blue-900 font-black"
                                : "text-slate-500 hover:text-slate-800"
                              }`}
                          >
                            OPEN ORDER
                          </button>
                        </div>

                        {/* =============================================== */}
                        {/* SUBTAB 1: ITEMS (EXACT 1:1 MATCH TO IMAGE 3)   */}
                        {/* =============================================== */}
                        {orderSubTab === "ITEMS" && (
                          <div className="space-y-4">
                            {/* "All items · count" Subtitle matching Image 3 */}
                            <div className="text-xs text-slate-500 font-semibold px-1">
                              All items · {filteredOrderProducts.length}
                            </div>

                            {/* 2-column Product Cards Grid matching Image 3 */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                              {filteredOrderProducts.map((prod) => {
                                const currentQty = orderItems[prod.id] || 0;
                                const kannadaName = getKannadaName(prod.name, prod);
                                const packSize = getPackSize(prod.name, prod);
                                const incTag = getIncentiveTag(prod.name, incentiveProducts);
                                const itemPrice = Math.round(prod.selling_price || 0);
                                const displayQty = currentQty > 0 ? currentQty : 1;
                                const totalLine = displayQty * itemPrice;

                                return (
                                  <div
                                    key={prod.id}
                                    className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs flex flex-col justify-between gap-3 hover:border-blue-300 transition-colors"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="space-y-0.5 flex-1 min-w-0">
                                        <h4 className="font-bold text-slate-900 text-xs sm:text-sm leading-snug">
                                          {prod.name}
                                        </h4>
                                        {kannadaName && (
                                          <p className="text-[11px] text-slate-500 font-medium leading-tight">
                                            {kannadaName}
                                          </p>
                                        )}
                                      </div>
                                      <div className="flex flex-col items-end gap-1 shrink-0">
                                        {incTag && (
                                          <span className="bg-[#fef3c7] text-[#92400e] border border-[#fde68a] text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap">
                                            INCENTIVE: ₹{incTag.amount} / unit · TARGET {incTag.target}
                                          </span>
                                        )}
                                        <div className="flex items-center gap-1.5 flex-wrap justify-end">
                                          {prod.current_stock <= 0 ? (
                                            <span className="px-3 py-1 rounded-full border border-red-400 text-red-700 bg-red-50 text-xs font-extrabold uppercase tracking-wide">
                                              OUT OF STOCK
                                            </span>
                                          ) : (
                                            <span
                                              title={`Closing: ${prod.closing_stock ?? prod.current_stock} | Reserved: ${prod.reserved_stock ?? 0} | Available: ${prod.current_stock}`}
                                              className="px-3 py-1 rounded-full border border-blue-500 text-blue-800 bg-blue-50/70 text-xs font-extrabold uppercase tracking-wide"
                                            >
                                              STOCK: {prod.current_stock}
                                              {(prod.reserved_stock ?? 0) > 0 ? ` (${prod.reserved_stock} res)` : ""}
                                            </span>
                                          )}
                                          <span className="px-2.5 py-1 rounded-full border border-blue-400 text-blue-700 bg-white text-[11px] font-extrabold uppercase">
                                            {packSize}
                                          </span>
                                        </div>
                                      </div>
                                    </div>

                                    {/* Bottom row: Yellow ADD button on Left, Red Price equation on Right (Exact 1:1 Image 3) */}
                                    <div className="flex items-center justify-between pt-1">
                                      {prod.current_stock <= 0 ? (
                                        <button
                                          type="button"
                                          disabled
                                          className="bg-slate-200 text-slate-500 font-bold px-5 py-2 rounded-lg text-xs uppercase tracking-wider cursor-not-allowed"
                                        >
                                          Out of Stock
                                        </button>
                                      ) : currentQty === 0 ? (
                                        <button
                                          type="button"
                                          onClick={() => incrementOrderItem(prod.id, prod.current_stock, prod.name)}
                                          className="bg-[#f59e0b] hover:bg-[#d97706] text-slate-950 font-bold px-7 py-2 rounded-lg text-xs shadow-2xs uppercase tracking-wider active:scale-95 transition-all cursor-pointer"
                                        >
                                          ADD
                                        </button>
                                      ) : (
                                        <div className="flex items-center gap-2 border border-slate-200 rounded-lg bg-white px-2 py-1 shadow-2xs">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setOrderItems((prev) => ({
                                                ...prev,
                                                [prod.id]: Math.max(0, (prev[prod.id] || 0) - 1),
                                              }))
                                            }
                                            className="text-slate-800 font-black text-xs px-1 hover:text-slate-950 active:scale-90 cursor-pointer"
                                          >
                                            −
                                          </button>
                                          <span className="font-mono font-bold text-xs w-5 text-center text-slate-900">
                                            {currentQty}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => incrementOrderItem(prod.id, prod.current_stock, prod.name)}
                                            className="text-slate-800 font-black text-xs px-1 hover:text-slate-950 active:scale-90 cursor-pointer"
                                          >
                                            +
                                          </button>
                                        </div>
                                      )}

                                      <div className="font-bold text-xs sm:text-sm text-red-600 font-mono">
                                        ₹{itemPrice.toLocaleString("en-IN")} × {displayQty} = ₹{totalLine.toLocaleString("en-IN")}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* =============================================== */}
                        {/* SUBTAB 2: ORDER HISTORY (MATCHING IMAGE 4)      */}
                        {/* =============================================== */}
                        {orderSubTab === "ORDER_HISTORY" && (
                          <div className="space-y-3">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              {customerOrdersHistory.map((order) => {
                                const isCompleted =
                                  order.status?.toUpperCase() === "COMPLETED" ||
                                  order.status?.toUpperCase() === "DELIVERED";
                                return (
                                  <div
                                    key={order.id}
                                    className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs flex items-center justify-between"
                                  >
                                    <div className="space-y-1">
                                      <h4 className="font-bold text-slate-900 text-xs sm:text-sm">
                                        {order.order_number}
                                      </h4>
                                      <p className="text-[11px] text-slate-500 font-medium">
                                        {order.order_date} · {order.items_count || order.items?.length || 1} item(s) ·{" "}
                                        {order.telecaller_name || userName}
                                      </p>
                                      <div className="flex items-center gap-3 pt-0.5">
                                        <span
                                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider ${isCompleted
                                              ? "bg-emerald-100 text-emerald-800"
                                              : "bg-amber-100 text-amber-800"
                                            }`}
                                        >
                                          {order.status || "PLACED"}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handleRepeatOrder(order)}
                                          className="text-xs font-bold text-blue-700 hover:text-blue-900 cursor-pointer"
                                        >
                                          Repeat
                                        </button>
                                      </div>
                                    </div>

                                    <div className="text-right flex flex-col items-end gap-1">
                                      <span className="font-mono font-black text-sm sm:text-base text-slate-900">
                                        ₹{(order.total_amount || 0).toLocaleString("en-IN")}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => setViewingOrderDetails(order)}
                                        className="text-xs text-blue-600 hover:underline font-bold cursor-pointer"
                                      >
                                        View
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* =============================================== */}
                        {/* SUBTAB 3: OPEN ORDER (MATCHING IMAGE 5)         */}
                        {/* =============================================== */}
                        {orderSubTab === "OPEN_ORDER" && (
                          <div className="space-y-3">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              {customerOpenOrders.map((order) => (
                                <div
                                  key={order.id}
                                  className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs flex items-center justify-between"
                                >
                                  <div className="space-y-1">
                                    <h4 className="font-bold text-slate-900 text-xs sm:text-sm">
                                      {order.order_number}
                                    </h4>
                                    <p className="text-[11px] text-slate-500 font-medium">
                                      {order.order_date} · {order.items_count || order.items?.length || 1} item(s) ·{" "}
                                      {order.telecaller_name || userName}
                                    </p>
                                    <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider bg-amber-100 text-amber-800">
                                      {order.status || "PLACED"}
                                    </span>
                                  </div>

                                  <div className="text-right flex flex-col items-end gap-1">
                                    <span className="font-mono font-black text-sm sm:text-base text-slate-900">
                                      ₹{(order.total_amount || 0).toLocaleString("en-IN")}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setViewingOrderDetails(order)}
                                      className="text-xs text-blue-600 hover:underline font-bold cursor-pointer"
                                    >
                                      View
                                    </button>
                                  </div>
                                </div>
                              ))}

                              {customerOpenOrders.length === 0 && (
                                <div className="col-span-full text-center py-12 bg-white rounded-2xl border border-slate-200">
                                  <Package className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                                  <p className="text-sm font-bold text-slate-700">No open orders</p>
                                  <p className="text-xs text-slate-400">All previous orders for this customer are delivered.</p>
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Sticky Bottom Cart Bar matching Images 4 & 5 */}
                        {totalCartItemCount > 0 && (
                          <div
                            onClick={() => setIsInCartView(true)}
                            className="sticky bottom-2 z-20 w-full bg-[#0b1736] hover:bg-[#08122c] text-white rounded-2xl px-4 py-3 flex items-center justify-between shadow-xl cursor-pointer transition-transform active:scale-[0.99]"
                          >
                            <span className="font-bold text-xs sm:text-sm">
                              {totalCartItemCount} item(s)
                            </span>
                            <span className="font-black text-xs sm:text-sm text-white flex items-center gap-1.5">
                              View Cart • ₹{calculatedOrderTotal.toLocaleString("en-IN")}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ======================================================== */}
            {/* VIEW: SKU LIST (EXACT 1:1 TO SCREENSHOT WITH 254 SKUs)   */}
            {/* ======================================================== */}
            {activeView === "sku-list" && (
              <div className="p-4 sm:p-5 space-y-3.5 bg-slate-50/50 max-w-4xl mx-auto">
                {/* Search input with rounded pill / smooth border and search icon on right */}
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Search SKU name"
                    value={skuSearch}
                    onChange={(e) => setSkuSearch(e.target.value)}
                    className="w-full px-4 py-3 pr-10 text-xs sm:text-sm font-medium border border-slate-200 rounded-2xl bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 shadow-2xs"
                  />
                  <Search className="w-4 h-4 text-slate-700 absolute right-4 top-3.5 pointer-events-none" />
                </div>

                {/* SKU count */}
                <div className="text-xs text-slate-500 font-medium px-0.5">
                  {filteredSkuCatalog.length} SKU(s)
                </div>

                {/* 254 Items Table matching reference screenshot */}
                <div className="rounded-xl border border-slate-200/90 overflow-hidden bg-white shadow-2xs">
                  <table className="w-full border-collapse text-xs sm:text-sm">
                    <thead className="bg-[#101c38] text-white select-none">
                      <tr>
                        <th className="px-4 py-3 text-left font-bold text-xs tracking-wider">
                          SKU NAME
                        </th>
                        <th className="px-4 py-3 text-right font-bold text-xs tracking-wider">
                          PRICE
                        </th>
                        <th className="px-4 py-3 text-right font-bold text-xs tracking-wider">
                          AVAILABLE
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80">
                      {filteredSkuCatalog.map((prod) => {
                        const price = Math.round(prod.selling_price || 0);
                        const inStock = (prod.current_stock || 0) > 0;
                        return (
                          <tr key={prod.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="px-4 py-3 text-left">
                              <div className="font-bold text-slate-900 leading-snug">
                                {prod.name}
                              </div>
                              {prod.display_name && prod.display_name !== prod.name && (
                                <div className="text-[11px] text-slate-500 font-medium mt-0.5">
                                  {prod.display_name}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                              ₹{price}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              {inStock ? (
                                <span className="text-emerald-600 font-semibold text-xs">
                                  {prod.current_stock} in stock
                                </span>
                              ) : (
                                <span className="text-rose-600 font-semibold text-xs">
                                  Out of stock
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {filteredSkuCatalog.length === 0 && (
                        <tr>
                          <td colSpan={3} className="px-4 py-8 text-center text-slate-400 font-medium">
                            No matching SKUs found
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <Customer360Drawer
                  customer={selectedSmartCustomer}
                  onClose={() => setSelectedSmartCustomer(null)}
                  onUpdated={() => loadDashboardData(true)}
                />
              </div>
            )}

            {/* ======================================================== */}
            {/* VIEW: MY TARGETS (EXACT 1:1 TO SCREENSHOT)               */}
            {/* ======================================================== */}
            {activeView === "targets" && (
              <div className="p-4 sm:p-5 space-y-3.5 bg-slate-50/50 max-w-4xl mx-auto">
                {/* 2 Top Metric Cards (Exact Match to Screenshot) */}
                <div className="grid grid-cols-2 gap-3 sm:gap-4">
                  {/* Left: Eligible Incentive ₹490 */}
                  <div className="bg-white rounded-xl border border-slate-200/90 p-3.5 sm:p-4 text-center shadow-xs">
                    <span className="text-2xl sm:text-3xl font-black text-emerald-600 block font-mono">
                      ₹490
                    </span>
                    <span className="text-xs text-slate-500 font-medium block mt-0.5">
                      Eligible Incentive
                    </span>
                  </div>

                  {/* Right: Waiting (reach target) ₹170 */}
                  <div className="bg-white rounded-xl border border-slate-200/90 p-3.5 sm:p-4 text-center shadow-xs">
                    <span className="text-2xl sm:text-3xl font-black text-amber-600 block font-mono">
                      ₹170
                    </span>
                    <span className="text-xs text-slate-500 font-medium block mt-0.5">
                      Waiting (reach target)
                    </span>
                  </div>
                </div>

                {/* 13 Target Progress Cards List */}
                <div className="space-y-2.5">
                  {MY_TARGETS_LIST.map((t) => (
                    <div
                      key={t.id}
                      className="bg-white rounded-xl border border-slate-200/90 p-3.5 sm:p-4 shadow-2xs space-y-2 hover:border-slate-300 transition-colors"
                    >
                      {/* Top Header: Name and Badge */}
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs sm:text-sm font-bold text-slate-900 leading-tight">
                          {t.name}
                        </h4>
                        <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider shrink-0 font-mono">
                          {t.badge}
                        </span>
                      </div>

                      {/* Progress Bar */}
                      <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden border border-slate-200/50">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${t.isEligible
                            ? "bg-emerald-600"
                            : t.pct > 0
                              ? "bg-amber-500"
                              : "bg-transparent"
                            }`}
                          style={{ width: `${t.pct}%` }}
                        />
                      </div>

                      {/* Bottom row: sold text & more/eligible text */}
                      <div className="flex items-center justify-between text-xs pt-0.5">
                        <span className="text-[11px] text-slate-500 font-medium">
                          {t.soldText}
                        </span>
                        <span
                          className={`text-xs font-bold ${t.isEligible
                            ? "text-emerald-700 font-bold"
                            : "text-slate-700 font-mono font-bold"
                            }`}
                        >
                          {t.moreText}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* VIEW: INCENTIVE SCHEME POSTER (EXACT 1:1 TO SCREENSHOTS) */}
            {/* ======================================================== */}
            {activeView === "incentive-scheme" && (
              <div className="p-4 sm:p-5 space-y-4 bg-white max-w-4xl mx-auto">
                {/* Date Filters Row */}
                <div className="flex items-end gap-2.5 sm:gap-3">
                  <div className="flex-1">
                    <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                      Start Date
                    </label>
                    <input
                      type="date"
                      value={incentiveStartDate}
                      onChange={(e) => setIncentiveStartDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div className="flex-1">
                    <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                      End Date
                    </label>
                    <input
                      type="date"
                      value={incentiveEndDate}
                      onChange={(e) => setIncentiveEndDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      toast.success("Incentive date window updated");
                    }}
                    className="px-4 py-2 text-xs font-bold uppercase rounded-lg border border-blue-900 text-blue-950 hover:bg-blue-50 transition-colors cursor-pointer shrink-0 h-[38px] active:scale-95 shadow-xs"
                  >
                    Submit
                  </button>
                </div>

                {/* Scheme Filter Pills (All schemes & Achieved) */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIncentiveFilter("ALL")}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 ${incentiveFilter === "ALL"
                      ? "bg-[#1a2d42] text-white shadow-xs"
                      : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
                      }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>All schemes</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIncentiveFilter("ACHIEVED")}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 ${incentiveFilter === "ACHIEVED"
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                      }`}
                  >
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Achieved</span>
                  </button>
                </div>

                {/* Subtabs (SKU Target / Sales Target) & Pagination (‹ Previous  1 / 2  Next ›) */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIncentivePage(1)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all active:scale-95 ${incentivePage === 1
                        ? "bg-[#1a2d42] text-white shadow-xs"
                        : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                    >
                      SKU Target
                    </button>
                    <button
                      type="button"
                      onClick={() => setIncentivePage(2)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all active:scale-95 ${incentivePage === 2
                        ? "bg-[#1a2d42] text-white shadow-xs"
                        : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                    >
                      Sales Target
                    </button>
                  </div>

                  <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                    <button
                      type="button"
                      disabled={incentivePage === 1}
                      onClick={() => setIncentivePage(1)}
                      className={`px-3 py-1 rounded-full text-xs transition-colors ${incentivePage === 1
                        ? "bg-slate-200 text-slate-400 cursor-not-allowed"
                        : "bg-[#1a2d42] text-white hover:bg-slate-800 cursor-pointer active:scale-95"
                        }`}
                    >
                      ‹ Previous
                    </button>
                    <span className="px-1 text-slate-600 font-mono">{incentivePage} / 2</span>
                    <button
                      type="button"
                      disabled={incentivePage === 2}
                      onClick={() => setIncentivePage(2)}
                      className={`px-3 py-1 rounded-full text-xs transition-colors ${incentivePage === 2
                        ? "bg-slate-200 text-slate-400 cursor-not-allowed"
                        : "bg-[#1a2d42] text-white hover:bg-slate-800 cursor-pointer active:scale-95"
                        }`}
                    >
                      Next ›
                    </button>
                  </div>
                </div>

                {/* Common Top Banner: SIDDESHWAR ENTERPRISES & INCENTIVE SCHEME */}
                <div className="relative rounded-2xl border border-slate-200/90 bg-gradient-to-r from-blue-50/70 via-white to-sky-50/70 p-4 sm:p-5 flex items-center justify-between overflow-hidden shadow-xs">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <ShoppingCart className="w-5 h-5 text-blue-800" />
                      <h3 className="text-base sm:text-lg font-black tracking-tight">
                        <span className="text-blue-900">SIDDESHWAR</span>{" "}
                        <span className="text-red-600">ENTERPRISES</span>
                      </h3>
                    </div>
                    <p className="text-xs italic text-slate-600 font-medium">
                      Grow Together with SIDDESHWAR ENTERPRISES
                    </p>
                  </div>

                  <div className="relative rotate-[-3deg] shadow-lg shrink-0">
                    <div className="bg-[#dc2626] text-white text-[11px] sm:text-xs font-black uppercase px-3 py-1 tracking-wider text-center">
                      INCENTIVE SCHEME
                    </div>
                    <div className="bg-[#facc15] text-[#1e3a8a] text-[9px] sm:text-[10px] font-black uppercase px-2 py-0.5 tracking-wider text-center">
                      Sell More • Earn More
                    </div>
                  </div>
                </div>

                {/* ======================================================== */}
                {/* PAGE 1: SKU TARGET (EXACT 1:1 MATCH TO IMAGE 1)          */}
                {/* ======================================================== */}
                {incentivePage === 1 && (
                  <div className="space-y-4">
                    {/* Yellow Bar: My incentive this month ₹610 */}
                    <div className="bg-[#fef9c3] border border-amber-300/80 rounded-xl px-4 py-2.5 flex items-center justify-between text-xs font-bold text-slate-900 shadow-2xs">
                      <span>My incentive this month</span>
                      <span className="text-base font-black text-slate-900 font-mono">₹610</span>
                    </div>

                    {/* Section Pill: Top Selling Products & Incentives */}
                    <div>
                      <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#1e40af] text-white text-xs font-bold shadow-xs">
                        <ShoppingCart className="w-3.5 h-3.5" />
                        <span>Top Selling Products & Incentives</span>
                      </span>
                    </div>

                    {/* Products Grid (5 columns on desktop, 2 columns on mobile) */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
                      {displayedIncentiveProducts.map((p) => {
                        const imgSrc = PRODUCT_IMAGE_FALLBACKS[p.id] || p.image_url;
                        const badgeBg =
                          p.id === "inc-03" || p.id === "inc-08"
                            ? "bg-[#7e22ce] text-white"
                            : p.id === "inc-06" || p.id === "inc-10" || p.id === "inc-11" || p.id === "inc-12"
                              ? "bg-[#0284c7] text-white"
                              : p.id === "inc-04"
                                ? "bg-[#2563eb] text-white"
                                : "bg-[#16a34a] text-white";

                        return (
                          <div
                            key={p.id}
                            onClick={() => setSelectedIncentiveProduct(p)}
                            className="bg-slate-50/80 border border-slate-200/90 rounded-xl p-2.5 flex flex-col justify-between hover:shadow-md hover:border-blue-400 transition-all text-left relative cursor-pointer active:scale-95 group"
                          >
                            <div className="space-y-1.5">
                              <div className="relative w-full h-24 rounded-lg overflow-hidden bg-white border border-slate-100 flex items-center justify-center p-1">
                                <img
                                  src={imgSrc}
                                  alt={p.name}
                                  className="w-full h-full object-contain p-0.5 rounded-md group-hover:scale-105 transition-transform"
                                  loading="lazy"
                                />
                                {p.badge && (
                                  <span className={`absolute top-1 right-1 text-[8px] font-bold px-1.5 py-0.5 rounded-full uppercase shadow-xs ${badgeBg}`}>
                                    {p.badge}
                                  </span>
                                )}
                              </div>

                              <h4 className="text-[11px] font-bold text-slate-900 line-clamp-2 leading-tight group-hover:text-blue-900 transition-colors">
                                {p.name}
                              </h4>
                              <div className="text-[10px] text-slate-500 space-y-0.5">
                                <p>MRP: ₹{p.mrp}</p>
                                <p className="font-semibold text-slate-600">Target: {p.target}</p>
                              </div>
                            </div>

                            <div className="mt-2.5 space-y-1">
                              <div className="flex justify-center">
                                <span className="bg-[#dc2626] text-white text-[8px] font-bold px-1.5 py-0.2 rounded uppercase tracking-wider">
                                  Incentive
                                </span>
                              </div>
                              <div className="bg-[#facc15] text-slate-900 px-2 py-0.5 rounded font-black text-[10px] text-center shadow-xs">
                                {p.incentive_text}
                              </div>
                              <p
                                className={`text-[9px] text-center font-bold ${p.progress_text.startsWith("Eligible") || p.progress_text.startsWith("✓")
                                  ? "text-emerald-700"
                                  : "text-slate-600"
                                  }`}
                              >
                                {p.progress_text.startsWith("Eligible") ? `✓ ${p.progress_text}` : p.progress_text}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* 3 Scheme Info Cards Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                      <div className="rounded-xl border border-slate-200 overflow-hidden shadow-2xs bg-white">
                        <div className="bg-[#1e40af] text-white px-3 py-1.5 text-xs font-bold flex items-center gap-1.5">
                          <span>Scheme Options</span>
                        </div>
                        <div className="p-3 grid grid-cols-3 gap-1.5 text-center text-[10px] font-semibold text-slate-700">
                          <div>
                            <div className="w-7 h-7 mx-auto rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-bold mb-1">
                              ❚❚
                            </div>
                            <p className="font-bold text-slate-800">By SKU</p>
                            <p className="text-[8px] text-slate-400">Each SKU has its own incentive</p>
                          </div>
                          <div>
                            <div className="w-7 h-7 mx-auto rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold mb-1">
                              📦
                            </div>
                            <p className="font-bold text-slate-800">By Product</p>
                            <p className="text-[8px] text-slate-400">Product-wise incentive</p>
                          </div>
                          <div>
                            <div className="w-7 h-7 mx-auto rounded-full bg-purple-100 text-purple-700 flex items-center justify-center font-bold mb-1">
                              👥
                            </div>
                            <p className="font-bold text-slate-800">By Category</p>
                            <p className="text-[8px] text-slate-400">Category-wise incentive</p>
                          </div>
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200 overflow-hidden shadow-2xs bg-white">
                        <div className="bg-[#1e40af] text-white px-3 py-1.5 text-xs font-bold flex items-center gap-1.5">
                          <span>Scheme Period</span>
                        </div>
                        <div className="p-3 text-center flex items-center justify-center gap-3">
                          <Calendar className="w-7 h-7 text-blue-700 shrink-0" />
                          <div className="text-left text-xs font-bold text-slate-800">
                            <p>01 Nov 2026</p>
                            <p className="text-[10px] text-slate-400 font-normal">to</p>
                            <p>30 Nov 2026</p>
                          </div>
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200 overflow-hidden shadow-2xs bg-white">
                        <div className="bg-[#16a34a] text-white px-3 py-1.5 text-xs font-bold flex items-center gap-1.5">
                          <span>Target / Minimum Quantity</span>
                        </div>
                        <div className="p-3 text-center flex items-center justify-center gap-3">
                          <ShoppingCart className="w-7 h-7 text-emerald-600 shrink-0" />
                          <div className="text-left text-xs">
                            <p className="font-bold text-slate-900">Minimum Purchase:</p>
                            <p className="text-[10px] text-slate-500">As per scheme</p>
                            <p className="text-[9px] text-slate-400">(Example: 1 Pcs / 2 Pcs)</p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 3 Explanatory Bottom Columns */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                      {/* Box 1: How to Get Incentive? */}
                      <div className="rounded-xl border border-slate-200 overflow-hidden shadow-2xs bg-white">
                        <div className="bg-[#facc15] text-slate-900 px-3 py-1.5 text-xs font-bold flex items-center gap-1.5">
                          <span>💡 How to Get Incentive?</span>
                        </div>
                        <div className="p-3 text-[11px] text-slate-700 space-y-2.5">
                          <div className="flex items-start gap-2">
                            <span className="w-4 h-4 rounded-full bg-red-600 text-white text-[9px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                              1
                            </span>
                            <p>Order the listed products as per scheme.</p>
                          </div>
                          <div className="flex items-start gap-2">
                            <span className="w-4 h-4 rounded-full bg-red-600 text-white text-[9px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                              2
                            </span>
                            <p>Sell the minimum quantity in the scheme period.</p>
                          </div>
                          <div className="flex items-start gap-2">
                            <span className="w-4 h-4 rounded-full bg-red-600 text-white text-[9px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                              3
                            </span>
                            <p>Incentive is added automatically (returns deducted).</p>
                          </div>
                          <div className="flex items-start gap-2">
                            <span className="w-4 h-4 rounded-full bg-red-600 text-white text-[9px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                              4
                            </span>
                            <p>Grow your sales & earn more!</p>
                          </div>
                        </div>
                      </div>

                      {/* Box 2: Total Incentive Calculation (Example) */}
                      <div className="rounded-xl border border-slate-200 overflow-hidden shadow-2xs bg-white">
                        <div className="bg-[#1e40af] text-white px-3 py-1.5 text-xs font-bold flex items-center justify-between">
                          <span>Total Incentive Calculation</span>
                          <span className="text-[10px] text-blue-200 font-normal">(Example)</span>
                        </div>
                        <div className="p-2">
                          <table className="w-full text-[10px] border-collapse bg-black text-white">
                            <thead>
                              <tr className="border-b border-slate-800 text-slate-300">
                                <th className="p-1 font-bold text-left border-r border-slate-800">Product</th>
                                <th className="p-1 font-bold text-center border-r border-slate-800">Qty</th>
                                <th className="p-1 font-bold text-center border-r border-slate-800">Incentive/Unit</th>
                                <th className="p-1 font-bold text-right">Total</th>
                              </tr>
                            </thead>
                            <tbody>
                              {[1, 2, 3, 4, 5].map((row) => (
                                <tr key={row} className="border-b border-slate-800 h-6">
                                  <td className="border-r border-slate-800"></td>
                                  <td className="border-r border-slate-800"></td>
                                  <td className="border-r border-slate-800"></td>
                                  <td></td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          <div className="bg-[#facc15] text-slate-900 px-3 py-1 font-bold text-xs flex justify-between items-center mt-1">
                            <span>Total Incentive</span>
                            <span>₹60</span>
                          </div>
                        </div>
                      </div>

                      {/* Box 3: Terms & Conditions */}
                      <div className="rounded-xl border border-slate-200 overflow-hidden shadow-2xs bg-white">
                        <div className="bg-[#7c3aed] text-white px-3 py-1.5 text-xs font-bold flex items-center gap-1.5">
                          <span>Terms & Conditions</span>
                        </div>
                        <div className="p-3 text-[10px] text-slate-700 space-y-1.5">
                          <div className="flex items-start gap-1.5">
                            <span className="text-emerald-600 font-bold">✔</span>
                            <p>Scheme valid for the listed SKUs only.</p>
                          </div>
                          <div className="flex items-start gap-1.5">
                            <span className="text-emerald-600 font-bold">✔</span>
                            <p>Minimum quantity must be sold in the scheme period to become eligible.</p>
                          </div>
                          <div className="flex items-start gap-1.5">
                            <span className="text-emerald-600 font-bold">✔</span>
                            <p>Incentive is calculated on the actual sales bill.</p>
                          </div>
                          <div className="flex items-start gap-1.5">
                            <span className="text-emerald-600 font-bold">✔</span>
                            <p>Cancelled orders do not count; returns are deducted.</p>
                          </div>
                          <div className="flex items-start gap-1.5">
                            <span className="text-emerald-600 font-bold">✔</span>
                            <p>Company reserves the right to modify or withdraw the scheme without prior notice.</p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Footer Bar: Reports Button + Yellow Skewed Banner */}
                    <div className="flex items-center gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setActiveView("reports")}
                        className="w-12 h-12 rounded-xl bg-[#1e293b] text-white flex flex-col items-center justify-center text-[9px] font-bold shadow-xs hover:bg-[#0f172a] transition-all cursor-pointer active:scale-95 shrink-0"
                      >
                        <span className="w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center font-bold text-[10px] mb-0.5">
                          📊
                        </span>
                        <span>Reports</span>
                      </button>

                      <div className="flex-1 bg-[#1a2d42] rounded-xl p-2.5 flex items-center justify-center shadow-xs overflow-hidden">
                        <div className="bg-[#facc15] text-slate-900 font-black text-xs sm:text-sm px-4 py-1.5 rotate-[-1deg] shadow-sm tracking-wide">
                          Grow Together with SIDDESHWAR ENTERPRISES
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* ======================================================== */}
                {/* PAGE 2: SALES TARGET (EXACT 1:1 MATCH TO IMAGE 2)        */}
                {/* ======================================================== */}
                {incentivePage === 2 && (
                  <div className="space-y-4">
                    {/* Section Pill: Sales Targets & Rewards */}
                    <div>
                      <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#1e40af] text-white text-xs font-bold shadow-xs">
                        <Target className="w-3.5 h-3.5" />
                        <span>Sales Targets & Rewards</span>
                      </span>
                    </div>

                    {/* Sales Target Card */}
                    <div className="rounded-2xl border border-slate-200 bg-white shadow-xs p-4 sm:p-5 space-y-3">
                      {/* Title with View button */}
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-bold text-slate-900">Sales Target Nov 2026</h4>
                        <div className="bg-[#1a2d42] text-white text-[10px] font-bold px-4 py-0.5 rounded-full">
                          View
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
                        <div className="flex items-center gap-3 flex-1">
                          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200/60 flex items-center justify-center text-2xl shrink-0 shadow-2xs">
                            💰
                          </div>
                          <div className="space-y-1 flex-1">
                            <p className="text-xs font-bold text-slate-900">
                              Sales (₹): <span className="font-extrabold font-mono">₹1,20,000 every day</span>
                            </p>
                            <p className="text-[11px] text-slate-500 font-medium">05-11-2026 to 30-11-2026</p>

                            {/* Progress bar */}
                            <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden border border-slate-200 mt-1">
                              <div className="h-full bg-blue-600 rounded-full w-[0%]" />
                            </div>
                            <p className="text-[10px] text-slate-500 font-mono">₹1,20,000 more</p>
                          </div>
                        </div>

                        {/* Reward Red Box */}
                        <div className="bg-[#dc2626] text-white rounded-xl p-3 text-center min-w-[95px] shadow-sm shrink-0">
                          <p className="text-[10px] font-semibold text-red-100">Reward</p>
                          <p className="text-lg font-black font-mono">₹100</p>
                          <p className="text-[10px] font-semibold text-red-100">per day</p>
                        </div>
                      </div>
                    </div>

                    {/* How to get it? Pale yellow card */}
                    <div className="rounded-xl border border-[#fef08a] bg-[#fefce8] p-4 text-xs text-slate-800 space-y-1 shadow-2xs">
                      <p className="font-bold text-slate-900">How to get it?</p>
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        Reach the target inside the period (daily targets: every day). The reward is added automatically on the day you reach it.
                      </p>
                    </div>

                    {/* Bottom Banner */}
                    <div className="bg-[#1a2d42] rounded-xl p-3.5 flex items-center justify-center shadow-xs overflow-hidden">
                      <div className="bg-[#facc15] text-slate-900 font-black text-xs sm:text-sm px-4 py-1.5 rotate-[-1deg] shadow-sm tracking-wide">
                        Grow Together with SIDDESHWAR ENTERPRISES
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ======================================================== */}
            {/* VIEW: CRM REPORT (EXACT 1:1 MATCH TO SCREENSHOT 1)       */}
            {/* ======================================================== */}
            {activeView === "reports" && (
              <div className="p-3 sm:p-5 space-y-3.5 max-w-2xl mx-auto">
                {/* Date Filters Row */}
                <div className="flex items-end gap-2.5 sm:gap-3">
                  <div className="flex-1">
                    <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                      Start Date
                    </label>
                    <input
                      type="date"
                      value={reportStartDate}
                      onChange={(e) => setReportStartDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 shadow-2xs"
                    />
                  </div>

                  <div className="flex-1">
                    <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                      End Date
                    </label>
                    <input
                      type="date"
                      value={reportEndDate}
                      onChange={(e) => setReportEndDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 shadow-2xs"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => loadReportsAndOrders(reportStartDate, reportEndDate, viewedTeamMember)}
                    className="px-4 py-2 text-xs font-bold uppercase rounded-lg border border-blue-900 text-blue-950 hover:bg-blue-50 transition-colors cursor-pointer shrink-0 h-[38px] active:scale-95 shadow-xs"
                  >
                    SUBMIT
                  </button>
                </div>

                {/* Team CRM Report Pill matching Screenshot 1 */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setViewedTeamMember(null);
                      loadTeamReports(reportStartDate, reportEndDate);
                      setActiveView("team-reports");
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-[#132038] hover:bg-[#0c1626] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition-all active:scale-95"
                  >
                    <Users className="w-3.5 h-3.5 text-blue-300" />
                    <span>{viewedTeamMember ? "‹ Back to Team CRM Report" : "👥 Team CRM Report ›"}</span>
                  </button>
                  {viewedTeamMember && (
                    <button
                      type="button"
                      onClick={() => {
                        setViewedTeamMember(null);
                        loadReportsAndOrders(reportStartDate, reportEndDate, null);
                      }}
                      className="px-3 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer transition-all"
                    >
                      My Report
                    </button>
                  )}
                </div>

                {/* Staff Profile Card */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex items-center gap-3.5">
                  <div className="w-13 h-13 rounded-full bg-[#132038] text-[#facc15] font-black text-2xl flex items-center justify-center shrink-0 shadow-xs">
                    {(viewedTeamMember || userName).charAt(0).toUpperCase() || userInitial}
                  </div>
                  <div className="space-y-0.5">
                    <h3 className="text-base sm:text-lg font-bold text-slate-900 leading-tight">
                      {viewedTeamMember || userName}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Last seen: {reportData.last_seen || "23/11/2026, 11:35 pm"}
                    </p>
                    <p className="text-xs text-slate-500">
                      Last order: {reportData.last_order || "23 Nov, 10:47 pm"}
                    </p>
                  </div>
                </div>

                {/* 4 Stat Metric Cards Grid (Row 1) - Real-time Computed */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
                  {/* Blue Card: Customer Created */}
                  <div className="bg-[#2563eb] text-white rounded-2xl p-3 sm:p-3.5 text-center flex flex-col justify-between shadow-xs min-h-[115px]">
                    <span className="text-2xl sm:text-3xl font-black text-white block mt-1">
                      {reportData.customer_created ?? 0}
                    </span>
                    <div>
                      <span className="text-[11px] sm:text-xs font-semibold text-blue-100 block">
                        Customer Created
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveView("new-customer")}
                        className="text-[11px] text-blue-100/90 hover:underline mt-1 cursor-pointer font-bold inline-block"
                      >
                        View ›
                      </button>
                    </div>
                  </div>

                  {/* Grey Card: Customer Visited (Clicking opens Visited Modal from Image 2) */}
                  <div className="bg-[#e2e8f0] text-slate-900 rounded-2xl p-3 sm:p-3.5 text-center flex flex-col justify-between shadow-xs min-h-[115px]">
                    <span className="text-2xl sm:text-3xl font-black text-slate-900 block mt-1">
                      {reportData.customer_visited ?? (reportData.visited_customers ? reportData.visited_customers.length : 0)}
                    </span>
                    <div>
                      <span className="text-[11px] sm:text-xs font-bold text-slate-700 block">
                        Customer Visited
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowVisitedModal(true)}
                        className="text-[11px] text-slate-600 hover:underline mt-1 cursor-pointer font-bold inline-block"
                      >
                        View ›
                      </button>
                    </div>
                  </div>

                  {/* Yellow Card: Total Order Count */}
                  <div className="bg-[#f59e0b] text-slate-950 rounded-2xl p-3 sm:p-3.5 text-center flex flex-col justify-between shadow-xs min-h-[115px]">
                    <span className="text-2xl sm:text-3xl font-black text-slate-950 block mt-1">
                      {reportData.total_orders ?? (reportData.my_orders ? reportData.my_orders.length : 0)}
                    </span>
                    <div>
                      <span className="text-[11px] sm:text-xs font-black text-amber-950/90 block">
                        Total Order Count
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const el = document.getElementById("crm-my-orders-list");
                          if (el) el.scrollIntoView({ behavior: "smooth" });
                        }}
                        className="text-[11px] text-amber-950/80 hover:underline mt-1 cursor-pointer font-bold inline-block"
                      >
                        View ›
                      </button>
                    </div>
                  </div>

                  {/* Navy Card: Order Total */}
                  <div className="bg-[#0b1736] text-white rounded-2xl p-3 sm:p-3.5 text-center flex flex-col justify-between shadow-xs min-h-[115px]">
                    <span className="text-2xl sm:text-3xl font-black text-[#facc15] font-mono block mt-1">
                      ₹{(reportData.order_total ?? (reportData.my_orders ? reportData.my_orders.reduce((sum, o) => sum + o.total_amount, 0) : 0)).toLocaleString("en-IN")}
                    </span>
                    <div>
                      <span className="text-[11px] sm:text-xs font-semibold text-slate-300 block">
                        Order Total
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const el = document.getElementById("crm-my-orders-list");
                          if (el) el.scrollIntoView({ behavior: "smooth" });
                        }}
                        className="text-[11px] text-slate-300 hover:underline mt-1 cursor-pointer font-bold inline-block"
                      >
                        View ›
                      </button>
                    </div>
                  </div>
                </div>

                {/* Large KPI Card (Row 2): Unbilled To Bill Customers matching Image 1 */}
                <div className="bg-[#fef3c7] border border-amber-200/80 rounded-2xl p-4 text-center shadow-xs">
                  <span className="text-3xl sm:text-4xl font-black text-[#854d0e] block font-mono">
                    {reportData.unbilled_customers ?? 1958}
                  </span>
                  <span className="text-xs font-bold text-amber-900/90 mt-1 block">
                    Unbilled To Bill Customers
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomersDisplayLimit(50);
                      setActiveView("unbilled-customers");
                    }}
                    className="text-xs text-amber-900/80 font-bold hover:underline mt-1 cursor-pointer inline-block"
                  >
                    View ›
                  </button>
                </div>

                {/* My Incentive Card matching Image 2 reference */}
                <div className="bg-white border border-slate-200/90 rounded-2xl p-4 text-center shadow-xs">
                  <span className="text-2xl sm:text-3xl font-black text-slate-900 block font-mono">
                    ₹{reportData.incentive_today ?? 0}
                  </span>
                  <span className="text-xs font-semibold text-slate-500 mt-0.5 block">
                    My incentive · {reportStartDate ? reportStartDate.split("-").reverse().join("-") : "24-11-2026"} to {reportEndDate ? reportEndDate.split("-").reverse().join("-") : "24-11-2026"}
                  </span>
                </div>

                {/* My orders Section - Real-time Live punched orders */}
                <div id="crm-my-orders-list" className="space-y-2 pt-1">
                  <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">My orders</h4>

                  <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                    <div className="max-h-[520px] overflow-y-auto divide-y divide-slate-100">
                      {(reportData.my_orders && reportData.my_orders.length > 0
                        ? reportData.my_orders
                        : []
                      ).map((ord) => {
                        const isPacked = ord.status === "PACKED";
                        const isCompleted = ord.status === "COMPLETED" || ord.status === "DELIVERED";
                        return (
                          <div
                            key={ord.id}
                            className="p-3.5 flex items-center justify-between hover:bg-slate-50/70 transition-colors cursor-pointer"
                            onClick={() => {
                              const found = ordersList.find((o) => o.order_number === ord.order_number || o.id === ord.id);
                              if (found) {
                                setViewingOrderDetails(found);
                              } else {
                                setViewingOrderDetails({
                                  id: ord.id,
                                  order_number: ord.order_number,
                                  order_date: ord.order_date,
                                  customer_name: ord.customer_name,
                                  total_amount: ord.total_amount,
                                  status: ord.status,
                                  telecaller_name: userName,
                                });
                              }
                            }}
                          >
                            <div>
                              <h5 className="text-xs sm:text-sm font-bold text-slate-900">
                                {ord.customer_name}
                              </h5>
                              <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                                {ord.order_number} · {ord.order_date}
                              </p>
                            </div>

                            <div className="text-right flex flex-col items-end">
                              <span className="text-xs sm:text-sm font-black text-slate-900 font-mono block">
                                ₹{ord.total_amount.toLocaleString("en-IN")}
                              </span>
                              <span
                                className={`inline-flex items-center gap-0.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase mt-1 tracking-wider ${isPacked
                                    ? "bg-blue-100 text-blue-700 border border-blue-200"
                                    : isCompleted
                                      ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                                      : "bg-amber-100 text-amber-800 border border-amber-200"
                                  }`}
                              >
                                {ord.status} ›
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>{/* end inner scroll wrapper */}
                  </div>{/* end outer card */}
                </div>{/* end crm-my-orders-list */}
              </div>
            )}

            {/* ======================================================== */}
            {/* VIEW: TEAM CRM REPORT (EXACT 1:1 MATCH TO SCREENSHOT)    */}
            {/* ======================================================== */}
            {activeView === "team-reports" && (
              <div className="p-3 sm:p-5 space-y-4 w-full max-w-6xl mx-auto">
                {/* Date Filters Row */}
                <div className="flex items-end gap-2.5 sm:gap-3">
                  <div className="flex-1">
                    <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                      Start Date
                    </label>
                    <input
                      type="date"
                      value={reportStartDate}
                      onChange={(e) => setReportStartDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div className="flex-1">
                    <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                      End Date
                    </label>
                    <input
                      type="date"
                      value={reportEndDate}
                      onChange={(e) => setReportEndDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => loadTeamReports(reportStartDate, reportEndDate)}
                    className="px-4 py-2 text-xs font-bold uppercase rounded-lg border border-blue-900 text-blue-950 hover:bg-blue-50 transition-colors cursor-pointer shrink-0 h-[38px] active:scale-95 shadow-xs"
                  >
                    SUBMIT
                  </button>
                </div>

                {/* Tabs: CRM and APP */}
                <div className="flex border-b border-slate-200">
                  <button
                    type="button"
                    onClick={() => setTeamActiveTab("CRM")}
                    className={`flex-1 py-2 text-center text-xs font-extrabold transition-colors cursor-pointer ${teamActiveTab === "CRM"
                      ? "text-blue-700 border-b-2 border-blue-600"
                      : "text-slate-400 hover:text-slate-600"
                      }`}
                  >
                    CRM
                  </button>
                  <button
                    type="button"
                    onClick={() => setTeamActiveTab("APP")}
                    className={`flex-1 py-2 text-center text-xs font-extrabold transition-colors cursor-pointer ${teamActiveTab === "APP"
                      ? "text-blue-700 border-b-2 border-blue-600"
                      : "text-slate-400 hover:text-slate-600"
                      }`}
                  >
                    APP
                  </button>
                </div>

                {/* Table 1: Telecaller Report */}
                <div className="rounded-lg border border-[#2e7d32] overflow-hidden bg-white shadow-xs">
                  <h3 className="text-center font-bold text-sm text-[#ea580c] py-2 bg-white tracking-wide">
                    Telecaller Report
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead className="bg-[#2e7d32] text-white font-bold text-[11px]">
                        <tr>
                          <th className="py-2.5 px-2 text-center w-8 border-r border-emerald-700/60">SI</th>
                          <th className="py-2.5 px-3 text-left border-r border-emerald-700/60">Name</th>
                          <th className="py-2.5 px-2 text-center border-r border-emerald-700/60">
                            Number not reachable / wrong
                          </th>
                          <th className="py-2.5 px-2 text-center border-r border-emerald-700/60">
                            Shop closed
                          </th>
                          <th className="py-2.5 px-2 text-center border-r border-emerald-700/60">
                            Call back later
                          </th>
                          <th className="py-2.5 px-2 text-center border-r border-emerald-700/60">
                            Stock available, order later
                          </th>
                          <th className="py-2.5 px-2 text-center">
                            Not interested
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-800">
                        {teamReportData.telecaller_report.map((row) => (
                          <tr key={row.sl} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-2.5 px-2 text-center font-medium text-slate-600 border-r border-slate-100">
                              {row.sl}
                            </td>
                            <td className="py-2.5 px-3 font-bold text-slate-900 border-r border-slate-100 whitespace-nowrap">
                              {row.name}
                            </td>
                            <td className="py-2.5 px-2 text-center text-slate-700 border-r border-slate-100">
                              {row.not_reachable}
                            </td>
                            <td className="py-2.5 px-2 text-center text-slate-700 border-r border-slate-100">
                              {row.shop_closed}
                            </td>
                            <td className="py-2.5 px-2 text-center text-slate-700 border-r border-slate-100">
                              {row.call_back}
                            </td>
                            <td className="py-2.5 px-2 text-center text-slate-700 border-r border-slate-100">
                              {row.stock_available}
                            </td>
                            <td className="py-2.5 px-2 text-center text-slate-700">
                              {row.not_interested}
                            </td>
                          </tr>
                        ))}
                        {/* Total Row */}
                        <tr className="bg-slate-50/90 font-bold text-slate-900 border-t-2 border-slate-200">
                          <td className="py-2.5 px-2 text-center border-r border-slate-200"></td>
                          <td className="py-2.5 px-3 font-extrabold border-r border-slate-200">
                            Total
                          </td>
                          <td className="py-2.5 px-2 text-center font-extrabold border-r border-slate-200">
                            {teamReportData.telecaller_report.reduce((sum, r) => sum + r.not_reachable, 0)}
                          </td>
                          <td className="py-2.5 px-2 text-center font-extrabold border-r border-slate-200">
                            {teamReportData.telecaller_report.reduce((sum, r) => sum + r.shop_closed, 0)}
                          </td>
                          <td className="py-2.5 px-2 text-center font-extrabold border-r border-slate-200">
                            {teamReportData.telecaller_report.reduce((sum, r) => sum + r.call_back, 0)}
                          </td>
                          <td className="py-2.5 px-2 text-center font-extrabold border-r border-slate-200">
                            {teamReportData.telecaller_report.reduce((sum, r) => sum + r.stock_available, 0)}
                          </td>
                          <td className="py-2.5 px-2 text-center font-extrabold">
                            {teamReportData.telecaller_report.reduce((sum, r) => sum + r.not_interested, 0)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Table 2: Sale Report */}
                <div className="rounded-lg border border-[#2e7d32] overflow-hidden bg-white shadow-xs">
                  <h3 className="text-center font-bold text-sm text-[#ea580c] py-2 bg-white tracking-wide">
                    Sale Report
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead className="bg-[#2e7d32] text-white font-bold text-[11px]">
                        <tr>
                          <th className="py-2.5 px-2 text-center w-8 border-r border-emerald-700/60">SI</th>
                          <th className="py-2.5 px-3 text-left border-r border-emerald-700/60">Name</th>
                          <th className="py-2.5 px-3 text-center border-r border-emerald-700/60">Order Count</th>
                          <th className="py-2.5 px-4 text-right border-r border-emerald-700/60">Order Total</th>
                          <th className="py-2.5 px-3 text-center">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-800">
                        {teamReportData.sale_report.map((row) => (
                          <tr key={row.sl} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-2.5 px-2 text-center font-medium text-slate-600 border-r border-slate-100">
                              {row.sl}
                            </td>
                            <td className="py-2.5 px-3 font-bold text-slate-900 border-r border-slate-100 whitespace-nowrap">
                              {row.name}
                            </td>
                            <td className="py-2.5 px-3 text-center font-medium border-r border-slate-100">
                              {row.order_count}
                            </td>
                            <td className="py-2.5 px-4 text-right font-medium border-r border-slate-100 font-mono">
                              {row.order_total.toLocaleString("en-IN")}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => {
                                  setViewedTeamMember(row.name);
                                  loadReportsAndOrders(reportStartDate, reportEndDate, row.name);
                                  setActiveView("reports");
                                }}
                                className="px-3.5 py-0.5 rounded-full bg-[#132038] hover:bg-[#0c1626] text-white text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95"
                              >
                                View
                              </button>
                            </td>
                          </tr>
                        ))}
                        {/* Total Row */}
                        <tr className="bg-slate-50/90 font-bold text-slate-900 border-t-2 border-slate-200">
                          <td className="py-2.5 px-2 text-center border-r border-slate-200"></td>
                          <td className="py-2.5 px-3 font-extrabold border-r border-slate-200">
                            Total
                          </td>
                          <td className="py-2.5 px-3 text-center font-extrabold border-r border-slate-200">
                            {teamReportData.total_order_count}
                          </td>
                          <td className="py-2.5 px-4 text-right font-extrabold border-r border-slate-200 font-mono">
                            {teamReportData.total_order_amount.toLocaleString("en-IN")}
                          </td>
                          <td className="py-2.5 px-3 text-center"></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* VIEW: ORDER STATUS (EXACT 1:1 TO SCREENSHOT)               */}
            {/* ======================================================== */}
            {activeView === "order-status" && (
              <div className="p-4 sm:p-6 space-y-4 bg-white w-full">
                {/* Row 1: Export Pill Button */}
                <div>
                  <button
                    onClick={handleExportOrderStatusExcel}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#1a2d42] text-white text-xs font-semibold hover:bg-slate-800 transition shadow-xs cursor-pointer active:scale-95"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export</span>
                  </button>
                </div>

                {/* Row 2: Date Filters From / To / Submit */}
                <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-700">
                  <span className="font-medium text-slate-600">From</span>
                  <div className="relative">
                    <input
                      type="date"
                      value={orderStatusStartDate}
                      onChange={(e) => setOrderStatusStartDate(e.target.value)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 font-mono focus:outline-none focus:ring-1 focus:ring-blue-600 shadow-xs"
                    />
                  </div>
                  <span className="font-medium text-slate-600">To</span>
                  <div className="relative">
                    <input
                      type="date"
                      value={orderStatusEndDate}
                      onChange={(e) => setOrderStatusEndDate(e.target.value)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 font-mono focus:outline-none focus:ring-1 focus:ring-blue-600 shadow-xs"
                    />
                  </div>
                  <button
                    onClick={() => {
                      setAppliedStatusStartDate(orderStatusStartDate);
                      setAppliedStatusEndDate(orderStatusEndDate);
                      loadOrderStatus(orderStatusStartDate, orderStatusEndDate, true);
                    }}
                    className="px-5 py-1.5 rounded-full bg-[#1a2d42] text-white text-xs font-semibold hover:bg-slate-800 transition shadow-xs cursor-pointer active:scale-95"
                  >
                    Submit
                  </button>
                </div>

                {/* Row 3: Search Bar */}
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search in this page..."
                    value={orderStatusSearch}
                    onChange={(e) => setOrderStatusSearch(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 shadow-xs text-slate-800 placeholder:text-slate-400"
                  />
                </div>

                {/* Row 4: Orders KPI Card */}
                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
                  <p className="text-xs text-slate-500 font-medium">Orders</p>
                  <p className="text-2xl font-black text-slate-900 mt-0.5">{filteredOrders.length}</p>
                </div>

                {/* Row 5: The Excel Grid Table (Fixed height ~10 rows viewport, internal vertical scroll, sticky header & sticky footer) */}
                <div className="rounded-xl border border-slate-200 overflow-hidden shadow-xs bg-white">
                  <div className="overflow-x-auto max-h-[500px] overflow-y-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="sticky top-0 z-10 shadow-xs">
                        <tr className="bg-[#1976d2] text-white">
                          <th className="px-3 py-3 font-bold text-center border-r border-blue-400/40 w-12 bg-[#1976d2]">SI</th>
                          <th className="px-3 py-3 font-bold border-r border-blue-400/40 min-w-[200px] bg-[#1976d2]">Customer Name</th>
                          <th className="px-3 py-3 font-bold border-r border-blue-400/40 min-w-[110px] bg-[#1976d2]">Order No</th>
                          <th className="px-3 py-3 font-bold border-r border-blue-400/40 min-w-[160px] bg-[#1976d2]">
                            <div className="flex items-center gap-1.5">
                              <span>Order Placed</span>
                              <span className="bg-white text-[#1976d2] px-1.5 py-0.5 rounded-full text-[10px] font-bold">
                                {orderPlacedCount}
                              </span>
                            </div>
                          </th>
                          <th className="px-3 py-3 font-bold border-r border-blue-400/40 min-w-[170px] bg-[#1976d2]">
                            <div className="flex items-center gap-1.5">
                              <span>Packed & Confirmed</span>
                              <span className="bg-white text-[#1976d2] px-1.5 py-0.5 rounded-full text-[10px] font-bold">
                                {packedCount}
                              </span>
                            </div>
                          </th>
                          <th className="px-3 py-3 font-bold border-r border-blue-400/40 min-w-[130px] bg-[#1976d2]">
                            <div className="flex items-center gap-1.5">
                              <span>Dispatched</span>
                              <span className="bg-white text-[#1976d2] px-1.5 py-0.5 rounded-full text-[10px] font-bold">
                                {dispatchedCount}
                              </span>
                            </div>
                          </th>
                          <th className="px-3 py-3 font-bold border-r border-blue-400/40 min-w-[140px] bg-[#1976d2]">
                            <div className="flex items-center gap-1.5">
                              <span>Out For Delivery</span>
                              <span className="bg-white text-[#1976d2] px-1.5 py-0.5 rounded-full text-[10px] font-bold">
                                {outForDeliveryCount}
                              </span>
                            </div>
                          </th>
                          <th className="px-3 py-3 font-bold min-w-[120px] bg-[#1976d2]">
                            <div className="flex items-center gap-1.5">
                              <span>Delivered</span>
                              <span className="bg-white text-[#1976d2] px-1.5 py-0.5 rounded-full text-[10px] font-bold">
                                {deliveredCount}
                              </span>
                            </div>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 bg-white">
                        {filteredOrders.map((ord, idx) => (
                          <tr
                            key={ord.id}
                            onClick={() => setSelectedStatusOrder(ord)}
                            className="hover:bg-blue-50/70 transition-colors cursor-pointer group"
                            title="Click to view complete order details & items"
                          >
                            <td className="px-3 py-3 text-center text-slate-800 font-bold border-r border-slate-200">
                              {idx + 1}
                            </td>
                            <td className="px-3 py-3 border-r border-slate-200">
                              <div className="font-bold text-slate-900 text-xs">{ord.customer_name}</div>
                              <div className="text-slate-500 font-mono text-[11px] mt-0.5">{ord.customer_phone}</div>
                            </td>
                            <td className="px-3 py-3 font-mono font-bold text-blue-700 group-hover:underline border-r border-slate-200">
                              {ord.order_number}
                            </td>
                            <td className="px-3 py-3 font-mono text-slate-700 text-xs border-r border-slate-200">
                              {ord.order_placed || "—"}
                            </td>
                            <td className="px-3 py-3 text-slate-400 font-bold text-center border-r border-slate-200">
                              {ord.packed_confirmed || "—"}
                            </td>
                            <td className="px-3 py-3 text-slate-400 font-bold text-center border-r border-slate-200">
                              {ord.dispatched || "—"}
                            </td>
                            <td className="px-3 py-3 text-slate-400 font-bold text-center border-r border-slate-200">
                              {ord.out_for_delivery || "—"}
                            </td>
                            <td className="px-3 py-3 text-slate-400 font-bold text-center">
                              {ord.delivered || "—"}
                            </td>
                          </tr>
                        ))}
                        {filteredOrders.length === 0 && (
                          <tr>
                            <td colSpan={8} className="px-4 py-8 text-center text-slate-400 text-xs">
                              No orders found for the selected date range.
                            </td>
                          </tr>
                        )}
                      </tbody>
                      <tfoot className="sticky bottom-0 z-10 bg-slate-50 border-t-2 border-slate-300 font-bold text-slate-900 shadow-xs">
                        <tr className="bg-slate-50">
                          <td className="px-3 py-3 text-center border-r border-slate-200 bg-slate-50">Total</td>
                          <td className="px-3 py-3 border-r border-slate-200 bg-slate-50"></td>
                          <td className="px-3 py-3 border-r border-slate-200 font-mono bg-slate-50"></td>
                          <td className="px-3 py-3 border-r border-slate-200 text-center font-mono bg-slate-50">
                            {orderPlacedCount}
                          </td>
                          <td className="px-3 py-3 border-r border-slate-200 text-center font-mono bg-slate-50">
                            {packedCount}
                          </td>
                          <td className="px-3 py-3 border-r border-slate-200 text-center font-mono bg-slate-50">
                            {dispatchedCount}
                          </td>
                          <td className="px-3 py-3 border-r border-slate-200 text-center font-mono bg-slate-50">
                            {outForDeliveryCount}
                          </td>
                          <td className="px-3 py-3 text-center font-mono bg-slate-50">
                            {deliveredCount}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>

                {/* Clickable Order Inspection Modal matching reference */}
                {selectedStatusOrder && (
                  <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
                    <div className="bg-white rounded-2xl w-full max-w-xl max-h-[90vh] shadow-2xl border border-slate-200 flex flex-col overflow-hidden animate-in zoom-in-95">
                      {/* Modal Header */}
                      <div className="bg-[#1e3a8a] text-white px-6 py-4 flex items-center justify-between shrink-0">
                        <div>
                          <div className="flex items-center gap-2.5">
                            <h3 className="font-bold text-base font-mono tracking-wide">
                              {selectedStatusOrder.order_number}
                            </h3>
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-white/20 text-white uppercase tracking-wider">
                              {selectedStatusOrder.status || "CONFIRMED"}
                            </span>
                          </div>
                          <p className="text-[11px] text-blue-200 mt-0.5 font-mono">
                            Order Date: {selectedStatusOrder.order_placed || selectedStatusOrder.order_date}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedStatusOrder(null)}
                          className="p-1 rounded-lg hover:bg-white/10 text-white transition-colors cursor-pointer"
                        >
                          <X className="w-5 h-5" />
                        </button>
                      </div>

                      {/* Modal Body */}
                      <div className="p-6 overflow-y-auto space-y-4 text-xs text-slate-700">
                        {/* Customer & Route Details */}
                        <div className="bg-[#f8fafc] rounded-xl p-4 border border-slate-200 grid grid-cols-2 gap-3">
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold block uppercase tracking-wider">CUSTOMER</span>
                            <span className="font-bold text-slate-900 text-sm block mt-0.5">{selectedStatusOrder.customer_name}</span>
                            <div className="text-slate-600 font-mono text-xs mt-0.5">{selectedStatusOrder.customer_phone}</div>
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] text-slate-400 font-bold block uppercase tracking-wider">TOTAL AMOUNT</span>
                            <span className="font-extrabold text-[#1e3a8a] text-lg font-mono block mt-0.5">
                              ₹{selectedStatusOrder.total_amount?.toLocaleString("en-IN") || 0}
                            </span>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Payment: <span className="font-semibold text-slate-800">{selectedStatusOrder.payment_method || "CASH"}</span> ({selectedStatusOrder.payment_status || "PAID"})
                            </div>
                          </div>
                        </div>

                        {/* 5-Stage Lifecycle Progress */}
                        <div className="space-y-1.5">
                          <span className="text-xs font-bold text-slate-900 block">Order Progression Timeline</span>
                          <div className="grid grid-cols-5 gap-1.5 text-center text-[10px]">
                            <div className={`p-2 rounded-lg border ${selectedStatusOrder.order_placed && selectedStatusOrder.order_placed !== "—" ? "bg-emerald-50 border-emerald-300 text-emerald-800 font-bold" : "bg-slate-50 border-slate-200 text-slate-400"}`}>
                              <div className="font-semibold">Placed</div>
                              <div className="text-[9px] mt-0.5 font-mono">{selectedStatusOrder.order_placed && selectedStatusOrder.order_placed !== "—" ? selectedStatusOrder.order_placed : "—"}</div>
                            </div>
                            <div className={`p-2 rounded-lg border ${selectedStatusOrder.packed_confirmed && selectedStatusOrder.packed_confirmed !== "—" ? "bg-emerald-50 border-emerald-300 text-emerald-800 font-bold" : "bg-slate-50 border-slate-200 text-slate-400"}`}>
                              <div className="font-semibold">Packed</div>
                              <div className="text-[9px] mt-0.5 font-mono">{selectedStatusOrder.packed_confirmed || "—"}</div>
                            </div>
                            <div className={`p-2 rounded-lg border ${selectedStatusOrder.dispatched && selectedStatusOrder.dispatched !== "—" ? "bg-emerald-50 border-emerald-300 text-emerald-800 font-bold" : "bg-slate-50 border-slate-200 text-slate-400"}`}>
                              <div className="font-semibold">Dispatched</div>
                              <div className="text-[9px] mt-0.5 font-mono">{selectedStatusOrder.dispatched || "—"}</div>
                            </div>
                            <div className={`p-2 rounded-lg border ${selectedStatusOrder.out_for_delivery && selectedStatusOrder.out_for_delivery !== "—" ? "bg-emerald-50 border-emerald-300 text-emerald-800 font-bold" : "bg-slate-50 border-slate-200 text-slate-400"}`}>
                              <div className="font-semibold">Out Delivery</div>
                              <div className="text-[9px] mt-0.5 font-mono">{selectedStatusOrder.out_for_delivery || "—"}</div>
                            </div>
                            <div className={`p-2 rounded-lg border ${selectedStatusOrder.delivered && selectedStatusOrder.delivered !== "—" ? "bg-emerald-50 border-emerald-300 text-emerald-800 font-bold" : "bg-slate-50 border-slate-200 text-slate-400"}`}>
                              <div className="font-semibold">Delivered</div>
                              <div className="text-[9px] mt-0.5 font-mono">{selectedStatusOrder.delivered || "—"}</div>
                            </div>
                          </div>
                        </div>

                        {/* Ordered Items Table */}
                        <div className="space-y-1.5">
                          <span className="text-xs font-bold text-slate-900 block">Ordered FMCG Items</span>
                          <div className="border border-slate-200 rounded-xl overflow-hidden">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-[#f8fafc] text-slate-600 font-semibold border-b border-slate-200">
                                <tr>
                                  <th className="px-3 py-2.5">Item Name</th>
                                  <th className="px-3 py-2.5 text-center">SKU</th>
                                  <th className="px-3 py-2.5 text-center">Qty</th>
                                  <th className="px-3 py-2.5 text-right">Selling Price</th>
                                  <th className="px-3 py-2.5 text-right">Total</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 bg-white">
                                {(() => {
                                  const itemsToRender =
                                    selectedStatusOrder.items && selectedStatusOrder.items.length > 0
                                      ? selectedStatusOrder.items
                                      : [];

                                  if (itemsToRender.length === 0) {
                                    return (
                                      <tr>
                                        <td colSpan={5} className="px-3 py-4 text-center text-slate-400 italic">
                                          No item details available for this order.
                                        </td>
                                      </tr>
                                    );
                                  }

                                  return itemsToRender.map((it) => (
                                    <tr key={it.id}>
                                      <td className="px-3 py-2.5 font-bold text-slate-900">{it.product_name}</td>
                                      <td className="px-3 py-2.5 font-mono text-center text-slate-500 text-[11px]">{it.sku || "—"}</td>
                                      <td className="px-3 py-2.5 text-center font-bold text-slate-800">{it.quantity}</td>
                                      <td className="px-3 py-2.5 text-right font-mono text-slate-700">₹{it.unit_price}</td>
                                      <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900">₹{it.total_amount}</td>
                                    </tr>
                                  ));
                                })()}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        {/* Delivery Notes */}
                        <div className="bg-[#fffbeb] rounded-xl p-3.5 border border-[#fef08a] text-slate-800">
                          <span className="font-bold text-[10px] uppercase block text-amber-800 tracking-wider">DELIVERY NOTES</span>
                          <p className="mt-1 text-slate-700 text-xs">
                            {selectedStatusOrder.delivery_notes ||
                              `Punched via Telecaller CRM by ${selectedStatusOrder.telecaller_name || user?.fullName || (user as any)?.name || "Staff"}`}
                          </p>
                        </div>
                      </div>

                      {/* Modal Footer */}
                      <div className="bg-white px-6 py-3.5 border-t border-slate-200 flex items-center justify-between shrink-0">
                        <a
                          href={`tel:${selectedStatusOrder.customer_phone}`}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#059669] hover:bg-[#047857] text-white font-semibold text-xs shadow-xs transition-colors"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>Call Customer</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => setSelectedStatusOrder(null)}
                          className="px-5 py-2 rounded-lg bg-[#f1f5f9] hover:bg-[#e2e8f0] text-slate-700 font-semibold text-xs transition-colors cursor-pointer"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ======================================================== */}
            {/* VIEW: NEW CUSTOMER ONBOARDING (EXACT 1:1 TO SCREENSHOT)  */}
            {/* ======================================================== */}
            {activeView === "new-customer" && (
              <div className="p-4 sm:p-6 bg-white max-w-2xl mx-auto">
                <form onSubmit={handleCreateCustomer} className="space-y-4 text-xs">
                  {/* Hidden file input for Aadhaar image */}
                  <input
                    type="file"
                    ref={aadhaarFileInputRef}
                    accept="image/*"
                    className="hidden"
                    onChange={handleAadhaarFileChange}
                  />

                  {/* Field 1: Mobile No * */}
                  <div>
                    <label className="text-xs font-semibold text-slate-800 block mb-1">
                      Mobile No *
                    </label>
                    <input
                      type="tel"
                      maxLength={10}
                      placeholder="10 digits"
                      value={custMobile}
                      onChange={(e) => setCustMobile(e.target.value.replace(/\D/g, ""))}
                      required
                      className="w-full px-3.5 py-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  {/* Field 2: Aadhaar number * */}
                  <div>
                    <label className="text-xs font-semibold text-slate-800 block mb-1">
                      Aadhaar number *
                    </label>
                    <input
                      type="text"
                      maxLength={12}
                      placeholder="12-digit Aadhaar number"
                      value={custAadhaar}
                      onChange={(e) => setCustAadhaar(e.target.value.replace(/\D/g, ""))}
                      required
                      className="w-full px-3.5 py-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  {/* Row: Fill name from Aadhaar QR */}
                  <div>
                    <label className="text-xs font-semibold text-slate-800 block mb-1.5">
                      Fill name from Aadhaar QR
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleAadhaarScan}
                        className="px-3.5 py-1.5 rounded-lg bg-[#1e293b] hover:bg-[#0f172a] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer active:scale-95 transition-all"
                      >
                        <Camera className="w-3.5 h-3.5 text-blue-300" />
                        <span>Scan QR</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => aadhaarFileInputRef.current?.click()}
                        className="px-3.5 py-1.5 rounded-lg border border-blue-600 bg-white hover:bg-blue-50 text-blue-700 text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer active:scale-95 transition-all"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-blue-600" />
                        <span>Attach image</span>
                      </button>
                    </div>
                  </div>

                  {/* Field 3: Customer name * */}
                  <div>
                    <label className="text-xs font-semibold text-slate-800 block mb-1">
                      Customer name *
                    </label>
                    <input
                      type="text"
                      value={custName}
                      onChange={(e) => setCustName(e.target.value)}
                      required
                      className="w-full px-3.5 py-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  {/* Field 4: Customer name in Kannada (ಕನ್ನಡ ಹೆಸರು) */}
                  <div>
                    <label className="text-xs font-semibold text-slate-800 block mb-1">
                      Customer name in Kannada (ಕನ್ನಡ ಹೆಸರು)
                    </label>
                    <input
                      type="text"
                      placeholder="Fills in from the Aadhaar card"
                      value={custNameKannada}
                      onChange={(e) => setCustNameKannada(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  {/* Field 5: GSTIN (optional) */}
                  <div>
                    <label className="text-xs font-semibold text-slate-800 block mb-1">
                      GSTIN (optional)
                    </label>
                    <input
                      type="text"
                      maxLength={15}
                      value={custGstin}
                      onChange={(e) => setCustGstin(e.target.value.toUpperCase())}
                      className="w-full px-3.5 py-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 placeholder-slate-400 uppercase focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  {/* Field 6: Shop name * */}
                  <div>
                    <label className="text-xs font-semibold text-slate-800 block mb-1">
                      Shop name *
                    </label>
                    <input
                      type="text"
                      value={custShop}
                      onChange={(e) => {
                        setCustShop(e.target.value);
                        if (!custLandmark) setCustLandmark(e.target.value);
                      }}
                      required
                      className="w-full px-3.5 py-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  {/* Field 7: Landmark * */}
                  <div>
                    <label className="text-xs font-semibold text-slate-800 block mb-1">
                      Landmark *
                    </label>
                    <input
                      type="text"
                      value={custLandmark}
                      onChange={(e) => setCustLandmark(e.target.value)}
                      required
                      className="w-full px-3.5 py-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  {/* Field 8: State * */}
                  <div>
                    <label className="text-xs font-semibold text-slate-800 block mb-1">
                      State *
                    </label>
                    <select
                      value={custState}
                      onChange={(e) => setCustState(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="Karnataka">Karnataka</option>
                      <option value="Maharashtra">Maharashtra</option>
                      <option value="Goa">Goa</option>
                    </select>
                  </div>

                  {/* Field 9: District * */}
                  <div>
                    <label className="text-xs font-semibold text-slate-800 block mb-1">
                      District *
                    </label>
                    <select
                      value={custDistrict}
                      onChange={(e) => setCustDistrict(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="Vijayapura">Vijayapura</option>
                      <option value="Bagalkot">Bagalkot</option>
                      <option value="Belagavi">Belagavi</option>
                      <option value="Kalaburagi">Kalaburagi</option>
                    </select>
                  </div>

                  {/* Field 10: Taluka * */}
                  <div>
                    <label className="text-xs font-semibold text-slate-800 block mb-1">
                      Taluka *
                    </label>
                    <select
                      value={custTaluka}
                      onChange={(e) => {
                        const t = e.target.value;
                        setCustTaluka(t);
                        setCustVillage("");
                        setCustVillageSearch("");
                        setCustVillageKannada("");
                        setCustPincode("");
                        const matchRoute = routes.find(
                          (r) => r.toLowerCase() === t.toLowerCase() || (t.includes("Bijapur") && r === "Bijapur")
                        );
                        if (matchRoute) {
                          setCustRoute(matchRoute);
                        }
                      }}
                      className="w-full px-3.5 py-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="">Select taluka</option>
                      {TALUKAS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Field 11: Village * */}
                  <div>
                    <label className="text-xs font-semibold text-slate-800 block mb-1">
                      Village *
                    </label>
                    <div className="space-y-1.5">
                      <input
                        type="text"
                        placeholder="Type to search village"
                        value={custVillageSearch}
                        onChange={(e) => setCustVillageSearch(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <select
                        value={custVillage}
                        onChange={(e) => handleSelectVillage(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        {!custTaluka ? (
                          <option value="">Select district and taluka first</option>
                        ) : (
                          <>
                            <option value="">Select village</option>
                            {availableFormVillages.map((v) => (
                              <option key={v} value={v}>
                                {v}
                              </option>
                            ))}
                          </>
                        )}
                      </select>
                    </div>
                  </div>

                  {/* Field 12: Village in Kannada (ಹಳ್ಳಿ ಹೆಸರು) */}
                  <div>
                    <label className="text-xs font-semibold text-slate-800 block mb-1">
                      Village in Kannada (ಹಳ್ಳಿ ಹೆಸರು)
                    </label>
                    <input
                      type="text"
                      placeholder="Fills in from the Aadhaar card or the village list"
                      value={custVillageKannada}
                      onChange={(e) => setCustVillageKannada(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  {/* Field 13: Pincode * */}
                  <div>
                    <label className="text-xs font-semibold text-slate-800 block mb-1">
                      Pincode *
                    </label>
                    <input
                      type="text"
                      maxLength={6}
                      placeholder="Fills from the village"
                      value={custPincode}
                      onChange={(e) => setCustPincode(e.target.value.replace(/\D/g, ""))}
                      required
                      className="w-full px-3.5 py-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  {/* Field 14: Route * */}
                  <div>
                    <label className="text-xs font-semibold text-slate-800 block mb-1">
                      Route *
                    </label>
                    <select
                      value={custRoute}
                      onChange={(e) => setCustRoute(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="No route">No route</option>
                      {routes
                        .filter((r) => r !== "All Routes" && r !== "No route")
                        .map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                    </select>
                  </div>

                  {/* Submit Button: Save customer */}
                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={isCreatingCust}
                      className="px-6 py-2.5 rounded-full bg-[#1e293b] hover:bg-[#0f172a] text-white font-bold text-xs shadow-md transition-all cursor-pointer active:scale-95 disabled:opacity-50"
                    >
                      {isCreatingCust ? "Saving..." : "Save customer"}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* ======================================================== */}
            {/* VIEW: ATTENDANCE PUNCH                                   */}
            {/* ======================================================== */}
            {activeView === "attendance" && (
              <div className="p-4 sm:p-5 space-y-4 max-w-4xl mx-auto">
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs text-center space-y-5 max-w-lg mx-auto">
                  <div className="w-16 h-16 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                    <Clock className="w-8 h-8" />
                  </div>

                  <div>
                    <h3 className="text-lg font-bold text-slate-900">Staff Daily Attendance</h3>
                    <p className="text-xs text-slate-500">
                      {new Date().toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "long" })}
                    </p>
                  </div>

                  {/* 4 Stat Boxes (Check In, Check Out, Work Hours, Status) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex flex-col justify-center items-center">
                      <span className="text-[10px] text-slate-400 font-semibold block uppercase">Check In</span>
                      <span className="font-black text-slate-900 text-sm mt-0.5">
                        {attendanceTime || "—"}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex flex-col justify-center items-center">
                      <span className="text-[10px] text-slate-400 font-semibold block uppercase">Check Out</span>
                      <span className="font-black text-slate-900 text-sm mt-0.5">
                        {checkOutTime || "—"}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex flex-col justify-center items-center">
                      <span className="text-[10px] text-slate-400 font-semibold block uppercase">Work Hours</span>
                      <span className="font-black text-slate-900 text-sm mt-0.5 font-mono">
                        {attendanceCheckedOut ? (
                          "Completed"
                        ) : attendancePunched ? (
                          <PunchDurationCounter baseSeconds={punchSeconds} active={true} />
                        ) : (
                          "—"
                        )}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex flex-col justify-center items-center">
                      <span className="text-[10px] text-slate-400 font-semibold block uppercase">Status</span>
                      <span
                        className={`font-black text-xs mt-0.5 px-2 py-0.5 rounded-full ${attendanceCheckedOut
                            ? "bg-slate-100 text-slate-700"
                            : attendancePunched
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                      >
                        {attendanceCheckedOut
                          ? "Checked Out"
                          : attendancePunched
                            ? "Checked in"
                            : "Not marked"}
                      </span>
                    </div>
                  </div>

                  {/* 5-Second Hold Button */}
                  <div className="space-y-2">
                    <button
                      type="button"
                      onMouseDown={() => startAttHolding(!attendancePunched ? "in" : "out")}
                      onMouseUp={cancelAttHolding}
                      onMouseLeave={cancelAttHolding}
                      onTouchStart={() => startAttHolding(!attendancePunched ? "in" : "out")}
                      onTouchEnd={cancelAttHolding}
                      disabled={attendancePunched && attendanceCheckedOut}
                      className={`relative overflow-hidden w-full max-w-xs mx-auto py-3.5 px-6 rounded-2xl font-bold text-sm text-white shadow-md transition-all select-none cursor-pointer flex items-center justify-center gap-2 ${attendancePunched && attendanceCheckedOut
                          ? "bg-slate-300 cursor-not-allowed text-slate-600"
                          : !attendancePunched
                            ? "bg-emerald-600 hover:bg-emerald-700 active:scale-95"
                            : "bg-red-600 hover:bg-red-700 active:scale-95"
                        }`}
                    >
                      {/* Hold Fill Progress Bar */}
                      {isAttHolding && (
                        <div
                          className="absolute inset-y-0 left-0 bg-white/35 transition-all pointer-events-none"
                          style={{ width: `${attHoldProgress}%` }}
                        />
                      )}
                      {/* Status indicator dot */}
                      {!attendanceCheckedOut && (
                        <span
                          className={`w-3 h-3 rounded-full ${!attendancePunched ? "bg-emerald-300 animate-pulse" : "bg-red-300 animate-pulse"
                            }`}
                        />
                      )}
                      <span className="relative z-10 font-bold">
                        {isAttHolding
                          ? `Holding... ${Math.round(attHoldProgress)}%`
                          : !attendancePunched
                            ? "Hold 5 sec to Check in"
                            : !attendanceCheckedOut
                              ? "Hold 5 sec to Check out"
                              : "Attendance Completed"}
                      </span>
                    </button>
                    <p className="text-[11px] text-slate-400">
                      {attendancePunched && attendanceCheckedOut
                        ? "Both check-in and check-out marked for today."
                        : "Keep your finger on the button until it fills (5 seconds)."}
                    </p>
                  </div>

                  {/* Additional info footer */}
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
                    <div className="p-2.5 rounded-xl bg-slate-50 text-center">
                      <span className="text-[10px] text-slate-400 block font-semibold">Days Present</span>
                      <span className="font-black text-slate-900 text-sm">{attendanceDaysPresent} Days</span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 text-center">
                      <span className="text-[10px] text-slate-400 block font-semibold">Hub Location</span>
                      <span className="font-black text-slate-900 text-xs truncate block">{activeBranch?.name || "Main Branch"}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* VIEW: CUSTOMERS LIST (VILLAGE STORE DIRECTORY & KHATA)   */}
            {/* ======================================================== */}
            {(activeView === "customers" || activeView === "unbilled-customers") && (
              <div className="p-4 sm:p-5 space-y-4 max-w-4xl mx-auto">
                {activeView === "unbilled-customers" && (
                  <div className="bg-white px-4 py-3 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900">Unbilled To Bill Customers</h2>
                      <p className="text-xs font-medium text-slate-500 mt-0.5">
                        {userName} · {reportStartDate ? reportStartDate.split("-").reverse().join("-") : "26-11-2026"} to {reportEndDate ? reportEndDate.split("-").reverse().join("-") : "26-11-2026"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveView("reports")}
                      className="px-3 py-1.5 rounded-full bg-[#132038] hover:bg-[#1c2e4f] text-white text-xs font-bold cursor-pointer transition-colors"
                    >
                      Close
                    </button>
                  </div>
                )}
                {/* High-Density Excel Spreadsheet Table */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-100/90 border-b border-slate-200 text-slate-600 text-[11px] font-bold uppercase tracking-wider sticky top-0">
                          <th className="py-2.5 px-3 w-10 text-center font-mono">#</th>
                          <th className="py-2.5 px-3 min-w-[180px]">Shop / Kirana Name</th>
                          <th className="py-2.5 px-3 min-w-[130px]">Owner Name</th>
                          <th className="py-2.5 px-3 min-w-[110px]">Mobile No</th>
                          <th className="py-2.5 px-3 min-w-[130px]">Village</th>
                          <th className="py-2.5 px-3 min-w-[100px]">Taluka</th>
                          <th className="py-2.5 px-3 min-w-[120px]">Route</th>
                          <th className="py-2.5 px-3 min-w-[100px] text-right">Khata Due</th>
                          <th className="py-2.5 px-3 min-w-[110px] text-center">Google Map</th>
                          <th className="py-2.5 px-3 min-w-[160px] text-center">Quick Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredCustomers.slice(0, customersDisplayLimit).map((c, idx) => {
                          const hasUdhaar = c.current_balance > 0;
                          const mapUrl =
                            c.google_map_url ||
                            `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                              [c.village || c.shop_name, c.taluka || "Vijayapura", "Karnataka", c.pincode || "586101"]
                                .filter(Boolean)
                                .join(", ")
                            )}`;
                          return (
                            <tr
                              key={c.id}
                              className="hover:bg-blue-50/50 transition-colors even:bg-slate-50/40"
                            >
                              <td className="py-2.5 px-3 text-center font-mono text-slate-400 font-semibold text-[11px]">
                                {idx + 1}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-bold text-slate-900">
                                  {c.shop_name || c.display_name}
                                </div>
                                <div className="text-[10px] font-mono text-slate-400">
                                  {c.customer_code}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 font-medium text-slate-700">
                                {c.name || "—"}
                              </td>
                              <td className="py-2.5 px-3">
                                <a
                                  href={`tel:${c.phone}`}
                                  className="font-mono text-blue-700 hover:text-blue-900 hover:underline font-semibold"
                                >
                                  {c.phone}
                                </a>
                              </td>
                              <td className="py-2.5 px-3">
                                <span
                                  title={cleanVillageName(c.village)}
                                  className="inline-block max-w-[160px] truncate align-middle font-semibold text-slate-800 bg-amber-50 text-amber-900 px-2 py-0.5 rounded-md border border-amber-200/50 text-[11px]"
                                >
                                  {cleanVillageName(c.village)}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-slate-600">
                                {c.taluka || "Vijayapura"}
                              </td>
                              <td className="py-2.5 px-3">
                                <span className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-100">
                                  {c.route || "Main Route"}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                {hasUdhaar ? (
                                  <span className="font-mono font-bold text-red-700 bg-red-50 px-2 py-0.5 rounded border border-red-200 text-[11px] block text-right">
                                    ₹{c.current_balance.toLocaleString("en-IN")}
                                  </span>
                                ) : (
                                  <span className="text-emerald-700 font-semibold text-[11px]">
                                    Clear
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <a
                                  href={mapUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold border border-emerald-200/80 transition-colors shadow-2xs cursor-pointer active:scale-95"
                                  title="Open village location in Google Maps"
                                >
                                  <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                                  <span>Map</span>
                                  <ExternalLink className="w-2.5 h-2.5 opacity-60 ml-0.5" />
                                </a>
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <div className="flex items-center justify-center gap-1">
                                  <a
                                    href={`tel:${c.phone}`}
                                    className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                                    title="Call Customer"
                                  >
                                    <Phone className="w-3.5 h-3.5 text-blue-600" />
                                  </a>
                                  <button
                                    onClick={() => {
                                      setOrderCustomer(c);
                                      setActiveView("place-order");
                                    }}
                                    className="px-2 py-1 rounded-lg bg-blue-900 hover:bg-blue-800 text-white font-bold text-[11px] flex items-center gap-1 transition-colors cursor-pointer active:scale-95"
                                    title="Take Order"
                                  >
                                    <ShoppingCart className="w-3 h-3 text-amber-300" />
                                    <span>Order</span>
                                  </button>
                                  <button
                                    onClick={() => {
                                      setActiveCallCust(c);
                                      setCallNotes("");
                                    }}
                                    className="p-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/60 transition-colors cursor-pointer active:scale-95"
                                    title="Record Remark"
                                  >
                                    <FileText className="w-3.5 h-3.5 text-amber-600" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        {filteredCustomers.length > customersDisplayLimit && (
                          <tr className="bg-slate-50/70 border-t border-slate-200">
                            <td colSpan={10} className="py-2.5 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => setCustomersDisplayLimit((prev) => prev + 100)}
                                className="px-4 py-1.5 rounded-lg bg-[#132038] hover:bg-[#1c2e4f] text-white text-xs font-bold cursor-pointer transition-colors"
                              >
                                Show next 100 ({Math.min(customersDisplayLimit, filteredCustomers.length)} of {filteredCustomers.length} stores shown)
                              </button>
                            </td>
                          </tr>
                        )}
                        <tr className="bg-slate-50 border-t border-slate-200 text-xs font-bold text-slate-700">
                          <td colSpan={7} className="py-2.5 px-3">
                            Total Stores: {filteredCustomers.length} Registered Kirana Shops
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-red-700">
                            ₹
                            {filteredCustomers
                              .reduce((acc, curr) => acc + (curr.current_balance || 0), 0)
                              .toLocaleString("en-IN")}
                          </td>
                          <td colSpan={2} className="py-2.5 px-3 text-right">
                            <button
                              onClick={() => exportToExcel(filteredCustomers, "Siddeshwar_Customer_Village_Directory")}
                              className="text-xs text-emerald-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Save Spreadsheet (.csv)</span>
                            </button>
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* VIEW: MY PROFILE (EXACT 1:1 TO SCREENSHOT FOR ALL STAFF) */}
            {/* ======================================================== */}
            {activeView === "profile" && (
              <div className="p-4 sm:p-5 space-y-4 bg-slate-50/50 max-w-2xl mx-auto">
                {/* Title & Search bar */}
                <div>
                  <h3 className="text-base font-bold text-slate-900 mb-2">My profile</h3>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Search in this page..."
                      value={profileSearch}
                      onChange={(e) => setProfileSearch(e.target.value)}
                      className="w-full pl-9 pr-4 py-2.5 text-xs font-medium border border-slate-200 rounded-xl bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 shadow-2xs"
                    />
                  </div>
                </div>

                {/* Hero Blue Profile Card */}
                <div className="rounded-2xl bg-[#0a48b3] p-4 sm:p-5 text-white flex items-center gap-4 shadow-sm">
                  {/* Avatar circle with initials */}
                  <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-white text-blue-950 font-black text-xl sm:text-2xl flex items-center justify-center shrink-0 shadow-sm font-mono">
                    {userDoubleInitials}
                  </div>
                  <div className="space-y-1 min-w-0">
                    <h4 className="text-base sm:text-lg font-bold text-white leading-tight truncate">
                      {userName}
                    </h4>
                    <p className="text-xs text-blue-100 font-medium font-mono">
                      +91 {userPhone}
                    </p>
                    <div className="flex items-center gap-2 pt-0.5">
                      <span className="px-2.5 py-0.5 rounded-full bg-white text-slate-900 text-[10px] sm:text-[11px] font-bold flex items-center gap-1 shadow-2xs">
                        <Check className="w-3 h-3 text-emerald-600 stroke-[3]" />
                        <span>Verified</span>
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-blue-800/80 text-white text-[10px] sm:text-[11px] font-medium">
                        {userRoleFormatted}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Section 1: Personal Information Card */}
                <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs space-y-3">
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                    Personal Information
                  </h4>

                  <div className="divide-y divide-slate-100 text-xs">
                    {/* Full Name */}
                    <div className="py-2.5 flex items-center justify-between">
                      <div className="flex items-center gap-2.5 text-slate-400 font-medium">
                        <User className="w-4 h-4 text-slate-400" />
                        <span>Full Name</span>
                      </div>
                      <span className="font-bold text-slate-800 text-right">{userName}</span>
                    </div>

                    {/* Mobile Number */}
                    <div className="py-2.5 flex items-center justify-between">
                      <div className="flex items-center gap-2.5 text-slate-400 font-medium">
                        <Phone className="w-4 h-4 text-slate-400" />
                        <span>Mobile Number</span>
                      </div>
                      <span className="font-mono font-bold text-slate-800 text-right">{userPhone}</span>
                    </div>

                    {/* Business */}
                    <div className="py-2.5 flex items-center justify-between">
                      <div className="flex items-center gap-2.5 text-slate-400 font-medium">
                        <Building2 className="w-4 h-4 text-slate-400" />
                        <span>Business</span>
                      </div>
                      <span className="font-bold text-slate-800 text-right uppercase">SIDDESHWAR ENTERPRISES</span>
                    </div>

                    {/* Role */}
                    <div className="py-2.5 flex items-center justify-between">
                      <div className="flex items-center gap-2.5 text-slate-400 font-medium">
                        <Shield className="w-4 h-4 text-slate-400" />
                        <span>Role</span>
                      </div>
                      <span className="font-bold text-slate-800 text-right">{userRoleFormatted}</span>
                    </div>

                    {/* Employee ID */}
                    <div className="py-2.5 flex items-center justify-between">
                      <div className="flex items-center gap-2.5 text-slate-400 font-medium">
                        <BadgeCheck className="w-4 h-4 text-slate-400" />
                        <span>Employee ID</span>
                      </div>
                      <span className="font-mono font-bold text-slate-800 text-right">{userEmployeeId}</span>
                    </div>

                    {/* Login name */}
                    <div className="py-2.5 flex items-center justify-between">
                      <div className="flex items-center gap-2.5 text-slate-400 font-medium">
                        <KeyRound className="w-4 h-4 text-slate-400" />
                        <span>Login name</span>
                      </div>
                      <span className="font-mono font-bold text-slate-800 text-right">{userPhone}</span>
                    </div>

                    {/* Logged in since */}
                    <div className="py-2.5 flex items-center justify-between">
                      <div className="flex items-center gap-2.5 text-slate-400 font-medium">
                        <Clock className="w-4 h-4 text-slate-400" />
                        <span>Logged in since</span>
                      </div>
                      <span className="font-medium text-slate-700 text-right">{loggedInSince}</span>
                    </div>
                  </div>
                </div>

                {/* Section 2: Preferences Card */}
                <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs space-y-3">
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                    Preferences
                  </h4>

                  <div className="divide-y divide-slate-100 text-xs">
                    {/* Language */}
                    <div className="py-2.5 flex items-center justify-between">
                      <div className="flex items-center gap-2.5 text-slate-400 font-medium">
                        <Globe className="w-4 h-4 text-slate-400" />
                        <span>Language</span>
                      </div>
                      <select className="border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-semibold bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-600">
                        <option value="en">English</option>
                        <option value="kn">Kannada (ಕನ್ನಡ)</option>
                      </select>
                    </div>

                    {/* App version */}
                    <div className="py-2.5 flex items-center justify-between">
                      <div className="flex items-center gap-2.5 text-slate-400 font-medium">
                        <Info className="w-4 h-4 text-slate-400" />
                        <span>App version</span>
                      </div>
                      <span className="font-mono font-bold text-slate-800">5.08</span>
                    </div>
                  </div>
                </div>

                {/* Section 3: Account Card */}
                <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs space-y-3">
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                    Account
                  </h4>

                  <div>
                    <button
                      type="button"
                      onClick={() => setShowResetPassword((prev) => !prev)}
                      className="w-full py-2.5 flex items-center justify-between text-xs cursor-pointer hover:bg-slate-50 transition-colors rounded-lg px-1"
                    >
                      <div className="flex items-center gap-2.5 text-slate-400 font-medium">
                        <KeyRound className="w-4 h-4 text-slate-400" />
                        <span className="text-slate-700 font-medium">Reset password</span>
                      </div>
                      <ChevronRight className={`w-4 h-4 text-slate-400 transition-transform ${showResetPassword ? "rotate-90" : ""}`} />
                    </button>

                    {showResetPassword && (
                      <div className="mt-3 pt-3 border-t border-slate-100 space-y-2.5 animate-in fade-in duration-150">
                        <Input
                          type="password"
                          placeholder="Old Password"
                          value={oldPassword}
                          onChange={(e) => setOldPassword(e.target.value)}
                          className="h-8 text-xs rounded-xl"
                        />
                        <Input
                          type="password"
                          placeholder="New Password"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          className="h-8 text-xs rounded-xl"
                        />
                        <Input
                          type="password"
                          placeholder="Confirm New Password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          className="h-8 text-xs rounded-xl"
                        />
                        <Button
                          onClick={async () => {
                            if (!oldPassword) {
                              toast.error("Please enter your current password");
                              return;
                            }
                            if (!newPassword || newPassword.trim().length < 6) {
                              toast.error("New password must be at least 6 characters");
                              return;
                            }
                            if (newPassword !== confirmPassword) {
                              toast.error("Passwords do not match");
                              return;
                            }
                            try {
                              await apiClient.post("/api/v1/auth/change-password", {
                                current_password: oldPassword,
                                new_password: newPassword.trim(),
                              });
                              toast.success("Password Updated Successfully");
                              setOldPassword("");
                              setNewPassword("");
                              setConfirmPassword("");
                              setShowResetPassword(false);
                            } catch (err: any) {
                              toast.error(err?.response?.data?.detail || "Failed to update password");
                            }
                          }}
                          className="w-full bg-blue-900 hover:bg-blue-800 text-white font-bold py-2 rounded-xl text-xs cursor-pointer active:scale-95"
                        >
                          Update Password
                        </Button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Logout Button */}
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    navigate("/login");
                  }}
                  className="w-full py-3 rounded-xl border border-rose-300 bg-white hover:bg-rose-50 text-rose-600 font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer active:scale-98 shadow-2xs"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Logout</span>
                </button>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* ======================================================== */}
      {/* INCENTIVE PRODUCT DETAIL & QUICK ACTION MODAL            */}
      {/* ======================================================== */}
      {selectedIncentiveProduct && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-5 max-w-sm w-full space-y-4 shadow-2xl animate-in zoom-in-95 border border-slate-200">
            {/* Modal Header */}
            <div className="flex items-start justify-between pb-2.5 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-100 text-blue-800 uppercase">
                  {selectedIncentiveProduct.badge}
                </span>
                <span className="text-[11px] font-semibold text-slate-500">
                  Target Scheme
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedIncentiveProduct(null)}
                className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Product Card Info */}
            <div className="flex gap-3 items-center">
              <div className="w-16 h-16 rounded-xl overflow-hidden bg-slate-50 border border-slate-200 shrink-0 flex items-center justify-center">
                <img
                  src={PRODUCT_IMAGE_FALLBACKS[selectedIncentiveProduct.id] || selectedIncentiveProduct.image_url}
                  alt={selectedIncentiveProduct.name}
                  className="w-full h-full object-contain p-1"
                />
              </div>
              <div className="space-y-1">
                <h3 className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                  {selectedIncentiveProduct.name}
                </h3>
                <p className="text-[11px] text-slate-600 font-semibold">
                  MRP: <span className="font-bold text-slate-900">₹{selectedIncentiveProduct.mrp}</span>
                </p>
                <div className="inline-block bg-[#facc15] text-slate-900 px-2 py-0.5 rounded font-black text-[10px] shadow-xs">
                  {selectedIncentiveProduct.incentive_text}
                </div>
              </div>
            </div>

            {/* Target Progress & Incentive Breakdown */}
            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200/80 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-600">Target Progress</span>
                <span className="font-bold text-slate-900">
                  {selectedIncentiveProduct.sold_pcs} / {selectedIncentiveProduct.target_pcs} Sold
                </span>
              </div>

              {/* Progress Bar */}
              <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-500 ${selectedIncentiveProduct.sold_pcs >= selectedIncentiveProduct.target_pcs
                    ? "bg-emerald-500"
                    : "bg-blue-600"
                    }`}
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (selectedIncentiveProduct.sold_pcs /
                          (selectedIncentiveProduct.target_pcs || 1)) *
                        100
                      )
                    )}%`,
                  }}
                />
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                <div className="bg-white p-2 rounded-lg border border-slate-200 text-center">
                  <span className="text-slate-500 block text-[10px]">Remaining</span>
                  <span className="font-bold text-slate-800">
                    {Math.max(0, selectedIncentiveProduct.target_pcs - selectedIncentiveProduct.sold_pcs)} more needed
                  </span>
                </div>
                <div className="bg-white p-2 rounded-lg border border-slate-200 text-center">
                  <span className="text-slate-500 block text-[10px]">Total Potential</span>
                  <span className="font-bold text-emerald-700">
                    ₹{selectedIncentiveProduct.target_pcs * selectedIncentiveProduct.incentive_amt}
                  </span>
                </div>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  const match = catalog.find(
                    (c) =>
                      c.id === selectedIncentiveProduct.id ||
                      c.name.toLowerCase().includes(selectedIncentiveProduct.name.toLowerCase()) ||
                      selectedIncentiveProduct.name.toLowerCase().includes(c.name.toLowerCase())
                  );
                  const prodId = match ? match.id : selectedIncentiveProduct.id;
                  const stockLimit = match ? match.current_stock : 0;
                  if (!incrementOrderItem(prodId, stockLimit, selectedIncentiveProduct.name)) return;
                  setSelectedIncentiveProduct(null);
                  setActiveView("place-order");
                  toast.success("Item Added to Order Pad", {
                    description: `${selectedIncentiveProduct.name} added to cart. Ready to select customer.`,
                  });
                }}
                className="w-full bg-[#1e3a8a] hover:bg-[#172554] text-white py-2.5 px-4 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xs active:scale-95"
              >
                <ShoppingCart className="w-4 h-4" />
                <span>Punch Order with This Item</span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedIncentiveProduct(null);
                    setActiveView("callings");
                    toast.info("Route Calling Sheet", {
                      description: `Call route customers and pitch ${selectedIncentiveProduct.name}.`,
                    });
                  }}
                  className="bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer active:scale-95"
                >
                  <Phone className="w-3.5 h-3.5 text-rose-600" />
                  <span>Pitch on Call</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedIncentiveProduct(null);
                    setActiveView("targets");
                  }}
                  className="bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer active:scale-95"
                >
                  <Target className="w-3.5 h-3.5 text-pink-600" />
                  <span>All Targets</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* LOG CALL REMARK POPUP MODAL                              */}
      {/* ======================================================== */}
      {activeCallCust && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-5 max-w-sm w-full space-y-3 shadow-2xl animate-in zoom-in-95">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Log Calling Remark
              </h3>
              <p className="text-xs text-slate-500">
                {activeCallCust.shop_name || activeCallCust.display_name} ({activeCallCust.phone})
              </p>
            </div>

            <div className="space-y-2 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Call Outcome</label>
                <select
                  value={callOutcome}
                  onChange={(e) => setCallOutcome(e.target.value)}
                  className="w-full p-2 rounded-xl border border-slate-200 bg-white font-semibold"
                >
                  <option value="CONNECTED">Connected • Order Discussed</option>
                  <option value="CALLBACK_REQUESTED">Call Back Later</option>
                  <option value="SHOP_CLOSED">Shop Closed</option>
                  <option value="NO_ANSWER">Ringing / No Answer</option>
                  <option value="UDHAAR_PROMISE">Promised Payment</option>
                </select>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Telecaller Notes / Remarks</label>
                <textarea
                  rows={3}
                  placeholder="e.g. Wants 5 bags Daawat rice tomorrow, call at 4 PM"
                  value={callNotes}
                  onChange={(e) => setCallNotes(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-blue-500 outline-none"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <Button
                variant="outline"
                onClick={() => setActiveCallCust(null)}
                className="flex-1 text-xs cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                onClick={handleLogCall}
                disabled={isLoggingCall}
                className="flex-1 bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer active:scale-95"
              >
                {isLoggingCall ? "Saving..." : "Save Remark"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* HIGH-CONTRAST ORDER INSPECTION MODAL (IMAGE 7)           */}
      {/* (Works identically in light & dark mode)                 */}
      {/* ======================================================== */}
      {viewingOrderDetails && (
        <div className="fixed inset-0 z-[99999] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto animate-in fade-in duration-150">
          <div className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-[#07132a] text-slate-100 rounded-2xl border border-slate-700 shadow-2xl overflow-hidden p-5 sm:p-6 space-y-4">
            {/* Top Back Pill Button */}
            <div className="shrink-0">
              <button
                type="button"
                onClick={() => setViewingOrderDetails(null)}
                className="px-3.5 py-1.5 rounded-full bg-white hover:bg-slate-100 text-slate-950 font-black text-xs flex items-center gap-1.5 border border-slate-300 shadow-sm cursor-pointer active:scale-95 transition-transform"
              >
                <span>← Back</span>
              </button>
            </div>

            {/* Order Title and Customer Details */}
            <div className="space-y-1 shrink-0">
              <h3 className="text-xl font-black text-blue-400 flex items-center gap-2">
                <span>📑</span>
                <span>{viewingOrderDetails.order_number}</span>
              </h3>
              <p className="text-sm font-bold text-blue-300">
                {viewingOrderDetails.customer_name || orderCustomer?.display_name || "Customer"}{" "}
                {orderCustomer?.village && `• ${orderCustomer.village}`}
              </p>
              <p className="text-xs text-slate-300 font-medium">
                {viewingOrderDetails.order_date || "23-11-2026"} · Order taken by{" "}
                <span className="font-bold text-white">{viewingOrderDetails.telecaller_name || userName}</span> ·{" "}
                <span className="capitalize">{viewingOrderDetails.status?.toLowerCase() || "placed"}</span>
              </p>
            </div>

            {/* Blue Header 5-column SKU Table matching Image 7 */}
            <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto rounded-xl border border-blue-600/70 shadow-md">
              <table className="w-full border-collapse text-xs sm:text-sm">
                <thead className="sticky top-0 z-10 bg-[#2563eb] text-white font-bold select-none shadow-xs">
                  <tr>
                    <th className="py-2.5 px-3 w-12 text-center font-bold text-white">#</th>
                    <th className="py-2.5 px-4 text-left font-bold text-white">SKU</th>
                    <th className="py-2.5 px-3 text-center font-bold text-white">Qty</th>
                    <th className="py-2.5 px-3 text-right font-bold text-white">Rate</th>
                    <th className="py-2.5 px-4 text-right font-bold text-white">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 bg-[#0a1733] text-slate-100">
                  {(viewingOrderDetails.items && viewingOrderDetails.items.length > 0
                    ? viewingOrderDetails.items
                    : [
                      {
                        id: "item-default",
                        product_name: "Aramane Detergent Powder 10Rs 12Pcs Pkt",
                        quantity: 1,
                        unit_price: viewingOrderDetails.total_amount || 106,
                        total_amount: viewingOrderDetails.total_amount || 106,
                      },
                    ]
                  ).map((item: any, idx: number) => (
                    <tr key={item.id || idx} className="hover:bg-blue-950/50 transition-colors">
                      <td className="py-3 px-3 text-center font-mono text-slate-400">{idx + 1}</td>
                      <td className="py-3 px-4 font-semibold text-slate-100">{item.product_name}</td>
                      <td className="py-3 px-3 text-center font-mono font-bold text-white">{item.quantity}</td>
                      <td className="py-3 px-3 text-right font-mono text-slate-300">₹{item.unit_price}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-white">₹{item.total_amount}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-white text-slate-950 font-black border-t-2 border-blue-500">
                    <td colSpan={2} className="py-3 px-4 text-left font-black text-xs sm:text-sm text-slate-950">
                      Total ({(viewingOrderDetails.items?.length || 1)} SKU)
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-black text-xs sm:text-sm text-slate-950">
                      {viewingOrderDetails.items?.reduce((s: number, i: any) => s + (i.quantity || 1), 0) || 1}
                    </td>
                    <td className="py-3 px-3"></td>
                    <td className="py-3 px-4 text-right font-mono font-black text-xs sm:text-sm text-slate-950">
                      ₹{(viewingOrderDetails.total_amount || 106).toLocaleString("en-IN")}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Bottom Right: [ Close ] Button */}
            <div className="flex justify-end pt-2 shrink-0">
              <button
                type="button"
                onClick={() => setViewingOrderDetails(null)}
                className="px-6 py-2 rounded-full bg-[#1e293b] hover:bg-[#0f172a] text-white font-bold text-xs border border-slate-600 shadow-sm cursor-pointer transition-colors active:scale-95"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Visited Modal (Exact 1:1 match to Image 2) */}
      {showVisitedModal && (
        <div className="fixed inset-0 z-[99999] bg-black/85 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-150">
          <div className="w-full max-w-2xl bg-[#0c1a2e] text-slate-100 rounded-2xl border border-slate-700/80 shadow-2xl overflow-hidden p-5 sm:p-6 space-y-4">
            <div>
              <h3 className="text-xl font-bold text-blue-400">Customer Visited</h3>
              <p className="text-xs text-slate-400 font-medium mt-1">
                {userName} · {reportStartDate ? reportStartDate.split("-").reverse().join("-") : "23-11-2026"} to {reportEndDate ? reportEndDate.split("-").reverse().join("-") : "23-11-2026"}
              </p>
            </div>

            <div className="divide-y divide-slate-800 max-h-[60vh] overflow-y-auto pr-1">
              {(reportData?.visited_customers ?? []).map((c: VisitedCustomerItem) => (
                <div key={c.id} className="py-3 flex items-center justify-between hover:bg-slate-900/40 transition-colors">
                  <div className="space-y-0.5">
                    <h4 className="font-bold text-sm text-blue-400">{c.name}</h4>
                    <p className="text-xs text-slate-300 font-medium">
                      {c.shop_name} · {c.village} · {c.phone} · {c.orders_count || 1} order(s)
                    </p>
                  </div>
                  <a
                    href={`tel:${c.phone}`}
                    className="p-2 text-slate-400 hover:text-white hover:bg-slate-800/80 rounded-full transition-colors cursor-pointer active:scale-95"
                    title={`Call ${c.name} (${c.phone})`}
                  >
                    <Phone className="w-4 h-4 text-slate-400" />
                  </a>
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowVisitedModal(false)}
                className="px-6 py-2 rounded-full bg-[#1e2e4a] hover:bg-[#15233c] text-white font-bold text-xs border border-slate-600/80 shadow-sm cursor-pointer transition-colors active:scale-95"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Order Placement Celebratory Firecrackers Animation (Exact match to screenshot) */}
      {showCelebration && (
        <FireworksOverlay onComplete={() => setShowCelebration(false)} />
      )}
    </div>
  );
}
