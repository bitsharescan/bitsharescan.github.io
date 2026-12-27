/**
 * Minimal Graphene transaction binary reader. Layout from bitshares-core
 * libraries/protocol/include/graphene/protocol/transaction.hpp:
 *   uint16 ref_block_num, uint32 ref_block_prefix, time_point_sec expiration (uint32),
 *   vector<operation> operations (varint count, then varint op id + body), extensions, [signatures].
 */

export type TxHexInfo = {
  bytes: number
  refBlockNum: number
  refBlockPrefix: number
  expiration: string
  expirationUnix: number
  operationCount: number
  firstOperationId: number | null
  signatures: number | null
  signed: boolean | null
  trailingBytes: number
  notes: string[]
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/i, "").replace(/\s+/g, "")
  if (!clean || clean.length % 2 || /[^0-9a-f]/i.test(clean)) throw new Error("Invalid hex string")
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  return out
}

class Reader {
  pos = 0
  bytes: Uint8Array
  constructor(bytes: Uint8Array) {
    this.bytes = bytes
  }
  need(n: number) {
    if (this.pos + n > this.bytes.length) throw new Error("Hex is shorter than a transaction header")
  }
  u8() {
    this.need(1)
    return this.bytes[this.pos++]
  }
  u16() {
    this.need(2)
    const v = this.bytes[this.pos] | (this.bytes[this.pos + 1] << 8)
    this.pos += 2
    return v
  }
  u32() {
    this.need(4)
    const b = this.bytes
    const v = (b[this.pos] | (b[this.pos + 1] << 8) | (b[this.pos + 2] << 16) | (b[this.pos + 3] << 24)) >>> 0
    this.pos += 4
    return v
  }
  varint() {
    let result = 0
    let shift = 0
    for (let i = 0; i < 5; i++) {
      const byte = this.u8()
      result |= (byte & 0x7f) << shift
      if ((byte & 0x80) === 0) return result >>> 0
      shift += 7
    }
    throw new Error("Invalid varint")
  }
}

/**
 * Parse the header and operation count. Operation bodies are not decoded, so after the first
 * operation id the reader cannot skip to extensions unless there are no operations.
 * Signature detection: a signed transaction ends with a signatures vector. When the transaction
 * has zero operations and empty extensions, the remaining bytes can be interpreted exactly.
 */
export function parseTxHex(hex: string): TxHexInfo {
  const bytes = hexToBytes(hex)
  const r = new Reader(bytes)
  const refBlockNum = r.u16()
  const refBlockPrefix = r.u32()
  const expirationUnix = r.u32()
  const operationCount = r.varint()
  let firstOperationId: number | null = null
  if (operationCount > 0) firstOperationId = r.varint()
  const notes: string[] = []
  let signatures: number | null = null
  let signed: boolean | null = null
  let trailingBytes = bytes.length - r.pos

  if (operationCount === 0) {
    const extCount = r.varint()
    if (extCount !== 0) notes.push("extensions is not empty; signature detection skipped")
    else if (r.pos === bytes.length) {
      signed = false
      signatures = null
      notes.push("No signatures field: unsigned transaction serialization")
    } else {
      signatures = r.varint()
      const sigBytes = signatures * 65
      if (r.pos + sigBytes === bytes.length) {
        signed = signatures > 0
        notes.push(signatures > 0 ? "Ends with a signatures vector" : "Signatures vector is empty (serialized as 00)")
      } else {
        notes.push("Trailing bytes do not match a signatures vector")
      }
    }
    trailingBytes = bytes.length - r.pos
  } else {
    notes.push("Operation bodies are not decoded; only the header and the first operation id are shown")
    // If the transaction has operations, their bodies are not decoded, so the
    // extensions vector cannot be located. A signatures vector with one or more
    // 65-byte signatures can still be recognized from the end when the byte
    // before the signature count is 00 (empty extensions) and the count matches.
    // A trailing 00 is ambiguous: it can be empty extensions of an unsigned
    // transaction, or empty extensions plus an empty signatures vector.
    const len = bytes.length
    let matched = false
    for (let n = 1; n <= 20; n++) {
      const sigBytes = n * 65
      const countIndex = len - sigBytes - 1
      const extIndex = countIndex - 1
      if (extIndex < r.pos) break
      if (bytes[countIndex] === n && bytes[extIndex] === 0) {
        signatures = n
        signed = true
        matched = true
        notes.push("Trailing signatures vector with " + n + " signature(s) after a 00 byte: signed transaction, assuming empty extensions")
        break
      }
    }
    if (!matched) {
      const last = bytes[len - 1]
      if (last === 0) notes.push("Ends with 00: unsigned serialization with empty extensions, or a signed serialization whose signatures vector is empty")
      notes.push("Signed or unsigned is not decided when no non-empty signatures vector is recognized")
    }
  }

  return {
    bytes: bytes.length,
    refBlockNum,
    refBlockPrefix,
    expirationUnix,
    expiration: new Date(expirationUnix * 1000).toISOString().replace(/\.000Z$/, ""),
    operationCount,
    firstOperationId,
    signatures,
    signed,
    trailingBytes,
    notes,
  }
}
