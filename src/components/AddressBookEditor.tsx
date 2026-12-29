import { useState } from "react"
import { Link } from "react-router-dom"
import { ADDRESS_BOOK_COLORS, findAddressBookEntry, removeAddressBookEntry, saveAddressBookEntry, type AddressBookColor } from "../lib/addressBook.ts"
import { useI18n } from "../lib/i18n.tsx"
import { useAddressBook } from "./AddressBookPill.tsx"

/** Inline address-book label editor on the account page. */
export function AddressBookEditor({ id, name }: { id: string; name: string }) {
  const { t } = useI18n()
  useAddressBook()
  const entry = findAddressBookEntry(id, name)
  const [open, setOpen] = useState(false)
  const [label, setLabel] = useState(entry?.label ?? "")
  const [color, setColor] = useState<AddressBookColor>(entry?.color ?? "slate")
  if (!open) {
    return (
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          className="rounded-md border border-line px-2 py-1 text-muted hover:border-link hover:text-link"
          data-ab-edit=""
          onClick={() => {
            setLabel(entry?.label ?? "")
            setColor(entry?.color ?? "slate")
            setOpen(true)
          }}
        >
          {entry ? t("Edit address book label") : t("Add address book label")}
        </button>
        {entry ? <span className="text-muted">{t("Address book")}: {entry.label}</span> : null}
      </div>
    )
  }
  return (
    <form
      className="mb-3 flex max-w-xl flex-wrap items-end gap-2 rounded-lg border border-line bg-card p-3"
      data-ab-editor=""
      onSubmit={(event) => {
        event.preventDefault()
        if (label.trim()) saveAddressBookEntry({ ref: id, id, name, label, color })
        setOpen(false)
      }}
    >
      <label className="text-sm">
        <div className="mb-1 text-xs text-muted">{t("Private label")}</div>
        <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} autoFocus className="h-8 w-52 rounded-md border border-line bg-page px-2 text-sm" data-ab-inline-label="" />
      </label>
      <select value={color} onChange={(e) => setColor(e.target.value as AddressBookColor)} className="h-8 rounded-md border border-line bg-page px-2 text-sm" aria-label={t("Color")}>
        {ADDRESS_BOOK_COLORS.map((c) => <option key={c} value={c}>{t(c)}</option>)}
      </select>
      <button type="submit" className="h-8 rounded-md bg-link px-3 text-xs font-medium text-white" data-ab-inline-save="">{t("Save")}</button>
      {entry ? (
        <button type="button" className="h-8 rounded-md px-2 text-xs text-danger hover:underline" onClick={() => { removeAddressBookEntry(entry.key); setOpen(false) }}>{t("Delete")}</button>
      ) : null}
      <button type="button" className="h-8 rounded-md px-2 text-xs text-muted" onClick={() => setOpen(false)}>{t("Cancel")}</button>
      <Link to="/watchlist?tab=address-book" className="ms-auto text-xs text-link hover:underline">{t("Address book")}</Link>
    </form>
  )
}
