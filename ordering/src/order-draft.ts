import { priceLine, type CartLine, type Catalog, type CatalogItem, type Order, type OrderDetails, type OrderInput, type OrderItemInput, type Product } from "./api";

export const MAX_ITEMS = 25;
export const newId = () => crypto.randomUUID();

type ChoiceId = Pick<OrderItemInput, "productId" | "catalogItemId">;
export type CatalogChoice = { product: Product; listing?: CatalogItem };
export const choiceKey = ({ productId, catalogItemId }: ChoiceId) => `${productId}/${catalogItemId || ""}`;
export const orderItemName = (item: { catalogItemId?: string; name: string; title?: string }) => item.catalogItemId ? item.name : (item.title || item.name);

export function catalogChoices(catalog: Catalog, locationId: string): Map<string, CatalogChoice> {
  const products = new Map(catalog.products.map((product) => [product.id, product]));
  const choices = new Map<string, CatalogChoice>();
  for (const product of products.values()) {
    if (!product.locationOnly) choices.set(choiceKey({ productId: product.id }), { product });
  }
  for (const listing of catalog.items || []) {
    const product = products.get(listing.productId);
    if (product && listing.locationId === locationId) choices.set(choiceKey({ productId: product.id, catalogItemId: listing.id }), { product, listing });
  }
  return choices;
}

export function makeRepeatLine(order: Order, index: number, { product, listing }: CatalogChoice): CartLine {
  const line = order.lines[index];
  const previousFiles = line.reorderFiles ?? line.files ?? [];
  const draft: CartLine = {
    key: newId(),
    productId: product.id,
    catalogItemId: listing?.id,
    name: listing?.name || product.name,
    title: line.title || "",
    size: product.sizes.includes(line.size) ? line.size : "",
    quantity: product.quantities.includes(line.quantity) ? line.quantity : 0,
    stock: product.stocks.includes(line.stock) ? line.stock : "",
    finish: product.finishes.includes(line.finish) ? line.finish : "",
    doubleSided: line.doubleSided,
    proofRequired: line.proofRequired,
    notes: line.notes || "",
    artworkMode: "previous",
    reorderFrom: { orderId: order.id, line: index + 1 },
    files: previousFiles,
    previousFiles,
    price: null,
  };
  return { ...draft, price: lineIsReady(draft, product) ? priceLine(product, draft) : null };
}

export function lineIsReady(line: CartLine, product: Product | undefined, listing?: CatalogItem): boolean {
  return Boolean(product &&
    product.sizes.includes(line.size) &&
    product.quantities.includes(line.quantity) &&
    (!product.stocks.length || product.stocks.includes(line.stock)) &&
    (!product.finishes.length || product.finishes.includes(line.finish)) &&
    (line.artworkMode !== "attached" || line.files.length) &&
    (line.artworkMode !== "catalog" || listing?.artwork.length));
}

export function orderInput(clientId: string, locationId: string, details: OrderDetails, lines: CartLine[]): OrderInput {
  return {
    clientId, locationId, ...details,
    approverEmail: lines.some((line) => line.proofRequired) ? details.approverEmail.trim() : "",
    items: lines.map(({ key, name, price, files, previousFiles, ...line }) => ({
      ...line,
      files: line.artworkMode === "attached" ? files.map(({ id }) => ({ id })) : [],
    })),
  };
}

export function lineSpecs(line: Pick<CartLine, "size" | "stock" | "finish" | "doubleSided">): string {
  return [line.size, line.stock, /^none$/i.test(line.finish) ? "" : line.finish, line.doubleSided ? "Two-sided" : "One-sided"]
    .filter(Boolean).join(" · ");
}

export function artworkSummary(line: CartLine): string {
  if (line.artworkMode === "later") return "Artwork to follow";
  if (line.artworkMode === "catalog") return `Restaurant artwork · ${line.files.map((file) => file.name).join(", ")}`;
  if (line.artworkMode === "previous") {
    return line.files.length ? `Reuse ${line.files.length === 1 ? line.files[0].name : line.files.length + " files"}`
      : `Shulman will look for the artwork from ${line.reorderFrom?.orderId}`;
  }
  return line.files.map((file) => file.name).join(", ");
}
