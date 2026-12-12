import { apiClient } from "@/lib/api/client";
import { getInvoiceTemplateConfig } from "@/features/orders/utils/invoiceTemplateConfig";

export interface PurchaseVoucherVendor {
  name?: string;
  gstin?: string;
  fssai_no?: string;
  phone?: string;
  address_line1?: string;
  address_line2?: string;
  city?: string;
  state?: string;
  postal_code?: string;
  bank_holder?: string;
  bank_name?: string;
  bank_account_no?: string;
  bank_branch_ifsc?: string;
}

export interface PurchaseVoucherBuyer {
  name?: string;
  gstin?: string;
  phone?: string;
  address?: string;
  state?: string;
}

export interface PurchaseVoucherItem {
  product_name: string;
  hsn?: string;
  unit?: string;
  quantity: number;
  unit_price: number;
  tax_rate: number;
  tax_amount?: number;
  total_amount?: number;
}

export interface PurchaseVoucherData {
  id: string | number;
  po_number: string;
  po_date?: string | null;
  received_date?: string | null;
  status?: string;
  is_inter_state?: boolean;
  irn?: string;
  ack_no?: string;
  ack_date?: string | null;
  delivery_note?: string;
  buyers_order_no?: string;
  dispatch_doc_no?: string;
  eway_bill_no?: string;
  payment_terms?: string;
  dispatched_through?: string;
  destination?: string;
  lr_rr_no?: string;
  vehicle_no?: string;
  entered_by?: string;
  terms_of_delivery?: string;
  bank_holder?: string;
  bank_name?: string;
  bank_account_no?: string;
  bank_branch_ifsc?: string;
  vendor?: PurchaseVoucherVendor;
  buyer?: PurchaseVoucherBuyer;
  items: PurchaseVoucherItem[];
}

const GST_STATES: Record<string, string> = {
  "01": "Jammu & Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "27": "Maharashtra",
  "29": "Karnataka",
  "30": "Goa",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "36": "Telangana",
  "37": "Andhra Pradesh",
};

function esc(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtInr(v: number): string {
  return (Number(v) || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtQty(v: number): string {
  const n = Number(v) || 0;
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, "");
}

function fmtDate(d?: string | null): string {
  if (!d) return "";
  try {
    const dt = new Date(`${String(d).slice(0, 10)}T12:00:00`);
    if (Number.isNaN(dt.getTime())) return String(d);
    const mon = dt.toLocaleString("en-US", { month: "short" });
    return `${dt.getDate()}-${mon}-${String(dt.getFullYear()).slice(-2)}`;
  } catch {
    return String(d);
  }
}

function stateFromGstin(gstin?: string): { code: string; name: string } | null {
  const code = String(gstin || "").trim().slice(0, 2);
  if (!/^\d{2}$/.test(code)) return null;
  return { code, name: GST_STATES[code] || "" };
}

function amountToWordsIn(amount: number): string {
  const ones = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
    "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
    "Seventeen", "Eighteen", "Nineteen",
  ];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const words = (n: number): string => {
    if (n < 20) return ones[n] || "";
    if (n < 100) return (tens[Math.floor(n / 10)] || "") + (n % 10 ? ` ${ones[n % 10] || ""}` : "");
    if (n < 1000) return `${ones[Math.floor(n / 100)] || ""} Hundred${n % 100 ? ` ${words(n % 100)}` : ""}`;
    if (n < 100000) return `${words(Math.floor(n / 1000))} Thousand${n % 1000 ? ` ${words(n % 1000)}` : ""}`;
    if (n < 10000000) return `${words(Math.floor(n / 100000))} Lakh${n % 100000 ? ` ${words(n % 100000)}` : ""}`;
    return `${words(Math.floor(n / 10000000))} Crore${n % 10000000 ? ` ${words(n % 10000000)}` : ""}`;
  };
  const rounded = Math.round((Number(amount) || 0) * 100) / 100;
  const rupees = Math.floor(rounded);
  const paise = Math.round((rounded - rupees) * 100);
  return `INR ${rupees ? words(rupees) : "Zero"}${paise ? ` and ${words(paise)} paise` : ""} Only`;
}

const VOUCHER_CSS = `
.nxpi{width:726px;margin:0 auto;font-family:Arial,Helvetica,sans-serif;color:#000;font-size:11.5px;background:#fff}
.nxpi *{box-sizing:border-box}
.nxpi-t{display:grid;grid-template-columns:1fr auto 1fr;align-items:baseline;margin-bottom:6px}
.nxpi-t b{font-size:15px;text-align:center}
.nxpi-tr{display:flex;justify-content:space-between;gap:12px;font-size:11px;padding-left:8px}
.nxpi-irn{font-size:10.5px;line-height:1.4;margin-bottom:6px;display:grid;grid-template-columns:72px 1fr}
.nxpi table{width:100%;border-collapse:collapse}
.nxpi td,.nxpi th{vertical-align:top}
.nxpi-b{border:1px solid #000}
.nxpi small{display:block;font-size:10px}
.nxpi-g td{border:1px solid #000;border-top:0;padding:2px 5px;height:28px}
.nxpi-g td:last-child{border-right:0}
.nxpi-g td:first-child{border-left:0}
.nxpi-g tr:last-child td{border-bottom:0}
.nxpi-g b{font-size:11.5px}
.nxpi-it th{border:1px solid #000;font-weight:normal;padding:4px;font-size:11px}
.nxpi-it td{border-left:1px solid #000;border-right:1px solid #000;padding:2px 5px}
.nxpi-it tr:nth-child(2) td{padding-top:6px}
.nxpi-fill td{height:var(--nxpif,220px)}
.nxpi-tot td{border-top:1px solid #000}
.nxpi .r{text-align:right}
.nxpi .c{text-align:center}
.nxpi-tx td{border:1px solid #000;padding:2px 5px;font-size:11px;vertical-align:middle}
`;

/** Build the A4 GST Purchase Invoice HTML matching the sec38 reference layout. */
export function buildPurchaseVoucherHtml(data: PurchaseVoucherData): string {
  const cfg = getInvoiceTemplateConfig();
  const v = data.vendor || {};
  const b = data.buyer || {};

  const buyerName = (b.name || cfg.companyName || "SIDDESHWAR ENTERPRISES").toUpperCase();
  const buyerGstin = b.gstin || cfg.gstin || "29FMEPK5524A1Z8";
  const buyerAddr = b.address || cfg.address || "648/1 Flat No 28, Akashvani road, Vijayapura, Karnataka, 586101";

  const vState = stateFromGstin(v.gstin);
  const bState = stateFromGstin(buyerGstin);
  const isIgst = Boolean(
    data.is_inter_state ?? (vState && bState && vState.code !== bState.code)
  );

  const lines = (data.items || []).map((item) => {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const gstRate = Math.max(0, Number(item.tax_rate) || 0);
    const unitPrice = Math.max(0, Number(item.unit_price) || 0);
    // Treat total_amount as gross when present; compute taxable & gst cleanly
    const gross =
      item.total_amount != null && Number(item.total_amount) > 0
        ? Number(item.total_amount)
        : Math.round(qty * unitPrice * (1 + gstRate / 100) * 100) / 100;
    const taxable =
      gstRate > 0 && item.tax_amount != null && Number(item.tax_amount) > 0
        ? Math.max(0, gross - Number(item.tax_amount))
        : gstRate > 0
          ? gross / (1 + gstRate / 100)
          : gross;
    const gstAmt = Math.max(0, gross - taxable);
    const rateExcl = qty > 0 ? taxable / qty : unitPrice;
    return {
      name: item.product_name || "Item",
      hsn: item.hsn || "",
      unit: (item.unit || "PCS").toUpperCase(),
      qty,
      rateExcl,
      taxable,
      gstRate,
      gstAmt,
      gross,
    };
  });

  const totalTaxable = lines.reduce((s, l) => s + l.taxable, 0);
  const totalGst = lines.reduce((s, l) => s + l.gstAmt, 0);
  const grossSum = lines.reduce((s, l) => s + l.gross, 0);
  const grandTotal = Math.round(grossSum);
  const roundOff = grandTotal - (totalTaxable + totalGst);
  const totalQty = lines.reduce((s, l) => s + l.qty, 0);
  const units = [...new Set(lines.map((l) => l.unit))];

  const byRate = new Map<number, number>();
  for (const l of lines) {
    byRate.set(l.gstRate, (byRate.get(l.gstRate) || 0) + l.gstAmt);
  }
  const taxRows: Array<readonly [string, number]> = [...byRate.entries()]
    .filter(([rate]) => rate > 0)
    .sort(([a], [bRate]) => a - bRate)
    .flatMap<readonly [string, number]>(([rate, amt]) =>
      isIgst
        ? [[`INPUT IGST@${rate}%`, amt]]
        : [
            [`INPUT CGST@${rate / 2}%`, amt / 2],
            [`INPUT SGST@${rate / 2}%`, amt / 2],
          ]
    );

  const hsnMap = new Map<string, { hsn: string; rate: number; taxable: number; gst: number }>();
  for (const l of lines) {
    const h = l.hsn || "—";
    const key = `${h}|${l.gstRate}`;
    const cur = hsnMap.get(key) || { hsn: h, rate: l.gstRate, taxable: 0, gst: 0 };
    cur.taxable += l.taxable;
    cur.gst += l.gstAmt;
    hsnMap.set(key, cur);
  }
  const hsnRows = [...hsnMap.values()];

  const vAddrParts = [v.address_line1, v.address_line2, v.city, v.postal_code].filter(Boolean);
  const vAddrHtml = vAddrParts.map(esc).join("<br>");
  const ourPurNo = `PUR-${String(data.id).slice(-6).toUpperCase()}`;
  const cityMatch = buyerAddr.split(",").map((s) => s.replace(/[-\d\s]+$/, "").trim()).filter(Boolean).pop() || "";
  const fillPx = Math.max(40, 290 - lines.length * 20);
  const vendorUpper = (v.name || "—").toUpperCase();
  const bankHolder = data.bank_holder || v.bank_holder || "";
  const bankName = data.bank_name || v.bank_name || "";
  const bankAcct = data.bank_account_no || v.bank_account_no || "";
  const bankIfsc = data.bank_branch_ifsc || v.bank_branch_ifsc || "";
  const hasBank = Boolean(bankHolder || bankName || bankAcct || bankIfsc);
  const hasIrn = Boolean(data.irn || data.ack_no || data.ack_date);

  const box = (label: string, val?: string) =>
    `<td><small>${label}</small><b>${esc(val || "")}</b></td>`;

  const hsnTableHtml = isIgst
    ? `<tr><td rowspan=2 class=c>HSN/SAC</td><td rowspan=2 class=c>Taxable<br>Value</td><td colspan=2 class=c>IGST</td><td rowspan=2 class=c>Total<br>Tax Amount</td></tr>
       <tr><td class=c>Rate</td><td class=c>Amount</td></tr>` +
      hsnRows
        .map(
          (h) =>
            `<tr><td>${esc(h.hsn)}</td><td class=r>${fmtInr(h.taxable)}</td><td class=r>${h.rate}%</td><td class=r>${fmtInr(h.gst)}</td><td class=r>${fmtInr(h.gst)}</td></tr>`
        )
        .join("") +
      `<tr><td class=r><b>Total</b></td><td class=r><b>${fmtInr(totalTaxable)}</b></td><td></td><td class=r><b>${fmtInr(totalGst)}</b></td><td class=r><b>${fmtInr(totalGst)}</b></td></tr>`
    : `<tr><td rowspan=2 class=c>HSN/SAC</td><td rowspan=2 class=c>Taxable<br>Value</td><td colspan=2 class=c>CGST</td><td colspan=2 class=c>SGST/UTGST</td><td rowspan=2 class=c>Total<br>Tax Amount</td></tr>
       <tr><td class=c>Rate</td><td class=c>Amount</td><td class=c>Rate</td><td class=c>Amount</td></tr>` +
      hsnRows
        .map(
          (h) =>
            `<tr><td>${esc(h.hsn)}</td><td class=r>${fmtInr(h.taxable)}</td><td class=r>${(h.rate / 2).toFixed(2)}%</td><td class=r>${fmtInr(h.gst / 2)}</td><td class=r>${(h.rate / 2).toFixed(2)}%</td><td class=r>${fmtInr(h.gst / 2)}</td><td class=r>${fmtInr(h.gst)}</td></tr>`
        )
        .join("") +
      `<tr><td class=r><b>Total</b></td><td class=r><b>${fmtInr(totalTaxable)}</b></td><td></td><td class=r><b>${fmtInr(totalGst / 2)}</b></td><td></td><td class=r><b>${fmtInr(totalGst / 2)}</b></td><td class=r><b>${fmtInr(totalGst)}</b></td></tr>`;

  return `<div class="nxpi" style="--nxpif:${fillPx}px">
  <div class="nxpi-t">
    <span></span>
    <b>GST INVOICE</b>
    <div class="nxpi-tr"><i>(ORIGINAL FOR RECIPIENT)</i><b>e-Invoice</b></div>
  </div>
  ${
    hasIrn
      ? `<div class="nxpi-irn">
    ${data.irn ? `<span>IRN</span><span>: <b>${esc(data.irn)}</b></span>` : ""}
    ${data.ack_no ? `<span>Ack No.</span><span>: <b>${esc(data.ack_no)}</b></span>` : ""}
    ${data.ack_date ? `<span>Ack Date</span><span>: <b>${esc(fmtDate(data.ack_date))}</b></span>` : ""}
  </div>`
      : ""
  }
  <table class="nxpi-b">
    <tr>
      <td style="width:52%;border-right:1px solid #000;padding:0">
        <div style="padding:4px 6px;border-bottom:1px solid #000;line-height:1.38">
          <b style="font-size:12.5px">${esc(vendorUpper)}</b>
          ${vAddrHtml ? `<br>${vAddrHtml}` : ""}
          ${v.fssai_no ? `<br>FSSAI-${esc(v.fssai_no)}` : ""}
          ${v.gstin ? `<br>GSTIN/UIN: ${esc(v.gstin)}` : ""}
          ${vState?.name ? `<br>State Name : ${esc(vState.name)}, Code : ${esc(vState.code)}` : v.state ? `<br>State Name : ${esc(v.state)}` : ""}
          ${v.phone ? `<br>Ph: ${esc(v.phone)}` : ""}
        </div>
        <div style="padding:4px 6px;line-height:1.38">
          <small>Buyer (Bill to)</small>
          <b style="font-size:12.5px">${esc(buyerName)}</b>
          ${buyerAddr ? `<br>${esc(buyerAddr)}` : ""}
          ${buyerGstin ? `<br>GSTIN/UIN &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: ${esc(buyerGstin)}` : ""}
          ${bState?.name ? `<br>State Name &nbsp;&nbsp;&nbsp;: ${esc(bState.name)}, Code : ${esc(bState.code)}` : ""}
        </div>
      </td>
      <td style="padding:0">
        <table class="nxpi-g">
          <tr>${box("Invoice No.", data.po_number)}${box("Dated", fmtDate(data.po_date))}</tr>
          <tr>${box("Delivery Note", data.delivery_note)}${box("Mode/Terms of Payment", data.payment_terms)}</tr>
          <tr>${box("Buyer's Order No.", data.buyers_order_no || ourPurNo)}${box("Dated", fmtDate(data.po_date))}</tr>
          <tr>${box("Dispatch Doc No.", data.dispatch_doc_no || data.eway_bill_no)}${box("Delivery Note Date", fmtDate(data.received_date))}</tr>
          <tr>${box("Dispatched through", data.dispatched_through)}${box("Destination", data.destination)}</tr>
          <tr>${box("Bill of Lading/LR-RR No.", data.lr_rr_no)}${box("Motor Vehicle No.", data.vehicle_no)}</tr>
          <tr><td colspan="2" style="height:34px"><small>Terms of Delivery</small><b>${esc(data.terms_of_delivery || "")}</b></td></tr>
        </table>
      </td>
    </tr>
  </table>
  <table class="nxpi-b nxpi-it" style="border-top:0">
    <tr>
      <th style="width:34px">Sl<br>No.</th>
      <th>Description of Goods and Services</th>
      <th style="width:78px">HSN/SAC</th>
      <th style="width:88px">Quantity</th>
      <th style="width:74px">Rate</th>
      <th style="width:46px">per</th>
      <th style="width:104px">Amount</th>
    </tr>
    ${lines
      .map(
        (l, idx) =>
          `<tr><td class=c>${idx + 1}</td><td><b>${esc(l.name)}</b></td><td class=c>${esc(l.hsn)}</td><td class=r><b>${fmtQty(l.qty)} ${esc(l.unit)}</b></td><td class=r>${fmtInr(l.rateExcl)}</td><td class=c>${esc(l.unit)}</td><td class=r><b>${fmtInr(l.taxable)}</b></td></tr>`
      )
      .join("")}
    <tr><td></td><td></td><td></td><td></td><td></td><td></td><td class=r style="border-top:1px solid #000">${fmtInr(totalTaxable)}</td></tr>
    ${taxRows.map(([label, amt]) => `<tr><td></td><td class=r><i><b>${label}</b></i></td><td></td><td></td><td></td><td></td><td class=r><b>${fmtInr(amt)}</b></td></tr>`).join("")}
    ${Math.abs(roundOff) >= 0.005 ? `<tr><td></td><td><div style="display:flex;justify-content:space-between"><i>${roundOff < 0 ? "Less :" : "Add :"}</i><i><b>ROUND OFF</b></i></div></td><td></td><td></td><td></td><td></td><td class=r><b>${roundOff < 0 ? "(-)" : ""}${fmtInr(Math.abs(roundOff))}</b></td></tr>` : ""}
    <tr class="nxpi-fill"><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
    <tr class="nxpi-tot">
      <td></td>
      <td class=r>Total</td>
      <td></td>
      <td class=r><b>${fmtQty(totalQty)}${units.length === 1 ? ` ${esc(units[0])}` : ""}</b></td>
      <td></td>
      <td></td>
      <td class=r style="font-size:13.5px;white-space:nowrap"><b>₹ ${fmtInr(grandTotal)}</b></td>
    </tr>
  </table>
  <div class="nxpi-b" style="border-top:0;padding:4px 6px;display:flex;justify-content:space-between">
    <span>Amount Chargeable (in words)<br><b style="font-size:12.5px">${esc(amountToWordsIn(grandTotal))}</b></span>
    <i>E. &amp; O.E</i>
  </div>
  <table class="nxpi-b nxpi-tx" style="border-top:0">${hsnTableHtml}</table>
  <div class="nxpi-b" style="border-top:0;padding:5px 6px;line-height:1.45">
    Tax Amount (in words) : <b>${esc(amountToWordsIn(totalGst))}</b>
    <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:4px;gap:10px">
      <div style="font-size:10.5px;line-height:1.4">
        ${
          hasBank
            ? `Company's Bank Details<br>
              <table style="width:auto;font-size:10.5px">
                ${bankHolder ? `<tr><td style="padding-right:8px">A/c Holder's Name</td><td>: <b>${esc(bankHolder)}</b></td></tr>` : ""}
                ${bankName ? `<tr><td style="padding-right:8px">Bank Name</td><td>: <b>${esc(bankName)}</b></td></tr>` : ""}
                ${bankAcct ? `<tr><td style="padding-right:8px">A/c No.</td><td>: <b>${esc(bankAcct)}</b></td></tr>` : ""}
                ${bankIfsc ? `<tr><td style="padding-right:8px">Branch &amp; IFS Code</td><td>: <b>${esc(bankIfsc)}</b></td></tr>` : ""}
              </table>`
            : ""
        }
      </div>
      <div style="text-align:right;min-width:240px;border-top:1px solid #000;border-left:1px solid #000;padding:4px 6px;margin:-4px -6px -5px 0">
        <b>for ${esc(vendorUpper)}</b><br><br><br>Authorised Signatory
      </div>
    </div>
  </div>
  ${cityMatch ? `<p class=c style="margin:8px 0 2px">SUBJECT TO ${esc(cityMatch.toUpperCase())} JURISDICTION</p>` : ""}
  <p class=c style="margin:${cityMatch ? 0 : 8}px 0 0">This is a Computer Generated Invoice</p>
</div>`;
}

/** Open an A4 print window for the given purchase voucher. Returns false if pop-up was blocked. */
export function openPurchaseVoucherWindow(data: PurchaseVoucherData): boolean {
  const win = window.open("", "_blank", "width=840,height=960");
  if (!win) return false;
  const bodyHtml = buildPurchaseVoucherHtml(data);
  win.document.open();
  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Purchase Invoice ${esc(data.po_number)}</title>
  <style>
    @page { size: A4; margin: 10mm; }
    body { margin: 0; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    ${VOUCHER_CSS}
  </style>
</head>
<body>${bodyHtml}</body>
</html>`);
  win.document.close();
  setTimeout(() => {
    try {
      win.focus();
      win.print();
    } catch {
      // Ignore cross-window focus errors if user closed early
    }
  }, 350);
  return true;
}

/**
 * Print a purchase invoice / GRN voucher: full server data (vendor, HSN, units) when the purchase
 * exists on the server, else the supplied local fallback. Returns false if the pop-up was blocked.
 */
export async function printPurchaseVoucher(purchaseKey: string, fallback: PurchaseVoucherData): Promise<boolean> {
  let data: PurchaseVoucherData = fallback;
  try {
    const res = await apiClient.get<PurchaseVoucherData>(
      `/api/v1/admin/purchases/${encodeURIComponent(purchaseKey)}/voucher`
    );
    if (res.data && Array.isArray(res.data.items)) {
      data = { ...res.data, is_inter_state: res.data.is_inter_state ?? fallback.is_inter_state };
    }
  } catch {
    // unsaved / offline purchase: print from local data
  }
  return openPurchaseVoucherWindow(data);
}
