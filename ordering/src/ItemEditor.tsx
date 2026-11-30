import { useEffect, useRef, useState, type FormEvent } from "react";
import { Loader2, Paperclip, Upload, X } from "lucide-react";
import { Button } from "@/components/ui";
import { api, FILE_TYPES, fileSize, MAX_LINE_FILES, priceLine, uploadFile, usd, type ArtworkMode, type CartLine, type UploadedFile } from "./api";
import { CheckOption, Choice, field, Notice } from "./order-controls";
import { lineIsReady, newId, type CatalogChoice } from "./order-draft";

const choices = (values: string[]) => values.map((value) => ({ value, label: value }));

export default function ItemEditor({ product, listing, original, onClose, onSave }: CatalogChoice & {
  original?: CartLine; onClose: () => void; onSave: (item: CartLine) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [size, setSize] = useState(original?.size ?? product.sizes[0]);
  const [quantity, setQuantity] = useState(original?.quantity ?? product.quantities[0]);
  const [stock, setStock] = useState(original?.stock ?? product.stocks[0] ?? "");
  const [finish, setFinish] = useState(original?.finish ?? product.finishes[0] ?? "");
  const [title, setTitle] = useState(original?.title || "");
  const [doubleSided, setDoubleSided] = useState(original?.doubleSided ?? false);
  const [proofRequired, setProofRequired] = useState(original?.proofRequired ?? true);
  const [notes, setNotes] = useState(original?.notes || "");
  const [artworkMode, setArtworkMode] = useState<ArtworkMode>(original?.artworkMode ?? (listing?.artwork.length ? "catalog" : "attached"));
  const [newFiles, setNewFiles] = useState<UploadedFile[]>(original?.artworkMode === "attached" ? original.files : []);
  const [uploading, setUploading] = useState("");
  const [error, setError] = useState("");
  const priorFiles = original?.previousFiles || [];
  const reorderFrom = original?.reorderFrom;
  const savedFiles = listing?.artwork || [];
  const files = { previous: priorFiles, attached: newFiles, catalog: savedFiles, later: [] }[artworkMode];
  const draft = {
    key: original?.key || "", productId: product.id, catalogItemId: listing?.id, name: listing?.name || product.name, title: title.trim(),
    size, quantity, stock, finish, doubleSided, proofRequired, notes: notes.trim(), artworkMode,
    reorderFrom, files, previousFiles: original?.previousFiles, price: priceLine(product, { size, quantity, stock, finish, doubleSided }),
  };
  const valid = lineIsReady(draft, product, listing);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const remaining = MAX_LINE_FILES - newFiles.length;
    setError(list.length > remaining ? `Attach up to ${MAX_LINE_FILES} files per item.` : "");
    try {
      for (const file of Array.from(list).slice(0, remaining)) {
        setUploading(`Uploading ${file.name}…`);
        const saved = await uploadFile(file, (progress) => setUploading(`Uploading ${file.name} · ${progress}%`));
        setNewFiles((previous) => [...previous, saved]);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The upload failed. Try again.");
    } finally {
      setUploading("");
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (!valid) {
      setError(artworkMode === "attached" && !files.length ? "Attach an artwork file or choose to send artwork later." : "Choose the size, quantity, and available print options.");
      return;
    }
    onSave({ ...draft, key: draft.key || newId() });
  }

  return (
    <dialog ref={dialog} className="portal-dialog" aria-labelledby="item-editor-heading"
      onCancel={(event) => { event.preventDefault(); if (!uploading) onClose(); }}>
      <form onSubmit={save} className="portal-dialog-form">
        <header className="portal-dialog-header">
          <div>
            <h2 id="item-editor-heading">{original ? "Edit " : ""}{draft.name}</h2>
            {reorderFrom ? <p>Reordering {reorderFrom.orderId}, item {reorderFrom.line}</p> : null}
          </div>
          <button type="button" className="portal-icon-button" aria-label="Close item editor" disabled={Boolean(uploading)} onClick={onClose}><X size={19} /></button>
        </header>
        <fieldset className="portal-dialog-fields" disabled={Boolean(uploading)}>
          {listing?.thumbnailId ? <a className="portal-item-thumbnail portal-span-two" href={api.thumbnailUrl(listing)} target="_blank" rel="noopener">
            <img src={api.thumbnailUrl(listing)} alt={`${listing.name} preview`} width={112} height={112} /> <span>View larger</span>
          </a> : null}
          <div className="portal-field-group portal-span-two">
            <label htmlFor="item-title">{listing ? "Item reference" : "Item name"} <span>optional</span></label>
            <input id="item-title" className={field} maxLength={100} value={title} onChange={(event) => setTitle(event.target.value)} placeholder={listing ? "Example: December reprint" : "Example: Winter dinner menu"} />
          </div>
          <Choice id="item-size" label="Finished size" value={size} onChange={setSize} options={choices(product.sizes)} placeholder="Choose a size" required />
          <Choice id="item-quantity" label="Quantity" value={quantity ? String(quantity) : ""} onChange={(value) => setQuantity(Number(value))}
            options={product.quantities.map((value) => ({ value: String(value), label: value.toLocaleString() }))} placeholder="Choose a quantity" required />
          {product.stocks.length ? <Choice id="item-stock" label="Paper or material" value={stock} onChange={setStock} options={choices(product.stocks)} placeholder="Choose a material" required /> : null}
          {product.finishes.length ? <Choice id="item-finish" label="Finish" value={finish} onChange={setFinish} options={choices(product.finishes)} placeholder="Choose a finish" required /> : null}
          <CheckOption label="Two-sided printing" hint={product.doubleSidedPercent ? `Adds ${product.doubleSidedPercent}%` : "Print on both sides"} checked={doubleSided} onChange={setDoubleSided} />
          <CheckOption label="Proof before printing" hint="Approve your proof in My orders" checked={proofRequired} onChange={setProofRequired} />

          <fieldset className="portal-artwork portal-span-two">
            <legend>Artwork</legend>
            <div className="portal-segmented">
              {reorderFrom ? <label><input type="radio" name="artwork" checked={artworkMode === "previous"} onChange={() => { setArtworkMode("previous"); setError(""); }} />Reuse previous artwork</label> : null}
              {savedFiles.length ? <label><input type="radio" name="artwork" checked={artworkMode === "catalog"} onChange={() => { setArtworkMode("catalog"); setError(""); }} />Use restaurant artwork</label> : null}
              <label><input type="radio" name="artwork" checked={artworkMode === "attached"} onChange={() => { setArtworkMode("attached"); setError(""); }} />Attach files</label>
              <label><input type="radio" name="artwork" checked={artworkMode === "later"} onChange={() => { setArtworkMode("later"); setError(""); }} />Send later</label>
            </div>
            {artworkMode === "attached" ? (
              <>
                <label htmlFor="item-files" className="portal-upload">
                  {uploading ? <Loader2 className="animate-spin" size={18} /> : <Upload size={18} />}
                  <span>{uploading || "Choose artwork files"}<small>PDF preferred. Up to 5 files, 20 MB each.</small></span>
                  <input id="item-files" type="file" multiple accept={FILE_TYPES} disabled={Boolean(uploading) || newFiles.length >= MAX_LINE_FILES}
                    onChange={(event) => { void addFiles(event.target.files); event.target.value = ""; }} />
                </label>
              </>
            ) : null}
            {artworkMode === "previous" && !files.length ? <p>Shulman will look for the production file from the previous order.</p> : null}
            {artworkMode === "later" ? <p>Send artwork to your Shulman contact with the new order number once you have it.</p> : null}
            {files.length ? <ul className="portal-file-list">{files.map((file) => (
              <li key={file.id}><Paperclip size={16} /><span>{file.name} <small>{fileSize(file.size)}</small></span>
                {artworkMode === "attached" ? <button type="button" className="portal-icon-button" aria-label={`Remove ${file.name}`}
                  disabled={Boolean(uploading)} onClick={() => setNewFiles((previous) => previous.filter(({ id }) => id !== file.id))}><X size={16} /></button> : null}
              </li>
            ))}</ul> : null}
          </fieldset>
          <div className="portal-field-group portal-span-two">
            <label htmlFor="item-notes">Print instructions <span>optional</span></label>
            <textarea id="item-notes" className={field} rows={2} maxLength={1000} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Example: Bundle the menus in packs of 25" />
          </div>
          {error ? <div className="portal-span-two"><Notice tone="error">{error}</Notice></div> : null}
        </fieldset>
        <footer className="portal-dialog-footer">
          <div className="portal-item-price"><small>Item total</small><strong>{usd(draft.price)}</strong></div>
          <Button type="submit" disabled={Boolean(uploading)} className="portal-button">{original ? "Save item" : "Add to order"}</Button>
        </footer>
      </form>
    </dialog>
  );
}
