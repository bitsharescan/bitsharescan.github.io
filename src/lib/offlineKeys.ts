import { base58Encode, encodePublicKey, ripemd160 } from "./signatures.ts"

/**
 * Offline key helpers: Base58 / Base58Check, BitShares public key validation,
 * secp256k1 public key derivation and WIF encoding. Nothing here touches the network.
 */

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"

export function bytesToHex(bytes: Uint8Array): string {
  let out = ""
  for (const b of bytes) out += b.toString(16).padStart(2, "0")
  return out
}

export function hexToBytes(hex: string): Uint8Array | null {
  const text = hex.trim().replace(/^0x/i, "")
  if (text.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(text)) return null
  const out = new Uint8Array(text.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(text.slice(i * 2, i * 2 + 2), 16)
  return out
}

export function base58Decode(text: string): Uint8Array | null {
  if (!text) return null
  let n = 0n
  for (const ch of text) {
    const index = B58.indexOf(ch)
    if (index < 0) return null
    n = n * 58n + BigInt(index)
  }
  const bytes: number[] = []
  while (n > 0n) {
    bytes.push(Number(n & 0xffn))
    n >>= 8n
  }
  bytes.reverse()
  let zeros = 0
  for (const ch of text) {
    if (ch !== "1") break
    zeros++
  }
  return new Uint8Array([...new Array<number>(zeros).fill(0), ...bytes])
}

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes.length)
  copy.set(bytes)
  return new Uint8Array(await crypto.subtle.digest("SHA-256", copy))
}

export async function doubleSha256(bytes: Uint8Array): Promise<Uint8Array> {
  return sha256(await sha256(bytes))
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!
  return diff === 0
}

export type PublicKeyCheck = {
  input: string
  prefix: string
  knownPrefix: boolean
  decodedBytes: number
  publicKeyHex: string
  pointPrefix: string
  compressed: boolean
  checksumExpected: string
  checksumActual: string
  checksumOk: boolean
  valid: boolean
  problems: string[]
}

const KNOWN_PREFIXES = ["BTS", "TEST", "GPH"]

/** Split "BTS…" into prefix + Base58 body. Prefix is the leading run of characters outside Base58 is not needed: prefixes are letters. */
function splitPrefix(text: string): { prefix: string; body: string } {
  const match = /^([A-Za-z]+?)(?=[1-9A-HJ-NP-Za-km-z]*$)/.exec(text)
  // Known prefixes first, longest match wins (TEST before …).
  for (const prefix of [...KNOWN_PREFIXES].sort((a, b) => b.length - a.length)) {
    if (text.startsWith(prefix)) return { prefix, body: text.slice(prefix.length) }
  }
  if (match) return { prefix: match[1]!, body: text.slice(match[1]!.length) }
  return { prefix: "", body: text }
}

/** Validate a BitShares public key string: prefix + Base58(33-byte compressed key + RIPEMD-160 checksum[0..4]). */
export function inspectPublicKey(raw: string): PublicKeyCheck {
  const input = raw.trim()
  const { prefix, body } = splitPrefix(input)
  const problems: string[] = []
  const decoded = base58Decode(body)
  const result: PublicKeyCheck = {
    input,
    prefix,
    knownPrefix: KNOWN_PREFIXES.includes(prefix),
    decodedBytes: decoded?.length ?? 0,
    publicKeyHex: "",
    pointPrefix: "",
    compressed: false,
    checksumExpected: "",
    checksumActual: "",
    checksumOk: false,
    valid: false,
    problems,
  }
  if (!input) {
    problems.push("Empty input.")
    return result
  }
  if (!prefix) problems.push("Missing address prefix (BTS, TEST or GPH).")
  else if (!result.knownPrefix) problems.push("Unknown address prefix.")
  if (!decoded) {
    problems.push("The part after the prefix is not valid Base58.")
    return result
  }
  if (decoded.length !== 37) {
    problems.push("Decoded payload is not 37 bytes (33-byte key + 4-byte checksum).")
    if (decoded.length < 5) return result
  }
  const key = decoded.subarray(0, decoded.length - 4)
  const checksum = decoded.subarray(decoded.length - 4)
  const expected = ripemd160(key).subarray(0, 4)
  result.publicKeyHex = bytesToHex(key)
  result.pointPrefix = key.length ? key[0]!.toString(16).padStart(2, "0") : ""
  result.compressed = key.length === 33 && (key[0] === 0x02 || key[0] === 0x03)
  result.checksumExpected = bytesToHex(expected)
  result.checksumActual = bytesToHex(checksum)
  result.checksumOk = sameBytes(expected, checksum)
  if (!result.checksumOk) problems.push("Checksum mismatch: the key was mistyped or corrupted.")
  if (key.length !== 33) problems.push("Public key is not 33 bytes.")
  else if (!result.compressed) problems.push("First byte is not 02 or 03 (not a compressed secp256k1 point).")
  else if (!isOnCurve(key)) problems.push("Point is not on the secp256k1 curve.")
  result.valid = problems.length === 0
  return result
}

// ---------------------------------------------------------------- secp256k1

const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n
const GX = 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n
const GY = 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n

type Point = { x: bigint; y: bigint } | null

function mod(a: bigint, m: bigint): bigint {
  const r = a % m
  return r >= 0n ? r : r + m
}

function invMod(a: bigint, m: bigint): bigint {
  let [oldR, r] = [mod(a, m), m]
  let [oldS, s] = [1n, 0n]
  while (r !== 0n) {
    const q = oldR / r
    ;[oldR, r] = [r, oldR - q * r]
    ;[oldS, s] = [s, oldS - q * s]
  }
  return mod(oldS, m)
}

function addPoints(a: Point, b: Point): Point {
  if (!a) return b
  if (!b) return a
  if (a.x === b.x && mod(a.y + b.y, P) === 0n) return null
  const lambda = a.x === b.x && a.y === b.y
    ? mod(3n * a.x * a.x * invMod(2n * a.y, P), P)
    : mod((b.y - a.y) * invMod(b.x - a.x, P), P)
  const x = mod(lambda * lambda - a.x - b.x, P)
  const y = mod(lambda * (a.x - x) - a.y, P)
  return { x, y }
}

function multiply(k: bigint, point: Point): Point {
  let result: Point = null
  let addend = point
  let scalar = k
  while (scalar > 0n) {
    if (scalar & 1n) result = addPoints(result, addend)
    addend = addPoints(addend, addend)
    scalar >>= 1n
  }
  return result
}

function bigFromBytes(bytes: Uint8Array): bigint {
  let n = 0n
  for (const b of bytes) n = (n << 8n) | BigInt(b)
  return n
}

function bytesFromBig(n: bigint): Uint8Array {
  const out = new Uint8Array(32)
  let v = n
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & 0xffn)
    v >>= 8n
  }
  return out
}

function decompress(key: Uint8Array): Point {
  if (key.length !== 33 || (key[0] !== 2 && key[0] !== 3)) return null
  const x = bigFromBytes(key.subarray(1))
  if (x >= P) return null
  const y2 = mod(x * x * x + 7n, P)
  // p ≡ 3 (mod 4), so sqrt = y2^((p+1)/4)
  let y = modPow(y2, (P + 1n) / 4n, P)
  if (mod(y * y, P) !== y2) return null
  if ((y & 1n) !== BigInt(key[0]! & 1)) y = P - y
  return { x, y }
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

function isOnCurve(key: Uint8Array): boolean {
  return decompress(key) !== null
}

export function compressedPublicKey(privateKey: Uint8Array): Uint8Array {
  const d = bigFromBytes(privateKey)
  if (d <= 0n || d >= N) throw new Error("Private key out of range")
  const point = multiply(d, { x: GX, y: GY })
  if (!point) throw new Error("Invalid public key")
  const out = new Uint8Array(33)
  out[0] = (point.y & 1n) === 0n ? 0x02 : 0x03
  out.set(bytesFromBig(point.x), 1)
  return out
}

export async function encodeWif(privateKey: Uint8Array): Promise<string> {
  const payload = new Uint8Array(34)
  payload[0] = 0x80
  payload.set(privateKey, 1)
  payload[33] = 0x01
  const checksum = (await doubleSha256(payload)).subarray(0, 4)
  const full = new Uint8Array(38)
  full.set(payload)
  full.set(checksum, 34)
  return base58Encode(full)
}

export type WifCheck = { valid: boolean; compressed: boolean; privateKeyHex: string; problem: string }

export async function inspectWif(wif: string): Promise<WifCheck> {
  const decoded = base58Decode(wif.trim())
  if (!decoded) return { valid: false, compressed: false, privateKeyHex: "", problem: "Not valid Base58." }
  if (decoded.length !== 37 && decoded.length !== 38) return { valid: false, compressed: false, privateKeyHex: "", problem: "Decoded WIF is not 37 or 38 bytes." }
  const payload = decoded.subarray(0, decoded.length - 4)
  const checksum = decoded.subarray(decoded.length - 4)
  const expected = (await doubleSha256(payload)).subarray(0, 4)
  if (payload[0] !== 0x80) return { valid: false, compressed: false, privateKeyHex: "", problem: "WIF version byte is not 0x80." }
  const ok = sameBytes(expected, checksum)
  return {
    valid: ok,
    compressed: decoded.length === 38 && payload[33] === 0x01,
    privateKeyHex: bytesToHex(payload.subarray(1, 33)),
    problem: ok ? "" : "Checksum mismatch.",
  }
}

export type GeneratedKeypair = {
  privateKeyHex: string
  wif: string
  publicKeyHex: string
  bts: string
  test: string
}

/** Random test keypair from crypto.getRandomValues. For testing and development only. */
export async function generateKeypair(): Promise<GeneratedKeypair> {
  const secret = new Uint8Array(32)
  for (;;) {
    crypto.getRandomValues(secret)
    const d = bigFromBytes(secret)
    if (d > 0n && d < N) break
  }
  const pub = compressedPublicKey(secret)
  return {
    privateKeyHex: bytesToHex(secret),
    wif: await encodeWif(secret),
    publicKeyHex: bytesToHex(pub),
    bts: encodePublicKey(pub, "BTS"),
    test: encodePublicKey(pub, "TEST"),
  }
}

// ---------------------------------------------------------------- memo structure

export type MemoInspection = {
  from: string
  to: string
  nonce: string
  messageHex: string
  cipherBytes: number
  fromCheck: PublicKeyCheck | null
  toCheck: PublicKeyCheck | null
  problems: string[]
}

export function inspectMemo(raw: string): MemoInspection {
  const problems: string[] = []
  let obj: Record<string, unknown> | null = null
  const text = raw.trim()
  if (!text) throw new Error("Paste a memo object or a transaction JSON.")
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error("Invalid JSON.")
  }
  obj = findMemo(parsed)
  if (!obj) throw new Error("No memo object with from / to / nonce / message was found.")
  const from = String(obj.from ?? "")
  const to = String(obj.to ?? "")
  const nonce = String(obj.nonce ?? "")
  const messageHex = String(obj.message ?? "").replace(/^0x/i, "")
  const fromCheck = from ? inspectPublicKey(from) : null
  const toCheck = to ? inspectPublicKey(to) : null
  if (!fromCheck) problems.push("Missing memo sender key (from).")
  else if (!fromCheck.valid) problems.push("Sender memo key (from) is not a valid public key.")
  if (!toCheck) problems.push("Missing memo recipient key (to).")
  else if (!toCheck.valid) problems.push("Recipient memo key (to) is not a valid public key.")
  if (!/^\d+$/.test(nonce)) problems.push("Nonce is not an unsigned integer.")
  else if (BigInt(nonce) > 0xffffffffffffffffn) problems.push("Nonce does not fit in uint64.")
  const bytes = hexToBytes(messageHex)
  if (!messageHex) problems.push("Missing encrypted message.")
  else if (!bytes) problems.push("Message is not valid hex.")
  else if (bytes.length % 16 !== 0) problems.push("Ciphertext length is not a multiple of the AES block size (16 bytes).")
  return { from, to, nonce, messageHex, cipherBytes: bytes?.length ?? 0, fromCheck, toCheck, problems }
}

function findMemo(value: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > 8 || value == null) return null
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findMemo(item, depth + 1)
      if (found) return found
    }
    return null
  }
  if (typeof value !== "object") return null
  const obj = value as Record<string, unknown>
  if ("message" in obj && ("nonce" in obj || "from" in obj || "to" in obj)) return obj
  if (obj.memo) {
    const found = findMemo(obj.memo, depth + 1)
    if (found) return found
  }
  for (const item of Object.values(obj)) {
    const found = findMemo(item, depth + 1)
    if (found) return found
  }
  return null
}
