import { useState } from "react"
import { Link } from "react-router-dom"
import { CopyButton } from "./widgets.tsx"
import { useI18n } from "../lib/i18n.tsx"
import { generateKeypair, inspectMemo, inspectPublicKey, type GeneratedKeypair, type MemoInspection, type PublicKeyCheck } from "../lib/offlineKeys.ts"
import { cleanError, linkClass } from "../lib/utils.ts"

const INPUT = "h-10 w-full rounded-md border border-line bg-card px-3 font-mono text-sm"
const BTN = "h-10 rounded-md bg-link px-4 text-sm font-medium text-white disabled:opacity-60"
const CARD = "rounded-xl border border-line bg-card"

export function CryptoTab() {
  const { t } = useI18n()
  return (
    <div className="grid gap-4">
      <p className="text-xs text-muted">{t("These checks run entirely in this browser. Nothing typed here is sent to a node.")} <Link className={linkClass} to="/key">{t("Public key lookup")}</Link> · <Link className={linkClass} to="/docs">{t("BitShares technical docs")}</Link></p>
      <KeyValidator />
      <KeyGenerator />
      <MemoInspector />
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap gap-2 text-sm">
      <span className="w-44 shrink-0 text-muted">{label}</span>
      <span className="min-w-0 break-all font-mono text-xs">{value || "—"}</span>
    </div>
  )
}

function KeyValidator() {
  const { t } = useI18n()
  const [value, setValue] = useState("")
  const [result, setResult] = useState<PublicKeyCheck | null>(null)
  return (
    <section className={CARD + " p-4"}>
      <h2 className="mb-2 text-base font-semibold">{t("Public key validator")}</h2>
      <div className="flex flex-wrap gap-2">
        <input className={INPUT + " max-w-xl"} value={value} onChange={(e) => setValue(e.target.value)} placeholder="BTS…" spellCheck={false} autoCapitalize="off" aria-label={t("Public key")} />
        <button type="button" className={BTN} onClick={() => setResult(inspectPublicKey(value))}>{t("Validate")}</button>
      </div>
      {result ? (
        <div className="mt-3 space-y-1">
          <p className={result.valid ? "text-sm font-medium text-success" : "text-sm font-medium text-danger"}>{result.valid ? t("Valid public key") : t("Invalid public key")}</p>
          <Row label={t("Prefix")} value={result.prefix + (result.knownPrefix ? "" : " (?)")} />
          <Row label={t("Decoded bytes")} value={String(result.decodedBytes)} />
          <Row label={t("Raw public key")} value={result.publicKeyHex} />
          <Row label={t("Point prefix")} value={result.pointPrefix} />
          <Row label={t("Checksum (RIPEMD-160)")} value={`${result.checksumActual} / ${result.checksumExpected}`} />
          <Row label={t("Checksum valid")} value={result.checksumOk ? t("Yes") : t("No")} />
          {result.problems.map((problem) => <p key={problem} className="text-xs text-danger">{t(problem)}</p>)}
          {result.publicKeyHex ? <Link className={linkClass + " text-sm"} to={`/key/${encodeURIComponent(result.input)}`}>{t("Open key lookup")}</Link> : null}
        </div>
      ) : null}
    </section>
  )
}

function KeyGenerator() {
  const { t } = useI18n()
  const [pair, setPair] = useState<GeneratedKeypair | null>(null)
  const [error, setError] = useState<string | null>(null)
  async function run() {
    setError(null)
    try {
      setPair(await generateKeypair())
    } catch (err) {
      setError(cleanError(err))
    }
  }
  return (
    <section className={CARD + " p-4"}>
      <h2 className="mb-2 text-base font-semibold">{t("Testnet / scratch keypair generator")}</h2>
      <p className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40">{t("For testing and development only. Do not fund keys generated in a browser page. The key is created locally with crypto.getRandomValues and is never sent over the network.")}</p>
      <button type="button" className={BTN} onClick={() => void run()}>{t("Generate test keypair")}</button>
      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
      {pair ? (
        <div className="mt-3 space-y-2">
          <Secret label={t("WIF private key")} value={pair.wif} />
          <Secret label={t("Private key hex")} value={pair.privateKeyHex} />
          <Secret label={t("Compressed public key")} value={pair.publicKeyHex} />
          <Secret label="BTS" value={pair.bts} />
          <Secret label="TEST" value={pair.test} />
        </div>
      ) : null}
    </section>
  )
}

function Secret({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
      <span className="w-44 shrink-0 text-muted">{label}</span>
      <span className="min-w-0 break-all font-mono text-xs">{value}</span>
      <CopyButton value={value} />
    </div>
  )
}

function MemoInspector() {
  const { t } = useI18n()
  const [value, setValue] = useState("")
  const [result, setResult] = useState<MemoInspection | null>(null)
  const [error, setError] = useState<string | null>(null)
  function run() {
    setError(null)
    try {
      setResult(inspectMemo(value))
    } catch (err) {
      setResult(null)
      setError(cleanError(err))
    }
  }
  return (
    <section className={CARD + " p-4"}>
      <h2 className="mb-2 text-base font-semibold">{t("Memo data inspector")}</h2>
      <textarea className="min-h-28 w-full rounded-md border border-line bg-card p-3 font-mono text-xs" value={value} onChange={(e) => setValue(e.target.value)} spellCheck={false} aria-label={t("Memo JSON")} placeholder='{"from":"BTS…","to":"BTS…","nonce":"…","message":"…"}' />
      <button type="button" className={BTN + " mt-2"} onClick={run}>{t("Inspect memo")}</button>
      {error ? <p className="mt-2 text-sm text-danger">{t(error)}</p> : null}
      {result ? (
        <div className="mt-3 space-y-1">
          <Row label="from" value={result.from} />
          <Row label="to" value={result.to} />
          <Row label={t("Nonce (uint64)")} value={result.nonce} />
          <Row label={t("Ciphertext bytes")} value={String(result.cipherBytes)} />
          <Row label={t("Sender key valid")} value={result.fromCheck ? (result.fromCheck.valid ? t("Yes") : t("No")) : "—"} />
          <Row label={t("Recipient key valid")} value={result.toCheck ? (result.toCheck.valid ? t("Yes") : t("No")) : "—"} />
          {result.problems.map((problem) => <p key={problem} className="text-xs text-danger">{t(problem)}</p>)}
        </div>
      ) : null}
      <p className="mt-3 text-xs leading-relaxed text-muted">
        {t("A BitShares memo is encrypted with AES-256-CBC. The sender and recipient memo keys derive a shared secret with ECDH; SHA-512 of that secret plus the nonce gives the AES key and IV. The first bytes of the plaintext are a checksum, so the ciphertext is longer than the message and padded to 16-byte blocks. Memos add a price_per_kbyte fee for their size.")}
        {" "}<Link className={linkClass} to="/docs">{t("BitShares technical docs")}</Link>
      </p>
    </section>
  )
}
