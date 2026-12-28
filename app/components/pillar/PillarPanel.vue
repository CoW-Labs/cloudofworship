<template>
  <div v-if="enabled && scheduleId">
    <USlideover
      v-model="open"
      aria-label="Pillar"
      @after-leave="openSchedulePicker"
      :ui="slideoverUi"
    >
      <div class="pillar-panel flex h-full min-h-0 flex-col">
        <header class="pillar-header flex shrink-0 items-center justify-between gap-3">
          <div class="flex min-w-0 items-center gap-2.5">
            <PillarAvatar class="size-10" />
            <div class="min-w-0">
              <h2 class="text-base font-semibold leading-tight">Pillar</h2>
              <button type="button" class="flex max-w-full items-center gap-1 text-left text-xs text-[var(--ds-ink-muted)] hover:text-[var(--ds-brand-text)]" aria-label="Change schedule" @click="changeSchedule">
                <span class="truncate">{{ scheduleName }}</span>
                <UIcon name="i-ph-caret-down" class="size-3 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div class="flex shrink-0 items-center gap-1">
            <button
              v-if="canSpeak"
              type="button"
              class="pillar-quiet size-10"
              :aria-label="readAloud ? 'Stop reading replies aloud' : 'Read replies aloud'"
              :aria-pressed="readAloud"
              :title="readAloud ? 'Reading replies aloud' : 'Read replies aloud'"
              @click="toggleReadAloud"
            >
              <UIcon :name="readAloud ? 'i-ph-speaker-high' : 'i-ph-speaker-slash'" class="size-[18px]" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="pillar-quiet size-10"
              aria-label="Earlier chats"
              title="Earlier chats"
              :aria-pressed="showHistory"
              :disabled="starting"
              @click="toggleHistory"
            >
              <UIcon name="i-ph-clock-counter-clockwise" class="size-[18px]" aria-hidden="true" />
            </button>
            <CowButton variant="secondary" size="xs" class="max-sm:size-10 max-sm:justify-center max-sm:!p-0" aria-label="New chat" :disabled="busy || starting || !entries.length" @click="newChat">
              <UIcon name="i-ph-plus" class="size-4" aria-hidden="true" />
              <span class="max-sm:hidden">New chat</span>
            </CowButton>
            <button type="button" class="pillar-quiet size-10" aria-label="Close Pillar" @click="open = false">
              <UIcon name="i-ph-x" class="size-[18px]" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div v-if="showHistory" class="pillar-history min-h-0 flex-1 overflow-y-auto overscroll-contain" aria-label="Earlier chats">
          <div v-if="loadingChats && !chats.length" class="px-3 py-2" aria-busy="true" aria-label="Loading your chats">
            <CowSkeleton variant="row" :count="5" />
          </div>
          <p v-else-if="!chats.length" class="px-5 py-6 text-sm text-[var(--ds-ink-muted)]">No earlier chats on this schedule yet.</p>
          <ul v-else class="px-3 py-2">
            <li v-for="item in chats" :key="item.id">
              <button
                type="button"
                class="pillar-history-item flex w-full flex-col gap-0.5 rounded-xl px-3 py-2.5 text-left"
                :class="{ 'is-current': item.id === chatId }"
                :disabled="busy || starting"
                @click="openEarlierChat(item.id)"
              >
                <span class="truncate text-sm font-medium">{{ item.title }}</span>
                <span class="text-xs text-[var(--ds-ink-muted)]">{{ item.id === chatId ? "This chat" : whenUsed(item.updatedAt) }}</span>
              </button>
            </li>
          </ul>
        </div>

        <div v-show="!showHistory" class="relative min-h-0 flex-1">
          <div ref="scroller" class="pillar-scroller h-full overflow-y-auto overscroll-contain" @scroll.passive="updateScrollPosition">
            <div v-if="!entries.length && !applyProgress" class="pillar-welcome mx-auto flex min-h-full w-full max-w-[30rem] flex-col justify-center">
              <div class="mx-auto text-center">
                <div class="pillar-portrait mx-auto grid place-items-center">
                  <img :src="greetingMascot" width="136" height="136" alt="Pillar, a lavender column with a cloud emblem" />
                </div>
                <h3 :key="greetingCount" class="pillar-greeting mt-3">
                  <span class="sr-only">{{ greeting }}</span>
                  <span aria-hidden="true">
                    <span v-for="(word, wordIndex) in greeting.split(' ')" :key="wordIndex" class="pillar-word" :style="{ '--i': wordIndex }">{{ word }}</span>
                  </span>
                </h3>
                <p class="pillar-rise mx-auto mt-2 max-w-[30ch] text-sm leading-relaxed text-[var(--ds-ink-muted)]" style="--i: 0">
                  A Pillar of cloud to guide the way, and a little help with your service.
                </p>
              </div>
              <div class="mt-6 flex flex-wrap justify-center gap-2">
                <button
                  v-for="(suggestion, suggestionIndex) in suggestions"
                  :key="suggestion.title"
                  type="button"
                  class="pillar-suggestion pillar-rise inline-flex min-h-11 items-center gap-2 py-1 pl-1 pr-3 text-left"
                  :style="{ '--i': suggestionIndex + 1 }"
                  @click="useSuggestion(suggestion.prompt, suggestion.attach)"
                >
                  <span class="pillar-suggestion-icon" :class="suggestion.color">
                    <UIcon :name="suggestion.icon" class="size-[18px]" aria-hidden="true" />
                  </span>
                  <span class="text-[13px] font-semibold">{{ suggestion.title }}</span>
                </button>
              </div>
            </div>

            <div
              v-else
              ref="transcript"
              class="pillar-transcript mx-auto max-w-[34rem] space-y-4"
              :class="{ 'is-restoring': restoring }"
              role="log"
              aria-label="Conversation with Pillar"
              aria-relevant="additions"
            >
              <template v-for="(entry, index) in entries" :key="index">
                <div
                  v-if="entry.type === 'message' && entry.role === 'user'"
                  :style="restoreStyle(index)"
                  class="pillar-entry pillar-mine relative flex justify-end"
                  :class="{ 'pillar-flown': flown.has(index), 'pillar-restored': index < restoredLength }"
                >
                  <div
                    class="pillar-user max-w-[88%] bg-neutral-100 dark:bg-[var(--ds-brand-soft)] px-4 py-2.5 text-sm leading-relaxed [overflow-wrap:anywhere]"
                    :class="{ 'opacity-0': flyingIndex === index }"
                    :data-user-bubble="index"
                  >
                    <span class="sr-only">You</span>
                    <p v-if="entry.text" class="whitespace-pre-wrap">{{ entry.text }}</p>
                    <p v-if="entry.attachments" class="flex items-center gap-1.5 text-xs text-[var(--ds-ink-muted)]" :class="{ 'mt-1.5': entry.text }">
                      <UIcon name="i-ph-paperclip" class="size-4 shrink-0" aria-hidden="true" />
                      {{ entry.attachments }} {{ entry.attachments === 1 ? "text" : "texts" }} attached
                    </p>
                    <div
                      v-if="entry.previews?.length"
                      class="pillar-sent-photos"
                      :class="[{ 'mt-2': entry.text || entry.attachments }, entry.previews.length === 1 ? 'pillar-sent-photos-one' : '']"
                    >
                      <button
                        v-for="(photo, photoIndex) in entry.previews.slice(0, SENT_PHOTO_TILES)"
                        :key="photo.thumb"
                        type="button"
                        class="pillar-photo-tile"
                        :style="{ '--i': photoIndex }"
                        :data-photo-origin="`${index}:${photoIndex}`"
                        :aria-label="`View page ${photoIndex + 1} of ${entry.previews.length}`"
                        @click="viewPhotos(entry.previews, photoIndex, index)"
                      >
                        <img :src="photo.thumb" alt="" decoding="async" loading="lazy" draggable="false" />
                        <span v-if="photoIndex === SENT_PHOTO_TILES - 1 && entry.previews.length > SENT_PHOTO_TILES" class="pillar-photo-more" aria-hidden="true">
                          +{{ entry.previews.length - SENT_PHOTO_TILES + 1 }}
                        </span>
                      </button>
                    </div>
                    <p v-else-if="entry.photos" class="flex items-center gap-1.5 text-xs text-[var(--ds-ink-muted)]" :class="{ 'mt-1.5': entry.text || entry.attachments }">
                      <UIcon name="i-ph-image" class="size-4 shrink-0" aria-hidden="true" />
                      {{ entry.photos }} {{ entry.photos === 1 ? "photo" : "photos" }} of notes
                    </p>
                    <p v-if="entry.documents" class="flex items-center gap-1.5 text-xs text-[var(--ds-ink-muted)]" :class="{ 'mt-1.5': entry.text || entry.attachments || entry.photos }">
                      <UIcon name="i-ph-file-pdf" class="size-4 shrink-0" aria-hidden="true" />
                      {{ entry.documents }} {{ entry.documents === 1 ? "PDF" : "PDFs" }}
                    </p>
                  </div>
                  <!-- A quiet beat between sending and Pillar starting to type. It sits
                       in the gap under the bubble, so it never moves the transcript. -->
                  <Transition name="pillar-ack">
                    <p
                      v-if="ackIndex === index"
                      class="absolute right-1 top-full mt-0.5 whitespace-nowrap text-xs text-[var(--ds-ink-muted)]"
                      aria-hidden="true"
                    >
                      Read {{ readAt }}
                    </p>
                  </Transition>
                </div>

                <div v-else-if="entry.type === 'message'" class="pillar-entry pillar-theirs flex items-start gap-2.5" :class="{ 'pillar-restored': index < restoredLength }" :style="restoreStyle(index)">
                  <PillarAvatar class="size-8" :class="{ invisible: !showAvatar(index) }" />
                  <div class="min-w-0 pt-1">
                    <p class="text-xs font-semibold">Pillar</p>
                    <PillarReply :entry="entry" />
                  </div>
                </div>

                <div v-else-if="entry.type === 'activity'" class="pillar-entry pillar-theirs flex items-start gap-2.5" :class="{ 'pillar-restored': index < restoredLength }" :style="restoreStyle(index)">
                  <PillarAvatar class="size-8" :class="{ invisible: !showAvatar(index) }" alt="Pillar" />
                  <PillarActivity :steps="entry.steps" :running="streaming && index === entries.length - 1 && !notice" />
                </div>

                <div v-else-if="entry.type === 'ask'" class="pillar-entry pillar-theirs flex items-start gap-2.5" :class="{ 'pillar-restored': index < restoredLength }" :style="restoreStyle(index)">
                  <PillarAvatar class="size-8" :class="{ invisible: !showAvatar(index) }" alt="Pillar" />
                <section class="min-w-0 flex-1 space-y-3 rounded-[var(--ds-radius-card)] bg-[var(--ds-brand-soft)] p-3.5 dark:bg-[var(--ds-night-card)]">
                  <div class="flex items-center gap-2 text-xs font-semibold text-[var(--ds-ink-muted)]">
                    <UIcon name="i-ph-question" class="size-[18px]" aria-hidden="true" />
                    {{ ask?.askId === entry.ask.askId ? "Pillar needs a detail" : "Pillar’s question" }}
                  </div>
                  <fieldset v-for="question in entry.ask.questions" :key="question.id" :disabled="busy || starting">
                    <legend class="text-sm font-medium [overflow-wrap:anywhere]">{{ question.question }}</legend>
                    <div v-if="ask?.askId === entry.ask.askId" class="mt-2 overflow-hidden rounded-xl bg-[var(--ds-surface)]">
                      <ActionCard
                        v-for="option in question.options"
                        :key="option.id"
                        :action="{ name: option.label, desc: '', icon: 'i-ph-check-circle', action: '' }"
                        :icon-override="question.kind === 'duplicate' || /song|version/i.test(question.question) ? SongsIcon : undefined"
                        :selected="choices[question.id] === option.id"
                        :class="{ 'bg-primary-100 dark:bg-[var(--ds-brand-soft)]': choices[question.id] === option.id }"
                        compact
                        @select="choose(question.id, option.id)"
                      >
                        <template v-if="choices[question.id] === option.id" #actions>
                          <UIcon name="i-ph-check" class="pillar-pop-in size-4 text-primary-700 dark:text-[var(--ds-brand-text)]" aria-hidden="true" />
                        </template>
                      </ActionCard>
                    </div>
                  </fieldset>
                  <button
                    v-if="ask?.askId === entry.ask.askId && entry.ask.questions.length > 1"
                    type="button"
                    class="pillar-press min-h-10 rounded-full bg-[var(--ds-brand)] px-4 text-sm font-semibold text-[var(--ds-ink-on-brand)] hover:enabled:bg-[var(--ds-brand-hover)] disabled:bg-neutral-200 disabled:text-neutral-600 dark:disabled:bg-[var(--ds-surface-raised)] dark:disabled:text-[var(--ds-ink-muted)]"
                    :disabled="!allAnswered || busy || starting"
                    @click="sendAnswer()"
                  >
                    Send answer
                  </button>
                </section>
                </div>

                <div v-else-if="entry.type === 'preview'" class="pillar-entry pillar-theirs flex items-start gap-2.5" :class="{ 'pillar-restored': index < restoredLength }" :style="restoreStyle(index)">
                  <PillarAvatar class="size-8" :class="{ invisible: !showAvatar(index) }" />
                  <div class="min-w-0 flex-1">
                  <PillarDraft
                    :preview="entry.preview"
                    :active="entry.preview === preview"
                    :applied="entry.applied"
                    :disabled="busy || starting"
                    @apply="applyChanges"
                  />
                  </div>
                </div>
              </template>

              <div
                v-if="applyProgress || showTyping"
                class="pillar-theirs flex items-start gap-2.5"
              >
                <PillarAvatar class="size-8" alt="Pillar" />
                <p v-if="applyProgress" class="flex min-h-8 items-center gap-2 text-xs text-[var(--ds-ink-muted)]" role="status">
                  <UIcon name="i-ph-spinner-gap" class="size-4 shrink-0 text-[var(--ds-brand-text)] motion-safe:animate-spin" aria-hidden="true" />
                  {{ applyProgress }}
                </p>
                <div v-else class="pillar-typing pillar-typing-in" role="status">
                  <!-- Second stage: a long wait gets a small bubble, so it reads as still writing. -->
                  <Transition name="pillar-typing-icon">
                    <UIcon v-if="typingLong" name="i-ph-chat-circle" class="pillar-typing-icon" aria-hidden="true" />
                  </Transition>
                  <span
                    v-for="dot in 3"
                    :key="dot"
                    class="pillar-typing-dot"
                    :style="{ animationDelay: `${(dot - 1) * 120}ms` }"
                    aria-hidden="true"
                  ></span>
                  <span class="sr-only">Waiting for Pillar</span>
                </div>
              </div>
            </div>
          </div>

          <Transition name="pillar-float">
            <button v-if="showJump" type="button" class="pillar-jump pillar-quiet absolute bottom-3 right-5 size-10" aria-label="Jump to latest message" @click="jumpToLatest">
              <UIcon name="i-ph-arrow-down" class="size-[18px]" aria-hidden="true" />
            </button>
          </Transition>
        </div>

        <footer class="pillar-footer shrink-0">
          <Transition name="pillar-drop">
          <div v-if="notice" class="pillar-notice mb-2.5 flex items-start gap-2 rounded-xl px-3 py-2 text-xs" role="alert">
            <UIcon name="i-ph-warning-circle" class="size-4 shrink-0" aria-hidden="true" />
            <p class="flex-1">{{ notice }}</p>
            <button v-if="needsUpgrade" type="button" class="shrink-0 font-semibold underline underline-offset-2" @click="showUpgrade">See plans</button>
            <button v-else-if="!chatId && !starting" type="button" class="shrink-0 font-semibold underline underline-offset-2" @click="connect">Try again</button>
          </div>
          </Transition>
          <form class="pillar-composer" @submit.prevent="sendMessage">
            <TransitionGroup v-if="attachments.length || documents.length" tag="div" name="pillar-chip" class="flex flex-wrap gap-1.5 px-2 pt-2">
              <span v-for="(attachment, index) in attachments" :key="index" class="pillar-attachment flex items-center gap-1 rounded-full pl-2 text-xs">
                <UIcon name="i-ph-paperclip" class="size-3.5 shrink-0" aria-hidden="true" />
                <span class="max-w-40 truncate">{{ attachment.name ?? `Pasted text ${index + 1}` }}</span> ({{ attachment.text.length.toLocaleString() }})
                <button type="button" class="pillar-quiet size-7" :aria-label="`Remove ${attachment.name ?? `pasted text ${index + 1}`}`" @click="attachments.splice(index, 1)">
                  <UIcon name="i-ph-x" class="size-3.5" aria-hidden="true" />
                </button>
              </span>
              <span v-for="(file, index) in documents" :key="`pdf-${index}`" class="pillar-attachment flex items-center gap-1 rounded-full pl-2 text-xs">
                <UIcon name="i-ph-file-pdf" class="size-3.5 shrink-0" aria-hidden="true" />
                <span class="max-w-40 truncate">{{ file.name }}</span> ({{ file.pages }} {{ file.pages === 1 ? "page" : "pages" }})
                <button type="button" class="pillar-quiet size-7" :aria-label="`Remove ${file.name}`" @click="documents.splice(index, 1)">
                  <UIcon name="i-ph-x" class="size-3.5" aria-hidden="true" />
                </button>
              </span>
            </TransitionGroup>
            <TransitionGroup v-if="photos.length || preparingPhotos" tag="div" name="pillar-chip" class="pillar-composer-photos flex flex-wrap gap-2 px-2 pt-2">
              <div v-for="(photo, index) in photos" :key="photo.full" class="pillar-composer-photo relative">
                <button
                  type="button"
                  class="pillar-photo-tile"
                  :data-photo-origin="`composer:${index}`"
                  :aria-label="`View page ${index + 1}`"
                  @click="viewPhotos(photos, index, 'composer')"
                >
                  <img :src="photo.thumb" alt="" decoding="async" draggable="false" />
                </button>
                <button type="button" class="pillar-photo-remove" :aria-label="'Remove page ' + (index + 1)" @click="removePhoto(index)">
                  <UIcon name="i-ph-x-bold" class="size-3" aria-hidden="true" />
                </button>
              </div>
              <div v-if="preparingPhotos" key="preparing" class="pillar-photo-tile pillar-photo-preparing" role="status" aria-label="Preparing your files">
                <CowSkeleton variant="block" :count="1" :height="56" />
              </div>
            </TransitionGroup>
            <div class="relative">
            <textarea
              ref="composer"
              v-model="draft"
              rows="1"
              :maxlength="MAX_MESSAGE_CHARS"
              class="pillar-input"
              aria-label="Message Pillar"
              :enterkeyhint="coarsePointer ? 'enter' : 'send'"
              @focus="composerFocused = true"
              @blur="composerFocused = false"
              @paste="onPaste"
              @keydown.enter="onEnter"
            />
            <Transition name="pillar-placeholder-fade" type="transition">
              <span v-if="!draft && !composerFocused" :key="suggestionIndex" class="pillar-placeholder" aria-hidden="true">
                Try “{{ composerSuggestions[suggestionIndex] }}”
              </span>
            </Transition>
            </div>
            <div class="flex min-h-10 items-center gap-2 px-2 pb-2">
              <input ref="photoInput" type="file" :accept="PILLAR_FILE_TYPES" multiple class="hidden" @change="onPhotosPicked" />
              <input ref="cameraInput" type="file" accept="image/*" capture="environment" class="hidden" @change="onPhotosPicked" />
              <div class="relative flex h-10 min-w-0 flex-1 items-center">
                <div class="pillar-tools flex min-w-0 flex-1 items-center" :class="{ 'is-hidden': voiceActive }" :inert="voiceActive">
                  <button
                    type="button"
                    class="pillar-quiet flex h-10 items-center gap-1.5 rounded-full px-2.5 text-xs"
                    :disabled="(!chatId && !blank) || busy || preparingPhotos"
                    aria-label="Add media"
                    title="Add photos, PDFs or text files to turn into slides"
                    @click="onMediaClick"
                  >
                    <UIcon :name="preparingPhotos ? 'i-ph-spinner-gap' : 'i-ph-image'" class="size-5" :class="{ 'animate-spin': preparingPhotos }" aria-hidden="true" />
                    <span class="max-sm:sr-only">Media</span>
                  </button>
                  <button
                    v-if="dictation.supported"
                    ref="micButton"
                    type="button"
                    class="pillar-quiet grid size-10 shrink-0 place-items-center rounded-full"
                    :disabled="(!chatId && !blank) || busy"
                    aria-label="Speak to Pillar"
                    :aria-pressed="false"
                    @click="toggleDictation"
                  >
                    <UIcon name="i-ph-microphone" class="size-5" aria-hidden="true" />
                  </button>
                </div>
                <!-- Speaking: the bar grows out of the mic until it is the whole row,
                     beside a send button of the same curve, and folds back into it. -->
                <Transition :css="false" @enter="openVoiceBar" @leave="closeVoiceBar">
                  <PillarVoiceBar
                    v-if="voiceActive"
                    class="absolute inset-0"
                    :analyser="dictation.analyser.value"
                    :listening="dictation.listening.value"
                    @stop="toggleDictation"
                  />
                </Transition>
              </div>
              <CowButton
                type="submit"
                size="sm"
                flat
                class="pillar-send !size-10 !min-w-0 shrink-0 !p-0"
                :style="{ clipPath: voiceActive ? SEND_SQUIRCLE : SEND_CIRCLE }"
                aria-label="Send message"
                :disabled="!canSend || dictation.transcribing.value"
              >
                <!-- Arrow turns into a paper plane once there's something to send. Two
                     stacked SVGs that only move and fade, so it stays on the compositor. -->
                <span class="pillar-send-icon" :class="{ 'is-ready': hasMessage }" aria-hidden="true">
                  <svg class="pillar-send-arrow" viewBox="0 0 24 24"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" /></svg>
                  <svg class="pillar-send-plane" viewBox="0 0 24 24"><path d="M20.5 3.5 10.6 13.4M20.5 3.5l-6.4 17.2-3.5-7.3-7.3-3.5z" /></svg>
                </span>
              </CowButton>
            </div>
          </form>
        </footer>
      </div>
    </USlideover>
  </div>
  <PillarLightbox ref="lightbox" :images="lightboxImages" :origin-of="photoOrigin" />
  <Teleport to="body">
    <Transition name="media-sheet">
      <div v-if="mediaSheetOpen" class="media-sheet-backdrop" @click.self="mediaSheetOpen = false" @keydown.esc="mediaSheetOpen = false">
        <div class="media-sheet" role="dialog" aria-modal="true" aria-label="Add media">
          <span class="media-sheet-grip" aria-hidden="true" />
          <p class="media-sheet-title">Add media</p>
          <button type="button" class="media-sheet-option" style="--i: 0" @click="pickMedia('camera')">
            <UIcon name="i-ph-camera" class="size-6" aria-hidden="true" />
            <span><strong>Take a photo</strong><small>Snap your notes</small></span>
          </button>
          <button type="button" class="media-sheet-option" style="--i: 1" @click="pickMedia('gallery')">
            <UIcon name="i-ph-images" class="size-6" aria-hidden="true" />
            <span><strong>Choose a file</strong><small>Photos, PDFs or text files</small></span>
          </button>
          <button type="button" class="media-sheet-cancel" @click="mediaSheetOpen = false">Cancel</button>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { useMediaQuery, usePreferredReducedMotion, useResizeObserver } from "@vueuse/core"
import type { Emitter } from "mitt"
import { computed, nextTick, onMounted, onScopeDispose, ref, shallowReactive, shallowRef, watch } from "vue"
import { usePillar } from "~/composables/usePillar"
import { usePillarDictation } from "~/composables/usePillarDictation"
import PillarVoiceBar from "./PillarVoiceBar.vue"
import { squirclePath } from "~/utils/squircle"
import { useAppStore } from "~/store/app"
import type { PostHog } from "posthog-js"
import { preparePillarPhoto } from "~/utils/pillarPhoto"
import { OFFICE_FILE_MESSAGE, PILLAR_FILE_TYPES, PillarFileError, pillarFileKind, preparePillarPdf, readPillarText } from "~/utils/pillarDocument"
import { dictationCorrected, joinDictation, MAX_DOCUMENTS, MAX_FILE_CHARS, MAX_PHOTOS, revokePhotoPreview, speakableText, splitPaste, type PillarDocument, type PillarPhoto, type PillarPhotoPreview } from "~/utils/pillar"
import PillarLightbox from "./PillarLightbox.vue"
import { appWideActions } from "~/utils/constants"
import PillarActivity from "./PillarActivity.vue"
import PillarAvatar from "./PillarAvatar.vue"
import PillarDraft from "./PillarDraft.vue"
import PillarReply from "./PillarReply.vue"
import ActionCard from "~/components/utils/ActionCard.vue"
import SongsIcon from "~/components/svgs/SongsIcon.vue"

const MAX_MESSAGE_CHARS = 2000
const MAX_ATTACHMENTS = 3
const mascot = "/images/pillar-mascot.svg"
const mascotAnimations = ["greeting", "idle", "thinking", "celebrate"] as const
const greetings = [
  "Let’s prepare together.",
  "What are we planning?",
  "What’s on the schedule?",
  "What shall we prepare?",
  "Let’s put it together.",
  "How can I help?",
  "Let’s plan your service.",
  "What can we work on?",
  "Where shall we begin?",
]
const suggestions = [
  { title: "Add a song", prompt: "Add Way Maker after the welcome", icon: "i-ph-music-notes-fill", color: "pillar-suggestion-songs", attach: false },
  { title: "Paste song lyrics", prompt: "Create a song from these lyrics", icon: "i-ph-clipboard-text-fill", color: "pillar-suggestion-lyrics", attach: true },
  { title: "Build a service", prompt: "Build Sunday after the welcome: 2 praise songs, 1 worship song, Psalm 23, then the sermon, with interludes", icon: "i-ph-list-plus-fill", color: "pillar-suggestion-songs", attach: false },
  { title: "Ask how to", prompt: "How do I go live?", icon: "i-ph-question-fill", color: "pillar-suggestion-lyrics", attach: false },
]
const composerSuggestions = [
  "Add Way Maker after the welcome",
  "Add a song to the end of the service",
  "Create a song from my lyrics",
  "Add Psalm 23 after the sermon",
  "Replace songs we sang in the last 3 weeks",
  "Add a 5-minute countdown at the start",
  "How do I go live?",
]

const appStore = useAppStore()
// The flag controls discovery. The API checks whether this church may use Pillar.
const { isEnabled: enabled } = useFeatureFlags("pillar")
const schedule = computed(() => appStore.currentState.activeSchedule)
const scheduleId = computed(() => schedule.value?._id)
const scheduleName = computed(() => schedule.value?.name || "Current schedule")
// Reading replies aloud, with the device's own voice. Remembered per device;
// storage may be unavailable, which just means it starts off.
const READ_ALOUD_KEY = "pillar:read-aloud"
// Hidden for now: flip this to bring the speaker button back. While it is off,
// `canSpeak` is false, so nothing is read aloud either, even on a device that
// saved "on" earlier, since there would be no button to turn it off again.
const READ_ALOUD_AVAILABLE = false
const canSpeak = READ_ALOUD_AVAILABLE && typeof window !== "undefined" && "speechSynthesis" in window
const readAloud = ref(false)
try {
  readAloud.value = canSpeak && localStorage.getItem(READ_ALOUD_KEY) === "on"
} catch {
  // No storage: stays off.
}
const speak = (text: string) => {
  if (!canSpeak || !readAloud.value) return
  const words = speakableText(text)
  if (!words) return
  window.speechSynthesis.cancel()
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(words))
}
const toggleReadAloud = () => {
  readAloud.value = !readAloud.value
  if (!readAloud.value) window.speechSynthesis.cancel()
  try {
    localStorage.setItem(READ_ALOUD_KEY, readAloud.value ? "on" : "off")
  } catch {
    // No storage: the choice lasts until the panel closes.
  }
  usePosthogCapture("PILLAR_READ_ALOUD_TOGGLED", { on: readAloud.value })
}

const { chatId, blank, newChat: openBlankChat, entries, applyProgress, ask, preview, starting, streaming, busy, notice, needsUpgrade, chats, loadingChats, loadChats, switchChat, reset, start, send, answer, apply, resume, dictate, dictationStream } =
  usePillar(scheduleId, { onReply: speak })

const open = ref(false)
const props = defineProps<{ openSource: string | null }>()
const emit = defineEmits<{ (event: "open-request-handled"): void }>()
// On a phone the panel is the whole screen, so it comes in the way every other
// mobile tab does, with a fade, instead of sliding in from the right. From the
// `sm` breakpoint up it is a side panel and keeps the slide.
const onPhone = useMediaQuery("(max-width: 639px)")
const slideoverUi = computed(() => ({
  width: "w-screen max-w-full sm:max-w-[35rem]",
  background: "bg-[var(--ds-surface)] dark:bg-[var(--ds-surface)]",
  rounded: "sm:rounded-l-[var(--ds-radius-card-lg)]",
  base: "relative flex w-full flex-col overflow-hidden focus:outline-none",
  ...(onPhone.value
    ? {
        translate: { base: "opacity-100", left: "opacity-0", right: "opacity-0", top: "opacity-0", bottom: "opacity-0" },
        transition: {
          enter: "transition-opacity ease-out duration-300",
          leave: "transition-opacity ease-out duration-200",
        },
      }
    : {}),
}))
const openPanel = (source: string) => {
  if (open.value) return
  open.value = true
  usePosthogCapture("PILLAR_OPENED", { source })
}
const greeting = ref(greetings[0] ?? "")
const chooseGreeting = () => {
  greeting.value = greetings[Math.floor(Math.random() * greetings.length)]!
}
const schedulePickerPending = ref(false)
const emitter = (useNuxtApp().$emitter || appStore.currentState.emitter) as Emitter<any> | undefined
onMounted(() => {
  watch(
    () => props.openSource,
    (source) => {
      if (source == null) return
      if (enabled.value && scheduleId.value) openPanel(source)
      emit("open-request-handled")
    },
    { immediate: true }
  )
})
const changeSchedule = () => {
  schedulePickerPending.value = true
  open.value = false
}
const openSchedulePicker = () => {
  if (!schedulePickerPending.value) return
  schedulePickerPending.value = false
  emitter?.emit("open-schedule-modal")
}
const greetingCount = ref(0)
const greetingAnimation = ref<(typeof mascotAnimations)[number]>(mascotAnimations[0])
const reducedMotion = usePreferredReducedMotion()
// A fresh image URL restarts the SVG when the panel reopens.
const greetingMascot = computed(() => reducedMotion.value === "reduce"
  ? mascot
  : `${mascot}?open=${greetingCount.value}#${greetingAnimation.value}`)
const draft = ref("")
/** Pasted text, or a text file's words with its name for the chip. The name is never sent. */
const attachments = ref<{ text: string; name?: string }[]>([])
const documents = shallowReactive<(PillarDocument & { name: string; pages: number })[]>([])
const photos = ref<(PillarPhoto & PillarPhotoPreview)[]>([])
/** A sent message shows this many tiles; the last one says how many more there are. */
const SENT_PHOTO_TILES = 4

const lightbox = ref<InstanceType<typeof PillarLightbox>>()
const lightboxImages = shallowRef<PillarPhotoPreview[]>([])
let lightboxGroup: number | "composer" = "composer"
const photoOrigin = (index: number) => {
  // Hidden photos (behind "+N") fall back to the last tile.
  const tile = lightboxGroup === "composer" ? index : Math.min(index, SENT_PHOTO_TILES - 1)
  return document.querySelector<HTMLElement>(`[data-photo-origin="${lightboxGroup}:${tile}"]`)
}
const viewPhotos = (images: PillarPhotoPreview[], index: number, group: number | "composer") => {
  lightboxGroup = group
  lightboxImages.value = images
  void lightbox.value?.show(index)
  usePosthogCapture("PILLAR_PHOTO_VIEWED", { where: group === "composer" ? "composer" : "message", photos: images.length })
}

// Photos own object URLs. Free them once nothing can show them: removed from the
// composer, or their message gone because another chat replaced the transcript.
const sentPreviews = new Set<PillarPhotoPreview>()
watch(() => entries.value, (current) => {
  if (!sentPreviews.size) return
  const kept = new Set(current.flatMap((entry) => (entry.type === "message" && entry.previews) || []))
  for (const preview of sentPreviews) {
    if (kept.has(preview)) continue
    revokePhotoPreview(preview)
    sentPreviews.delete(preview)
  }
})
onScopeDispose(() => {
  for (const preview of sentPreviews) revokePhotoPreview(preview)
  for (const photo of photos.value) revokePhotoPreview(photo)
})
// Capture the client here since worker callbacks run outside Vue setup.
const photoAnalytics = useNuxtApp().$posthog as PostHog | undefined
const photoInput = ref<HTMLInputElement>()
const cameraInput = ref<HTMLInputElement>()
const mediaSheetOpen = ref(false)
// Touch devices choose camera or gallery first; a mouse goes straight to the file picker.
const coarsePointer = useMediaQuery("(pointer: coarse)")
function onMediaClick() {
  if (coarsePointer.value) {
    mediaSheetOpen.value = true
    usePosthogCapture("PILLAR_MEDIA_SHEET_OPENED")
  } else photoInput.value?.click()
}
function pickMedia(source: "camera" | "gallery") {
  mediaSheetOpen.value = false
  photoAnalytics?.capture("PILLAR_MEDIA_SOURCE_SELECTED", { source }, { send_instantly: true })
  ;(source === "camera" ? cameraInput : photoInput).value?.click()
}
const preparingPhotos = ref(false)
let photoBatch: AbortController | undefined
onScopeDispose(() => photoBatch?.abort())
const attachNextPaste = ref(false)
const choices = ref<Record<string, string>>({})
const composer = ref<HTMLTextAreaElement>()
const composerFocused = ref(false)
const suggestionIndex = ref(0)
let suggestionTimer: ReturnType<typeof setInterval> | undefined
const scroller = ref<HTMLElement>()
const transcript = ref<HTMLElement>()
// Same follow-latest pattern as the sermon transcript: the transcript follows
// the newest text while you are at the bottom, scrolling up means you are
// reading so following stops, and the jump button (or reaching the bottom
// again) brings it back.
const BOTTOM_THRESHOLD_PX = 32
const followLatest = ref(true)
const showJump = computed(() => !followLatest.value)
let lastScrollTop = 0
let followFrame = 0
const allAnswered = computed(() => !!ask.value?.questions.every((question) => choices.value[question.id]))
const canSend = computed(
  () => (!!chatId.value || blank.value) && !starting.value && !busy.value && !preparingPhotos.value && !!(draft.value.trim() || attachments.value.length || photos.value.length || documents.length)
)
const waitingForReply = computed(() => {
  const latest = entries.value.at(-1)
  return streaming.value && !notice.value &&
    (latest?.type === "activity" || (latest?.type === "message" && latest.role === "user"))
})
// The typing dots wait a beat after you send, the way a person reads before
// they type. Only the dots wait: the request has already gone, so a reply that
// lands sooner is never held back. During the beat "Read 9:01 AM" shows under
// your message. A long wait then adds a bubble to the dots.
const TYPING_DELAY_MS = 1000
const TYPING_LONG_MS = 1800
const typingReady = ref(false)
const typingLong = ref(false)
let typingTimer: ReturnType<typeof setTimeout> | undefined
let typingLongTimer: ReturnType<typeof setTimeout> | undefined
const showTyping = computed(() => waitingForReply.value && typingReady.value)
watch(waitingForReply, (waiting) => {
  clearTimeout(typingTimer)
  clearTimeout(typingLongTimer)
  typingLong.value = false
  if (!waiting) {
    typingReady.value = false
    return
  }
  const latest = entries.value.at(-1)
  const justSent = latest?.type === "message" && latest.role === "user"
  const ready = () => {
    typingReady.value = true
    typingLongTimer = setTimeout(() => { typingLong.value = true }, TYPING_LONG_MS)
  }
  if (!justSent || reducedMotion.value === "reduce") return ready()
  typingReady.value = false
  typingTimer = setTimeout(ready, TYPING_DELAY_MS)
}, { immediate: true })
onScopeDispose(() => {
  clearTimeout(typingTimer)
  clearTimeout(typingLongTimer)
})

// Your message leaves the composer and becomes its bubble. `flown` marks the
// bubbles that arrived this way, so they skip the grow-in animation;
// `flyingIndex` hides the real bubble while its copy is in the air.
const flown = ref(new Set<number>())
const flyingIndex = ref(-1)
watch(() => entries.value.length, (length, previous) => {
  if (length < (previous ?? 0)) {
    flown.value = new Set()
    restoredLength.value = Math.min(restoredLength.value, length)
  }
})
const ackIndex = computed(() => {
  const last = entries.value.length - 1
  const latest = entries.value[last]
  return waitingForReply.value && !typingReady.value && flyingIndex.value < 0 &&
    latest?.type === "message" && latest.role === "user"
    ? last
    : -1
})
// Stamped the moment "Read" appears, in the device's own clock format (9:01 AM or 09:01).
const readAt = ref("")
watch(ackIndex, (index) => {
  if (index >= 0) readAt.value = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
})

const showAvatar = (index: number) => {
  const next = entries.value[index + 1]
  if (next) return next.type === "message" && next.role === "user"
  return !applyProgress.value && !showTyping.value
}

const updateScrollPosition = () => {
  const el = scroller.value
  if (!el || el.clientHeight === 0) return
  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
  if (distanceFromBottom <= BOTTOM_THRESHOLD_PX) {
    followLatest.value = true
  } else if (el.scrollTop < lastScrollTop) {
    // Moving up and away from the bottom. Text growing the page never lowers
    // scrollTop, so only a real scroll up lands here.
    followLatest.value = false
  }
  lastScrollTop = el.scrollTop
}

const scrollToLatest = () => {
  const el = scroller.value
  if (!el) return
  el.scrollTop = el.scrollHeight
  lastScrollTop = el.scrollTop
}

// Reply words arrive many times a second, so the jump is batched to one per
// frame and only made while following.
const followTranscript = () => {
  if (!followLatest.value || followFrame) return
  followFrame = requestAnimationFrame(() => {
    followFrame = 0
    if (followLatest.value) scrollToLatest()
  })
}

const jumpToLatest = async () => {
  followLatest.value = true
  await nextTick()
  scrollToLatest()
}

useResizeObserver(transcript, followTranscript)
watch(() => {
  const latest = entries.value.at(-1)
  return [entries.value.length, latest?.type === "message" ? latest.text : undefined]
}, followTranscript, { flush: "post" })
onScopeDispose(() => {
  if (followFrame) cancelAnimationFrame(followFrame)
})

// Earlier messages loaded into the transcript (opening a saved chat, or
// reopening the panel) glide in one after another, quickly, instead of every
// bubble scaling in at once. Only the last few are in view, so only those
// animate; live messages keep their normal grow-in.
const RESTORE_VISIBLE = 8
const RESTORE_STEP_MS = 40
const restoring = ref(false)
// Entries loaded from history keep "no animation" for good, so dropping
// is-restoring never swaps in the live grow-in and replays it.
const restoredLength = ref(0)
let restoringTimer: ReturnType<typeof setTimeout> | undefined
const restoreStyle = (index: number) => {
  if (!restoring.value) return undefined
  const first = Math.max(entries.value.length - RESTORE_VISIBLE, 0)
  return { "--restore-delay": `${Math.max(index - first, 0) * RESTORE_STEP_MS}ms`, "--restore-ms": index < first ? "0ms" : "220ms" }
}
const restoreWhile = async (load: () => Promise<unknown>) => {
  clearTimeout(restoringTimer)
  restoring.value = true
  try {
    return await load()
  } finally {
    restoredLength.value = entries.value.length
    restoringTimer = setTimeout(() => { restoring.value = false }, RESTORE_VISIBLE * RESTORE_STEP_MS + 400)
  }
}
onScopeDispose(() => clearTimeout(restoringTimer))

const connect = async () => {
  if (chatId.value || blank.value || await start()) await restoreWhile(resume)
}

const clearComposer = () => {
  // Words still on their way belong to the message that was here.
  dictation.cancel()
  photoBatch?.abort()
  draft.value = ""
  attachments.value = []
  documents.length = 0
  for (const photo of photos.value) revokePhotoPreview(photo)
  photos.value = []
  attachNextPaste.value = false
}

const showHistory = ref(false)
const toggleHistory = async () => {
  showHistory.value = !showHistory.value
  if (!showHistory.value) return
  usePosthogCapture("PILLAR_HISTORY_OPENED")
  await loadChats()
}

const openEarlierChat = async (id: string) => {
  if (!await restoreWhile(() => switchChat(id))) return
  showHistory.value = false
  clearComposer()
  await jumpToLatest()
}

/** "Today, 9:41 AM", "Yesterday", "Dec 14": how long ago a chat was last used, in the words a person would use. */
const whenUsed = (iso: string) => {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ""
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86_400_000)
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
  if (days <= 0) return `Today, ${time}`
  if (days === 1) return `Yesterday, ${time}`
  return date.toLocaleDateString([], { month: "short", day: "numeric" })
}

const newChat = async () => {
  if (!openBlankChat()) return
  showHistory.value = false
  usePosthogCapture("PILLAR_NEW_CHAT_STARTED")
  chooseGreeting()
  clearComposer()
  await jumpToLatest()
  composer.value?.focus()
}

watch(open, async (isOpen) => {
  if (suggestionTimer) clearInterval(suggestionTimer)
  suggestionTimer = undefined
  if (!isOpen) {
    // Never leave the mic on behind a closed panel. What was said stays in the text box.
    dictation.stop()
    return
  }
  usePosthogCapture("PILLAR_PANEL_OPENED", { resumedChat: entries.value.length > 0 })
  if (reducedMotion.value !== "reduce") {
    suggestionTimer = setInterval(() => {
      suggestionIndex.value = (suggestionIndex.value + 1) % composerSuggestions.length
    }, 5000)
  }
  if (!entries.value.length) chooseGreeting()
  greetingAnimation.value = mascotAnimations[Math.floor(Math.random() * mascotAnimations.length)]!
  greetingCount.value++
  await jumpToLatest()
  await connect()
})
onScopeDispose(() => {
  if (suggestionTimer) clearInterval(suggestionTimer)
})

watch(busy, (working) => {
  if (!working && open.value && !chatId.value && !blank.value) void connect()
})

watch(scheduleId, () => {
  open.value = false
  showHistory.value = false
  clearComposer()
  reset()
})

watch(ask, (current) => {
  choices.value = Object.fromEntries(
    (current?.questions ?? []).flatMap((question) => {
      const preset = question.options.find((option) => option.default)
      return preset ? [[question.id, preset.id]] : []
    })
  )
})

watch(draft, () => {
  const input = composer.value
  if (!input) return
  input.style.height = ""
  input.style.height = `${input.scrollHeight}px`
}, { flush: "post" })

const useSuggestion = (prompt: string, attach: boolean) => {
  draft.value = prompt
  attachNextPaste.value = attach
  composer.value?.focus()
}

const onPaste = (event: ClipboardEvent) => {
  const text = event.clipboardData?.getData("text/plain") ?? ""
  if (!text.trim() || (!attachNextPaste.value && !splitPaste(text).attach)) return
  event.preventDefault()
  if (attachments.value.length >= MAX_ATTACHMENTS) {
    notice.value = `You can attach up to ${MAX_ATTACHMENTS} texts to one message.`
    return
  }
  attachments.value.push({ text })
  attachNextPaste.value = false
}

/** How much of the message's room for photos and PDFs is taken. */
const fileChars = () => [...photos.value, ...documents].reduce((total, { data }) => total + data.length, 0)

/** Adds a PDF (sent as it is) or a text file (its words, like pasted text). */
const addDocument = async (file: File, kind: "pdf" | "text" | "office" | "other", signal: AbortSignal) => {
  if (kind === "office") throw new PillarFileError("office", OFFICE_FILE_MESSAGE)
  if (kind === "other") throw new PillarFileError("unsupported", "Pillar reads photos, PDFs and text files.")
  if (kind === "text") {
    if (attachments.value.length >= MAX_ATTACHMENTS) throw new PillarFileError("too_many", `You can attach up to ${MAX_ATTACHMENTS} texts to one message.`)
    const text = await readPillarText(file)
    if (signal.aborted) return
    attachments.value.push({ text, name: file.name })
    photoAnalytics?.capture("PILLAR_DOCUMENT_ADDED", { kind, sizeKb: Math.ceil(file.size / 1024) })
    return
  }
  if (documents.length >= MAX_DOCUMENTS) throw new PillarFileError("too_many", `You can send up to ${MAX_DOCUMENTS} PDFs at a time.`)
  const pdf = await preparePillarPdf(file)
  if (signal.aborted) return
  if (fileChars() + pdf.data.length > MAX_FILE_CHARS) throw new PillarFileError("too_big_together", "That's too much for one message. Send this one on its own.")
  documents.push({ ...pdf, name: file.name })
  photoAnalytics?.capture("PILLAR_DOCUMENT_ADDED", { kind, pages: pdf.pages, sizeKb: Math.ceil(file.size / 1024) })
}

const onPhotosPicked = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ""
  if (!files.length || preparingPhotos.value) return
  const source = input === cameraInput.value ? "camera" : "gallery"
  const batch = new AbortController()
  photoBatch = batch
  // A message from an earlier pick shouldn't stay up over a pick that works.
  notice.value = null
  let photosAdded = 0
  preparingPhotos.value = true
  try {
    for (const file of files) {
      const kind = pillarFileKind(file)
      try {
        if (kind !== "photo") {
          await addDocument(file, kind, batch.signal)
          if (batch.signal.aborted) return
          continue
        }
        if (photos.value.length >= MAX_PHOTOS) {
          notice.value = `You can send up to ${MAX_PHOTOS} photos at a time.`
          continue
        }
        const started = performance.now()
        const photo = await preparePillarPhoto(file, batch.signal, (stage, outcome) => {
          photoAnalytics?.capture("PILLAR_PHOTO_PROCESSING", {
            source, stage, outcome: outcome ?? "in_progress",
            size_kb: Math.ceil(file.size / 1024),
            elapsed_ms: Math.round(performance.now() - started),
          }, { send_instantly: stage === "started" || stage === "decode" || outcome === "timeout" })
        })
        if (batch.signal.aborted) {
          revokePhotoPreview(photo)
          return
        }
        if (fileChars() + photo.data.length > MAX_FILE_CHARS) {
          revokePhotoPreview(photo)
          notice.value = "That's too much for one message. Send the rest in another one."
          break
        }
        photos.value.push(photo)
        photosAdded++
      } catch (error) {
        if (batch.signal.aborted) return
        if (kind !== "photo") {
          const known = error instanceof PillarFileError ? error : null
          notice.value = known?.message ?? "That file couldn't be read. Try again, or send a photo of it."
          photoAnalytics?.capture("PILLAR_DOCUMENT_ADD_FAILED", { kind, reason: known?.reason ?? "error" })
          continue
        }
        if (error instanceof DOMException && error.name === "TimeoutError") {
          notice.value = "Preparing this photo took too long. Try a smaller photo or a screenshot. Any pages already added are still here."
          break
        }
        notice.value = `“${file.name}” couldn't be read. Try a JPEG or PNG photo.`
      }
    }
    if (photosAdded) photoAnalytics?.capture("PILLAR_NOTES_PHOTOS_ADDED", { pages: photos.value.length })
  } finally {
    photoBatch = undefined
    preparingPhotos.value = false
  }
}

/** Something typed or attached: the send arrow becomes a paper plane. */
const hasMessage = computed(() => !!draft.value.trim() || attachments.value.length > 0 || photos.value.length > 0 || documents.length > 0)

const removePhoto = (index: number) => {
  const [removed] = photos.value.splice(index, 1)
  if (removed) revokePhotoPreview(removed)
}

/** The same upgrade prompt as the rest of the app, opened on the plan that helps. */
const showUpgrade = () => {
  const tier = needsUpgrade.value ?? "teams"
  usePosthogCapture("PILLAR_UPGRADE_CLICKED", { requiredTier: tier })
  useGlobalEmit(appWideActions.showUpgradeModal, {
    tier,
    feature: tier === "teams_plus" ? "pillar-notes" : undefined,
  })
}

// Spoken words join what was typed before the mic was turned on.
let typedBeforeDictation = ""
const dictation = usePillarDictation(
  (spoken) => {
    draft.value = joinDictation(typedBeforeDictation, spoken)
  },
  {
    transcribe: dictate,
    live: dictationStream,
    onEnd: ({ source, text, seconds, fallback, failed }) => {
      const details = { source, seconds: Math.round(seconds), ...(fallback ? { fallback } : {}) }
      if (!text) return usePosthogCapture("PILLAR_DICTATION_FAILED", { ...details, reason: failed })
      dictated.push(text)
      usePosthogCapture("PILLAR_DICTATION_COMPLETED", { ...details, words: text.split(/\s+/).length })
    },
  }
)
/** What was spoken into this message, to tell Pillar and to count corrections. An emptied text box starts over. */
let dictated: string[] = []
watch(draft, (text) => {
  if (!text.trim() && !dictation.listening.value) dictated = []
}, { flush: "sync" })
watch(dictation.error, (message) => {
  if (message) notice.value = message
})
/** The voice bar shows while listening and while the words come back. */
const voiceActive = computed(() => dictation.listening.value || dictation.transcribing.value)
// The send button is a circle, and becomes a squircle of the voice bar's exact
// curve while it shows. Both paths share a command count, so it morphs.
const SEND_CIRCLE = `path('${squirclePath(40, 40, 20, 2, 12)}')`
const SEND_SQUIRCLE = `path('${squirclePath(40, 40, 20, 4, 12)}')`

const micButton = ref<HTMLButtonElement>()
/** The mic's 40px circle inside the voice bar's box, as a clip that can open to the full bar. */
const micClip = (bar: HTMLElement) => {
  const mic = micButton.value
  const left = mic ? mic.offsetLeft : 0
  const right = Math.max(0, bar.clientWidth - left - 40)
  return `inset(0 ${right}px 0 ${left}px round 20px)`
}
const voiceBarMotion = (el: Element, open: boolean, done: () => void) => {
  const bar = el as HTMLElement
  if (reducedMotion.value === "reduce") {
    const fade = bar.animate([{ opacity: open ? 0 : 1 }, { opacity: open ? 1 : 0 }], { duration: 150, easing: "ease-out" })
    fade.onfinish = done
    return
  }
  const shut = micClip(bar)
  const full = "inset(0 0px 0 0px round 20px)"
  const grow = bar.animate(
    [{ clipPath: open ? shut : full }, { clipPath: open ? full : shut }],
    open
      ? { duration: 560, easing: "cubic-bezier(.22, 1, .36, 1)" }
      : { duration: 340, easing: "cubic-bezier(.55, 0, .7, .2)" }
  )
  grow.onfinish = done
}
const openVoiceBar = (el: Element, done: () => void) => voiceBarMotion(el, true, done)
const closeVoiceBar = (el: Element, done: () => void) => voiceBarMotion(el, false, done)

const toggleDictation = () => {
  if (dictation.transcribing.value) return
  if (!dictation.listening.value) {
    typedBeforeDictation = draft.value
    usePosthogCapture("PILLAR_DICTATION_STARTED", { source: dictation.mode })
  }
  dictation.toggle()
}

type FlightStart = { left: number; top: number; right: number; fontSize: number }

/** Where the typed text sits in the composer, read before the composer clears. */
const flightStart = (): FlightStart | null => {
  const input = composer.value
  if (!input || reducedMotion.value === "reduce" || typeof Element.prototype.animate !== "function") return null
  const rect = input.getBoundingClientRect()
  const style = getComputedStyle(input)
  return {
    left: rect.left + parseFloat(style.paddingLeft),
    top: rect.top + parseFloat(style.paddingTop),
    right: (input.closest("form") ?? input).getBoundingClientRect().right,
    fontSize: parseFloat(style.fontSize),
  }
}

/**
 * Flies a copy of the new bubble from the composer to its place: it starts as
 * wide as the composer with the text where it was typed, then lifts and pulls
 * in from the left. The text keeps its final width while the background's
 * middle narrows and its rounded right edge slides inward.
 */
const flyToBubble = (from: FlightStart, index: number) => {
  const land = () => {
    if (flyingIndex.value === index) flyingIndex.value = -1
  }
  const bubble = transcript.value?.querySelector<HTMLElement>(`[data-user-bubble="${index}"]`)
  if (!bubble) return land()
  const to = bubble.getBoundingClientRect()
  const style = getComputedStyle(bubble)
  const padX = parseFloat(style.paddingLeft)
  const padY = parseFloat(style.paddingTop)
  const scale = from.fontSize / parseFloat(style.fontSize) || 1
  const startLeft = from.left - padX * scale
  const startTop = from.top - padY * scale
  const extraWidth = Math.max((from.right - startLeft) / scale - to.width, 0)

  const ghost = bubble.cloneNode(true) as HTMLElement
  ghost.removeAttribute("data-user-bubble")
  ghost.classList.remove("opacity-0")
  ghost.setAttribute("aria-hidden", "true")
  Object.assign(ghost.style, {
    position: "fixed",
    left: `${to.left}px`,
    top: `${to.top}px`,
    width: `${to.width}px`,
    height: `${to.height}px`,
    maxWidth: "none",
    margin: "0",
    zIndex: "100",
    pointerEvents: "none",
    transformOrigin: "top left",
    fontFamily: "var(--ds-font-sans)",
    color: "var(--ds-ink)",
  })

  const motion = { duration: 380, easing: "cubic-bezier(.2, .7, .2, 1)" }
  if (extraWidth > 0) {
    const capWidth = Math.min(Math.ceil(parseFloat(style.borderTopLeftRadius)), to.width / 2)
    // Overlap the center by one pixel on each side to avoid fractional seams.
    const centerWidth = to.width - 2 * (capWidth - 1)
    const background = style.backgroundColor
    const makePiece = (left: number, width: number, borderRadius = "0") => {
      const piece = document.createElement("span")
      Object.assign(piece.style, {
        position: "absolute",
        insetBlock: "0",
        left: `${left}px`,
        width: `${width}px`,
        zIndex: "-1",
        background,
        borderRadius,
        transformOrigin: "left",
      })
      return piece
    }
    const leftCap = makePiece(0, capWidth, `${style.borderTopLeftRadius} 0 0 ${style.borderBottomLeftRadius}`)
    const center = makePiece(capWidth - 1, centerWidth)
    const rightCap = makePiece(to.width - capWidth, capWidth, `0 ${style.borderTopRightRadius} ${style.borderBottomRightRadius} 0`)
    ghost.style.backgroundColor = "transparent"
    ghost.prepend(leftCap, center, rightCap)
    center.animate([
      { transform: `scaleX(${(centerWidth + extraWidth) / centerWidth})` },
      { transform: "scaleX(1)" },
    ], motion)
    rightCap.animate([
      { transform: `translateX(${extraWidth}px)` },
      { transform: "translateX(0)" },
    ], motion)
  }
  document.body.appendChild(ghost)

  const flight = ghost.animate([
    { transform: `translate(${startLeft - to.left}px, ${startTop - to.top}px) scale(${scale})` },
    { transform: "translate(0, 0) scale(1)" },
  ], motion)
  const done = () => {
    ghost.remove()
    land()
  }
  flight.finished.then(done, done)
}

const sendMessage = async () => {
  if (!canSend.value || dictation.transcribing.value) return
  if (dictation.listening.value) {
    // Sent while still speaking: wait for the last words, so they go with the message.
    await dictation.finish()
    if (dictation.error.value || !canSend.value) return
  }
  showHistory.value = false
  const text = draft.value.trim()
  const said = [...dictated]
  const spoken = said.length ? { corrected: dictationCorrected(said, text) } : undefined
  const pasted = attachments.value.map(({ text: words }) => words)
  const pdfs = documents.map(({ mediaType, data }) => ({ mediaType, data }))
  const pages = photos.value.map(({ mediaType, data }) => ({ mediaType, data }))
  // The message takes over the object URLs, so clearing the composer must not free them.
  const previews = photos.value.map(({ thumb, full }) => ({ thumb, full }))
  photos.value = []
  const from = flightStart()
  const index = entries.value.length
  if (from) {
    flown.value.add(index)
    flyingIndex.value = index
  }
  clearComposer()
  for (const preview of previews) sentPreviews.add(preview)
  void send(text, pasted, pages, previews, pdfs, spoken).then((sent) => {
    if (sent) return
    for (const preview of previews) {
      if (sentPreviews.delete(preview)) revokePhotoPreview(preview)
    }
    // The chat couldn't be created: put the words back so nothing typed is lost.
    if (!draft.value) {
      draft.value = text
      dictated = said
    }
  })
  await jumpToLatest()
  if (from) flyToBubble(from, index)
}

const onEnter = (event: KeyboardEvent) => {
  // Phone keyboards have no Shift+Enter, so Enter is a new line there and only
  // the send button sends.
  if (coarsePointer.value) return
  if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
  event.preventDefault()
  sendMessage()
}

const sendAnswer = (method: "tap" | "button" = "button") => {
  void answer({ ...choices.value }, method)
  void jumpToLatest()
}

/**
 * Picks an option. A card with one question sends on the tap: with a Send
 * button as well, people picked an option and waited for Pillar to go on
 * (six chats on 2 Dec 2026 stopped at that card).
 */
const choose = (questionId: string, optionId: string) => {
  choices.value[questionId] = optionId
  if (ask.value?.questions.length === 1 && !busy.value && !starting.value) sendAnswer("tap")
}

const applyChanges = () => {
  void apply()
  void jumpToLatest()
}
</script>

<style src="../../../design-system/tokens.css"></style>
<style scoped>
.pillar-panel {
  font-family: var(--ds-font-sans);
}

.pillar-panel {
  background: var(--ds-surface);
  color: var(--ds-ink);
}

.pillar-primary {
  background: var(--ds-brand);
  color: var(--ds-ink-on-brand);
}

.pillar-primary:hover:enabled {
  background: var(--ds-brand-hover);
}

.pillar-primary:disabled { opacity: 0.55; }

.pillar-header {
  padding: max(var(--ds-space-3), env(safe-area-inset-top)) var(--ds-space-4) var(--ds-space-3) var(--ds-space-5);
  border-bottom: 1px solid var(--ds-line);
}

.pillar-quiet {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--ds-radius-pill);
  color: var(--ds-ink-muted);
}

.pillar-quiet:hover:enabled { background: var(--ds-brand-soft); color: var(--ds-ink); }
.pillar-quiet:disabled { opacity: 0.5; }
.pillar-quiet[aria-pressed="true"] { background: var(--ds-brand-soft); color: var(--ds-ink); }

.pillar-history-item { color: var(--ds-ink); }
.pillar-history-item:hover:enabled { background: var(--ds-brand-soft); }
.pillar-history-item:disabled { opacity: 0.5; }
.pillar-history-item.is-current { background: var(--ds-brand-soft); }

.pillar-welcome,
.pillar-transcript {
  padding: var(--ds-space-5);
}

.pillar-portrait {
  width: 156px;
  height: 145px;
  border-radius: 50%;
  background: radial-gradient(ellipse, var(--ds-brand-soft), transparent 71%);
}

.pillar-greeting {
  font: 700 clamp(2.4rem, 8vw, 3.2rem)/0.98 var(--ds-font-display);
  letter-spacing: -0.02em;
  color: var(--ds-ink-strong);
  text-wrap: balance;
}

.pillar-suggestion {
  border-radius: var(--ds-radius-card);
  background: var(--ds-surface-wash);
  border: 1px solid var(--ds-line);
}

.pillar-suggestion:hover { border-color: var(--ds-purple-400); }
.pillar-suggestion { border-radius: var(--ds-radius-pill); }

.pillar-suggestion-icon {
  display: grid;
  width: 32px;
  height: 32px;
  flex: none;
  place-items: center;
  border-radius: 50%;
  color: var(--ds-ink-on-pastel);
}

.pillar-suggestion-songs { background: var(--ds-sky); }
.pillar-suggestion-lyrics { background: var(--ds-butter); }
.pillar-scroller { scrollbar-gutter: stable; }
.pillar-inset { margin-left: var(--ds-space-10); }
.pillar-user { border-radius: var(--ds-radius-card) var(--ds-radius-card) 6px var(--ds-radius-card); }

.pillar-typing {
  display: inline-flex;
  min-height: 36px;
  align-items: center;
  gap: 4px;
  padding: 0 var(--ds-space-4);
  border-radius: 9999px;
  /* The same pill as the activity row ("Searching songs"). */
  background: var(--ds-surface-raised);
  color: var(--ds-ink-muted);
}
:root:not(.dark) .pillar-typing { background: rgb(245 245 245); }

.pillar-typing-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

@media (prefers-reduced-motion: no-preference) {
  .pillar-typing-dot { animation: pillar-typing-pulse 1.2s ease-in-out infinite; }
}

.pillar-typing-icon {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
}

@keyframes pillar-typing-pulse {
  0%, 60%, 100% { opacity: 0.55; transform: translateY(0); }
  30% { opacity: 1; transform: translateY(-3px); }
}

.pillar-jump {
  background: var(--ds-surface-raised);
  box-shadow: var(--ds-shadow-menu);
  border: 1px solid var(--ds-line);
}

.pillar-footer {
  padding: var(--ds-space-2) var(--ds-space-5) max(var(--ds-space-4), env(safe-area-inset-bottom));
}

.pillar-composer {
  border-radius: var(--ds-radius-ticket);
  background: var(--ds-surface-raised);
  box-shadow: var(--ds-shadow-menu);
}


.pillar-input {
  display: block;
  width: 100%;
  min-height: 44px;
  max-height: min(148px, 24dvh);
  padding: var(--ds-space-3) var(--ds-space-4) var(--ds-space-2);
  resize: none;
  background: transparent;
  font-size: 16px;
  color: var(--ds-ink);
  outline: none;
}

.pillar-placeholder {
  position: absolute;
  top: var(--ds-space-3);
  left: var(--ds-space-4);
  right: var(--ds-space-4);
  overflow: hidden;
  color: var(--ds-ink-muted);
  font-size: 16px;
  line-height: 24px;
  text-overflow: ellipsis;
  white-space: nowrap;
  pointer-events: none;
}

@media (prefers-reduced-motion: no-preference) {
  .pillar-placeholder {
    background: linear-gradient(100deg, #9ca3af 0%, #9ca3af 24%, #ec5fc0 40%, #a855f7 52%, #4f8df7 64%, #9ca3af 80%, #9ca3af 100%);
    background-size: 240% 100%;
    background-clip: text;
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    animation: pillar-placeholder-shimmer 3.6s ease-in-out infinite;
  }
  .pillar-placeholder-fade-enter-active,
  .pillar-placeholder-fade-leave-active { transition: opacity 150ms ease, transform 150ms ease; }
  .pillar-placeholder-fade-enter-from { opacity: 0; transform: translateY(3px); }
  .pillar-placeholder-fade-leave-to { opacity: 0; transform: translateY(-3px); }
  .pillar-send { transition: clip-path 380ms cubic-bezier(.2, .7, .2, 1); }
}

@keyframes pillar-placeholder-shimmer {
  from { background-position: 180% 50%; }
  to { background-position: -80% 50%; }
}
/* Notes and the mic step back while the voice bar covers them. */
.pillar-tools { transition: opacity 160ms ease-out; }
.pillar-tools.is-hidden { opacity: 0; pointer-events: none; transition-delay: 80ms; }
.pillar-attachment { background: var(--ds-surface-wash); color: var(--ds-ink-muted); }

.pillar-send-icon { display: grid; width: 1.25rem; height: 1.25rem; }
.pillar-send-icon > svg {
  grid-area: 1 / 1;
  width: 100%;
  height: 100%;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.pillar-send-plane { opacity: 0; }
.pillar-send-icon.is-ready .pillar-send-arrow { opacity: 0; }
.pillar-send-icon.is-ready .pillar-send-plane { opacity: 1; transform: none; }

/* Photo thumbnails: in the composer, in sent messages, and the doorway to the lightbox. */
.pillar-photo-tile {
  position: relative;
  display: block;
  width: 3.5rem;
  height: 3.5rem;
  overflow: hidden;
  border-radius: var(--ds-radius-tile);
  background: var(--ds-surface-wash);
  cursor: zoom-in;
  contain: strict;
  transition: transform 160ms cubic-bezier(.2, .7, .2, 1), box-shadow 160ms ease;
}
.pillar-photo-tile img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  user-select: none;
  -webkit-user-drag: none;
  transition: transform 260ms cubic-bezier(.2, .7, .2, 1);
}
.pillar-photo-tile:hover img { transform: scale(1.06); }
.pillar-photo-tile:active { transform: scale(0.96); }
.pillar-photo-tile:focus-visible { outline: 2px solid var(--ds-brand); outline-offset: 2px; }
.pillar-photo-preparing { cursor: default; }
.pillar-photo-preparing > :deep(*) { margin-top: 0 !important; height: 100% !important; border-radius: inherit; }
.pillar-photo-remove {
  position: absolute;
  top: -0.375rem;
  right: -0.375rem;
  display: grid;
  place-items: center;
  width: 1.375rem;
  height: 1.375rem;
  border-radius: 9999px;
  background: var(--ds-ink);
  color: var(--ds-surface);
  box-shadow: 0 0 0 2px var(--ds-surface-raised);
  transition: transform 150ms ease, opacity 150ms ease;
}
/* A bigger touch target than it looks. */
.pillar-photo-remove::after { content: ""; position: absolute; inset: -0.5rem; }
.pillar-photo-remove:hover { transform: scale(1.1); }
@media (hover: hover) {
  .pillar-composer-photo .pillar-photo-remove { opacity: 0; transform: scale(0.8); }
  .pillar-composer-photo:hover .pillar-photo-remove,
  .pillar-composer-photo:focus-within .pillar-photo-remove { opacity: 1; transform: scale(1); }
}
.pillar-sent-photos {
  display: grid;
  grid-template-columns: repeat(2, 5.5rem);
  gap: 0.25rem;
  justify-content: end;
}
.pillar-sent-photos .pillar-photo-tile { width: 5.5rem; height: 5.5rem; border-radius: 10px; }
.pillar-sent-photos-one { grid-template-columns: 11.25rem; }
.pillar-sent-photos-one .pillar-photo-tile { width: 11.25rem; height: 8.5rem; }
.pillar-photo-more {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: rgb(12 15 25 / 0.55);
  color: var(--ds-white, #fff);
  font-size: 1rem;
  font-weight: 600;
}
.pillar-notice { background: var(--ds-coral-wash); color: var(--ds-ink-on-pastel); }

.pillar-panel :deep(button:focus-visible),
.pillar-panel :deep(summary:focus-visible) {
  outline: 2px solid var(--ds-focus-ring);
  outline-offset: 3px;
}
/* The send button is clipped to its shape, so its focus ring sits inside. */
.pillar-panel :deep(.pillar-send:focus-visible) { outline-color: #fff; outline-offset: -4px; }

.pillar-word { display: inline-block; margin-right: 0.22em; }
.pillar-word:last-child { margin-right: 0; }

/* Motion. Opacity and transform only (the greeting's blur runs once per open),
   on the design system's quick-out ease, and none of it under reduced motion. */
@media (prefers-reduced-motion: no-preference) {
  .pillar-entry { animation: pillar-enter 180ms cubic-bezier(.2, .7, .2, 1) both; }

  /* Messages arrive like iMessage bubbles: each grows out of its corner with
     a small overshoot. Yours from the bottom right, Pillar's from the bottom
     left beside the avatar, which pops in a beat after. */
  .pillar-mine { animation: none; }
  .pillar-mine .pillar-user { transform-origin: bottom right; animation: pillar-bubble 420ms cubic-bezier(.2, .7, .2, 1) both; }
  .pillar-theirs { transform-origin: bottom left; animation: pillar-bubble-soft 380ms cubic-bezier(.2, .7, .2, 1) both; }
  .pillar-theirs > .pillar-face { animation: pillar-pop 260ms cubic-bezier(.2, .7, .2, 1) 60ms both; }
  .pillar-typing-in { transform-origin: bottom left; animation: pillar-bubble 360ms cubic-bezier(.2, .7, .2, 1) both; }
  /* Loaded history: the last few messages fade up one after another, fast.
     Older ones are off screen and simply appear. */
  .pillar-restored.pillar-mine .pillar-user,
  .pillar-restored.pillar-theirs,
  .pillar-restored.pillar-theirs > .pillar-face { animation: none; }
  .is-restoring .pillar-mine .pillar-user,
  .is-restoring .pillar-theirs {
    transform-origin: center;
    animation: pillar-restore var(--restore-ms, 220ms) cubic-bezier(.2, .7, .2, 1) var(--restore-delay, 0ms) both;
  }
  .is-restoring .pillar-theirs > .pillar-face { animation: none; }
  /* A bubble that flew in from the composer has already arrived. */
  .pillar-mine.pillar-flown .pillar-user { animation: none; }

  .pillar-ack-enter-active { transition: opacity 200ms cubic-bezier(.2, .7, .2, 1), transform 200ms cubic-bezier(.2, .7, .2, 1); }
  .pillar-ack-leave-active { transition: opacity 150ms ease-out; }
  .pillar-ack-enter-from { opacity: 0; transform: translateY(-3px); }
  .pillar-ack-leave-to { opacity: 0; }

  .pillar-typing-icon-enter-active { transition: opacity 220ms cubic-bezier(.2, .7, .2, 1), transform 220ms cubic-bezier(.2, .7, .2, 1), width 220ms cubic-bezier(.2, .7, .2, 1), margin-right 220ms cubic-bezier(.2, .7, .2, 1); }
  .pillar-typing-icon-enter-from { opacity: 0; transform: scale(0.4); width: 0; margin-right: -4px; }

  /* The signature reveal: each word of the greeting blurs into focus. */
  .pillar-word {
    animation: pillar-focus 800ms cubic-bezier(.2, .7, .2, 1) both;
    animation-delay: calc(var(--i) * 70ms);
    user-select: none;
  }
  /* Then the line under it and the suggestions settle in, one after another. */
  .pillar-rise { animation: pillar-enter 300ms cubic-bezier(.2, .7, .2, 1) both; animation-delay: calc(320ms + var(--i) * 50ms); }

  .pillar-suggestion,
  .pillar-quiet,
  .pillar-press { transition: transform 80ms, background-color 80ms, color 80ms; }
  .pillar-suggestion:hover { transform: translateY(-1px); }
  .pillar-suggestion:active,
  .pillar-press:active:enabled { transform: translateY(1px); }
  .pillar-quiet:active:enabled { transform: scale(0.94); }

  .pillar-send-icon { transition: transform 120ms cubic-bezier(.2, .7, .2, 1); }
  .pillar-send:hover:enabled .pillar-send-icon { transform: translateY(-2px); }
  .pillar-send:hover:enabled .pillar-send-icon.is-ready { transform: translate(2px, -2px); }
  .pillar-send-arrow,
  .pillar-send-plane { transition: transform 300ms cubic-bezier(.2, .7, .2, 1), opacity 180ms ease; }
  .pillar-send-plane { transform: translate(-4px, 4px) rotate(-45deg) scale(0.6); }
  .pillar-send-icon.is-ready .pillar-send-arrow { transform: rotate(45deg) scale(0.6); transition-duration: 240ms, 120ms; }
  .pillar-send-icon.is-ready .pillar-send-plane { transition-delay: 60ms; }

  .pillar-pop-in { animation: pillar-pop 220ms cubic-bezier(.2, .7, .2, 1) both; }

  .pillar-float-enter-active,
  .pillar-float-leave-active { transition: opacity 200ms cubic-bezier(.2, .7, .2, 1), transform 200ms cubic-bezier(.2, .7, .2, 1); }
  .pillar-float-enter-from,
  .pillar-float-leave-to { opacity: 0; transform: translateY(6px); }

  .pillar-drop-enter-active,
  .pillar-drop-leave-active { transition: opacity 250ms cubic-bezier(.2, .7, .2, 1), transform 250ms cubic-bezier(.2, .7, .2, 1); }
  .pillar-drop-enter-from,
  .pillar-drop-leave-to { opacity: 0; transform: translateY(6px); }

  .pillar-chip-enter-active,
  .pillar-chip-leave-active { transition: opacity 180ms cubic-bezier(.2, .7, .2, 1), transform 180ms cubic-bezier(.2, .7, .2, 1); }
  .pillar-chip-enter-from,
  .pillar-chip-leave-to { opacity: 0; transform: scale(0.92); }
  .pillar-chip-move { transition: transform 200ms cubic-bezier(.2, .7, .2, 1); }
  .pillar-composer-photos .pillar-chip-enter-from { transform: scale(0.6) translateY(6px); }
  /* Sent thumbnails settle in one after another as the bubble lands. */
  .pillar-mine .pillar-sent-photos .pillar-photo-tile {
    animation: pillar-photo-in 360ms cubic-bezier(.2, .7, .2, 1) both;
    animation-delay: calc(120ms + var(--i, 0) * 50ms);
  }
}
@keyframes pillar-photo-in {
  from { opacity: 0; transform: scale(0.85); }
}

@keyframes pillar-focus {
  from { opacity: 0; filter: blur(10px); color: var(--ds-purple-400); }
  60% { opacity: 1; }
  to { opacity: 1; filter: blur(0); color: inherit; }
}

@keyframes pillar-bubble {
  0% { opacity: 0; transform: translateY(12px) scale(0.6); }
  55% { opacity: 1; transform: translateY(-1px) scale(1.035); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
}

/* Lighter for wide entries (cards, replies), where a big scale would lurch. */
@keyframes pillar-bubble-soft {
  0% { opacity: 0; transform: translateY(8px) scale(0.94); }
  60% { opacity: 1; transform: translateY(-1px) scale(1.008); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
}

@keyframes pillar-restore {
  from { opacity: 0; transform: translateY(10px); }
  to { opacity: 1; transform: translateY(0); }
}

@keyframes pillar-pop {
  from { opacity: 0; transform: scale(0.5); }
  to { opacity: 1; transform: scale(1); }
}

@keyframes pillar-enter {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}

/* Phones: the panel is the whole screen, so give the content back the
   side padding a 35rem sheet needs. */
@media (max-width: 639px) {
  .pillar-header { padding-left: var(--ds-space-4); padding-right: var(--ds-space-3); }
  .pillar-welcome,
  .pillar-transcript { padding: var(--ds-space-4); }
  .pillar-footer { padding-left: var(--ds-space-3); padding-right: var(--ds-space-3); }
  .pillar-jump { right: var(--ds-space-3); }
}

@media (max-height: 620px) {
  .pillar-portrait { width: 110px; height: 100px; }
  .pillar-portrait img { width: 94px; }
}
.media-sheet-backdrop { position: fixed; inset: 0; z-index: 100; display: flex; align-items: flex-end; justify-content: center; background: rgb(0 0 0 / 0.45); }
.media-sheet { width: 100%; max-width: 28rem; padding: 0.5rem 1rem calc(1rem + env(safe-area-inset-bottom)); border-radius: 1.5rem 1.5rem 0 0; background: var(--ds-surface-raised); color: inherit; display: flex; flex-direction: column; gap: 0.5rem; will-change: transform; }
.media-sheet-grip { align-self: center; width: 2.5rem; height: 0.25rem; border-radius: 999px; background: currentColor; opacity: 0.2; margin-bottom: 0.25rem; }
.media-sheet-title { font-size: 0.8rem; opacity: 0.6; text-align: center; margin-bottom: 0.25rem; }
.media-sheet-option { display: flex; align-items: center; gap: 0.875rem; padding: 0.875rem 1rem; border-radius: 1rem; text-align: left; background: rgb(128 128 128 / 0.1); transition: transform 0.15s ease, background-color 0.15s ease; }
.media-sheet-option:active { transform: scale(0.97); background: rgb(128 128 128 / 0.2); }
.media-sheet-option > :first-child { color: rgb(168 85 247); }
.media-sheet-option span { display: flex; flex-direction: column; }
.media-sheet-option strong { font-size: 0.95rem; font-weight: 600; }
.media-sheet-option small { font-size: 0.75rem; opacity: 0.6; }
.media-sheet-cancel { padding: 0.75rem; border-radius: 1rem; font-weight: 500; opacity: 0.75; }
.media-sheet-enter-active, .media-sheet-leave-active { transition: opacity 0.22s ease; }
.media-sheet-enter-active .media-sheet { transition: transform 0.32s cubic-bezier(0.32, 0.72, 0, 1); }
.media-sheet-leave-active .media-sheet { transition: transform 0.2s ease-in; }
.media-sheet-enter-from, .media-sheet-leave-to { opacity: 0; }
.media-sheet-enter-from .media-sheet, .media-sheet-leave-to .media-sheet { transform: translateY(100%); }
.media-sheet-enter-active .media-sheet-option { animation: media-option-in 0.3s cubic-bezier(0.32, 0.72, 0, 1) both; animation-delay: calc(0.08s + var(--i) * 0.05s); }
@keyframes media-option-in { from { opacity: 0; transform: translateY(0.75rem); } }
@media (prefers-reduced-motion: reduce) {
  .media-sheet-enter-active .media-sheet, .media-sheet-leave-active .media-sheet { transition: none; }
  .media-sheet-enter-active .media-sheet-option { animation: none; }
}
</style>
