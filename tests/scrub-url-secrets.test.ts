import { describe, expect, it } from "vitest"
import { scrubEventUrls, scrubUrlSecrets } from "~/utils/scrubUrlSecrets"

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

  it("tolerates an event with no properties", () => {
    expect(scrubEventUrls({})).toEqual({})
  })
})
