import { describe, expect, it } from "vitest"
import { scrubEventUrls, scrubUrlSecrets, scrubbedFirstVisit } from "~/utils/scrubUrlSecrets"

describe("scrubUrlSecrets", () => {
  it("hides a reset token and keeps the rest of the address", () => {
    expect(
      scrubUrlSecrets("https://app.cloudofworship.com/reset-password?token=abc.def_123&x=1")
    ).toBe("https://app.cloudofworship.com/reset-password?token=[redacted]&x=1")
  })

  it("hides a token in the fragment and a token that is the last parameter", () => {
    expect(scrubUrlSecrets("https://a.test/p#token=abc")).toBe("https://a.test/p#token=[redacted]")
    expect(scrubUrlSecrets("https://a.test/p?utm_source=x&code=123456")).toBe(
      "https://a.test/p?utm_source=x&code=[redacted]"
    )
  })

  it("hides a gift's code, which anyone could claim with", () => {
    expect(scrubUrlSecrets("https://a.test/gift/AbC_def-123456789012ab?utm_source=x")).toBe(
      "https://a.test/gift/[redacted]?utm_source=x"
    )
  })

  it("leaves ordinary addresses alone", () => {
    const url = "https://app.cloudofworship.com/?utm_source=email&tokenizer=1"
    expect(scrubUrlSecrets(url)).toBe(url)
  })
})

describe("scrubEventUrls", () => {
  it("scrubs every address property on an event", () => {
    const event = scrubEventUrls({
      properties: {
        $current_url: "https://a.test/reset-password?token=secret",
        $referrer: "https://b.test/?code=secret",
        $browser: "Chrome",
      },
    })
    expect(event.properties.$current_url).toBe("https://a.test/reset-password?token=[redacted]")
    expect(event.properties.$referrer).toBe("https://b.test/?code=[redacted]")
    expect(event.properties.$browser).toBe("Chrome")
  })

  it("scrubs the addresses copied into person properties", () => {
    const event = scrubEventUrls({
      properties: { $set: { $current_url: "https://a.test/?token=secret" } },
      $set_once: { $pathname: "/gift/AbC_def-123456789012ab" },
    })
    expect(JSON.stringify(event)).not.toMatch(/secret|AbC_def/)
  })

  it("tolerates an event with no properties", () => {
    expect(scrubEventUrls({})).toEqual({})
  })
})

describe("scrubbedFirstVisit", () => {
  it("replaces a first address that holds a secret", () => {
    expect(scrubbedFirstVisit("", "https://a.test/gift/AbC_def-123456789012ab")).toEqual({
      r: "$direct",
      u: "https://a.test/gift/[redacted]",
    })
  })

  it("leaves an ordinary first visit to PostHog", () => {
    expect(scrubbedFirstVisit("https://b.test/", "https://a.test/signup")).toBeNull()
  })
})
