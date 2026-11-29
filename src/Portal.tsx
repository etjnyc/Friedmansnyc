// The ordering portal for one customer group. All data (who you are, what you
// may order, prices, your orders and their status) comes from the Shulman
// backend through ./api; nothing here is a placeholder.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Building2, Check, FileText, History, Loader2, LogOut, MapPin, Paperclip, Plus, RotateCcw, Search, ShoppingCart, Trash2, Truck, Upload, User, X } from "lucide-react";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Switch, Tabs, TabsContent, TabsList, TabsTrigger, Textarea } from "@/components/ui";
import { api, ApiError, FILE_TYPES, fileSize, MAX_LINE_FILES, orderTotals, priceLine, trackingUrl, uploadFile, usd, type CartLine, type Catalog, type Order, type PortalUser, type Product, type UploadedFile } from "./api";

type Phase = "loading" | "signedOut" | "mustChange" | "ready";
const field = "h-11 w-full rounded-2xl border border-slate-300 bg-white px-3 text-base shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400";
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2) + "-order-000000");
const day = (iso: string) => (iso ? new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" }).format(new Date(iso)) : "");

function Choice({ label, value, onChange, options, id }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; id: string }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select id={id} className={field} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}
function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border p-3">
      <div><div className="text-sm font-medium text-slate-700">{label}</div><p className="text-xs text-slate-500">{hint}</p></div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
function Notice({ tone, children }: { tone: "error" | "ok" | "info"; children: ReactNode }) {
  const look = tone === "error" ? "border-red-200 bg-red-50 text-red-800" : tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-50 text-slate-700";
  return <div role={tone === "error" ? "alert" : "status"} className={`rounded-2xl border px-4 py-3 text-sm ${look}`}>{children}</div>;
}

export default function Portal() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [user, setUser] = useState<PortalUser | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [tab, setTab] = useState("order");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [problem, setProblem] = useState("");

  const signedOut = useCallback(() => { setPhase("signedOut"); setUser(null); setCatalog(null); setOrders(null); setCart([]); }, []);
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
    <div className="min-h-screen bg-gradient-to-b from-white to-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <div className="text-lg font-bold tracking-wide text-slate-900">SHULMAN PAPER</div>
            <div className="truncate text-xs text-slate-500">{catalog ? `Print ordering for ${catalog.group.name}` : "Print ordering"}</div>
          </div>
          {phase === "ready" || phase === "mustChange" ? (
            <Button variant="outline" onClick={signOut} className="h-10 rounded-2xl"><LogOut className="mr-2 h-4 w-4" />Sign out</Button>
          ) : null}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-16">
        {problem && phase !== "signedOut" ? <div className="mt-4"><Notice tone="error">{problem}</Notice></div> : null}
        {phase === "loading" ? <div className="mt-24 grid place-items-center text-slate-500"><Loader2 className="h-6 w-6 animate-spin" /><p className="mt-3 text-sm">Loading…</p></div> : null}
        {phase === "signedOut" ? <SignIn problem={problem} onSignedIn={async (u) => { setUser(u); setProblem(""); if (u.mustChange) setPhase("mustChange"); else { setPhase("loading"); try { await loadAll(); } catch (e) { fail(e); } } }} /> : null}
        {phase === "mustChange" ? <ChoosePassword first onDone={async () => { setPhase("loading"); try { await loadAll(); } catch (e) { fail(e); } }} /> : null}
        {phase === "ready" && catalog ? (
          <>
          <Attention orders={orders} onOpen={() => setTab("orders")} />
          <Tabs value={tab} onValueChange={setTab} className="mt-6">
            <TabsList className="grid w-full grid-cols-3 rounded-xl border bg-white/70">
              <TabsTrigger value="order" className="min-h-10">Order{cart.length ? ` (${cart.length})` : ""}</TabsTrigger>
              <TabsTrigger value="orders" className="min-h-10">My orders</TabsTrigger>
              <TabsTrigger value="account" className="min-h-10">Account</TabsTrigger>
            </TabsList>
            <TabsContent value="order" className="mt-6">
              <OrderTab catalog={catalog} cart={cart} setCart={setCart} onPlaced={async () => { setCart([]); await refreshOrders(); }} onAuthError={fail} showOrders={() => setTab("orders")} />
            </TabsContent>
            <TabsContent value="orders" className="mt-6">
              <OrdersTab orders={orders} catalog={catalog} onChanged={refreshOrders} onReorder={(lines) => { setCart((prev) => [...prev, ...lines]); setTab("order"); }} />
            </TabsContent>
            <TabsContent value="account" className="mt-6">
              <AccountTab catalog={catalog} user={user} />
            </TabsContent>
          </Tabs>
          </>
        ) : null}
      </main>
      <footer className="border-t bg-white/60">
        <div className="mx-auto max-w-6xl px-4 py-4 text-sm text-slate-500">© {new Date().getFullYear()} Shulman Paper &amp; Printing · Print ordering</div>
      </footer>
    </div>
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
          <CardDescription>Use the email address and password Shulman gave you.</CardDescription>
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

// ---- ordering ----------------------------------------------------------------
function OrderTab({ catalog, cart, setCart, onPlaced, onAuthError, showOrders }: {
  catalog: Catalog; cart: CartLine[]; setCart: React.Dispatch<React.SetStateAction<CartLine[]>>; onPlaced: () => Promise<void>; onAuthError: (e: unknown) => void; showOrders: () => void;
}) {
  const categories = useMemo(() => [...new Set(catalog.products.map((p) => p.category))], [catalog]);
  const [category, setCategory] = useState("All"), [query, setQuery] = useState(""), [configuring, setConfiguring] = useState<Product | null>(null);
  const [locationId, setLocationId] = useState(catalog.locations[0]?.id || ""), [rush, setRush] = useState(false), [neededBy, setNeededBy] = useState("");
  const [po, setPo] = useState(""), [approver, setApprover] = useState(catalog.settings.approverEmail), [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [placed, setPlaced] = useState<Order | null>(null), [clientId, setClientId] = useState(newId);

  const shown = catalog.products.filter((p) => (category === "All" || p.category === category) && p.name.toLowerCase().includes(query.trim().toLowerCase()));
  const totals = orderTotals(cart, rush, catalog.settings), needsApprover = cart.some((l) => l.proofRequired);
  const from = (p: Product) => { const all = Object.values(p.prices).flatMap((tier) => Object.values(tier)); return all.length ? "From " + usd(Math.min(...all)) : "Priced on request"; };

  async function place() {
    setBusy(true); setError("");
    try {
      const result = await api.placeOrder({ clientId, locationId, rush, neededBy, po, approverEmail: needsApprover ? approver : "", notes,
        items: cart.map(({ productId, quantity, size, stock, finish, doubleSided, proofRequired, notes: n, files }) => ({ productId, quantity, size, stock, finish, doubleSided, proofRequired, notes: n, files: files.map((f) => ({ id: f.id })) })) });
      setPlaced(result.order); setClientId(newId()); setRush(false); setNeededBy(""); setPo(""); setNotes("");
      await onPlaced();
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 428)) onAuthError(e);
      else setError(e instanceof Error ? e.message : "The order was not placed.");
    } finally { setBusy(false); }
  }

  if (placed) return (
    <Card className="mx-auto max-w-xl rounded-2xl">
      <CardHeader><CardTitle className="flex items-center gap-2 text-emerald-700"><Check className="h-5 w-5" />Order {placed.id} received</CardTitle>
        <CardDescription>Shulman has your order for {placed.location.name}. You can follow it under My orders.</CardDescription></CardHeader>
      <CardContent className="grid gap-3 p-4">
        {placed.lines.some((l) => !l.files?.length) ? <Notice tone="info"><strong>Artwork:</strong> {placed.lines.every((l) => !l.files?.length) ? "no" : "not every item has a"} file was attached. If this is not a repeat of earlier work, email the file to your Shulman contact with <strong>{placed.id}</strong> in the subject line.</Notice> : <Notice tone="ok">Your artwork was received with the order.</Notice>}
        <div className="text-sm text-slate-600">{placed.lines.length} item{placed.lines.length === 1 ? "" : "s"} · Total {usd(placed.totals.total)}</div>
        <div className="flex flex-wrap gap-2"><Button className="h-11 rounded-2xl" onClick={() => { setPlaced(null); showOrders(); }}>See my orders</Button><Button variant="outline" className="h-11 rounded-2xl" onClick={() => setPlaced(null)}>Place another order</Button></div>
      </CardContent>
    </Card>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <section aria-label="Products">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative sm:w-72"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input aria-label="Search products" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search products" className={field + " pl-9"} /></div>
          <div className="flex flex-wrap gap-2">
            {["All", ...categories].map((c) => <Button key={c} variant={category === c ? "default" : "outline"} onClick={() => setCategory(c)} className="h-10 rounded-2xl">{c}</Button>)}
          </div>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {shown.map((p) => (
            <Card key={p.id} className="rounded-2xl transition-shadow hover:shadow-md">
              <CardHeader><CardTitle className="text-base">{p.name}</CardTitle><CardDescription>{p.category} · {from(p)}</CardDescription></CardHeader>
              <CardContent className="flex items-center justify-between gap-2 p-4">
                <div className="text-sm text-slate-500">{p.sizes.slice(0, 3).join(" · ")}{p.sizes.length > 3 ? " …" : ""}</div>
                <Button className="h-10 rounded-2xl" onClick={() => setConfiguring(p)}><Plus className="mr-1 h-4 w-4" />Add</Button>
              </CardContent>
            </Card>
          ))}
          {!shown.length ? <p className="text-sm text-slate-500">No products match.</p> : null}
        </div>
      </section>

      <aside aria-label="Your order" className="lg:sticky lg:top-24 lg:self-start">
        <Card className="rounded-2xl">
          <CardHeader><CardTitle className="flex items-center gap-2 text-base"><ShoppingCart className="h-5 w-5" />Your order</CardTitle></CardHeader>
          <CardContent className="grid gap-4 p-4">
            {!cart.length ? <p className="text-sm text-slate-500">Add a product to start an order.</p> : (
              <ul className="grid gap-2">
                {cart.map((line) => (
                  <li key={line.key} className="flex items-start justify-between gap-2 rounded-xl border p-3">
                    <div className="min-w-0 text-sm leading-snug">
                      <div className="font-medium">{line.quantity.toLocaleString()} × {line.name}</div>
                      <div className="text-slate-500">{[line.size, line.stock, line.finish && !/^none$/i.test(line.finish) ? line.finish : "", line.doubleSided ? "Two-sided" : "", line.proofRequired ? "Proof first" : ""].filter(Boolean).join(" · ")}</div>
                      {line.files.length ? <div className="text-slate-500"><Paperclip className="mr-1 inline h-3.5 w-3.5" />{line.files.map((f) => f.name).join(", ")}</div> : <div className="text-amber-700">No artwork attached</div>}
                      <div className="font-semibold">{usd(line.price)}</div>
                    </div>
                    <button type="button" aria-label={`Remove ${line.name}`} className="grid h-10 w-10 flex-none place-items-center rounded-xl border text-slate-600 hover:bg-slate-50" onClick={() => setCart((prev) => prev.filter((l) => l.key !== line.key))}><Trash2 className="h-4 w-4" /></button>
                  </li>
                ))}
              </ul>
            )}
            {cart.length ? (
              <>
                <Choice id="deliver-to" label="Deliver to" value={locationId} onChange={setLocationId} options={catalog.locations.map((l) => ({ value: l.id, label: l.address ? `${l.name} — ${l.address}` : l.name }))} />
                <div className="grid gap-1.5"><Label htmlFor="needed-by">Needed by (optional)</Label><input id="needed-by" type="date" className={field} value={neededBy} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setNeededBy(e.target.value)} /></div>
                <Toggle label="Rush" hint={`Adds ${catalog.settings.rushPercent}% to the order`} checked={rush} onChange={setRush} />
                {needsApprover ? <div className="grid gap-1.5"><Label htmlFor="approver">Send the proof to</Label><input id="approver" type="email" className={field} value={approver} onChange={(e) => setApprover(e.target.value)} placeholder="approvals@restaurant.com" /></div> : null}
                <div className="grid gap-1.5"><Label htmlFor="po">Your PO or reference (optional)</Label><input id="po" className={field} maxLength={60} value={po} onChange={(e) => setPo(e.target.value)} /></div>
                <div className="grid gap-1.5"><Label htmlFor="order-notes">Notes for Shulman (optional)</Label><Textarea id="order-notes" rows={2} className="rounded-2xl text-base" maxLength={1500} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Delivery window, packing, anything we should know" /></div>
                <dl className="grid gap-1 border-t pt-3 text-sm">
                  <div className="flex justify-between"><dt>Subtotal</dt><dd>{usd(totals.subtotal)}</dd></div>
                  {rush ? <div className="flex justify-between"><dt>Rush</dt><dd>{usd(totals.rushFee)}</dd></div> : null}
                  <div className="flex justify-between"><dt>Sales tax{catalog.settings.taxExempt ? " (exempt)" : ""}</dt><dd>{usd(totals.tax)}</dd></div>
                  <div className="flex justify-between text-base font-semibold"><dt>Total</dt><dd>{usd(totals.total)}</dd></div>
                </dl>
                {!totals.priced ? <Notice tone="info">One or more items have no listed price. Shulman will confirm the price before starting.</Notice> : null}
                {error ? <Notice tone="error">{error}</Notice> : null}
                <Button className="h-12 rounded-2xl text-base" disabled={busy} onClick={place}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Place order</Button>
              </>
            ) : null}
          </CardContent>
        </Card>
      </aside>

      <AnimatePresence>
        {configuring ? <Configurator key={configuring.id} product={configuring} onClose={() => setConfiguring(null)} onAdd={(line) => { setCart((prev) => [...prev, line]); setConfiguring(null); }} /> : null}
      </AnimatePresence>
    </div>
  );
}

function Configurator({ product, onClose, onAdd }: { product: Product; onClose: () => void; onAdd: (line: CartLine) => void }) {
  const [size, setSize] = useState(product.sizes[0]), [stock, setStock] = useState(product.stocks[0] || ""), [finish, setFinish] = useState(product.finishes[0] || "");
  const [quantity, setQuantity] = useState(product.quantities[0]), [doubleSided, setDoubleSided] = useState(false), [proofRequired, setProofRequired] = useState(true), [notes, setNotes] = useState("");
  const [files, setFiles] = useState<UploadedFile[]>([]), [uploading, setUploading] = useState(""), [uploadError, setUploadError] = useState("");
  async function addFiles(list: FileList | null) {
    if (!list?.length) return;
    setUploadError("");
    for (const file of Array.from(list)) {
      if (files.length >= MAX_LINE_FILES) { setUploadError(`Attach up to ${MAX_LINE_FILES} files per item.`); break; }
      try {
        setUploading(`Uploading ${file.name}…`);
        const saved = await uploadFile(file, (percent) => setUploading(`Uploading ${file.name} · ${percent}%`));
        setFiles((prev) => (prev.length >= MAX_LINE_FILES || prev.some((f) => f.id === saved.id) ? prev : [...prev, saved]));
      } catch (e) { setUploadError(e instanceof Error ? e.message : "The upload failed."); break; }
    }
    setUploading("");
  }
  const price = priceLine(product, { size, quantity, stock, finish, doubleSided });
  const options = (values: string[]) => values.map((v) => ({ value: v, label: v }));
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; document.addEventListener("keydown", onKey); return () => document.removeEventListener("keydown", onKey); }, [onClose]);
  return (
    <motion.div className="fixed inset-0 z-50 grid place-items-end bg-slate-950/40 sm:place-items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div role="dialog" aria-modal="true" aria-label={`Add ${product.name}`} initial={{ y: 30 }} animate={{ y: 0 }} exit={{ y: 30 }} onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:max-w-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b px-5 py-4">
          <div><h2 className="text-lg font-semibold">{product.name}</h2><p className="text-sm text-slate-500">Choose the options, then add it to your order.</p></div>
          <button type="button" aria-label="Close" className="grid h-10 w-10 place-items-center rounded-xl border hover:bg-slate-50" onClick={onClose}><X className="h-4 w-4" /></button>
        </div>
        <div className="grid gap-4 overflow-y-auto px-5 py-4 sm:grid-cols-2">
          <Choice id="cfg-size" label="Size" value={size} onChange={setSize} options={options(product.sizes)} />
          <Choice id="cfg-qty" label="Quantity" value={String(quantity)} onChange={(v) => setQuantity(Number(v))} options={product.quantities.map((q) => ({ value: String(q), label: q.toLocaleString() }))} />
          {product.stocks.length ? <Choice id="cfg-stock" label="Paper / material" value={stock} onChange={setStock} options={options(product.stocks)} /> : null}
          {product.finishes.length > 1 || (product.finishes[0] && !/^none$/i.test(product.finishes[0])) ? <Choice id="cfg-finish" label="Finish" value={finish} onChange={setFinish} options={options(product.finishes)} /> : null}
          <Toggle label="Two-sided" hint={product.doubleSidedPercent ? `Printing on the back, +${product.doubleSidedPercent}%` : "Printing on the back"} checked={doubleSided} onChange={setDoubleSided} />
          <Toggle label="Proof first" hint="We email a proof for approval before printing" checked={proofRequired} onChange={setProofRequired} />
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="cfg-files">Artwork (PDF preferred, up to 20 MB each)</Label>
            <label htmlFor="cfg-files" className={`flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-400 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-100 ${uploading ? "pointer-events-none opacity-60" : ""}`}>
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}{uploading || "Choose files"}
            </label>
            <input id="cfg-files" type="file" multiple accept={FILE_TYPES} className="sr-only" disabled={Boolean(uploading)} onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
            {files.length ? <ul className="grid gap-1">{files.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm"><span className="min-w-0 truncate"><Paperclip className="mr-1 inline h-3.5 w-3.5" />{f.name} <span className="text-slate-500">· {fileSize(f.size)}</span></span>
                <button type="button" aria-label={`Remove ${f.name}`} className="grid h-9 w-9 flex-none place-items-center rounded-lg border hover:bg-slate-50" onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))}><X className="h-4 w-4" /></button></li>))}</ul> : <p className="text-xs text-slate-500">No file yet. You can order without one for a repeat job, or send it later.</p>}
            {uploadError ? <Notice tone="error">{uploadError}</Notice> : null}
          </div>
          <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="cfg-notes">Notes for this item (optional)</Label><Textarea id="cfg-notes" rows={2} className="rounded-2xl text-base" maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What changed since last time, trim, folding…" /></div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-4">
          <div className="text-sm text-slate-600">Price <span className="text-lg font-semibold text-slate-900">{usd(price)}</span>{price === null ? <span className="block text-xs">Not on the price list — Shulman will confirm.</span> : null}</div>
          <div className="flex gap-2">
            <Button variant="outline" className="h-11 rounded-2xl" onClick={onClose}>Cancel</Button>
            <Button className="h-11 rounded-2xl" disabled={Boolean(uploading)} onClick={() => onAdd({ key: newId(), productId: product.id, name: product.name, quantity, size, stock, finish, doubleSided, proofRequired, notes, price, files })}><ShoppingCart className="mr-2 h-4 w-4" />Add to order</Button>
          </div>
        </div>
      </motion.div>
    </motion.div>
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
function OrdersTab({ orders, catalog, onReorder, onChanged }: { orders: Order[] | null; catalog: Catalog; onReorder: (lines: CartLine[]) => void; onChanged: () => Promise<void> }) {
  if (!orders) return <p className="text-sm text-slate-500">Loading your orders…</p>;
  if (!orders.length) return <Card className="rounded-2xl"><CardContent className="p-6 text-sm text-slate-500">No orders yet. When you place one it appears here with its status.</CardContent></Card>;
  return (
    <div className="grid gap-4">
      {orders.map((order) => {
        const stage = stageIndex(order.status), waiting = order.status === "Waiting for proof approval";
        const reorder = order.lines.flatMap((line) => {
          const product = catalog.products.find((p) => p.id === line.productId);
          if (!product || !product.sizes.includes(line.size) || !product.quantities.includes(line.quantity)) return [];
          return [{ key: newId(), productId: line.productId, name: product.name, quantity: line.quantity, size: line.size, stock: line.stock, finish: line.finish, doubleSided: line.doubleSided, proofRequired: line.proofRequired, notes: "", price: priceLine(product, line), files: line.files || [] }];
        });
        return (
          <Card key={order.id} className="rounded-2xl">
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><CardTitle className="flex items-center gap-2 text-base"><History className="h-4 w-4" />{order.id}{order.rush ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Rush</span> : null}</CardTitle>
                  <CardDescription>{day(order.createdAt)} · {order.orderedBy} · <MapPin className="inline h-3.5 w-3.5" /> {order.location.name}{order.po ? ` · PO ${order.po}` : ""}</CardDescription></div>
                <span className={`rounded-full px-3 py-1 text-sm font-semibold ${order.complete ? "bg-emerald-100 text-emerald-800" : waiting ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}`}>{order.status}</span>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 p-4">
              <ol className="grid grid-cols-4 gap-1 text-center text-xs" aria-label={`Progress: ${order.status}`}>
                {STAGES.map((name, i) => <li key={name}><div className={`h-1.5 rounded-full ${i <= stage ? "bg-slate-900" : "bg-slate-200"}`} /><div className={`mt-1 ${i <= stage ? "font-semibold text-slate-900" : "text-slate-400"}`}>{name}</div></li>)}
              </ol>
              {waiting && !order.lines.some((l) => l.proof && !l.proof.decision) ? <Notice tone="info">{order.lines.some((l) => l.proof?.decision === "changes") ? "Shulman is working on the changes you asked for. A new proof will appear here." : "Shulman is preparing your proof. It will appear here for approval."}</Notice> : null}
              <ul className="grid gap-2">
                {order.lines.map((line, i) => (
                  <li key={i} className="rounded-xl border p-3 text-sm leading-snug">
                    <div className="flex flex-wrap justify-between gap-2"><span className="font-medium">{line.quantity.toLocaleString()} × {line.name}</span><span className="font-semibold">{usd(line.price)}</span></div>
                    <div className="text-slate-500">{[line.size, line.stock, line.finish && !/^none$/i.test(line.finish) ? line.finish : "", line.doubleSided ? "Two-sided" : ""].filter(Boolean).join(" · ")}</div>
                    {line.files?.length ? <div className="text-slate-500"><Paperclip className="mr-1 inline h-3.5 w-3.5" />{line.files.map((f) => f.name).join(", ")}</div> : null}
                    {line.proof ? <ProofBox orderId={order.id} item={i + 1} proof={line.proof} onChanged={onChanged} /> : null}
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600"><span>{line.status}</span>
                      {line.tracking ? <a className="inline-flex items-center gap-1 font-medium text-slate-900 underline" href={trackingUrl(line.tracking)} target="_blank" rel="noopener"><Truck className="h-3.5 w-3.5" />Track {line.tracking}</a> : null}
                      {line.receivedBy ? <span>Received by {line.receivedBy}</span> : null}</div>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
                <div className="text-sm text-slate-600">Total <span className="text-base font-semibold text-slate-900">{usd(order.totals.total)}</span>{order.neededBy ? ` · needed by ${order.neededBy}` : ""}</div>
                <div className="flex flex-wrap gap-2">
                  {order.complete && order.totals.priced ? <a className="inline-flex h-10 items-center rounded-2xl border border-slate-300 bg-white px-4 text-sm font-medium hover:bg-slate-50" href={api.invoiceUrl(order.id)} target="_blank" rel="noopener"><FileText className="mr-2 h-4 w-4" />Invoice{order.invoiceNo ? ` ${order.invoiceNo}` : ""}</a> : null}
                  {reorder.length ? <Button variant="outline" className="h-10 rounded-2xl" onClick={() => onReorder(reorder)}><RotateCcw className="mr-2 h-4 w-4" />Order again</Button> : null}
                </div>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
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
