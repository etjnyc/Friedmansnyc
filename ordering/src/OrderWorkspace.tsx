import { useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { ArrowLeft, ArrowRight, Check, Flag, Image, Loader2, MapPin, MenuSquare, Package, Paperclip, Plus, RotateCcw, Search, ShoppingBag, Tag, Trash2 } from "lucide-react";
import { Button } from "@/components/ui";
import { api, ApiError, orderTotals, usd, type CartLine, type Catalog, type Order, type OrderDetails, type OrderInput, type Product } from "./api";
import ItemEditor from "./ItemEditor";
import { CheckOption, Choice, field, Notice } from "./order-controls";
import { artworkSummary, catalogChoices, choiceKey, lineIsReady, lineSpecs, MAX_ITEMS, newId, orderInput, orderItemName, type CatalogChoice } from "./order-draft";

const productIcons = { Menus: MenuSquare, Flyers: Image, Posters: Image, Banners: Flag, Labels: Tag };
const leadingPrice = (product: Product) => {
  const amounts = Object.values(product.prices).flatMap((tier) => Object.values(tier));
  return amounts.length ? "From " + usd(Math.min(...amounts)) : "Priced on request";
};
const todayInNewYork = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/New_York" });
const newDetails = (catalog: Catalog): OrderDetails => ({
  rush: false, neededBy: "", po: "", approverEmail: catalog.settings.approverEmail || catalog.user.username, notes: "",
});

type Props = {
  catalog: Catalog;
  orders: Order[] | null;
  cart: CartLine[];
  setCart: Dispatch<SetStateAction<CartLine[]>>;
  locationId: string;
  setLocationId: (id: string) => void;
  repeat: (order: Order, indexes: number[]) => void;
  onPlaced: (order: Order) => void;
  onLock: (locked: boolean) => void;
  onSessionError: (error: unknown) => void;
  openOrders: () => void;
};

export default function OrderWorkspace({ catalog, orders, cart, setCart, locationId, setLocationId, repeat, onPlaced, onLock, onSessionError, openOrders }: Props) {
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<(CatalogChoice & { item?: CartLine }) | null>(null);
  const [view, setView] = useState<"browse" | "review">("browse");
  const [details, setDetails] = useState(() => newDetails(catalog));
  const [placed, setPlaced] = useState<Order | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState<OrderInput | null>(null);
  const inFlight = useRef(false);
  const browseHeading = useRef<HTMLHeadingElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const choices = catalogChoices(catalog, locationId);
  const entries = [...choices].map(([key, choice]) => ({ key, ...choice,
    name: choice.listing?.name || choice.product.name, category: choice.listing?.category || choice.product.category,
  }));
  const location = catalog.locations.find(({ id }) => id === locationId);
  const categories = ["All", ...new Set(entries.map((entry) => entry.category))];
  const activeCategory = categories.includes(category) ? category : "All";
  const search = query.trim().toLowerCase();
  const shown = entries.filter((entry) =>
    (activeCategory === "All" || entry.category === activeCategory) &&
    [entry.name, entry.product.sku, entry.category, entry.listing?.description || ""].some((value) => value.toLowerCase().includes(search)));
  const unavailable = (item: CartLine) => !choices.has(choiceKey(item));
  const invalidItems = cart.filter((item) => {
    const choice = choices.get(choiceKey(item));
    return !lineIsReady(item, choice?.product, choice?.listing);
  });
  const canReview = Boolean(location) && cart.length > 0 && cart.length <= MAX_ITEMS && !invalidItems.length;
  const totals = orderTotals(cart, details.rush, catalog.settings);
  const needsApprover = cart.some((item) => item.proofRequired);

  function saveItem(item: CartLine) {
    setCart((previous) => editing?.item
      ? previous.map((line) => line.key === item.key ? item : line)
      : [...previous, item]);
    setEditing(null);
    setError("");
  }

  function editItem(item: CartLine) {
    const choice = choices.get(choiceKey(item));
    if (choice) setEditing({ ...choice, item });
  }

  function review() {
    if (!canReview) return;
    setError("");
    setView("review");
    requestAnimationFrame(() => reviewHeading.current?.focus());
  }

  function backToOrder() {
    setView("browse");
    setError("");
    requestAnimationFrame(() => browseHeading.current?.focus());
  }

  function removeItem(item: CartLine) {
    const remaining = cart.filter(({ key }) => key !== item.key);
    setCart(remaining);
    if (!remaining.length) backToOrder();
  }

  async function place(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || (!retry && !canReview)) return;
    const request = retry || orderInput(newId(), locationId, details, cart);
    inFlight.current = true;
    setBusy(true);
    onLock(true);
    setError("");
    let keepLocked = false;
    try {
      const result = await api.placeOrder(request);
      if (!result?.order?.id) throw new ApiError("Shulman did not return an order number.", 503);
      setPlaced(result.order);
      setCart([]);
      setRetry(null);
      setDetails(newDetails(catalog));
      onPlaced(result.order);
    } catch (failure) {
      if (failure instanceof ApiError && (failure.status === 401 || failure.status === 428)) {
        onSessionError(failure);
      } else {
        keepLocked = !(failure instanceof ApiError) || failure.status === 0 || failure.status === 409 || failure.status >= 500;
        setRetry(keepLocked ? request : null);
        const message = failure instanceof Error ? failure.message : "Shulman did not confirm the order.";
        setError(keepLocked ? message + " Retry this submission to keep the same order reference." : message);
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
      onLock(keepLocked);
    }
  }

  const editor = editing ? <ItemEditor key={editing.item?.key || editing.listing?.id || editing.product.id} product={editing.product} listing={editing.listing} original={editing.item}
    onClose={() => setEditing(null)} onSave={saveItem} /> : null;

  if (placed) {
    return (
      <section className="portal-confirmation portal-panel" aria-label="Order confirmation">
        <span className="portal-confirmation-icon"><Check size={26} /></span>
        <h1>Order {placed.id} received</h1>
        <p>{placed.location.name} · {placed.lines.length} {placed.lines.length === 1 ? "item" : "items"} · {usd(placed.totals.total)}</p>
        {placed.lines.some((line) => line.artworkMode === "later") ? <Notice tone="info">Send outstanding artwork to Shulman with {placed.id} in the subject line.</Notice> : null}
        <div className="portal-action-row">
          <Button type="button" className="portal-button" onClick={() => { setPlaced(null); setView("browse"); openOrders(); }}>View my orders <ArrowRight size={16} /></Button>
          <Button type="button" variant="outline" className="portal-button" onClick={() => { setPlaced(null); backToOrder(); }}>Start another order</Button>
        </div>
      </section>
    );
  }

  if (view === "review" && cart.length) {
    const locked = busy || Boolean(retry);
    return (
      <section aria-labelledby="review-heading">
        <button type="button" className="portal-back" disabled={locked} onClick={backToOrder}><ArrowLeft size={17} /> Back to order</button>
        <h1 id="review-heading" ref={reviewHeading} tabIndex={-1}>Review your order</h1>
        <div className="portal-order-layout">
          <section className="portal-panel" aria-label="Items for this order">
            <div className="portal-panel-header"><h2>Order items</h2><span>{cart.length} {cart.length === 1 ? "item" : "items"}</span></div>
            <CartItems cart={cart} invalidItems={invalidItems} unavailable={unavailable} locked={locked} onEdit={editItem} onRemove={removeItem} />
          </section>
          <form onSubmit={place} className="portal-panel portal-review-form">
            <div className="portal-panel-header"><h2>Delivery details</h2>
              {catalog.locations.length > 1 ? <button type="button" disabled={locked} className="portal-text-button" onClick={backToOrder}>Change location</button> : null}</div>
            <div className="portal-delivery-summary">
              <MapPin size={18} /><div><strong>{location?.name}</strong>{location?.address ? <span>{location.address}</span> : null}<span>{catalog.settings.delivery}</span></div>
            </div>
            <fieldset disabled={locked} className="portal-stack">
              <div className="portal-field-group"><label htmlFor="needed-by">Needed by <span>optional</span></label>
                <input id="needed-by" type="date" className={field} min={todayInNewYork()} value={details.neededBy}
                  onChange={(event) => setDetails({ ...details, neededBy: event.target.value })} /></div>
              <CheckOption label="Rush order" hint={catalog.settings.rushPercent ? `Adds ${catalog.settings.rushPercent}% to the subtotal` : "Flag this order for priority handling"} checked={details.rush}
                onChange={(rush) => setDetails({ ...details, rush })} />
              {needsApprover ? <div className="portal-field-group"><label htmlFor="proof-approver">Proof approver email</label>
                <input id="proof-approver" type="email" required className={field} maxLength={160} value={details.approverEmail}
                  onChange={(event) => setDetails({ ...details, approverEmail: event.target.value })} /></div> : null}
              <div className="portal-field-group"><label htmlFor="customer-po">PO or reference <span>optional</span></label>
                <input id="customer-po" className={field} maxLength={60} value={details.po} onChange={(event) => setDetails({ ...details, po: event.target.value })} /></div>
              <div className="portal-field-group"><label htmlFor="delivery-notes">Delivery and order notes <span>optional</span></label>
                <textarea id="delivery-notes" className={field} rows={2} maxLength={1500} value={details.notes}
                  onChange={(event) => setDetails({ ...details, notes: event.target.value })} placeholder="Example: Use the side entrance before 11 a.m." /></div>
            </fieldset>
            <dl className="portal-totals">
              <div><dt>Subtotal</dt><dd>{usd(totals.subtotal)}</dd></div>
              {details.rush ? <div><dt>Rush</dt><dd>{usd(totals.rushFee)}</dd></div> : null}
              <div><dt>Sales tax{catalog.settings.taxExempt ? " (exempt)" : ""}</dt><dd>{usd(totals.tax)}</dd></div>
              <div><dt>Total</dt><dd>{usd(totals.total)}</dd></div>
            </dl>
            {!totals.priced ? <Notice tone="info">Shulman will confirm the price for items without a listed price before starting.</Notice> : null}
            {error ? <Notice tone="error">{error}</Notice> : null}
            <Button type="submit" className="portal-button portal-full" disabled={busy || (!retry && !canReview)}>
              {busy ? <Loader2 size={18} className="animate-spin" /> : null}{retry ? "Retry submission" : "Place order"}
            </Button>
          </form>
        </div>
        {editor}
      </section>
    );
  }

  const repeats = recentItems(orders, catalog, locationId);
  const cartTotal = orderTotals(cart, false, catalog.settings).subtotal;

  return (
    <>
      <div className="portal-order-heading">
        <div><h1 ref={browseHeading} tabIndex={-1}>Order print</h1></div>
        <div className="portal-location">
          <MapPin size={19} aria-hidden="true" />
          <div>
            <Choice id="order-location" label="Delivery location" value={locationId} onChange={(id) => { setLocationId(id); setCategory("All"); setQuery(""); }} placeholder="Select a restaurant"
              options={catalog.locations.map(({ id, name }) => ({ value: id, label: name }))} disabled={catalog.locations.length === 1} />
            {location?.address ? <p>{location.address}</p> : null}
          </div>
        </div>
      </div>
      <div className="portal-order-layout">
        <div className="portal-browse">
          {repeats.length ? <section className="portal-recent" aria-labelledby="recent-heading">
            <div className="portal-section-heading"><h2 id="recent-heading">Order again</h2><button type="button" className="portal-text-button" onClick={openOrders}>Order history <ArrowRight size={16} /></button></div>
            <div className="portal-repeat-grid">
              {repeats.map(({ order, index }) => {
                const item = order.lines[index];
                return <button type="button" className="portal-repeat" key={order.id + "-" + index}
                  aria-label={`Reorder ${orderItemName(item)} from ${order.id}`} onClick={() => repeat(order, [index])}>
                  <div><strong>{orderItemName(item)}</strong><span>{item.quantity.toLocaleString()} × {item.size}</span>
                    <small>{order.location.name} · {order.id}</small></div><RotateCcw size={18} />
                </button>;
              })}
            </div>
          </section> : null}
          <section aria-labelledby="catalog-heading">
            <div className="portal-section-heading portal-catalog-heading">
              <h2 id="catalog-heading">Print catalog</h2>
              <label className="portal-search"><Search size={17} /><input aria-label="Search products" placeholder="Search products" className={field} value={query}
                onChange={(event) => setQuery(event.target.value)} /></label>
            </div>
            <div className="portal-categories" aria-label="Product categories">
              {categories.map((name) => <button key={name} type="button" aria-pressed={activeCategory === name} onClick={() => setCategory(name)}>{name}</button>)}
            </div>
            <div className="portal-product-grid">
              {shown.map(({ key, name, category, listing, product }) => {
                const Icon = productIcons[category as keyof typeof productIcons] || Package;
                return <article key={key} className="portal-product portal-panel">
                  <div className={listing?.thumbnailId ? "portal-product-icon portal-product-thumbnail" : "portal-product-icon"}>
                    <Icon size={23} strokeWidth={1.6} aria-hidden="true" />
                    {listing?.thumbnailId ? <img src={api.thumbnailUrl(listing)} alt={`${name} preview`} loading="lazy" width={78} height={88}
                      onError={(event) => { event.currentTarget.hidden = true; }} /> : null}
                  </div>
                  <div className="portal-product-main"><h3>{name}</h3>{listing?.description ? <p>{listing.description}</p> : null}<p>{leadingPrice(product)}</p></div>
                  <Button type="button" variant="outline" className="portal-button portal-add-button" aria-label={`Add ${name}`}
                    disabled={cart.length >= MAX_ITEMS} onClick={() => setEditing({ product, listing })}><Plus size={16} /> Add</Button>
                </article>;
              })}
            </div>
            {!shown.length ? <p className="portal-empty-search">{!location ? "Select a restaurant to see its items." : search || activeCategory !== "All" ? "No products match your search." : "No products are available at this restaurant yet."}</p> : null}
          </section>
        </div>
        <aside className="portal-panel portal-cart" aria-labelledby="cart-heading">
          <div className="portal-panel-header"><h2 id="cart-heading"><ShoppingBag size={21} /> Your order</h2>
            {cart.length ? <span>{cart.length} {cart.length === 1 ? "item" : "items"}</span> : null}</div>
          {cart.length ? (
            <>
              <CartItems cart={cart} invalidItems={invalidItems} unavailable={unavailable} locked={false} onEdit={editItem} onRemove={removeItem} />
              <div className="portal-cart-footer">
                <div className="portal-cart-subtotal"><span>Subtotal</span><strong>{usd(cartTotal)}</strong></div>
                {!location ? <p>Select the delivery location to continue.</p> : null}
                {invalidItems.length ? <p>Review the highlighted items before ordering.</p> : null}
                {cart.length >= MAX_ITEMS ? <p>This order has the maximum of {MAX_ITEMS} items.</p> : null}
                <Button type="button" className="portal-button portal-full portal-inline-review" disabled={!canReview} onClick={review}>Review order <ArrowRight size={17} /></Button>
              </div>
            </>
          ) : <p className="portal-empty-cart">Add a product or reorder a past item.</p>}
        </aside>
      </div>
      {cart.length && canReview ? <div className="portal-mobile-review"><Button type="button" className="portal-button portal-full" onClick={review}>Review order · {cart.length} {cart.length === 1 ? "item" : "items"} <ArrowRight size={17} /></Button></div> : null}
      {editor}
    </>
  );
}

function recentItems(orders: Order[] | null, catalog: Catalog, locationId: string) {
  const result: { order: Order; index: number }[] = [];
  const seen = new Set<string>();
  const byLocation = new Map<string, ReturnType<typeof catalogChoices>>();
  for (const order of orders || []) {
    if (locationId && order.location.id !== locationId) continue;
    if (!byLocation.has(order.location.id)) byLocation.set(order.location.id, catalogChoices(catalog, order.location.id));
    const offered = byLocation.get(order.location.id);
    for (const [index, item] of order.lines.entries()) {
      const key = JSON.stringify([order.location.id, choiceKey(item), item.title, item.size, item.stock, item.finish, item.doubleSided]);
      if (!offered?.has(choiceKey(item)) || seen.has(key)) continue;
      seen.add(key);
      result.push({ order, index });
      if (result.length === 3) return result;
    }
  }
  return result;
}

function CartItems({ cart, invalidItems, unavailable, locked, onEdit, onRemove }: {
  cart: CartLine[];
  invalidItems: CartLine[];
  unavailable: (item: CartLine) => boolean;
  locked: boolean;
  onEdit: (item: CartLine) => void;
  onRemove: (item: CartLine) => void;
}) {
  return (
    <ul className="portal-cart-items">
      {cart.map((item) => {
        const invalid = invalidItems.includes(item);
        const notOffered = unavailable(item);
        const artwork = artworkSummary(item);
        return <li key={item.key} className={invalid ? "portal-cart-item portal-cart-item-invalid" : "portal-cart-item"}>
          <div className="portal-cart-item-top">
            <div><h3>{orderItemName(item)}</h3><span>{item.quantity ? item.quantity.toLocaleString() + " copies" : "Choose quantity"}{item.title ? " · " + (item.catalogItemId ? item.title : item.name) : ""}</span></div>
            <strong>{usd(item.price)}</strong>
          </div>
          <p>{lineSpecs(item)}{item.proofRequired ? " · Proof first" : ""}</p>
          {item.reorderFrom ? <p>Reorder of {item.reorderFrom.orderId}, item {item.reorderFrom.line}</p> : null}
          {artwork ? <p className="portal-artwork-summary"><Paperclip size={15} /> {artwork}</p> : null}
          {item.notes ? <p className="portal-item-notes">{item.notes}</p> : null}
          {invalid ? <p className="portal-item-warning">{notOffered ? "This item is unavailable at the selected restaurant. Switch locations or remove it." : "A print option has changed. Edit this item to continue."}</p> : null}
          <div className="portal-item-actions">
            {!notOffered && <button type="button" className="portal-text-button" aria-label={`Edit ${orderItemName(item)}`} disabled={locked} onClick={() => onEdit(item)}>Edit</button>}
            <button type="button" className="portal-icon-button" aria-label={`Remove ${orderItemName(item)}`} disabled={locked} onClick={() => onRemove(item)}><Trash2 size={16} /></button>
          </div>
        </li>;
      })}
    </ul>
  );
}
