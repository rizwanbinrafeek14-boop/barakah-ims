export type CompanyCode = 'bv' | 'is' | 'sw';
export const COMPANIES: CompanyCode[] = ['bv', 'is', 'sw'];
export type Role = 'admin' | 'manager' | 'viewer';

export interface Product {
  id: string;
  name: string;
  code: string | null;
  material: string | null;
  category: string | null;
  sub_type: string | null;
  unit: string | null;
  size: string | null;
  brand: string | null;
  description: string | null;
  price: number | null;
  qty_bv: number | null;
  qty_is: number | null;
  qty_sw: number | null;
  min_qty: number | null;
  photo_url: string | null;
  // 012 (product editor): optional, absent until that database update is run
  model_number?: string | null;
  short_description?: string | null;
  pressure_rating?: string | null;
  connection_type?: string | null;
  end_connection?: string | null;
  standard?: string | null;
  coating?: string | null;
  origin?: string | null;
  specs?: Record<string, string> | null;
  show_price?: boolean | null;
  archived_at?: string | null;
  /** Lead product of the card this product is shown on (database update 017); none = grouped automatically. */
  card_id?: string | null;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string | null;
}

export type MovementType = 'in' | 'out' | 'transfer' | 'adjustment';
export interface StockMovement {
  id: string;
  product_id: string;
  type: MovementType;
  qty: number | null;
  qty_change: number | null;
  company: CompanyCode;
  reference: string | null;
  notes: string | null;
  /** Database update 016: heat (batch) number and mill test certificate of a receipt. */
  heat_no?: string | null;
  mtc_doc_id?: string | null;
  created_by: string | null;
  created_at: string;
  profiles?: { full_name: string | null } | null;
}

/** A receipt with a heat number, for picking it on delivery notes and quotations. */
export type HeatReceipt = Pick<StockMovement, 'id' | 'product_id' | 'company' | 'qty' | 'created_at'> & { heat_no: string; mtc_doc_id: string | null };

export type QuotationStatus = 'draft' | 'sent' | 'accepted' | 'rejected' | 'cancelled';
export interface QuotationLine {
  id?: string;
  quotation_id?: string;
  product_id: string | null;
  custom_desc: string | null;
  qty: number;
  unit: string | null;
  unit_price: number;
  total?: number | null;
  sort_order?: number | null;
}
export interface Quotation {
  id: string;
  quot_no: string;
  company: CompanyCode;
  client: string;
  status: string;
  contact: string | null;
  client_ref: string | null;
  delivery: string | null;
  notes: string | null;
  subtotal: number | null;
  vat: number | null;
  total: number | null;
  quot_date: string | null;
  customer_id: string | null;
  /** Migration 011; older quotations keep these in the notes. */
  validity?: string | null;
  delivery_time?: string | null;
  payment_terms?: string | null;
  created_by: string | null;
  created_at: string;
  quotation_lines?: QuotationLine[];
}

export interface Profile {
  id: string;
  username: string | null;
  full_name: string | null;
  email: string | null;
  role: Role;
  company_access: 'all' | CompanyCode | null;
  status: 'active' | 'inactive' | null;
  last_login: string | null;
  /** Profile picture (migration 010). */
  avatar_url?: string | null;
  created_at?: string;
}

export type PoStatus = 'pending' | 'partial' | 'received' | 'cancelled';
export interface PurchaseOrderLine {
  id?: string;
  po_id?: string;
  product_id: string | null;
  product_name: string | null;
  qty_ordered: number;
  qty_received: number | null;
  unit_price: number | null;
}
export interface PurchaseOrder {
  id: string;
  po_no: string;
  supplier: string | null;
  supplier_id?: string | null;
  company: CompanyCode;
  status: PoStatus;
  expected_date: string | null;
  reference: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string | null;
  purchase_order_lines?: PurchaseOrderLine[];
}

export interface Customer {
  id: string;
  name: string;
  company: string | null;
  phone: string | null;
  email: string | null;
  vat_number: string | null;
  cr_number: string | null;
  address: string | null;
  notes: string | null;
  created_at?: string;
}

export interface Supplier {
  id: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  vat_number: string | null;
  cr_number: string | null;
  address: string | null;
  payment_terms: string | null;
  notes: string | null;
  created_at?: string;
}
export interface SupplierProduct {
  id: string;
  supplier_id: string;
  product_id: string;
  supplier_code: string | null;
  last_price: number | null;
  lead_time_days: number | null;
  notes: string | null;
  updated_at: string | null;
}

export interface ProductDocument {
  id: string;
  product_id: string;
  name: string;
  type: string | null;
  file_url: string;
  file_size: number | null;
  uploaded_by: string | null;
  created_at: string;
  products?: { name: string } | null;
}
export type ProductImageKind = 'gallery' | 'drawing' | 'application';
export interface ProductImage {
  id: string;
  product_id: string;
  photo_id: string | null;
  file_url: string;
  kind: ProductImageKind;
  sort: number;
  created_at?: string;
}
export interface PhotoLibraryItem {
  id: string;
  name: string;
  category: string | null;
  file_url: string;
  file_path: string | null;
  uploaded_by: string | null;
  created_at: string;
}
export interface ActivityEntry {
  id: string;
  user_id: string | null;
  user_name: string | null;
  user_role: string | null;
  type: string;
  details: string | null;
  company: string | null;
  product_id: string | null;
  ref_id: string | null;
  created_at: string;
}

export interface InvoiceLine { product_id: string | null; desc: string; code: string | null; qty: number; unit: string; unit_price: number; total: number }
export interface Invoice {
  id: string;
  inv_no: string;
  quotation_id: string | null;
  company: CompanyCode;
  client: string;
  client_vat: string | null;
  client_address: string | null;
  customer_id: string | null;
  issued_at: string;
  lines: InvoiceLine[];
  subtotal: number;
  vat: number;
  total: number;
  vat_rate: number;
  status: 'issued' | 'paid' | 'void';
  /** Database update 014; when empty, due 30 days after issue. */
  due_date?: string | null;
  stock_deducted: boolean;
  notes: string | null;
  created_by: string | null;
  created_at: string;
}

export interface InvoicePayment {
  id: string;
  invoice_id: string;
  amount: number;
  paid_on: string;
  method: string | null;
  reference: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
}

export type EnquiryStatus = 'new' | 'sourcing' | 'quoted' | 'won' | 'lost';
export interface EnquiryLine { id: string; desc: string; qty: number; unit: string; sell: number | null; pick: string | null; markup?: number | null; unsure?: boolean }
export interface Enquiry {
  id: string; enq_no: string; company: CompanyCode; customer_id: string | null; client: string; contact: string | null; client_ref: string | null;
  received_date: string | null; due_date: string | null; status: EnquiryStatus; lines: EnquiryLine[]; notes: string | null; quotation_id: string | null; created_at: string;
}
export type RfqStatus = 'draft' | 'sent' | 'replied' | 'declined';
export interface RfqLine { line_id: string; desc: string; qty: number; unit: string; price: number | null }
export interface Rfq {
  id: string; rfq_no: string; enquiry_id: string; company: CompanyCode; supplier_id: string | null; supplier_name: string; supplier_phone: string | null; supplier_email: string | null;
  status: RfqStatus; lines: RfqLine[]; reply_notes: string | null; sent_at: string | null; created_at: string;
}

export type RoomKind = 'channel' | 'group' | 'dm' | 'thread';
export interface Attachment { name: string; path: string; type: string; size: number; kind: 'image' | 'voice' | 'file'; duration?: number }
export interface RecordLink { type: 'enquiry' | 'quotation' | 'po' | 'invoice' | 'product'; id: string; label: string; sub?: string }
export interface ChatMember { user_id: string; last_read_at: string; muted: boolean }
export interface ChatRoom {
  id: string; kind: RoomKind; name: string | null; is_public: boolean; min_role: string | null; dm_key: string | null; ref_type: string | null; ref_id: string | null;
  created_by: string | null; created_at: string; last_message_at: string | null; last_message_preview: string | null; last_message_by: string | null; chat_members?: ChatMember[];
}
export interface ChatMessage {
  id: string; room_id: string; sender_id: string; body: string | null; attachments: Attachment[]; reply_to: string | null; mentions: string[]; record: RecordLink | null;
  pinned: boolean; pinned_by: string | null; edited_at: string | null; deleted_at: string | null; created_at: string;
}
