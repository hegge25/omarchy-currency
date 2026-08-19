.pragma library

// Every currency the ECB (and therefore Frankfurter) publishes, plus the
// spellings people actually type. Keys are lowercase; the first entry of each
// list wins for ambiguous words like "peso" and "kr".
var ALIASES = {
  "AUD": ["aud", "a$", "aussie", "australian"],
  "BGN": ["bgn", "lev", "leva"],
  "BRL": ["brl", "real", "reais"],
  "CAD": ["cad", "c$", "canadian", "loonie"],
  "CHF": ["chf", "franc", "francs", "swiss"],
  "CNY": ["cny", "rmb", "yuan", "renminbi", "chinese"],
  "CZK": ["czk", "koruna", "czech"],
  "DKK": ["dkk", "kr", "kroner", "krone", "dkr", "danish"],
  "EUR": ["eur", "€", "euro", "euros", "eu"],
  "GBP": ["gbp", "£", "pound", "pounds", "quid", "sterling", "british"],
  "HKD": ["hkd", "hk$"],
  "HUF": ["huf", "forint", "hungarian"],
  "IDR": ["idr", "rupiah"],
  "ILS": ["ils", "₪", "shekel", "shekels"],
  "INR": ["inr", "₹", "rupee", "rupees"],
  "ISK": ["isk", "ikr", "icelandic"],
  "JPY": ["jpy", "¥", "yen", "japanese"],
  "KRW": ["krw", "₩", "won", "korean"],
  "MXN": ["mxn", "peso", "pesos", "mexican"],
  "MYR": ["myr", "ringgit"],
  "NOK": ["nok", "nkr", "norwegian"],
  "NZD": ["nzd", "kiwi"],
  "PHP": ["php", "₱", "philippine"],
  "PLN": ["pln", "zloty", "zł", "polish"],
  "RON": ["ron", "leu", "lei", "romanian"],
  "SEK": ["sek", "skr", "swedish"],
  "SGD": ["sgd", "s$"],
  "THB": ["thb", "฿", "baht"],
  "TRY": ["try", "₺", "lira", "turkish"],
  "USD": ["usd", "$", "dollar", "dollars", "buck", "bucks", "us", "american"],
  "ZAR": ["zar", "rand"]
}

// Flattened alias -> code lookup, built once at import time.
var LOOKUP = (function() {
  var out = {}
  for (var code in ALIASES) {
    out[code.toLowerCase()] = code
    var names = ALIASES[code]
    for (var i = 0; i < names.length; i++)
      if (!(names[i] in out)) out[names[i]] = code
  }
  return out
})()

// Words that only separate the source from the target and carry no value.
var SEPARATORS = ["to", "in", "into", "as", "->", "=>", ">", "→", "til", "i"]

function resolveCurrency(word) {
  if (!word) return ""
  // Trim the separator debris ("eur ->") that a partial split can leave behind.
  var w = word.toLowerCase().replace(/^[\s.\-=>→]+/, "").replace(/[\s.\-=>→]+$/, "")
  if (!w) return ""
  if (w in LOOKUP) return LOOKUP[w]
  // Trailing plural "s" ("euros" is aliased, "dkks" is not).
  if (w.length > 1 && w.charAt(w.length - 1) === "s" && w.slice(0, -1) in LOOKUP)
    return LOOKUP[w.slice(0, -1)]
  return ""
}

// "1.500,25" (da) and "1,500.25" (en) both mean the same thing. A lone comma
// with exactly three trailing digits reads as a thousands group; every other
// lone separator reads as a decimal point, which is what a quick "12,5" or
// "1.5" is meant to be.
function parseAmount(raw) {
  var s = String(raw).replace(/[\s_']/g, "")
  if (!s) return NaN

  var multiplier = 1
  var suffix = s.charAt(s.length - 1).toLowerCase()
  if (suffix === "k") { multiplier = 1e3; s = s.slice(0, -1) }
  else if (suffix === "m") { multiplier = 1e6; s = s.slice(0, -1) }
  else if (suffix === "b") { multiplier = 1e9; s = s.slice(0, -1) }

  var lastDot = s.lastIndexOf(".")
  var lastComma = s.lastIndexOf(",")

  if (lastDot >= 0 && lastComma >= 0) {
    // Whichever comes last is the decimal separator; the other groups digits.
    if (lastComma > lastDot) s = s.replace(/\./g, "").replace(",", ".")
    else s = s.replace(/,/g, "")
  } else if (lastComma >= 0) {
    var commaParts = s.split(",")
    var groupedByComma = commaParts.length > 2 ||
      (commaParts.length === 2 && commaParts[1].length === 3 && commaParts[0].length <= 3)
    s = groupedByComma ? s.replace(/,/g, "") : s.replace(",", ".")
  } else if (lastDot >= 0) {
    var dotParts = s.split(".")
    if (dotParts.length > 2) s = s.replace(/\./g, "")  // 1.234.567
  }

  var value = parseFloat(s)
  return isNaN(value) ? NaN : value * multiplier
}

// Pull the leading number out of a chunk like "$500", "500 usd" or "500usd",
// returning { amount, rest }. rest is whatever currency text surrounded it.
function splitAmount(chunk) {
  var match = chunk.match(/[0-9][0-9.,\s_']*(?:[kmb]\b)?/i)
  if (!match) return { amount: NaN, rest: chunk.trim() }
  var before = chunk.slice(0, match.index)
  var after = chunk.slice(match.index + match[0].length)
  return {
    amount: parseAmount(match[0]),
    rest: (before + " " + after).replace(/\s+/g, " ").trim()
  }
}

function splitOnSeparator(query) {
  var best = -1, bestLen = 0
  for (var i = 0; i < SEPARATORS.length; i++) {
    var sep = SEPARATORS[i]
    var pattern = /^[a-z]+$/.test(sep)
      ? new RegExp("(?:^|[\\s\\d])" + sep + "(?=$|[\\s\\d])", "i")
      : new RegExp(sep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    var m = query.match(pattern)
    if (!m) continue
    var index = m.index + (m[0].length - sep.length)
    // Take the last separator, and when candidates overlap ("->" also matches
    // ">") take the longest of them so the arrow is consumed whole.
    if (index + sep.length > best + bestLen ||
        (index + sep.length === best + bestLen && index < best)) {
      best = index
      bestLen = sep.length
    }
  }
  if (best < 0) return { left: query, right: "" }
  return { left: query.slice(0, best).trim(), right: query.slice(best + bestLen).trim() }
}

// Parse a full query into { amount, from, to, unknown }.
// `unknown` names the first word that looked like a currency but isn't one, so
// the UI can say which token it choked on.
function parseQuery(query, defaultTo, defaultFrom) {
  var result = { amount: NaN, from: "", to: "", unknown: "" }
  var cleaned = String(query || "").trim().toLowerCase()
  if (!cleaned) return result

  var sides = splitOnSeparator(cleaned)
  var left = splitAmount(sides.left)
  result.amount = left.amount

  if (left.rest) {
    result.from = resolveCurrency(left.rest)
    if (!result.from) result.unknown = left.rest
  }

  if (sides.right) {
    // "500 usd to 1000 dkk" is nonsense, but stripping a stray number keeps
    // the target readable rather than failing outright.
    var right = splitAmount(sides.right)
    var target = right.rest || sides.right
    result.to = resolveCurrency(target)
    if (!result.to && !result.unknown) result.unknown = target
  }

  if (!result.from && result.to) result.from = defaultFrom
  // An explicit target that failed to resolve must stay unresolved — silently
  // falling back to DKK would answer a question the user did not ask.
  if (!result.to && !sides.right && result.from)
    result.to = result.from === defaultTo ? defaultFrom : defaultTo

  return result
}

// rates are quoted against a single base (EUR), so any pair routes through it.
function convert(amount, from, to, rates) {
  if (isNaN(amount) || !from || !to) return NaN
  if (from === to) return amount
  var fromRate = rates[from]
  var toRate = rates[to]
  if (!fromRate || !toRate) return NaN
  return amount * (toRate / fromRate)
}

function formatNumber(value, grouped) {
  if (isNaN(value)) return ""
  var abs = Math.abs(value)
  // Small results need the extra digits to say anything at all (0.0043 EUR),
  // everything human-sized reads better at two.
  var decimals = abs === 0 ? 2 : abs < 0.01 ? 6 : abs < 1 ? 4 : 2
  var fixed = value.toFixed(decimals)

  if (decimals > 2) fixed = fixed.replace(/0+$/, "").replace(/\.$/, "")
  if (!grouped) return fixed

  var parts = fixed.split(".")
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  return parts.join(".")
}

function knownCodes(rates) {
  var out = []
  for (var code in rates) out.push(code)
  out.sort()
  return out
}
