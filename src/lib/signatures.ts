import { resolveAccounts } from "./directory.ts"
import { addressPrefix, currentNetwork, networkInfo } from "./network.ts"
import { db } from "./node.ts"
import type { UnsignedTxLike } from "./txid.ts"

/**
 * Who signed a transaction, computed in the browser from the node alone (no operation index / Elasticsearch).
 *
 * The public key behind each signature is recovered mathematically from the compact recoverable signature and the
 * digest SHA-256(chain_id || unsigned transaction). That key is the key that actually signed, whatever the account
 * did with its keys afterwards. The account names shown next to it come from get_key_references and describe the
 * current on-chain bindings, so they can be missing or different if an account rotated its key later.
 */

export type SignerRole = "owner" | "active" | "memo"

export type SignerAccount = { id: string; name: string; roles: SignerRole[] }

export type SignatureSigner = {
  signature: string
  /** Recovered public key in BTS... / TEST... form, or null if the signature could not be recovered. */
  publicKey: string | null
  /** Accounts that currently list this key in owner, active or memo. */
  accounts: SignerAccount[]
}

export type TxSigners = {
  signatures: SignatureSigner[]
  /** False when the node did not answer get_key_references (for example a node without the account_by_key index). */
  accountsLookedUp: boolean
}

type SignedTxLike = UnsignedTxLike & { signatures?: string[] }

// ---------------------------------------------------------------- hex helpers

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

function bytesToBig(bytes: Uint8Array): bigint {
  let n = 0n
  for (const b of bytes) n = (n << 8n) | BigInt(b)
  return n
}

/** Canonical unsigned serialization of a transaction, as returned by the node (signatures are not included). */
export async function getUnsignedTxHex(tx: UnsignedTxLike | null | undefined): Promise<string | null> {
  if (!tx || !Array.isArray(tx.operations)) return null
  try {
    const unsigned = {
      ref_block_num: tx.ref_block_num,
      ref_block_prefix: tx.ref_block_prefix,
      expiration: tx.expiration,
      operations: tx.operations,
      extensions: tx.extensions ?? [],
      signatures: [],
    }
    const hex = await db<string>("get_transaction_hex_without_sig", [unsigned])
    return typeof hex === "string" && /^(?:[0-9a-fA-F]{2})+$/.test(hex) ? hex : null
  } catch {
    return null
  }
}

const chainIds = new Map<string, Promise<string>>()

function chainId(): Promise<string> {
  const net = currentNetwork()
  let pending = chainIds.get(net)
  if (!pending) {
    pending = db<string>("get_chain_id", [])
      .then((id) => (typeof id === "string" && /^[0-9a-fA-F]{64}$/.test(id) ? id.toLowerCase() : networkInfo().chainId))
      .catch(() => networkInfo().chainId)
    chainIds.set(net, pending)
  }
  return pending
}

// ---------------------------------------------------------------- secp256k1

const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n
const G = {
  x: 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n,
  y: 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n,
}

type Point = { x: bigint; y: bigint } | null

function mod(a: bigint, m: bigint): bigint {
  const r = a % m
  return r >= 0n ? r : r + m
}

function modPow(base: bigint, exp: bigint, m: bigint): bigint {
  let result = 1n
  let b = mod(base, m)
  let e = exp
  while (e > 0n) {
    if (e & 1n) result = (result * b) % m
    b = (b * b) % m
    e >>= 1n
  }
  return result
}

/** Modular inverse via the extended Euclidean algorithm. */
function modInv(a: bigint, m: bigint): bigint {
  let [old_r, r] = [mod(a, m), m]
  let [old_s, s] = [1n, 0n]
  while (r !== 0n) {
    const q = old_r / r
    ;[old_r, r] = [r, old_r - q * r]
    ;[old_s, s] = [s, old_s - q * s]
  }
  if (old_r !== 1n) throw new Error("not invertible")
  return mod(old_s, m)
}

function addPoints(a: Point, b: Point): Point {
  if (!a) return b
  if (!b) return a
  if (a.x === b.x) {
    if (mod(a.y + b.y, P) === 0n) return null
    const l = mod(3n * a.x * a.x * modInv(2n * a.y, P), P)
    const x = mod(l * l - 2n * a.x, P)
    return { x, y: mod(l * (a.x - x) - a.y, P) }
  }
  const l = mod((b.y - a.y) * modInv(b.x - a.x, P), P)
  const x = mod(l * l - a.x - b.x, P)
  return { x, y: mod(l * (a.x - x) - a.y, P) }
}

function mulPoint(k: bigint, point: Point): Point {
  let result: Point = null
  let addend = point
  let n = k
  while (n > 0n) {
    if (n & 1n) result = addPoints(result, addend)
    addend = addPoints(addend, addend)
    n >>= 1n
  }
  return result
}

/** Recover the 33-byte compressed public key from a 65-byte compact signature and a 32-byte digest. */
export function recoverCompressedKey(signature: Uint8Array, digest: Uint8Array): Uint8Array | null {
  if (signature.length !== 65 || digest.length !== 32) return null
  const header = signature[0]!
  if (header < 27 || header > 34) return null
  const recId = (header - 27) & 3
  const r = bytesToBig(signature.subarray(1, 33))
  const s = bytesToBig(signature.subarray(33, 65))
  if (r < 1n || r >= N || s < 1n || s >= N) return null
  const x = r + BigInt(recId >> 1) * N
  if (x >= P) return null
  // y^2 = x^3 + 7; p = 3 (mod 4), so the square root is a^((p+1)/4).
  const alpha = mod(x * x * x + 7n, P)
  let y = modPow(alpha, (P + 1n) / 4n, P)
  if (mod(y * y, P) !== alpha) return null
  if ((y & 1n) !== BigInt(recId & 1)) y = P - y
  const R: Point = { x, y }
  const z = bytesToBig(digest)
  const rInv = modInv(r, N)
  const u1 = mod(-z * rInv, N)
  const u2 = mod(s * rInv, N)
  const Q = addPoints(mulPoint(u1, G), mulPoint(u2, R))
  if (!Q) return null
  const out = new Uint8Array(33)
  out[0] = (Q.y & 1n) === 1n ? 3 : 2
  let qx = Q.x
  for (let i = 32; i >= 1; i--) {
    out[i] = Number(qx & 0xffn)
    qx >>= 8n
  }
  return out
}

// ---------------------------------------------------------------- RIPEMD-160

const RL = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 7, 4, 13, 1, 10, 6, 15, 3, 12, 0, 9, 5, 2, 14, 11, 8,
  3, 10, 14, 4, 9, 15, 8, 1, 2, 7, 0, 6, 13, 11, 5, 12, 1, 9, 11, 10, 0, 8, 12, 4, 13, 3, 7, 15, 14, 5, 6, 2,
  4, 0, 5, 9, 7, 12, 2, 10, 14, 1, 3, 8, 11, 6, 15, 13,
]
const RR = [
  5, 14, 7, 0, 9, 2, 11, 4, 13, 6, 15, 8, 1, 10, 3, 12, 6, 11, 3, 7, 0, 13, 5, 10, 14, 15, 8, 12, 4, 9, 1, 2,
  15, 5, 1, 3, 7, 14, 6, 9, 11, 8, 12, 2, 10, 0, 4, 13, 8, 6, 4, 1, 3, 11, 15, 0, 5, 12, 2, 13, 9, 7, 10, 14,
  12, 15, 10, 4, 1, 5, 8, 7, 6, 2, 13, 14, 0, 3, 9, 11,
]
const SL = [
  11, 14, 15, 12, 5, 8, 7, 9, 11, 13, 14, 15, 6, 7, 9, 8, 7, 6, 8, 13, 11, 9, 7, 15, 7, 12, 15, 9, 11, 7, 13, 12,
  11, 13, 6, 7, 14, 9, 13, 15, 14, 8, 13, 6, 5, 12, 7, 5, 11, 12, 14, 15, 14, 15, 9, 8, 9, 14, 5, 6, 8, 6, 5, 12,
  9, 15, 5, 11, 6, 8, 13, 12, 5, 12, 13, 14, 11, 8, 5, 6,
]
const SR = [
  8, 9, 9, 11, 13, 15, 15, 5, 7, 7, 8, 11, 14, 14, 12, 6, 9, 13, 15, 7, 12, 8, 9, 11, 7, 7, 12, 7, 6, 15, 13, 11,
  9, 7, 15, 11, 8, 6, 6, 14, 12, 13, 5, 14, 13, 13, 7, 5, 15, 5, 8, 11, 14, 14, 6, 14, 6, 9, 12, 9, 12, 5, 15, 8,
  8, 5, 12, 9, 12, 5, 14, 6, 8, 13, 6, 5, 15, 13, 11, 11,
]
const KL = [0x00000000, 0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xa953fd4e]
const KR = [0x50a28be6, 0x5c4dd124, 0x6d703ef3, 0x7a6d76e9, 0x00000000]

function rol(x: number, n: number): number {
  return ((x << n) | (x >>> (32 - n))) >>> 0
}

function f(j: number, x: number, y: number, z: number): number {
  if (j < 16) return x ^ y ^ z
  if (j < 32) return (x & y) | (~x & z)
  if (j < 48) return (x | ~y) ^ z
  if (j < 64) return (x & z) | (y & ~z)
  return x ^ (y | ~z)
}

export function ripemd160(message: Uint8Array): Uint8Array {
  const len = message.length
  const blocks = Math.floor((len + 8) / 64) + 1
  const words = new Uint32Array(blocks * 16)
  for (let i = 0; i < len; i++) words[i >> 2] = (words[i >> 2]! | (message[i]! << ((i & 3) * 8))) >>> 0
  words[len >> 2] = (words[len >> 2]! | (0x80 << ((len & 3) * 8))) >>> 0
  const bits = len * 8
  words[blocks * 16 - 2] = bits >>> 0
  words[blocks * 16 - 1] = Math.floor(bits / 0x100000000)

  let h0 = 0x67452301
  let h1 = 0xefcdab89
  let h2 = 0x98badcfe
  let h3 = 0x10325476
  let h4 = 0xc3d2e1f0

  for (let off = 0; off < words.length; off += 16) {
    let al = h0, bl = h1, cl = h2, dl = h3, el = h4
    let ar = h0, br = h1, cr = h2, dr = h3, er = h4
    for (let j = 0; j < 80; j++) {
      const round = Math.floor(j / 16)
      let t = rol((al + f(j, bl, cl, dl) + words[off + RL[j]!]! + KL[round]!) >>> 0, SL[j]!)
      t = (t + el) >>> 0
      al = el; el = dl; dl = rol(cl, 10); cl = bl; bl = t
      t = rol((ar + f(79 - j, br, cr, dr) + words[off + RR[j]!]! + KR[round]!) >>> 0, SR[j]!)
      t = (t + er) >>> 0
      ar = er; er = dr; dr = rol(cr, 10); cr = br; br = t
    }
    const t = (h1 + cl + dr) >>> 0
    h1 = (h2 + dl + er) >>> 0
    h2 = (h3 + el + ar) >>> 0
    h3 = (h4 + al + br) >>> 0
    h4 = (h0 + bl + cr) >>> 0
    h0 = t
  }

  const out = new Uint8Array(20)
  ;[h0, h1, h2, h3, h4].forEach((h, i) => {
    out[i * 4] = h & 0xff
    out[i * 4 + 1] = (h >>> 8) & 0xff
    out[i * 4 + 2] = (h >>> 16) & 0xff
    out[i * 4 + 3] = (h >>> 24) & 0xff
  })
  return out
}

// ---------------------------------------------------------------- Base58

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"

export function base58Encode(bytes: Uint8Array): string {
  let n = bytesToBig(bytes)
  let out = ""
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out
    n /= 58n
  }
  for (const b of bytes) {
    if (b !== 0) break
    out = "1" + out
  }
  return out
}

/** BitShares public key string: prefix + base58(compressed key + first 4 bytes of RIPEMD-160(compressed key)). */
export function encodePublicKey(compressed: Uint8Array, prefix = addressPrefix()): string {
  const checksum = ripemd160(compressed).subarray(0, 4)
  const payload = new Uint8Array(compressed.length + 4)
  payload.set(compressed)
  payload.set(checksum, compressed.length)
  return prefix + base58Encode(payload)
}

// ---------------------------------------------------------------- account matching

type Auth = { key_auths?: Array<[string, number]> }
type AccountRow = { id: string; name: string; owner?: Auth; active?: Auth; options?: { memo_key?: string } }

function rolesFor(account: AccountRow, key: string): SignerRole[] {
  const roles: SignerRole[] = []
  if (account.owner?.key_auths?.some(([k]) => k === key)) roles.push("owner")
  if (account.active?.key_auths?.some(([k]) => k === key)) roles.push("active")
  if (account.options?.memo_key === key) roles.push("memo")
  return roles
}

async function matchAccounts(keys: string[]): Promise<{ byKey: Map<string, SignerAccount[]>; ok: boolean }> {
  const byKey = new Map<string, SignerAccount[]>()
  const unique = [...new Set(keys)]
  if (!unique.length) return { byKey, ok: true }
  let refs: string[][]
  try {
    refs = (await db<string[][]>("get_key_references", [unique])) ?? []
  } catch {
    return { byKey, ok: false }
  }
  const ids = [...new Set(refs.flat().filter((id) => typeof id === "string"))]
  const accounts = new Map<string, AccountRow>()
  try {
    for (let i = 0; i < ids.length; i += 100) {
      const rows = (await db<Array<AccountRow | null>>("get_accounts", [ids.slice(i, i + 100)])) ?? []
      for (const row of rows) if (row?.id) accounts.set(row.id, row)
    }
  } catch {
    return { byKey, ok: false }
  }
  await resolveAccounts([...accounts.keys()]).catch(() => undefined)
  unique.forEach((key, index) => {
    const list: SignerAccount[] = []
    for (const id of new Set(refs[index] ?? [])) {
      const account = accounts.get(id)
      if (!account) continue
      list.push({ id: account.id, name: account.name, roles: rolesFor(account, key) })
    }
    byKey.set(key, list)
  })
  return { byKey, ok: true }
}

// ---------------------------------------------------------------- public API

const cache = new Map<string, Promise<TxSigners | null>>()
const MAX_CACHED = 200

/** Recover the signer of every signature of a confirmed transaction and match it to current accounts. */
export function resolveTxSigners(txId: string, tx: SignedTxLike | null | undefined): Promise<TxSigners | null> {
  const signatures = tx?.signatures ?? []
  if (!tx || !signatures.length || !globalThis.crypto?.subtle) return Promise.resolve(null)
  const key = currentNetwork() + ":" + txId.toLowerCase()
  const hit = cache.get(key)
  if (hit) return hit
  const pending = compute(tx, signatures).then((result) => {
    // Do not keep a failed lookup, so a later render can retry.
    if (!result || !result.accountsLookedUp) cache.delete(key)
    return result
  })
  cache.set(key, pending)
  while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as string)
  return pending
}

async function compute(tx: SignedTxLike, signatures: string[]): Promise<TxSigners | null> {
  try {
    const [hex, chain] = await Promise.all([getUnsignedTxHex(tx), chainId()])
    if (!hex) return null
    const unsigned = hexToBytes(hex)
    const chainBytes = hexToBytes(chain)
    const message = new Uint8Array(chainBytes.length + unsigned.length)
    message.set(chainBytes)
    message.set(unsigned, chainBytes.length)
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", message))
    const prefix = addressPrefix()
    const recovered = signatures.map((sig) => {
      try {
        if (!/^[0-9a-fA-F]{130}$/.test(sig)) return null
        const compressed = recoverCompressedKey(hexToBytes(sig), digest)
        return compressed ? encodePublicKey(compressed, prefix) : null
      } catch {
        return null
      }
    })
    const { byKey, ok } = await matchAccounts(recovered.filter((k): k is string => Boolean(k)))
    return {
      accountsLookedUp: ok,
      signatures: signatures.map((signature, i) => {
        const publicKey = recovered[i] ?? null
        return { signature, publicKey, accounts: publicKey ? (byKey.get(publicKey) ?? []) : [] }
      }),
    }
  } catch {
    return null
  }
}
