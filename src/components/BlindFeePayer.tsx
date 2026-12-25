import { AccountLink } from "./widgets.tsx"
import { useI18n } from "../lib/i18n.tsx"

export const BLIND_FEE_HINT = "Paid from the confidential inputs through temp-account (1.2.4); temp-account's own balance does not change."

/** Confidential transfers (blind_transfer, transfer_from_blind) are recorded under temp-account, which does not pay the fee. */
export function isBlindFeeOp(op: { type: number }): boolean {
  return op.type === 40 || op.type === 41
}

export function BlindFeePayerValue({ op }: { op: { type: number; feePayer: string } }) {
  const { t } = useI18n()
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <AccountLink id={op.feePayer} />
      {isBlindFeeOp(op) ? <span className="text-xs text-muted">{t(BLIND_FEE_HINT)}</span> : null}
    </span>
  )
}
