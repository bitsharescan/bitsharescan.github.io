import { useSyncExternalStore } from "react"
import { ADDRESS_BOOK_PILL, findAddressBookEntry, getAddressBook, subscribeAddressBook } from "../lib/addressBook.ts"
import { useI18n } from "../lib/i18n.tsx"

export function useAddressBook() {
  return useSyncExternalStore(subscribeAddressBook, getAddressBook, getAddressBook)
}

/** Compact private label shown next to an account link when the user saved one in the local address book. */
export function AddressBookPill({ id, name }: { id?: string | null; name?: string | null }) {
  const { t } = useI18n()
  useAddressBook()
  const entry = findAddressBookEntry(id, name && name !== id ? name : null)
  if (!entry) return null
  return (
    <span
      className={`inline-block max-w-[9rem] truncate rounded-full px-1.5 py-0.5 text-[10px] font-medium leading-none ${ADDRESS_BOOK_PILL[entry.color]}`}
      title={`${t("Address book")}: ${entry.label}`}
      data-address-book-pill=""
    >
      {entry.label}
    </span>
  )
}
