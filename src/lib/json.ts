/** Quote integers that cannot survive JSON.parse so asset supplies stay exact. */
export function parseChainJson(text: string): unknown {
  let out = ""
  let i = 0
  const n = text.length
  const isDigit = (c: string | undefined) => c !== undefined && c >= "0" && c <= "9"
  while (i < n) {
    const c = text[i]!
    if (c === '"') {
      // Copy the whole string literal untouched, honouring backslash escapes.
      let j = i + 1
      while (j < n) {
        const ch = text[j]!
        if (ch === "\\") {
          j += 2
          continue
        }
        j += 1
        if (ch === '"') break
      }
      out += text.slice(i, Math.min(j, n))
      i = j
      continue
    }
    if (isDigit(c) || (c === "-" && isDigit(text[i + 1]))) {
      let j = i
      if (text[j] === "-") j += 1
      const digitsStart = j
      while (j < n && isDigit(text[j])) j += 1
      const digits = j - digitsStart
      let isInteger = true
      if (text[j] === ".") {
        isInteger = false
        j += 1
        while (j < n && isDigit(text[j])) j += 1
      }
      if (text[j] === "e" || text[j] === "E") {
        isInteger = false
        j += 1
        if (text[j] === "+" || text[j] === "-") j += 1
        while (j < n && isDigit(text[j])) j += 1
      }
      const token = text.slice(i, j)
      out += isInteger && digits >= 16 ? `"${token}"` : token
      i = j
      continue
    }
    out += c
    i += 1
  }
  return JSON.parse(out) as unknown
}
