/**
 * mockSettlementOrders.ts
 * Types for settlement invoice orders (mock array cleared for live DB data).
 */

export interface SettlementInvoiceOrder {
  sl: number;
  id?: string;
  invoiceNo: string;
  orderNo: string;
  customerName: string;
  customerNameKn?: string;
  shopName?: string;
  village: string;
  villageKn?: string;
  phone?: string;
  landmark?: string;
  taluka?: string;
  district?: string;
  route?: string;
  createdBy?: string;
  creatorPhone?: string;
  orderDate: string;
  orderTime?: string;
  vehicleNo: string;
  invoiceAmount: number;
  returnAmount: number;
  qr: number;
  cash: number;
  utrNumber?: string;
  screenshotUrl?: string;
  status?: string;
  items: Array<{
    name: string;
    nameKn?: string;
    hsn?: string;
    qty: number;
    returnedQty?: number;
    returnReason?: string;
    price: number;
    gst?: number;
    amount?: number;
  }>;
}

export const KA28AB3425_SETTLEMENT_ORDERS: SettlementInvoiceOrder[] = [];
