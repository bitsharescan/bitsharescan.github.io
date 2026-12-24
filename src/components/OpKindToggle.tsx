import type { OpKind } from "../lib/ops.ts"
import { useI18n } from "../lib/i18n.tsx"

const OPTIONS: Array<{ value: OpKind; label: string }> = [
  { value: "all", label: "All" },
  { value: "real", label: "Real operations" },
  { value: "virtual", label: "Virtual operations" },
]

/** Segmented 「全部 / 真实操作 / 虚拟操作」 switch for history lists. */
export function OpKindToggle({ value, onChange }: { value: OpKind; onChange: (kind: OpKind) => void }) {
  const { t } = useI18n()
  return (
    <div className="inline-flex h-9 max-w-full items-center rounded-lg border border-line bg-canvas p-0.5" role="group" aria-label={t("Operation kind")} data-op-kind={value}>
      {OPTIONS.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => {
              if (!active) onChange(option.value)
            }}
            className={`h-full whitespace-nowrap rounded-md px-2 text-xs font-medium sm:px-3 sm:text-sm ${active ? "bg-card text-link shadow-sm ring-1 ring-line" : "text-muted hover:text-ink"}`}
          >
            {t(option.label)}
          </button>
        )
      })}
    </div>
  )
}
