import { useParams } from "react-router-dom"
import { coreSymbol } from "../lib/network.ts"
import { AccountLink, Crumbs, ErrorBox, KeyValue, LoadingBlock, Panel } from "../components/widgets.tsx"
import { FormatTime, TimeDetail } from "../components/Now.tsx"
import { fetchTicket, lockInfo } from "../lib/defi.ts"
import { peekAsset } from "../lib/directory.ts"
import { formatRaw, isNeverTime } from "../lib/format.ts"
import { useI18n } from "../lib/i18n.tsx"
import { useQuery, useTitle } from "../hooks/useQuery.ts"
import { fetchRawObject, RawJsonButton } from "../components/RawJsonButton.tsx"

export default function TicketDetail() {
  const { id = "" } = useParams()
  const ticketId = decodeURIComponent(id)
  const { t } = useI18n()
  useTitle(ticketId)
  const query = useQuery(async () => {
    const ticket = await fetchTicket(ticketId)
    if (!ticket) throw new Error(`Ticket ${ticketId} was not found.`)
    return ticket
  }, [ticketId])
  const ticket = query.data
  const current = lockInfo(ticket?.current_type)
  const target = lockInfo(ticket?.target_type)
  const asset = peekAsset(ticket?.amount?.asset_id)

  return (
    <div>
      <Crumbs items={[{ label: "Home", to: "/" }, { label: "Locking", to: "/locking" }, { label: ticketId }]} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="font-mono text-2xl font-semibold">{ticketId}</h1>
        {ticket ? (
          <RawJsonButton
            filename={`ticket-${ticketId}.json`}
            title={ticketId}
            load={async () => {
              const object = await fetchRawObject(ticketId)
              if (!object) throw new Error(t("The node did not return this object."))
              return { data: object, label: `get_objects ["${ticketId}"]` }
            }}
          />
        ) : null}
      </div>
      {query.loading ? <LoadingBlock /> : null}
      {query.error ? <ErrorBox message={query.error} onRetry={query.reload} /> : null}
      {ticket ? (
        <Panel title="Ticket">
          <KeyValue rows={[
            { label: "Account", value: <AccountLink id={ticket.account} /> },
            { label: "Amount", value: `${formatRaw(ticket.amount?.amount, asset?.precision ?? 5)} ${asset?.symbol ?? coreSymbol()}` },
            { label: "Current lock", value: `${current.label} · ${t("{power} voting power", { power: current.power })}` },
            { label: "Target lock", value: target.label },
            { label: "Voting power", value: `${formatRaw(ticket.value, 5)} ${coreSymbol()}` },
            { label: "Status", value: ticket.status === "stable" ? t("Stable") : t(ticket.status) },
            { label: "Next auto update", value: isNeverTime(ticket.next_auto_update_time) ? t("Never") : <TimeDetail time={ticket.next_auto_update_time} /> },
            { label: "Next downgrade", value: isNeverTime(ticket.next_type_downgrade_time) ? t("Never") : <FormatTime time={ticket.next_type_downgrade_time} /> },
          ]} />
        </Panel>
      ) : null}
    </div>
  )
}
