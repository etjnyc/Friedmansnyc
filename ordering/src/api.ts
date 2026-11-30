// Everything the portal knows comes from these calls to the Shulman backend
// (through this site's /api/portal proxy). Nothing is stored in the browser.
export type Location = { id: string; name: string; brand: string; address: string };
export type Product = {
  id: string; name: string; category: string; sku: string;
  locationOnly?: boolean;
  sizes: string[]; stocks: string[]; finishes: string[]; quantities: number[];
  prices: Record<string, Record<string, number>>;
  doubleSidedPercent: number; stockAdders: Record<string, number>; finishAdders: Record<string, number>;
};
export type CatalogItem = {
  id: string; locationId: string; productId: string; name: string; category: string; description: string; artwork: UploadedFile[]; thumbnailId?: string;
};
export type Catalog = {
  group: { id: string; name: string };
  user: { name: string; role: "manager" | "orderer"; username: string };
  locations: Location[];
  settings: { rushPercent: number; taxPercent: number; taxExempt: boolean; approverEmail: string; delivery: string };
  products: Product[];
  items?: CatalogItem[];
};
export type PortalUser = { id: string; name: string; username: string; role: string; mustChange: boolean };
export type Totals = { priced: boolean; subtotal: number | null; rushFee: number | null; tax: number | null; total: number | null };
export type ArtworkMode = "attached" | "previous" | "later" | "catalog";
export type ReorderSource = { orderId: string; line: number };
export type OrderLine = {
  productId: string; name: string; sku: string; quantity: number; size: string; stock: string; finish: string;
  doubleSided: boolean; proofRequired: boolean; notes: string; price: number | null;
  catalogItemId?: string; title?: string; reorderFrom?: ReorderSource; artworkMode?: ArtworkMode;
  status: string; tracking: string; receivedBy: string; releasedAt: string;
  files: UploadedFile[];
  reorderFiles?: UploadedFile[];
  proof: null | { name: string; round: number; sentAt: string; decision: "" | "approved" | "changes"; decidedBy: string; decidedAt: string; comments: string };
};
export type Order = {
  id: string; createdAt: string; location: Location; orderedBy: string; po: string; rush: boolean; neededBy: string; notes: string;
  totals: Totals; lines: OrderLine[]; status: string; complete: boolean; invoiceNo: string;
};
export type UploadedFile = { id: string; name: string; size: number };
export type OrderItemInput = {
  productId: string; catalogItemId?: string; title: string; quantity: number; size: string; stock: string; finish: string;
  doubleSided: boolean; proofRequired: boolean; notes: string; artworkMode: ArtworkMode; reorderFrom?: ReorderSource;
  files: { id: string }[];
};
export type CartLine = Omit<OrderItemInput, "files"> & {
  key: string; name: string; price: number | null; files: UploadedFile[]; previousFiles?: UploadedFile[];
};
export type OrderDetails = {
  neededBy: string; rush: boolean; po: string; approverEmail: string; notes: string;
};
export type OrderInput = OrderDetails & {
  clientId: string; locationId: string; items: OrderItemInput[];
};

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function call<T>(action: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/portal/" + action, body === undefined
      ? { cache: "no-store", credentials: "same-origin" }
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
  } catch { throw new ApiError("No connection. Check your internet and try again.", 0); }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(data?.error || "Something went wrong. Please try again.", response.status);
  return data as T;
}

export const api = {
  session: () => call<{ user: PortalUser; group: { id: string; name: string } }>("session"),
  login: (username: string, password: string) => call<{ user: PortalUser; group: { id: string; name: string } }>("login", { username, password }),
  logout: () => call<{ ok: true }>("logout", {}),
  changePassword: (password: string) => call<{ ok: true }>("password", { password }),
  catalog: () => call<Catalog>("catalog"),
  thumbnailUrl: (item: CatalogItem) => `/api/portal/thumbnail?${new URLSearchParams({ item: item.id, location: item.locationId, v: item.thumbnailId || "" })}`,
  orders: () => call<{ orders: Order[] }>("orders"),
  placeOrder: (order: OrderInput) => call<{ order: Order }>("orders", order),
  proofUrl: (orderId: string, item: number) => `/api/portal/proof?order=${encodeURIComponent(orderId)}&item=${item}`,
  decideProof: (orderId: string, line: number, round: number, decision: "approved" | "changes", comments = "") => call<{ ok: true }>("proof", { orderId, line, round, decision, comments }),
  invoiceUrl: (orderId: string) => "/api/portal/invoice?order=" + encodeURIComponent(orderId),
};

/** The same price rule the backend uses, so the cart shows what the order will cost. The backend's figure is final. */
export function priceLine(product: Product, line: { size: string; quantity: number; stock: string; finish: string; doubleSided: boolean }): number | null {
  const base = product.prices?.[line.size]?.[String(line.quantity)];
  if (base === undefined) return null;
  const sided = line.doubleSided ? (base * product.doubleSidedPercent) / 100 : 0;
  return Math.round((base + sided + (product.stockAdders[line.stock] || 0) + (product.finishAdders[line.finish] || 0)) * 100) / 100;
}
export function orderTotals(lines: { price: number | null }[], rush: boolean, settings: Catalog["settings"]): Totals {
  const round = (n: number) => Math.round(n * 100) / 100;
  if (!lines.length || lines.some((l) => l.price === null)) return { priced: false, subtotal: null, rushFee: null, tax: null, total: null };
  const subtotal = round(lines.reduce((sum, l) => sum + (l.price as number), 0));
  const rushFee = rush ? round((subtotal * settings.rushPercent) / 100) : 0;
  const tax = settings.taxExempt ? 0 : round(((subtotal + rushFee) * settings.taxPercent) / 100);
  return { priced: true, subtotal, rushFee, tax, total: round(subtotal + rushFee + tax) };
}
export const usd = (n: number | null | undefined) =>
  n === null || n === undefined ? "To be priced" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);

/** Where to follow a shipment, from the tracking number's format. */
export function trackingUrl(tracking: string): string {
  const n = encodeURIComponent(tracking);
  if (/^1Z[A-Z0-9]{16}$/.test(tracking)) return "https://www.ups.com/track?loc=en_US&tracknum=" + n;
  if (/^(\d{12}|\d{15}|\d{20})$/.test(tracking)) return "https://www.fedex.com/fedextrack/?trknbr=" + n;
  if (/^9[1-5]\d{18,24}$/.test(tracking)) return "https://tools.usps.com/go/TrackConfirmAction?tLabels=" + n;
  return "https://www.ups.com/track?loc=en_US&tracknum=" + n;
}

// ---- artwork upload ---------------------------------------------------------
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_LINE_FILES = 5;
export const FILE_TYPES = ".pdf,.png,.jpg,.jpeg,.tif,.tiff,.ai,.eps,.psd,.indd,.svg,.zip";
/** Upload one file in parts; resolves with the saved file. Progress is 0–100. */
export async function uploadFile(file: File, onProgress: (percent: number) => void = () => undefined): Promise<UploadedFile> {
  if (file.size > MAX_FILE_BYTES) throw new ApiError(`${file.name} is larger than 20 MB. Send it to your Shulman contact instead.`, 413);
  if (!file.size) throw new ApiError(`${file.name} is empty.`, 422);
  const begun = await call<{ id: string; chunkBytes: number }>("upload", { action: "begin", name: file.name, size: file.size });
  const parts = Math.ceil(file.size / begun.chunkBytes);
  for (let part = 0; part < parts; part++) {
    let response: Response;
    try {
      response = await fetch(`/api/portal/upload?id=${encodeURIComponent(begun.id)}&part=${part}`, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: file.slice(part * begun.chunkBytes, (part + 1) * begun.chunkBytes), credentials: "same-origin" });
    } catch { throw new ApiError("The upload was interrupted. Check your connection and try again.", 0); }
    if (!response.ok) { const data = await response.json().catch(() => null); throw new ApiError(data?.error || "The upload failed. Please try again.", response.status); }
    onProgress(Math.round(((part + 1) / parts) * 100));
  }
  const done = await call<{ file: UploadedFile }>("upload", { action: "finish", id: begun.id });
  return { id: done.file.id, name: done.file.name, size: done.file.size };
}
export const fileSize = (bytes: number) => (bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(bytes / 1024)) + " KB");
