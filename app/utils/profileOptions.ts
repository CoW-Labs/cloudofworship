// Answers for the extended church profile. Mirrors the API's
// src/modules/church/profileOptions.js, so change both together.
// "undisclosed" is the "Prefer not to say" answer and counts as answered.
export const UNDISCLOSED = "undisclosed"

export interface ProfileOption {
  key: string
  label: string
}

export const undisclosedOption: ProfileOption = {
  key: UNDISCLOSED,
  label: "Prefer not to say",
}

export const sizeBandOptions: ProfileOption[] = [
  { key: "under-50", label: "Under 50 people" },
  { key: "50-150", label: "50 to 150" },
  { key: "150-500", label: "150 to 500" },
  { key: "500-plus", label: "500 or more" },
]

export const denominationOptions: ProfileOption[] = [
  { key: "pentecostal", label: "Pentecostal" },
  { key: "charismatic", label: "Charismatic" },
  { key: "baptist", label: "Baptist" },
  { key: "anglican", label: "Anglican / Episcopal" },
  { key: "catholic", label: "Catholic" },
  { key: "methodist", label: "Methodist" },
  { key: "presbyterian", label: "Presbyterian" },
  { key: "adventist", label: "Seventh-day Adventist" },
  { key: "lutheran", label: "Lutheran" },
  { key: "orthodox", label: "Orthodox" },
  { key: "non-denominational", label: "Non-denominational" },
  { key: "other", label: "Other" },
]

export const teamSizeOptions: ProfileOption[] = [
  { key: "1-3", label: "1 to 3 people" },
  { key: "4-10", label: "4 to 10" },
  { key: "11-25", label: "11 to 25" },
  { key: "25-plus", label: "More than 25" },
]

export const gearOptions: ProfileOption[] = [
  { key: "projector", label: "Projector" },
  { key: "tv", label: "TV" },
  { key: "led-wall", label: "LED wall" },
  { key: "laptop", label: "Laptop" },
  { key: "tablet", label: "Tablet" },
  { key: "camera", label: "Camera" },
  { key: "livestream", label: "Livestream setup" },
  { key: "sound-desk", label: "Sound desk" },
]

export const roleOptions: ProfileOption[] = [
  { key: "pastor", label: "Pastor" },
  { key: "media-team", label: "Media team" },
  { key: "worship-leader", label: "Worship leader" },
  { key: "volunteer", label: "Volunteer" },
  { key: "other", label: "Other" },
]

const COUNTRY_CODES =
  "DZ AO BJ BW BF BI CM CV CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW US GB CA IE AU NZ IN PK BD LK PH ID MY SG KR JP CN HK DE FR NL BE ES PT IT CH AT SE NO DK FI PL RO UA GR TR IL AE SA QA KW JO LB BR AR CL CO PE MX VE EC BO PY UY JM TT BB BS HT DO GY SR PG FJ WS TO".split(
    " "
  )

// Names come from the browser, so no second list to keep in step.
export const countryOptions = (): ProfileOption[] => {
  let names: Intl.DisplayNames | null = null
  try {
    names = new Intl.DisplayNames(["en"], { type: "region" })
  } catch {
    names = null
  }
  return COUNTRY_CODES.map((code) => ({
    key: code,
    label: names?.of(code) || code,
  })).sort((a, b) => a.label.localeCompare(b.label))
}

// A guess from the browser language (en-GH gives GH), offered to confirm and
// never saved without a click.
export const guessCountry = (): string | null => {
  const region = (navigator.language || "").split("-")[1]?.toUpperCase()
  return region && COUNTRY_CODES.includes(region) ? region : null
}
