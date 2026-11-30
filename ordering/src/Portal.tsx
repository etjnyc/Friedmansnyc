// The ordering portal for one customer group. All data (who you are, what you
// may order, prices, your orders and their status) comes from the Shulman
// backend through ./api; nothing here is a placeholder.
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, Building2, Check, FileText, History, Loader2, LogOut, MapPin, Paperclip, RotateCcw, Search, ShoppingBag, Truck, User } from "lucide-react";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Label, Textarea } from "@/components/ui";
import { api, ApiError, trackingUrl, usd, type CartLine, type Catalog, type Order, type PortalUser } from "./api";
import { field, Notice } from "./order-controls";
import { catalogChoices, choiceKey, lineSpecs, makeRepeatLine, MAX_ITEMS, orderItemName } from "./order-draft";
import OrderWorkspace from "./OrderWorkspace";

type Phase = "loading" | "signedOut" | "mustChange" | "ready";
type Section = "order" | "orders" | "account";
const day = (iso: string) => (iso ? new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" }).format(new Date(iso)) : "");

export default function Portal() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [user, setUser] = useState<PortalUser | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [problem, setProblem] = useState("");

  const signedOut = useCallback(() => { setPhase("signedOut"); setUser(null); setCatalog(null); setOrders(null); setProblem(""); }, []);
  const fail = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.status === 401) return signedOut();
    if (error instanceof ApiError && error.status === 428) return setPhase("mustChange");
    setProblem(error instanceof Error ? error.message : "Something went wrong.");
  }, [signedOut]);

  const loadAll = useCallback(async () => {
    const [nextCatalog, nextOrders] = await Promise.all([api.catalog(), api.orders()]);
    setCatalog(nextCatalog); setOrders(nextOrders.orders); setProblem(""); setPhase("ready");
  }, []);
  const refreshOrders = useCallback(async () => { try { setOrders((await api.orders()).orders); } catch (error) { fail(error); } }, [fail]);

  useEffect(() => {
    (async () => {
      try {
        const session = await api.session();
        setUser(session.user);
        if (session.user.mustChange) setPhase("mustChange"); else await loadAll();
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) signedOut();
        else { setProblem(error instanceof Error ? error.message : "The ordering site could not be reached."); setPhase("signedOut"); }
      }
    })();
  }, [loadAll, signedOut]);

  // Keep order status current while someone is looking at it.
  useEffect(() => {
    if (phase !== "ready") return;
    const tick = () => { if (!document.hidden) void refreshOrders(); };
    const timer = setInterval(tick, 30000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, [phase, refreshOrders]);

  async function signOut() { try { await api.logout(); } catch { /* signed out locally regardless */ } signedOut(); }

  return (
    <div className="portal-shell">
      <header className="portal-header">
        <div className="portal-width portal-header-inner">
          <div className="portal-brand">
            <a href="/" className="portal-wordmark" aria-label="Shulman Paper, back to restaurants">Shulman Paper</a>
            <span className="portal-brand-group">{catalog?.group.name || "Friedmans print ordering"}</span>
          </div>
          {phase === "ready" || phase === "mustChange" ? (
            <Button type="button" variant="outline" onClick={signOut} className="portal-button"><LogOut size={16} /> Sign out</Button>
          ) : null}
        </div>
      </header>
      <main className="portal-width portal-main">
        {problem && phase !== "signedOut" ? <div className="mb-4"><Notice tone="error">{problem}</Notice></div> : null}
        {phase === "loading" ? <div role="status" className="portal-loading"><Loader2 className="animate-spin" size={24} /> Loading…</div> : null}
        {phase === "signedOut" ? <SignIn problem={problem} onSignedIn={async (u) => {
          setUser(u);
          setProblem("");
          if (u.mustChange) setPhase("mustChange");
          else {
            setPhase("loading");
            try { await loadAll(); } catch (failure) { setPhase("signedOut"); fail(failure); }
          }
        }} /> : null}
        {phase === "mustChange" ? <ChoosePassword first onDone={async () => {
          setPhase("loading");
          try { await loadAll(); } catch (failure) { setPhase("signedOut"); fail(failure); }
        }} /> : null}
        {phase === "ready" && catalog ? <ReadyPortal catalog={catalog} user={user} orders={orders} refreshOrders={refreshOrders}
          onAuthError={fail} onPlaced={(order) => setOrders((previous) => [order, ...(previous || []).filter(({ id }) => id !== order.id)])} /> : null}
      </main>
    </div>
  );
}

function ReadyPortal({ catalog, user, orders, refreshOrders, onAuthError, onPlaced }: {
  catalog: Catalog; user: PortalUser | null; orders: Order[] | null; refreshOrders: () => Promise<void>;
  onAuthError: (error: unknown) => void; onPlaced: (order: Order) => void;
}) {
  const [section, setSection] = useState<Section>("order");
  const [locationId, setLocationId] = useState(() => {
    const selected = new URLSearchParams(window.location.search).get("location");
    return catalog.locations.find(({ id }) => id === selected)?.id || (catalog.locations.length === 1 ? catalog.locations[0].id : "");
  });
  const [cart, setCart] = useState<CartLine[]>([]);
  const [locked, setLocked] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  function navigate(destination: Section) {
    setSection(destination);
    setNotice(null);
    window.scrollTo(0, 0);
  }

  function repeat(order: Order, indexes: number[]) {
    if (locked) {
      setNotice({ tone: "error", text: "Finish submitting your current order before adding more items." });
      return;
    }
    const location = catalog.locations.find(({ id }) => id === order.location.id);
    if (!location) {
      setNotice({ tone: "error", text: "This delivery location is no longer available." });
      return;
    }
    if (cart.length && locationId && location.id !== locationId) {
      const current = catalog.locations.find(({ id }) => id === locationId)?.name;
      setNotice({ tone: "error", text: "Your current order is for " + current + ". Finish it or remove its items before reordering for " + location.name + "." });
      return;
    }
    const choices = catalogChoices(catalog, location.id);
    const unavailable: string[] = [];
    const lines: CartLine[] = [];
    for (const index of indexes) {
      const item = order.lines[index];
      const choice = choices.get(choiceKey(item));
      if (choice) lines.push(makeRepeatLine(order, index, choice));
      else unavailable.push(orderItemName(item));
    }
    if (!lines.length) {
      setNotice({ tone: "error", text: "These items are no longer available in the catalog: " + unavailable.join(", ") + "." });
      return;
    }
    if (cart.length + lines.length > MAX_ITEMS) {
      setNotice({ tone: "error", text: "An order can have up to " + MAX_ITEMS + " items. Remove some items or place this order first." });
      return;
    }
    setLocationId(location.id);
    setCart((previous) => [...previous, ...lines]);
    setSection("order");
    window.scrollTo(0, 0);
    const added = (lines.length === 1 ? "One item" : lines.length + " items") + " from " + order.id + " added for " + location.name + ".";
    setNotice({ tone: unavailable.length ? "error" : "ok", text: unavailable.length ? added + " No longer offered: " + unavailable.join(", ") + "." : added });
  }

  return (
    <>
      <nav className="portal-nav" aria-label="Print portal">
        <button type="button" aria-current={section === "order" ? "page" : undefined} onClick={() => navigate("order")}><ShoppingBag size={17} /> New order{cart.length ? " (" + cart.length + ")" : ""}</button>
        <button type="button" aria-current={section === "orders" ? "page" : undefined} onClick={() => navigate("orders")}><History size={17} /> My orders</button>
        <button type="button" aria-current={section === "account" ? "page" : undefined} onClick={() => navigate("account")}><User size={17} /> Account</button>
      </nav>
      <Attention orders={orders} onOpen={() => navigate("orders")} />
      {notice ? <div className="portal-flash"><Notice tone={notice.tone}>{notice.text}</Notice></div> : null}
      <div hidden={section !== "order"}>
        <OrderWorkspace catalog={catalog} orders={orders} locationId={locationId} setLocationId={setLocationId}
          cart={cart} setCart={setCart} repeat={repeat} onLock={setLocked} onSessionError={onAuthError}
          onPlaced={(order) => { setNotice(null); onPlaced(order); }} openOrders={() => navigate("orders")} />
      </div>
      {section === "orders" ? <OrdersTab orders={orders} catalog={catalog} onChanged={refreshOrders} onReorder={repeat} /> : null}
      {section === "account" ? <AccountTab catalog={catalog} user={user} /> : null}
    </>
  );
}

/** What needs this person now: proofs to approve, and orders that are ready or on their way. */
function Attention({ orders, onOpen }: { orders: Order[] | null; onOpen: () => void }) {
  const proofs = (orders || []).filter((o) => o.lines.some((l) => l.proof && !l.proof.decision));
  const ready = (orders || []).filter((o) => !o.complete && o.lines.some((l) => l.status === "Ready" || l.status === "Out for delivery"));
  if (!proofs.length && !ready.length) return null;
  return (
    <div className="mt-4 grid gap-2">
      {proofs.length ? <button type="button" onClick={onOpen} className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-left text-sm text-amber-900"><strong>{proofs.length === 1 ? `A proof is waiting for your approval (${proofs[0].id})` : `${proofs.length} orders have proofs waiting for your approval`}</strong> · open My orders</button> : null}
      {ready.length ? <button type="button" onClick={onOpen} className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-left text-sm text-emerald-800"><strong>{ready.map((o) => o.id).join(", ")}</strong> {ready.length === 1 ? "is" : "are"} ready or on the way · open My orders</button> : null}
    </div>
  );
}

// ---- sign-in -----------------------------------------------------------------
function SignIn({ onSignedIn, problem }: { onSignedIn: (user: PortalUser) => void; problem: string }) {
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(problem);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try { onSignedIn((await api.login(email.trim(), password)).user); }
    catch (e) { setError(e instanceof Error ? e.message : "Sign-in failed."); }
    finally { setBusy(false); }
  }
  return (
    <div className="mx-auto mt-14 max-w-md">
      <Card className="rounded-2xl shadow-sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><User className="h-5 w-5" />Sign in</CardTitle>
          <CardDescription>Use your print ordering account. Contact Shulman Paper to set up access for your restaurant.</CardDescription>
        </CardHeader>
        <CardContent className="p-4">
          <form onSubmit={submit} className="grid gap-4">
            <div className="grid gap-1.5"><Label htmlFor="email">Email</Label><input id="email" type="email" autoComplete="username" required className={field} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@restaurant.com" /></div>
            <div className="grid gap-1.5"><Label htmlFor="password">Password</Label><input id="password" type="password" autoComplete="current-password" required className={field} value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            {error ? <Notice tone="error">{error}</Notice> : null}
            <Button type="submit" disabled={busy} className="h-11 rounded-2xl">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Sign in</Button>
            <p className="text-xs text-slate-500">Forgot your password? Ask your Shulman contact to reset it.</p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function ChoosePassword({ onDone, first }: { onDone: () => void; first?: boolean }) {
  const [password, setPassword] = useState(""), [again, setAgain] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [saved, setSaved] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (password !== again) return setError("The two passwords do not match.");
    setBusy(true); setError("");
    try { await api.changePassword(password); setSaved(true); setPassword(""); setAgain(""); onDone(); }
    catch (e) { setError(e instanceof Error ? e.message : "The password was not changed."); }
    finally { setBusy(false); }
  }
  const form = (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid gap-1.5"><Label htmlFor="new-password">New password (10 characters or more)</Label><input id="new-password" type="password" autoComplete="new-password" required minLength={10} className={field} value={password} onChange={(e) => setPassword(e.target.value)} /></div>
      <div className="grid gap-1.5"><Label htmlFor="again-password">Type it again</Label><input id="again-password" type="password" autoComplete="new-password" required minLength={10} className={field} value={again} onChange={(e) => setAgain(e.target.value)} /></div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {saved && !first ? <Notice tone="ok">Password changed.</Notice> : null}
      <Button type="submit" disabled={busy} className="h-11 rounded-2xl">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Save password</Button>
    </form>
  );
  if (!first) return form;
  return (
    <div className="mx-auto mt-14 max-w-md">
      <Card className="rounded-2xl shadow-sm">
        <CardHeader><CardTitle>Choose your password</CardTitle><CardDescription>You signed in with a temporary password. Choose your own before ordering.</CardDescription></CardHeader>
        <CardContent className="p-4">{form}</CardContent>
      </Card>
    </div>
  );
}

// ---- my orders ---------------------------------------------------------------
const STAGES = ["Received", "In production", "Ready", "Completed"];
function stageIndex(status: string) {
  if (status === "Completed") return 3;
  if (status === "Ready" || status === "Out for delivery") return 2;
  if (status === "In production") return 1;
  return 0;
}
function OrdersTab({ orders, catalog, onReorder, onChanged }: {
  orders: Order[] | null; catalog: Catalog; onReorder: (order: Order, indexes: number[]) => void; onChanged: () => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [location, setLocation] = useState("");
  const search = query.trim().toLowerCase();
  const choicesByLocation = new Map(catalog.locations.map(({ id }) => [id, catalogChoices(catalog, id)]));
  const shown = (orders || []).filter((order) =>
    (!location || order.location.id === location) &&
    [order.id, order.location.name, order.po, ...order.lines.map((line) => [line.title, line.name, line.sku].filter(Boolean).join(" "))]
      .some((value) => value?.toLowerCase().includes(search)));
  return (
    <section aria-labelledby="history-heading">
      <div className="portal-history-heading">
        <h1 id="history-heading">My orders</h1>
        <div className="portal-history-filters">
          <label className="portal-search"><Search size={17} /><input aria-label="Search orders" className={field} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Item, order number or PO" /></label>
          {catalog.locations.length > 1 ? <select className={field} aria-label="Filter order history by location" value={location} onChange={(event) => setLocation(event.target.value)}>
            <option value="">All locations</option>
            {catalog.locations.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select> : null}
        </div>
      </div>
      {!shown.length ? <div className="portal-panel portal-empty-search">{!orders ? "Loading orders…" : !orders.length ? "Your orders will appear here after you place them." : "No orders match this search."}</div> : null}
      <div className="portal-history-list">
        {shown.map((order) => {
          const stage = stageIndex(order.status), waiting = order.status === "Waiting for proof approval";
          const offered = choicesByLocation.get(order.location.id);
          const available = order.lines.some((line) => offered?.has(choiceKey(line)));
          return (
            <article key={order.id} className="portal-panel portal-history-card" aria-label={"Order " + order.id}>
              <div className="portal-history-card-title">
                <div><h2>{order.id}</h2><p>{order.location.name} · {day(order.createdAt)}{order.po ? " · PO " + order.po : ""}</p></div>
                <span className={order.complete ? "portal-status portal-status-ok" : waiting ? "portal-status portal-status-waiting" : "portal-status"}>{order.status}</span>
              </div>
              <ol className="portal-progress" aria-label={"Progress: " + order.status}>
                {STAGES.map((name, index) => <li key={name} data-complete={index <= stage}>{name}</li>)}
              </ol>
              {waiting && !order.lines.some((line) => line.proof && !line.proof.decision) ? <Notice tone="info">{order.lines.some((line) => line.proof?.decision === "changes") ? "Shulman is working on your requested changes. A new proof will appear here." : "Shulman is preparing your proof. It will appear here for approval."}</Notice> : null}
              <ul className="portal-history-lines">
                {order.lines.map((line, index) => (
                  <li key={index}>
                    <div className="portal-history-line">
                      <div className="portal-history-line-text">
                        <h3>{orderItemName(line)}</h3>
                        {line.catalogItemId && line.title ? <p>{line.title}</p> : null}
                        <p>{line.quantity.toLocaleString()} copies · {lineSpecs(line)}</p>
                        {line.files?.length ? <p className="portal-artwork-summary"><Paperclip size={15} /> {line.files.map((file) => file.name).join(", ")}</p> : null}
                        {line.notes ? <p className="portal-item-notes">{line.notes}</p> : null}
                        {line.tracking || line.receivedBy ? <div className="flex flex-wrap gap-2 text-sm">
                          {line.tracking ? <a className="portal-text-button" href={trackingUrl(line.tracking)} target="_blank" rel="noopener"><Truck size={15} /> Track shipment</a> : null}
                          {line.receivedBy ? <span>Received by {line.receivedBy}</span> : null}
                        </div> : null}
                      </div>
                      <div className="portal-history-line-actions">
                        <strong>{usd(line.price)}</strong>
                        {offered?.has(choiceKey(line)) ? <Button type="button" variant="outline" className="portal-button" aria-label={"Reorder " + orderItemName(line) + " from " + order.id}
                          onClick={() => onReorder(order, [index])}><RotateCcw size={15} /> Reorder item</Button> : <span className="text-sm text-slate-600">No longer offered</span>}
                      </div>
                    </div>
                    {line.proof ? <ProofBox orderId={order.id} item={index + 1} proof={line.proof} onChanged={onChanged} /> : null}
                  </li>
                ))}
              </ul>
              <div className="portal-history-footer">
                <div><strong>{usd(order.totals.total)}</strong>{order.rush ? " · Rush" : ""}{order.neededBy ? " · Needed by " + order.neededBy : ""}</div>
                <div className="portal-action-row">
                  {order.complete && order.totals.priced ? <a className="portal-button portal-outline-link" href={api.invoiceUrl(order.id)} target="_blank" rel="noopener"><FileText size={16} />Invoice{order.invoiceNo ? " " + order.invoiceNo : ""}</a> : null}
                  {available && order.lines.length > 1 ? <Button type="button" variant="outline" className="portal-button" onClick={() => onReorder(order, order.lines.map((_, index) => index))}>Reorder all <ArrowRight size={16} /></Button> : null}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function ProofBox({ orderId, item, proof, onChanged }: { orderId: string; item: number; proof: NonNullable<Order["lines"][number]["proof"]>; onChanged: () => Promise<void> }) {
  const [asking, setAsking] = useState(false), [comments, setComments] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function decide(decision: "approved" | "changes") {
    if (decision === "changes" && !comments.trim()) return setError("Tell us what to change.");
    setBusy(true); setError("");
    try { await api.decideProof(orderId, item, proof.round, decision, comments.trim()); setAsking(false); setComments(""); await onChanged(); }
    catch (e) { setError(e instanceof Error ? e.message : "Your answer was not saved."); if (e instanceof ApiError && e.status === 409) await onChanged(); }
    finally { setBusy(false); }
  }
  const link = <a className="font-medium text-slate-900 underline" href={api.proofUrl(orderId, item)} target="_blank" rel="noopener"><FileText className="mr-1 inline h-3.5 w-3.5" />{proof.name}</a>;
  if (proof.decision === "approved") return <div className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-emerald-800"><Check className="mr-1 inline h-4 w-4" />Proof {proof.round} approved by {proof.decidedBy} · {day(proof.decidedAt)} · {link}</div>;
  if (proof.decision === "changes") return <div className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-slate-700">Changes requested on proof {proof.round} by {proof.decidedBy}: “{proof.comments}” · {link}</div>;
  return (
    <div className="mt-2 grid gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3">
      <div className="font-semibold text-amber-900">Proof {proof.round} is ready for your approval</div>
      <div>{link} <span className="text-slate-500">· sent {day(proof.sentAt)}</span></div>
      {asking ? <Textarea rows={3} className="rounded-xl bg-white text-base" maxLength={1500} value={comments} onChange={(e) => setComments(e.target.value)} placeholder="What should we change?" aria-label="What should we change?" /> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        {asking ? <><Button className="h-10 rounded-2xl" disabled={busy} onClick={() => decide("changes")}>Send changes</Button><Button variant="outline" className="h-10 rounded-2xl" disabled={busy} onClick={() => { setAsking(false); setError(""); }}>Cancel</Button></>
          : <><Button className="h-10 rounded-2xl" disabled={busy} onClick={() => decide("approved")}><Check className="mr-1 h-4 w-4" />Approve — print it</Button><Button variant="outline" className="h-10 rounded-2xl" disabled={busy} onClick={() => setAsking(true)}>Request changes</Button></>}
      </div>
    </div>
  );
}

// ---- account -----------------------------------------------------------------
function AccountTab({ catalog, user }: { catalog: Catalog; user: PortalUser | null }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="rounded-2xl">
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Building2 className="h-5 w-5" />{catalog.group.name}</CardTitle><CardDescription>Signed in as {catalog.user.name} ({user?.username || catalog.user.username})</CardDescription></CardHeader>
        <CardContent className="grid gap-3 p-4 text-sm">
          <div><div className="font-medium text-slate-700">Locations you can order for</div>
            <ul className="mt-1 grid gap-1 text-slate-600">{catalog.locations.map((l) => <li key={l.id}><MapPin className="mr-1 inline h-3.5 w-3.5" />{l.name}{l.address ? ` — ${l.address}` : ""}</li>)}</ul></div>
          <div className="text-slate-600">Delivery: {catalog.settings.delivery} · Rush: +{catalog.settings.rushPercent}% · Sales tax: {catalog.settings.taxExempt ? "exempt" : catalog.settings.taxPercent + "%"}</div>
          <p className="text-xs text-slate-500">To change locations, people or prices, contact Shulman.</p>
        </CardContent>
      </Card>
      <Card className="rounded-2xl">
        <CardHeader><CardTitle className="text-base">Change password</CardTitle><CardDescription>Changing it signs you out everywhere else.</CardDescription></CardHeader>
        <CardContent className="p-4"><ChoosePassword onDone={() => undefined} /></CardContent>
      </Card>
    </div>
  );
}
