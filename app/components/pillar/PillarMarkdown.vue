<template>
  <div class="pillar-md space-y-2.5">
    <template v-for="(block, i) in blocks" :key="i">
      <ul v-if="block.type === 'ul'" class="list-disc space-y-1.5 pl-5 marker:text-[var(--ds-ink-muted)]">
        <li v-for="(item, j) in block.items" :key="j">
          <template v-for="(part, k) in item" :key="k">
            <strong v-if="part.bold" class="font-semibold">{{ part.text }}</strong>
            <a
              v-else-if="part.href"
              :href="part.href"
              target="_blank"
              rel="noopener noreferrer"
              class="font-medium text-[var(--ds-brand-text)] underline underline-offset-2 [overflow-wrap:anywhere] hover:opacity-80"
            >{{ part.text }}</a>
            <code v-else-if="part.code" class="rounded bg-[var(--ds-brand-soft)] px-1 py-0.5 text-[0.9em]">{{ part.text }}</code>
            <template v-else>{{ part.text }}</template>
          </template>
        </li>
      </ul>
      <ol v-else-if="block.type === 'ol'" class="list-decimal space-y-1.5 pl-5 marker:text-[var(--ds-ink-muted)]">
        <li v-for="(item, j) in block.items" :key="j">
          <template v-for="(part, k) in item" :key="k">
            <strong v-if="part.bold" class="font-semibold">{{ part.text }}</strong>
            <a
              v-else-if="part.href"
              :href="part.href"
              target="_blank"
              rel="noopener noreferrer"
              class="font-medium text-[var(--ds-brand-text)] underline underline-offset-2 [overflow-wrap:anywhere] hover:opacity-80"
            >{{ part.text }}</a>
            <code v-else-if="part.code" class="rounded bg-[var(--ds-brand-soft)] px-1 py-0.5 text-[0.9em]">{{ part.text }}</code>
            <template v-else>{{ part.text }}</template>
          </template>
        </li>
      </ol>
      <p v-else-if="block.type === 'p'" class="whitespace-pre-wrap">
        <template v-for="(part, k) in block.parts" :key="k">
          <strong v-if="part.bold" class="font-semibold">{{ part.text }}</strong>
            <a
              v-else-if="part.href"
              :href="part.href"
              target="_blank"
              rel="noopener noreferrer"
              class="font-medium text-[var(--ds-brand-text)] underline underline-offset-2 [overflow-wrap:anywhere] hover:opacity-80"
            >{{ part.text }}</a>
          <code v-else-if="part.code" class="rounded bg-[var(--ds-brand-soft)] px-1 py-0.5 text-[0.9em]">{{ part.text }}</code>
          <template v-else>{{ part.text }}</template>
        </template>
      </p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue"

// Renders the small markdown subset Pillar replies with (paragraphs, bullet and
// numbered lists, **bold**, `code`) as real elements. No v-html, so reply text
// can never inject markup.
const props = defineProps<{ text: string }>()

type Part = { text: string; bold?: boolean; code?: boolean; href?: string }
type Block = { type: "p"; parts: Part[] } | { type: "ul" | "ol"; items: Part[][] }

const trustedHosts = ["cloudofworship.com", "youtube.com", "youtu.be"]

function linkPart(text: string, address: string): Part {
  try {
    const { protocol, hostname } = new URL(address)
    if (protocol === "https:" && trustedHosts.some((host) => hostname === host || hostname.endsWith(`.${host}`))) {
      return { text, href: address }
    }
  } catch {
    // Keep an invalid address visible as plain text.
  }
  return { text: text === address ? text : `${text} (${address})` }
}

function inline(source: string): Part[] {
  const parts: Part[] = []
  // **bold**, `code`, [label](https://link) and bare https://links.
  const pattern = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"']+)/g
  let last = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(source))) {
    if (match.index > last) parts.push({ text: source.slice(last, match.index) })
    let consumed = match[0].length
    if (match[1] !== undefined) parts.push({ text: match[1], bold: true })
    else if (match[2] !== undefined) parts.push({ text: match[2], code: true })
    else if (match[3] !== undefined) parts.push(linkPart(match[3], match[4]!))
    else {
      // Punctuation that ends the sentence isn't part of the address.
      const url = (match[5] ?? "").replace(/[.,;:!?)\]]+$/, "")
      consumed = url.length
      parts.push(linkPart(url, url))
    }
    pattern.lastIndex = match.index + consumed
    last = match.index + consumed
  }
  if (last < source.length) parts.push({ text: source.slice(last) })
  return parts
}

const blocks = computed<Block[]>(() => {
  const out: Block[] = []
  let paragraph: string[] = []
  let list: { type: "ul" | "ol"; items: Part[][] } | null = null

  const flushParagraph = () => {
    if (paragraph.length) out.push({ type: "p", parts: inline(paragraph.join("\n")) })
    paragraph = []
  }
  const flushList = () => {
    if (list) out.push(list)
    list = null
  }

  for (const raw of (props.text ?? "").split("\n")) {
    const line = raw.trimEnd()
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line)
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    const item = bullet ?? numbered
    if (item) {
      flushParagraph()
      const type = bullet ? "ul" : "ol"
      if (list && list.type !== type) flushList()
      if (!list) list = { type, items: [] }
      list.items.push(inline(item[1] ?? ""))
    } else if (!line.trim()) {
      flushParagraph()
      flushList()
    } else {
      flushList()
      paragraph.push(line)
    }
  }
  flushParagraph()
  flushList()
  return out
})
</script>
