// Long denominational names the way people actually say them. The same list as
// Selah's `public/recap/church-names.js`: keep the two in step.
const SHORT_FORMS: [RegExp, string][] = [
  [/(?:the )?foursquare gospel church(?: in nigeria)?/i, "Foursquare"],
  [/(?:the )?redeemed christian church of god/i, "RCCG"],
  [/(?:the )?deeper christian life ministry/i, "Deeper Life"],
  [/(?:the )?living faith church worldwide/i, "Winners’ Chapel"],
  [/(?:the )?mountain of fire and miracles(?: ministries)?/i, "MFM"],
  [/(?:the )?christ apostolic church/i, "CAC"],
  [/(?:the )?celestial church of christ/i, "CCC"],
  [/(?:the )?cherubim (?:and|&) seraphim/i, "C&S"],
  [/(?:the )?gospel faith mission international/i, "GOFAMINT"],
  [/(?:the )?evangelical church winning all/i, "ECWA"],
  [/(?:the )?church of christ in (?:nations|nigeria)/i, "COCIN"],
  [/(?:the )?(?:general council of the )?assemblies of god(?: church)?(?:,? nigeria)?/i, "Assemblies of God"],
  [/(?:the )?believers[’']?\s*love ?world(?: inc\.?)?/i, "Loveworld"],
  [/(?:the )?nigerian baptist convention/i, "NBC"],
  [/(?:the )?redeemed evangelical mission/i, "REM"],
  [/(?:the )?lord[’']s chosen charismatic revival movement/i, "Lord’s Chosen"],
  [/(?:the )?synagogue,? church of all nations/i, "SCOAN"],
  [/(?:the )?dunamis international gospel cent(?:re|er)/i, "Dunamis"],
]

/** The short form of a church name, or the name as it came when none is known. */
export const shortChurchName = (name?: string | null): string => {
  const text = String(name ?? "").trim()
  for (const [pattern, short] of SHORT_FORMS) {
    if (pattern.test(text)) return text.replace(pattern, short)
  }
  return text
}

const LONGEST_NAME = 28

/**
 * The Cloud's title: "Jesus House Cloud". A long name takes its short form, and
 * one that is still too long is cut between words so "Cloud" always shows.
 */
export const cloudTitle = (name?: string | null): string => {
  const full = String(name ?? "").trim()
  if (!full) return "Your church's cloud"
  let text = full.length > LONGEST_NAME ? shortChurchName(full) : full
  if (text.length > LONGEST_NAME) {
    const cut = text.slice(0, LONGEST_NAME)
    const words = cut.slice(0, cut.lastIndexOf(" "))
    text = `${(words.length > 10 ? words : cut).replace(/[\s,.&-]+$/, "")}…`
  }
  return `${text} Cloud`
}
