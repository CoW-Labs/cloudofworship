<template>
  <div
    ref="editorRoot"
    data-cow-popover-boundary
    class="main relative h-full min-h-0 flex flex-col rounded-xl bg-[#f1f3f6] dark:bg-[#222938] p-1"
    @dragenter="onBgDragEnter"
    @dragover="onBgDragOver"
    @dragleave="onBgDragLeave"
    @drop="onBgDrop"
  >
    <!-- MEDIA DOWNLOAD PROGRESS — shown while this slide's video/media is being
         fetched into the local cache. Mirrors the loading bar in the Navbar. -->
    <UProgress
      v-if="mediaDownloadProgress !== null"
      class="absolute inset-x-0 top-0 z-50 rounded-none"
      :value="mediaDownloadValue"
      :max="100"
      size="xs"
    />
    <div
      v-if="currentLocalTransfer?.status === 'failed'"
      class="absolute inset-x-2 top-2 z-50 flex items-center justify-between gap-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 shadow dark:bg-red-950/90 dark:text-red-200"
    >
      <span class="truncate">
        This media is only available for this session and is not durably saved.
      </span>
      <div class="flex shrink-0 items-center gap-2">
        <button class="font-semibold hover:underline" @click="retryLocalSave">
          Retry
        </button>
        <button
          class="font-semibold hover:underline"
          @click="removeFailedMedia"
        >
          Remove
        </button>
      </div>
    </div>
    <EmptyState
      v-if="isDraggingBackgroundFile && slide"
      tinted
      icon="i-bx-cloud-upload"
      sub="Drop to set as slide background"
      class="absolute inset-0 z-40 pointer-events-none"
    />
    <div v-if="slide" class="editor-header z-20 shrink-0">
      <div
        v-if="slide"
        class="toolbar w-[100%] px-3 py-1 min-h-[44px] bg-[#f1f3f6] dark:bg-[#222938] flex items-center justify-between gap-1"
      >
        <template v-if="slide">
          <div
            class="slide-name flex items-center gap-1 top-1 text-gray-700 dark:text-[#d5dae3] shrink-0"
          >
            <!-- Hidden on mobile: the editor is a full-screen sheet there and
                 its header already carries the slide name, so repeating it here
                 only squeezes the controls that have nowhere else to go. -->
            <h4 class="font-medium text-nowrap hidden md:block">
              {{ useShortSlideName(slide, { longer: true }) }}
            </h4>
            <SlideChip
              :slide-type="slide?.type"
              :slide-sub-type="(slide?.data as ExtendedFileT)?.type"
              :slide-mode="slide?.slideMode"
              class="hidden md:inline-flex"
              dark-mode
            />
            <!-- Editing by indicator -->
            <CowTooltip
              v-if="editingBy"
              :text="`${editingBy.userName} is on this slide`"
              placement="bottom"
            >
              <div
                class="w-6 h-6 rounded-full flex items-center justify-center text-white text-xs font-medium ring-2 ring-white shadow animate-pulse ml-1"
                :style="{ backgroundColor: editingBy.theme || '#f59e0b' }"
              >
                <img
                  v-if="editingBy.avatar"
                  :src="editingBy.avatar"
                  :alt="editingBy.userName"
                  class="w-full h-full rounded-full object-cover"
                />
                <span v-else>{{
                  editingBy.userName?.charAt(0)?.toUpperCase() || "?"
                }}</span>
              </div>
            </CowTooltip>
            <!-- The same menu the slide's card carries. On mobile the editor
                 covers the grid, so this is the only place those actions can be
                 reached while a slide is open. -->
            <SlideActionsMenu
              :slide="slide"
              trigger-class="rounded-full hover:!bg-gray-200 dark:hover:!bg-[#2b3242]"
              @duplicate="$emit('duplicate', $event)"
              @duplicate-as-overlay="$emit('duplicate-as-overlay', $event)"
              @save-slide="$emit('save-slide', $event)"
              @save-as-template="$emit('save-as-template', $event)"
            />
          </div>
          <!-- The scrolling control strip. Flattened out of the old
               `.right-group` wrapper so it is a direct flex child: it takes the
               space between the slide name and Go Live and scrolls inside it.

               Controls are pushed right by a collapsing spacer, not
               `justify-end`: an overflowing end-justified flex row cannot
               scroll back past its start, which clipped the verse switch. The
               spacer shrinks to zero once the row overflows, so it scrolls. -->
          <!-- Strip and fades share one grid cell rather than a `relative`
               wrapper: a positioned wrapper would become the containing block
               of the verse / setlist-song picker, shrinking it from the full
               editor width to this strip's. -->
          <div class="flex-1 min-w-0 grid grid-cols-[minmax(0,1fr)]">
            <div
              ref="actionsStrip"
              class="actions cow-scroll-strip overflow-x-auto [grid-area:1/1] flex items-center gap-1 min-w-0"
            >
              <div class="hidden md:block flex-1 min-w-0" aria-hidden="true" />
              <!-- VERSE SWITCH -->
              <BibleVerseSwitch
                v-if="
                  (slide?.type === slideTypes?.bible ||
                    slide?.type === slideTypes?.hymn ||
                    slide?.type === slideTypes?.song ||
                    slide?.type === slideTypes?.songSetlist) &&
                  !isEmptySongSetlist
                "
                v-model="verse"
                :slide="slide"
                data-tour="verse-switch"
                @previous-verse="handlePreviousVerse"
                @next-verse="handleNextVerse"
                @goto-verse="$emit('goto-verse', verse, selectedBibleVersion)"
                @take-live="$emit('take-live')"
                @predict="predictVerseInput($event as HTMLInputElement)"
              />
              <!-- Chapter verse list — revealed on hover of the verse switcher,
                 or while its input has focus. Must stay the immediate next
                 sibling of .verse-switch for the `+ .verse-preview` CSS to work. -->
              <PreviewVerses
                v-if="
                  (slide?.type === slideTypes.hymn ||
                    slide?.type === slideTypes.song ||
                    slide?.type === slideTypes.songSetlist ||
                    slide?.type === slideTypes.bible) &&
                  !isEmptySongSetlist
                "
                class="preview-verses"
                :slide="slide"
                :verse="verse"
                @goto-verse="$emit('goto-verse', $event, selectedBibleVersion)"
                @goto-song="goToSetlistSong"
                @remove-song="removeSetlistSong"
                @reorder-songs="reorderSetlistSongs"
              />
              <!-- Component to Auto complete Bible Books while typing -->
              <BibleAutoComplete
                v-if="slide?.type === slideTypes.bible && !verse?.includes(':')"
                :verse="verse"
                @goto-book="predictVerseInput(undefined, $event)"
                @book-options="searchedBibleBookOptions = $event"
              />

              <!-- PAGE SWITCH — presentation slides -->
              <div
                v-if="slide?.type === slideTypes.presentation"
                class="page-switch button-group bg-gray-100 dark:bg-[#171d2b] rounded-full mx-1 flex items-center gap-1 h-[32px] px-1 pr-1 mr-0 relative"
              >
                <CowTooltip
                  text="Previous page"
                  :shortcut="shortcutIds.previousVerse"
                >
                  <UButton
                    variant="ghost"
                    color="gray"
                    class="p-1 rounded-full text-gray-500 dark:text-[#7d8695]"
                    icon="i-bx-chevron-left"
                    :disabled="(slide.presentationPageIndex ?? 0) <= 0"
                    @click="handlePreviousPage"
                  />
                </CowTooltip>
                <span
                  class="text-xs font-medium px-1 text-gray-900 dark:text-[#d5dae3] min-w-[5ch] text-center"
                >
                  {{ (slide.presentationPageIndex ?? 0) + 1 }} /
                  {{ slide.presentationObjects?.length ?? 1 }}
                </span>
                <CowTooltip text="Next page" :shortcut="shortcutIds.nextVerse">
                  <UButton
                    variant="ghost"
                    color="gray"
                    class="p-1 rounded-full text-gray-500 dark:text-[#7d8695]"
                    icon="i-bx-chevron-right"
                    :disabled="
                      (slide.presentationPageIndex ?? 0) >=
                      (slide.presentationObjects?.length ?? 1) - 1
                    "
                    @click="handleNextPage"
                  />
                </CowTooltip>
              </div>
              <PreviewPages
                v-if="slide?.type === slideTypes.presentation"
                class="preview-pages"
                :slide="slide"
                @goto-page="handleGotoPage"
              />
              <BibleVersionSelect
                v-if="slide?.type === slideTypes?.bible"
                class="h-[34px] shrink-0"
                data-tour="bible-version"
                :bibleVersionInherited="selectedBibleVersion"
                @change="onUpdateBibleVersion($event)"
              />
              <SlidePairVisibility v-if="slidePair" :pair-id="slidePair.id" />
              <!-- TABS: Scripture / Background / Layout -->
              <div class="tabs flex items-center gap-1 shrink-0">
                <template v-for="(tab, i) in visibleTabs" :key="tab.key">
                  <div
                    v-if="i > 0"
                    class="w-px h-4 bg-gray-200 dark:bg-white/10"
                  ></div>
                  <CoWPopover
                    :open="activePanel === tab.key"
                    :boundary="editorRoot"
                    :max-width="
                      tab.key === 'background'
                        ? backgroundPopoverSize.width
                        : tab.key === 'scripture'
                        ? scripturePopoverSize.width
                        : tab.key === 'interlude'
                        ? interludePopoverSize.width
                        : tab.key === 'camera'
                        ? cameraPopoverSize.width
                        : tab.key === 'pair'
                        ? pairSectionSize.width
                        : tab.key === 'transition'
                        ? transitionPopoverSize.width
                        : layoutPopoverSize.width
                    "
                    :max-height="
                      tab.key === 'background'
                        ? backgroundPopoverSize.height
                        : tab.key === 'scripture'
                        ? scripturePopoverSize.height
                        : tab.key === 'interlude'
                        ? interludePopoverSize.height
                        : tab.key === 'camera'
                        ? cameraPopoverSize.height
                        : tab.key === 'pair'
                        ? pairSectionSize.height
                        : tab.key === 'transition'
                        ? transitionPopoverSize.height
                        : layoutPopoverSize.height
                    "
                    :boundary-overflow="120"
                    panel-class="!rounded-[18px] !bg-[#f1f3f6] !shadow-none !ring-0 dark:!bg-[#131724]"
                    @update:open="onPanelOpenChange(tab.key, $event)"
                  >
                    <CowTooltip
                      :text="tab.hint"
                      :prevent="activePanel === tab.key"
                    >
                      <button
                        type="button"
                        class="px-3 py-1.5 rounded-full text-sm font-medium transition-colors whitespace-nowrap"
                        :class="
                          activePanel === tab.key
                            ? 'bg-gray-200 dark:bg-[#171d2b] text-gray-900 dark:text-white'
                            : 'text-gray-500 dark:text-[#a7afbd] hover:text-gray-900 dark:hover:text-white'
                        "
                      >
                        {{ tab.label }}
                      </button>
                    </CowTooltip>

                    <template #panel>
                      <div class="h-full w-full bg-[#f1f3f6] dark:bg-[#131724]">
                        <GotoScripture
                          v-if="tab.key === 'scripture'"
                          :verse="verse"
                          :version="selectedBibleVersion"
                          @goto-verse="onScriptureGoto"
                          @close="activePanel = null"
                          @resize="scripturePopoverSize = $event"
                        />
                        <SlideBackgroundPanel
                          v-else-if="tab.key === 'background'"
                          :slide="slide"
                          show-transparency
                          @select="onSelectBackground"
                          @update:transparent-background="onUpdateTransparentBackground"
                          @loading-change="onBgPanelLoading"
                          @upload-files="onPanelUploadFiles"
                          @resize="backgroundPopoverSize = $event"
                          @close="activePanel = null"
                        />
                        <InterludeBackgroundPanel
                          v-else-if="tab.key === 'interlude'"
                          :slide="slide"
                          @select="onSelectInterludeVariant"
                          @save-texts="onSaveInterludeTexts"
                          @save-style="patchInterlude"
                          @resize="interludePopoverSize = $event"
                          @close="activePanel = null"
                        />
                        <div
                          v-else-if="tab.key === 'pair' && slidePair"
                          class="h-full flex flex-col"
                        >
                          <div
                            class="shrink-0 px-3 pt-3"
                            :style="{ height: `${PAIR_TABS_HEIGHT}px` }"
                          >
                            <UTabs v-model="pairSection" :items="pairSections" />
                          </div>
                          <div
                            v-if="pairSection === 0"
                            class="flex-1 min-h-0 overflow-y-auto px-3 pb-3 pt-5"
                          >
                            <div
                              :ref="(el: any) => (pairPanelContent = el ?? null)"
                            >
                              <SlidePairPanel :pair-id="slidePair.id" />
                            </div>
                          </div>
                          <!-- The pair's own backdrop. Writes to the pair only;
                               the Background tab still edits this slide's. -->
                          <SlideBackgroundPanel
                            v-else
                            class="flex-1 min-h-0 mt-4"
                            :slide="pairBackgroundSlide"
                            @select="onSelectPairBackground"
                            @upload-files="onPairBackgroundUpload"
                            @resize="pairBackgroundPopoverSize = $event"
                            @close="activePanel = null"
                          />
                        </div>
                        <div
                          v-else-if="tab.key === 'camera'"
                          class="h-full overflow-y-auto p-3"
                        >
                          <CameraForm
                            :ref="(el: any) => (cameraPanelContent = el?.$el ?? null)"
                            :model-value="cameraInput"
                            @update:model-value="patchCamera"
                          />
                        </div>
                        <SlideTransitionPanel
                          v-else-if="tab.key === 'transition'"
                          :value="slide?.slideStyle?.transition"
                          @select="onSelectTransition"
                          @resize="transitionPopoverSize = $event"
                        />
                        <BibleThemeSelection
                          v-else
                          :value="slide?.slideStyle?.theme"
                          @select="onSelectTheme"
                          @resize="layoutPopoverSize = $event"
                        />
                      </div>
                    </template>
                  </CoWPopover>
                </template>
              </div>
            </div>
            <div class="[grid-area:1/1] relative pointer-events-none">
              <CowScrollFade
                :start="actionsFadeStart"
                :end="actionsFadeEnd"
                color="var(--cow-editor-bg)"
              />
            </div>
          </div>

          <!-- GO LIVE -->
          <CowTooltip
            :text="
              slide.slideMode === 'overlay'
                ? isActiveOverlay
                  ? 'Clear overlay'
                  : 'Show overlay'
                : slidePair
                ? 'Take the pair live'
                : 'Take slide live'
            "
            :shortcut="shortcutIds.promoteActiveSlide"
          >
            <UButton
              variant="ghost"
              color="gray"
              data-tour="editor-go-live"
              class="go-live shrink-0 rounded-full px-4 h-[34px] gap-1.5 font-medium bg-gray-200/80 dark:bg-[#2b3242] text-gray-900 dark:text-white hover:bg-gray-300 dark:hover:bg-[#333c4e]"
              :disabled="
                currentLocalTransfer?.status === 'pending' ||
                currentLocalTransfer?.status === 'failed'
              "
              @click="$emit('take-live')"
            >
              <CloseIcon
                v-if="slide.slideMode === 'overlay' && isActiveOverlay"
                class="w-4 h-4"
              />
              <StackSimpleIcon
                v-else-if="slide.slideMode === 'overlay'"
                class="w-4 h-4"
              />
              <GoLiveIcon v-else class="w-4 h-4" />
              <!-- {{
                slide.slideMode === "overlay"
                  ? isActiveOverlay
                    ? "Clear Overlay"
                    : "Show Overlay"
                  : "Go Live"
              }} -->
            </UButton>
          </CowTooltip>
        </template>
      </div>

      <TipTapToolbar
        v-if="slide?.type === slideTypes.text"
        :editor="focusedEditor"
        :slide-id="slide?.id"
      />
      <SlideContentToolbar
        v-else-if="
          slide &&
          !isEmptySongSetlist &&
          slide.type !== slideTypes.interlude
        "
        :slide="toolbarSlide!"
        @update-camera="patchCamera({ ...cameraInput, ...$event })"
        @update-style="onToolbarStyle($event)"
        @update-song-lyrics="onUpdateSongLyrics($event)"
        @update-font="onUpdateFont($event)"
        @update-lines-per-slide="onUpdateSongLines($event)"
        @update-media-seek-position="
          onUpdateMediaSeekPosition({
            ...slide.slideStyle,
            mediaSeekPosition: 0,
          })
        "
        @update-media-seek="onUpdateMediaSeek($event)"
        @update-bg-fill-type="
          onUpdateSlideStyle({
            ...slide.slideStyle,
            backgroundFillType: $event,
          })
        "
      />
    </div>

    <!-- MAIN CONTENT — preview region (overlay panels layer on top) -->
    <div class="body relative z-0 flex-1 min-h-0 overflow-hidden isolate">
      <EmptyState
        v-if="!slide"
        icon="i-bx-slideshow"
        svg-icon="NoSlidesIcon"
        sub="Select slide above to start editing"
        action=""
        action-text=""
      />
      <template v-else-if="slide">
        <EmptyState
          v-if="isEmptySongSetlist"
          icon="i-lucide-list-music"
          sub="Add songs to this setlist from the song list"
          action=""
          action-text=""
          class="h-[100%] bg-[#222938] rounded-b-2xl"
        />
        <!-- IMAGE NOT AVAILABLE ON THIS DEVICE NOTICE -->
        <div
          v-else-if="imageNotAvailable"
          class="h-[100%] flex flex-col items-center justify-center gap-4 p-6 text-center bg-[#222938] rounded-b-2xl"
        >
          <IconWrapper
            name="i-bx-image-alt"
            size="12"
            class="text-primary-400"
          />
          <div>
            <h3 class="text-white font-semibold text-md">
              {{ imageUnavailableCopy.title }}
            </h3>
            <p class="text-primary-300 text-sm mt-1 max-w-[260px] mx-auto">
              {{ imageUnavailableCopy.description }}
            </p>
          </div>
          <CowButton
            v-if="imageUnavailableReason === 'quota'"
            size="sm"
            class="mt-1"
            @click="
              isTeamsPlan
                ? useGlobalEmit(appWideActions.openSettings, 'Storage Settings')
                : useGlobalEmit('show-upgrade-modal')
            "
          >
            <template #leading>
              <IconWrapper name="i-bxs-award" class="w-4 h-4" />
            </template>
            {{ isTeamsPlan ? "Manage Storage" : "Upgrade to Teams" }}
          </CowButton>
        </div>
        <!-- CAMERA — the slide's own camera only, never a stand-in. Paused
             where one page holds the camera at a time while a camera is on
             the projector: opening it here would black out the projector. -->
        <div
          v-else-if="slide.type === slideTypes.camera"
          class="h-[100%] relative rounded-b-2xl overflow-hidden"
        >
          <CameraFeed
            v-if="editorCameraData?.deviceId && !editorCameraPaused"
            :data="editorCameraData"
            quality="preview"
            assigned-only
            remote
            :remote-only="cameraIsExclusive && cameraOnAir"
            :release-immediately="cameraIsExclusive"
          />
          <CameraPlaceholder
            v-else
            size="lg"
            :title="slide.name || 'Camera'"
            :subtitle="
              editorCameraPaused
                ? 'Preview paused while a camera is on the projector'
                : 'No camera selected'
            "
          />
        </div>
        <div
          v-else
          class="h-full relative overflow-hidden rounded-b-2xl"
          :class="{
            'template-canvas-viewport': usesTemplateCanvas(slide),
            'bg-black': usesTemplateCanvas(slide) && !slide?.slideStyle?.transparentBackground,
            'transparent-slide-preview': slide?.slideStyle?.transparentBackground,
          }"
        >
          <div
            class="h-[100%] relative text-white bg-no-repeat transition-all rounded-b-2xl overflow-hidden"
            :class="{
              'template-canvas-frame': usesTemplateCanvas(slide),
              'bg-[#222938]': !slide?.slideStyle?.transparentBackground,
              'bg-center bg-cover':
                slide?.slideStyle?.backgroundFillType ===
                  backgroundFillTypes.crop ||
                slide?.slideStyle?.backgroundFillType == undefined,
              'bg-top bg-cover':
                slide?.slideStyle?.backgroundFillType ===
                backgroundFillTypes.cropTop,
              'bg-bottom bg-cover':
                slide?.slideStyle?.backgroundFillType ===
                backgroundFillTypes.cropBottom,
              'bg-center bg-contain':
                slide?.slideStyle?.backgroundFillType === backgroundFillTypes.fit,
              'bg-center bg-stretch':
                slide?.slideStyle?.backgroundFillType ===
                backgroundFillTypes.stretch,
              // 'bg-center':
              //   slide?.slideStyle?.backgroundFillType === backgroundFillTypes.center,
            }"
            :style="[
              useSlideBackground(slide),
              {
                containerType: 'inline-size',
                '--template-gap-color': usesTemplateCanvas(slide)
                  ? templateGapColor(slide)
                  : undefined,
              },
            ]"
          >
            <!-- EXTERNAL VIDEO (YOUTUBE/VIMEO) — the video's thumbnail, the way
                 the live preview shows it. The player itself is mounted only
                 once the operator presses play on a slide that is not live
                 (see useEditorMediaPreview), so an idle slide loads nothing. -->
            <div v-if="externalVideo" class="absolute inset-0 bg-primary-950">
              <img
                v-if="externalVideo.thumbnail"
                :src="externalVideo.thumbnail"
                :alt="externalVideo.name"
                class="w-full h-full"
                :class="mediaFitClass"
              />
              <div
                v-else
                class="h-full w-full flex flex-col items-center justify-center gap-2 text-white/70"
              >
                <IconWrapper
                  :name="
                    externalVideo.type === 'vimeo'
                      ? 'i-bxl-vimeo'
                      : 'i-bxl-youtube'
                  "
                  size="10"
                />
                <span class="text-sm">{{ externalVideo.name }}</span>
              </div>
              <iframe
                v-if="previewEmbedSrc"
                ref="previewIframe"
                :data-media-editor="slide?.id"
                :src="previewEmbedSrc"
                class="h-full w-full absolute inset-0"
                frameborder="0"
                allow="autoplay; encrypted-media; picture-in-picture"
                @load="onPreviewIframeLoad"
              ></iframe>
            </div>
            <!-- VIDEO BACKGROUND — silent, and never plays by itself: the
                 toolbar's play starts it, and only while the slide is not live. -->
            <video
              v-else-if="
                slide?.backgroundType === backgroundTypes.video &&
                !slide?.slideStyle?.transparentBackground
              "
              ref="previewVideo"
              :data-media-editor="slide?.id"
              :src="slide?.background"
              :loop="!!slide?.slideStyle?.repeatMedia"
              muted
              playsinline
              preload="metadata"
              class="h-[100%] w-[100%] absolute inset-0"
              :class="mediaFitClass"
              crossorigin="anonymous"
              @pause="mediaPreview.report(false)"
              @ended="mediaPreview.report(false)"
            ></video>
            <div
              v-if="!usesTemplateCanvas(slide) && !slide?.slideStyle?.transparentBackground"
              class="bg-black opacity-30 absolute inset-0"
            ></div>
            <!-- Text slides keep typing in place, inside boxes that can be moved
                 by their edge. -->
            <div
              v-if="slide?.type === slideTypes.text"
              class="text-slide-editor-preview"
              :class="{ 'canvas-stage': canvasSupported }"
            >
              <TipTap
                :slide="slide"
                @update="onUpdateSlideContent"
                @change-focused-editor="focusedEditor = $event"
                :layout="slide?.layout"
                editable
              />
              <CanvasSlideEditor
                v-if="canvasSupported"
                pass-through
                :slide="slide"
                @update-style="onUpdateSlideStyle($event)"
              />
            </div>
            <!-- Everything else is arranged on the canvas: the slide as the
                 projector shows it, with its text boxes to grab. -->
            <div v-else-if="canvasSupported" class="canvas-stage absolute inset-0 z-10">
              <LiveContent
                :slide="slide"
                :padding="editorPreviewPadding"
                :content-visible="true"
                class="canvas-preview"
              />
              <CanvasSlideEditor
                :slide="slide"
                @update-style="onUpdateSlideStyle($event)"
              />
            </div>
            <LiveContent
              v-else
              :slide="slide"
              :padding="editorPreviewPadding"
              :content-visible="true"
              class="static-slide-editor-preview z-10"
              @mouseenter="previewHovered = true"
              @mouseleave="previewHovered = false"
            />
          </div>
        </div>
      </template>
    </div>

    <!-- REPORT AN ISSUE — faint until hovered so it never competes with the slide -->
    <ReportIssueButton :slide="slide" class="absolute bottom-3 right-3 z-30" />
  </div>
</template>

<script setup lang="ts">
import { useOnline, useResizeObserver } from "@vueuse/core"
import { remapChunkIndex, splitVerseByLines } from "~/composables/useHymn"
import CoWPopover from "~/components/cow/CoWPopover.vue"
import type { Editor } from "@tiptap/core"
import type { Emitter } from "mitt"
import { asFontFamily } from "~/utils/fontFamily"
import useScrollEdgeFade from "~/composables/useScrollEdgeFade"
import { isSessionMediaUrl } from "~/utils/mediaTransport"
import { useAppStore } from "~/store/app"
import { useAuthStore } from "~/store/auth"
import {
  mediaCloudFailureReason,
  unavailableMediaCopy,
} from "~/utils/mediaCloudSync"
import {
  withInterludeData,
  defaultInterludeData,
} from "~/utils/interlude/slide"
import { interludeModeKey } from "~/utils/interlude/context"
import { defaultCameraData, withCameraData, type CameraSettings } from "~/utils/camera"
import type {
  CameraSlideData,
  ExtendedFileT,
  ExternalVideo,
  InterludeSlideData,
  MediaCloudSyncReason,
  Slide,
  SlideStyle,
  Song,
  SongSetlistData,
  SongSetlistItem,
  TextBox,
  TransitionType,
} from "~/types"
import { escapePriority } from "~/composables/useEscapeKey"
import {
  useEditorMediaPreview,
  useEditorMediaPreviewGuard,
} from "~/composables/useEditorMediaPreview"
import {
  externalEmbedUrl,
  externalPlayerMessage,
  type ExternalPlayerCommand,
} from "~/utils/externalVideo"
import {
  safePauseMedia,
  safePlayMedia,
  safePostMessage,
} from "~/utils/browserSafety"
import { songOnSlide } from "~/utils/songTranslation"
import { isSongNewer } from "~/utils/songVersion"
import { pairBackgroundOf } from "~/utils/slidePairs"
import { usesTemplateCanvas } from "~/utils/templates/apply"
import { templateGapColor } from "~/utils/templates/gapFill"
import { stripInline, supportsTextBoxes } from "~/utils/textBoxes"
import { useCanvasEditor } from "~/composables/useCanvasEditor"
import type { SlideUpdateMeta } from "~/utils/undoHistory"
import { cameraCaptureIsExclusive } from "~/composables/useCameraStream"
import useCameraOnAir from "~/composables/useCameraOnAir"
import useCameraShare from "~/composables/useCameraShare"
import {
  computeNextVerseLabel,
  computePreviousVerseLabel,
} from "~/utils/verseNavigation"

const props = defineProps<{
  slide?: Slide
  editingBy?: {
    userId: string
    userName: string
    avatar?: string
    theme?: string
  } | null
}>()

const appStore = useAppStore()
const authStore = useAuthStore()
const localMedia = useLocalMediaStorage()
const isActiveOverlay = computed(
  () => appStore.currentState.activeOverlaySlide?.id === props.slide?.id
)

// Live download progress for the current slide's media. Media slides are cached
// under `slide.id`; background videos under `slide.backgroundVideoKey`.
const {
  progressFor,
  transferFor,
  beginLocalSave,
  setLocalSaveProgress,
  completeLocalSave,
  failLocalSave,
} = useMediaDownloadProgress()
const currentLocalTransfer = computed(() =>
  props.slide
    ? transferFor(props.slide.id) || transferFor(props.slide.backgroundVideoKey)
    : null
)
const mediaDownloadProgress = computed<number | null>(() => {
  const slide = props.slide
  if (!slide) return null
  const localTransfer =
    transferFor(slide.id) || transferFor(slide.backgroundVideoKey)
  if (localTransfer?.status === "pending") {
    return localTransfer.progress * 100
  }
  const byId = progressFor(slide.id)
  if (byId !== null) return byId
  return progressFor(slide.backgroundVideoKey)
})
// UProgress renders determinate when given a finite value, otherwise (unknown
// total size → NaN) it falls back to the indeterminate animation.
const mediaDownloadValue = computed<number | undefined>(() =>
  Number.isFinite(mediaDownloadProgress.value)
    ? (mediaDownloadProgress.value as number)
    : undefined
)

const retryLocalSave = async () => {
  const slide = props.slide
  if (!slide) return
  beginLocalSave(slide.id)
  try {
    if (slide.type === slideTypes.presentation) {
      for (const page of slide.presentationObjects || []) {
        const response = await fetch(page.imageUrl)
        const blob = await response.blob()
        await localMedia.saveBlob({
          key: `${slide.id}-page-${page.page}`,
          groupId: slide.id,
          category: "presentation-page",
          kind: "image",
          blob,
          mimeType: blob.type || "image/png",
          recoverable: false,
          userInitiated: true,
          onProgress: (fraction) => setLocalSaveProgress(slide.id, fraction),
        })
        page.imageUrl =
          (await localMedia.getPlaybackUrl(`${slide.id}-page-${page.page}`)) ||
          page.imageUrl
      }
      slide.background =
        slide.presentationObjects?.[slide.presentationPageIndex || 0]
          ?.imageUrl || slide.background
    } else {
      const file = slide.data as ExtendedFileT
      if (!(file?.blob instanceof Blob)) {
        throw new Error("The original session file is no longer available.")
      }
      const blob =
        file.type === "image" ? await useCompressedImage(file.blob) : file.blob
      await localMedia.saveBlob({
        key: slide.id,
        groupId: slide.id,
        category: "slide",
        kind:
          file.type === "audio"
            ? "audio"
            : file.type === "video"
            ? "video"
            : "image",
        blob,
        mimeType: blob.type,
        originalName: file.name,
        recoverable: false,
        userInitiated: true,
        onProgress: (fraction) => setLocalSaveProgress(slide.id, fraction),
      })
      const url = await localMedia.getPlaybackUrl(slide.id)
      if (url) {
        file.url = url
        if (file.type !== "audio") slide.background = url
      }
      delete file.blob
    }
    completeLocalSave(slide.id)
    emit("slide-update", slide)
  } catch (error) {
    failLocalSave(slide.id, error)
  }
}

const removeFailedMedia = () => {
  if (!props.slide) return
  ;(useNuxtApp().$emitter as Emitter<any>).emit("delete-slide", props.slide)
}

const emit = defineEmits([
  "slide-update",
  "inactive-slide-update",
  "update-live-output-slides",
  "goto-verse",
  "update-bible-version",
  "update-lines-per-slide",
  "take-live",
  // Forwarded straight from SlideActionsMenu. Deliberately the same event names
  // SlideCard uses, so the parent can point both at one set of handlers.
  "duplicate",
  "duplicate-as-overlay",
  "save-slide",
  "save-as-template",
])

// Render non-text slides from their existing HTML instead of asking six
// TipTap/ProseMirror instances to parse every verse change.
const editorPreviewPadding = computed(() => {
  const padding = appStore.currentState.settings.slideStyles.windowPadding
  const scale = (value: number | undefined) => ((value || 24) * 6) / 24

  return {
    top: scale(padding?.top),
    right: scale(padding?.right),
    bottom: scale(padding?.bottom),
    left: scale(padding?.left),
  }
})

const editorRoot = ref<HTMLElement | null>(null)
const focusedEditor = ref<Editor | undefined>()
const backgroundImageLoading = ref<boolean>(false)
const backgroundVideoLoading = ref<boolean>(false)

// Only one editor action popover can be open at a time.
type PanelKey =
  | "scripture"
  | "background"
  | "layout"
  | "interlude"
  | "camera"
  | "pair"
  | "transition"
type PopoverSize = { width: number; height: number }
const activePanel = ref<PanelKey | null>(null)
const getInitialBackgroundPopoverSize = (): PopoverSize =>
  props.slide?.backgroundType === backgroundTypes.solid ||
  props.slide?.backgroundType === backgroundTypes.gradient
    ? { width: 401, height: 200 }
    : { width: 753, height: 314 }
const backgroundPopoverSize = ref<PopoverSize>(
  getInitialBackgroundPopoverSize()
)
const scripturePopoverSize = ref<PopoverSize>({ width: 753, height: 330 })
const layoutPopoverSize = ref<PopoverSize>({ width: 753, height: 330 })
const transitionPopoverSize = ref<PopoverSize>({ width: 640, height: 168 })
const interludePopoverSize = ref<PopoverSize>({ width: 753, height: 330 })
const cameraPopoverSize = ref<PopoverSize>({ width: 380, height: 260 })
const pairPopoverSize = ref<PopoverSize>({ width: 380, height: 360 })
// Sized to its content, as the camera panel is.
const pairPanelContent = ref<HTMLElement | null>(null)
useResizeObserver(pairPanelContent, ([entry]) => {
  const height = entry?.target.getBoundingClientRect().height
  // Plus the pt-5 / pb-3 padding under the section switch.
  if (height) pairPopoverSize.value = { width: 380, height: Math.ceil(height) + 32 }
})

// The slide pair this slide is in. Its tab switches member, layout and sound;
// everything else in the editor is this member's own.
const slidePair = computed(() => appStore.pairForSlide(props.slide?.id))

// ── Camera preview ──────────────────────────────────────────────────────────
const cameraIsExclusive = cameraCaptureIsExclusive()
const cameraOnAir = useCameraOnAir()
const editorCameraData = computed(() =>
  props.slide?.type === slideTypes.camera
    ? (props.slide.data as CameraSlideData | undefined) ?? null
    : null
)
// A teammate's computer can still send it: that never opens a camera here.
const { hostFor: cameraHostFor } = useCameraShare()
const editorCameraPaused = computed(
  () =>
    cameraIsExclusive &&
    cameraOnAir.value &&
    !cameraHostFor(editorCameraData.value)
)

// ── Pair background ─────────────────────────────────────────────────────────
// SlideBackgroundPanel reads a slide, so it is handed a stand-in carrying the
// pair's background. Choices go to the pair and never touch this slide.
const { updatePair } = useSlidePairs()
const pairBackgroundPopoverSize = ref<PopoverSize>({ width: 753, height: 314 })
const pairBackgroundSlide = computed(
  () =>
    ({
      id: `pair-background-${slidePair.value?.id}`,
      type: slideTypes.text,
      ...pairBackgroundOf(slidePair.value),
    }) as unknown as Slide
)
const onSelectPairBackground = (
  backgroundType: string,
  data:
    | string
    | { image: string; key?: string }
    | { video: string; key?: string }
) => {
  const pair = slidePair.value
  if (!pair) return
  const isImage = typeof data !== "string" && "image" in data
  const isVideo = typeof data !== "string" && "video" in data
  void updatePair(pair.id, {
    background:
      typeof data === "string" ? data : isImage ? data.image : data.video,
    backgroundType,
    backgroundImageKey: isImage ? data.key ?? null : null,
    backgroundVideoKey: isVideo ? data.key ?? null : null,
  })
  usePosthogCapture("SLIDE_PAIR_BACKGROUND_CHANGED", { backgroundType })
}
// A new upload is saved against a slide (its local copy and cloud upload are
// keyed to one), so it goes through a slide's Background tab first and is then
// pickable here from the library.
// Pair settings holds both: Layout (SlidePairPanel) and Pair background, behind
// a tab switch. The popover takes the open section's size plus the switch.
const PAIR_TABS_HEIGHT = 52
const pairSections = [{ label: "Layout" }, { label: "Pair background" }]
const pairSection = ref(0)
watch(
  () => slidePair.value?.id,
  () => (pairSection.value = 0)
)
const pairSectionSize = computed<PopoverSize>(() => {
  // The background section sits mt-4 below the switch.
  const size =
    pairSection.value === 0
      ? pairPopoverSize.value
      : {
          width: pairBackgroundPopoverSize.value.width,
          height: pairBackgroundPopoverSize.value.height + 16,
        }
  return { width: size.width, height: size.height + PAIR_TABS_HEIGHT }
})
const onPairBackgroundUpload = () => {
  useToast().add({
    icon: "i-bx-info-circle",
    title: "Add the file from a slide's Background tab first",
    description: "Then pick it here from your images or videos.",
  })
}
// The popover opens at the height it is given, so follow the camera form's
// own height (the camera list arrives after it opens) plus the p-3 padding.
const cameraPanelContent = ref<HTMLElement | null>(null)
useResizeObserver(cameraPanelContent, ([entry]) => {
  const height = entry?.target.getBoundingClientRect().height
  if (height) cameraPopoverSize.value = { width: 380, height: Math.ceil(height) + 24 }
})

// Interlude slides hold a still frame in the editor so the operator's eye
// stays on the schedule and live output. They animate, at the preview rate,
// while hovered or while the interlude panel is open for picking a variant.
// InterludeView already forces static under prefers-reduced-motion.
const previewHovered = ref(false)

// Whether this slide's text can be arranged on the canvas.
const canvasSupported = computed(() => supportsTextBoxes(props.slide))

// While a box is selected the toolbar shows that box's size, alignment and
// colour and changes them, instead of the slide's. A box that has set none of
// them follows the slide, so the toolbar shows the slide's.
const canvas = useCanvasEditor(() => props.slide?.id)
const toolbarSlide = computed(() => {
  const box = canvas.selected.value
  const slide = props.slide
  if (!slide || !box) return slide
  return {
    ...slide,
    slideStyle: {
      ...slide.slideStyle,
      alignment: box.alignment ?? slide.slideStyle?.alignment,
      fontSizePercent: box.fontSizePercent ?? slide.slideStyle?.fontSizePercent,
      textColor: box.color ?? slide.slideStyle?.textColor,
      textBold: box.bold ?? slide.slideStyle?.textBold,
      textOutlined: box.outlined ?? slide.slideStyle?.textOutlined,
      textLinesBackground:
        box.linesBackground ?? slide.slideStyle?.textLinesBackground,
      lettercase:
        box.uppercase === undefined
          ? slide.slideStyle?.lettercase
          : box.uppercase
            ? "uppercase"
            : "",
      font: box.font ?? slide.slideStyle?.font,
    },
  }
})
const INLINE_PROP: Partial<Record<keyof SlideStyle, string>> = {
  textBold: "font-weight",
  fontSizePercent: "font-size",
  textColor: "color",
  font: "font-family",
}
const inlineProps = (keys: (keyof SlideStyle)[]) =>
  keys.map((key) => INLINE_PROP[key]).filter((p): p is string => !!p)
// Removes the given CSS properties from every inline style in a piece of html.
const onToolbarStyle = (style: SlideStyle) => {
  const slide = props.slide
  if (!canvas.selected.value || !slide) return onUpdateSlideStyle(style, false)

  // The toolbar sends the whole style it was given, which now carries the
  // box's own values. Only what it actually changed counts.
  const shown = toolbarSlide.value?.slideStyle ?? {}
  const changed = (Object.keys(style) as (keyof SlideStyle)[]).filter(
    (key) => style[key] !== shown[key]
  )
  if (!changed.length) return
  const perBox: (keyof SlideStyle)[] = [
    "alignment",
    "fontSizePercent",
    "textColor",
    "textBold",
    "textOutlined",
    "textLinesBackground",
    "lettercase",
    "font",
  ]
  if (changed.every((key) => perBox.includes(key))) {
    const patch: Partial<TextBox> = {}
    if (changed.includes("alignment"))
      patch.alignment = style.alignment as TextBox["alignment"]
    if (changed.includes("fontSizePercent"))
      patch.fontSizePercent = style.fontSizePercent
    if (changed.includes("textColor")) patch.color = style.textColor
    if (changed.includes("textBold")) patch.bold = !!style.textBold
    if (changed.includes("textOutlined")) patch.outlined = !!style.textOutlined
    if (changed.includes("textLinesBackground"))
      patch.linesBackground = !!style.textLinesBackground
    if (changed.includes("lettercase"))
      patch.uppercase = style.lettercase === "uppercase"
    if (changed.includes("font")) patch.font = style.font
    // A template's words carry inline styles of their own (a thin half of a
    // headline, a bigger size). They are only a starting point, so a toolbar
    // change replaces them instead of being outranked by them.
    const stripped = inlineProps(changed)
    const selectedBox = canvas.selected.value
    if (stripped.length && selectedBox) {
      const box = slide.slideStyle?.textBoxes?.find(
        (b) => b.id === selectedBox.id
      )
      if (box && typeof box.source === "number") {
        const contents = [...(slide.contents ?? [])]
        const html = contents[box.source]
        if (html && stripInline(html, stripped) !== html) {
          contents[box.source] = stripInline(html, stripped)
          emit("slide-update", { ...slide, contents })
        }
      } else if (box?.html) {
        patch.html = stripInline(box.html, stripped)
      }
    }
    if (canvas.patchSelected(patch)) return
  }
  const real = { ...slide.slideStyle } as Record<string, unknown>
  changed.forEach((key) => (real[key] = style[key]))
  onUpdateSlideStyle(real as SlideStyle, false)
}
provide(
  interludeModeKey,
  computed(() =>
    previewHovered.value || activePanel.value === "interlude"
      ? "preview"
      : "static"
  )
)

const interludeInput = computed(() => {
  const { id: _id, ...input } = (props.slide?.data ||
    {}) as InterludeSlideData
  return { ...defaultInterludeData(), ...input }
})

// Each interlude panel section patches only its own fields; the rest of the
// slide's data is carried over untouched.
const patchInterlude = (patch: Partial<InterludeSlideData>) => {
  if (props.slide?.type !== slideTypes.interlude) return
  const id = (props.slide.data as InterludeSlideData | undefined)?.id
  emit(
    "slide-update",
    withInterludeData(props.slide, {
      ...interludeInput.value,
      ...patch,
      id: id || useID(),
    })
  )
}
const cameraInput = computed<CameraSettings>(() => {
  const { id: _id, ...input } = (props.slide?.data || {}) as CameraSlideData
  return { ...defaultCameraData(), ...input }
})

// Saved through the usual slide-update path, so a projector showing this
// slide picks up a new device and re-opens the camera on its own.
const patchCamera = (next: CameraSettings) => {
  if (props.slide?.type !== slideTypes.camera) return
  const id = (props.slide.data as CameraSlideData | undefined)?.id
  emit("slide-update", withCameraData(props.slide, { ...next, id: id || useID() }))
}

const onSelectInterludeVariant = (variant: string) =>
  patchInterlude({ variant })
const onSaveInterludeTexts = (
  texts: Pick<InterludeSlideData, "heading" | "subtitle" | "textBackground">
) => {
  patchInterlude(texts)
  activePanel.value = null
}

// Toolbar tabs that toggle the overlay panels. Scripture/Layout are Bible-only;
// Background mirrors the old "add background" visibility (hidden for presentation
// and non-audio media slides).
const visibleTabs = computed(() => {
  const isAudio = (props.slide?.data as ExtendedFileT)?.type?.includes("audio")
  const isBible = props.slide?.type === slideTypes.bible
  const isInterlude = props.slide?.type === slideTypes.interlude
  const isCamera = props.slide?.type === slideTypes.camera
  // An interlude paints its own background, and a camera feed covers it.
  const showBackground =
    props.slide?.type !== slideTypes.presentation &&
    !isInterlude &&
    !isCamera &&
    (props.slide?.type !== slideTypes.media || isAudio)
  const tabs: { key: PanelKey; label: string; hint: string }[] = []
  if (slidePair.value) {
    tabs.push({
      key: "pair",
      label: "Pair settings",
      hint: "Switch slide, layout and background for this slide pair",
    })
  }
  if (isInterlude)
    tabs.push({
      key: "interlude",
      label: "Interlude",
      hint: "Change the animation, heading and sub text",
    })
  if (isCamera)
    tabs.push({
      key: "camera",
      label: "Camera settings",
      hint: "Choose the camera and how it fills the screen",
    })
  if (isBible)
    tabs.push({
      key: "scripture",
      label: "Scripture",
      hint: "Browse and jump to any verse",
    })
  if (showBackground)
    tabs.push({
      key: "background",
      label: "Background",
      hint: "Set an image, video or colour behind this slide",
    })
  // The Bible "Layout" tab (Classic / Overlay themes) is hidden for now: free
  // layout covers where the reference sits. BibleThemeSelection and
  // onSelectTheme are kept for when it returns.
  // The transition style is global for now (Settings > Slides), so there is no
  // per-slide Transition tab. SlideTransitionPanel is kept for when it returns.
  return tabs
})

const onPanelOpenChange = (key: PanelKey, open: boolean) => {
  if (open) {
    activePanel.value = key
  } else if (activePanel.value === key) {
    activePanel.value = null
  }
}

// Navigate to a verse chosen in the Scripture picker, then close the panel.
const onScriptureGoto = (title: string) => {
  emit("goto-verse", title, selectedBibleVersion.value)
  activePanel.value = null
}

// Reflect background upload/loading on the toolbar if needed.
const onBgPanelLoading = (loading: boolean) => {
  backgroundImageLoading.value = loading
}

// Files dropped/selected in the Background panel's upload zone — reuse the
// existing drag-and-drop handlers so there's a single upload path.
const onPanelUploadFiles = (files: File[], kind: "image" | "video") => {
  files.forEach((file) => {
    if (kind === "image") addDroppedBackgroundImage(file)
    else addDroppedBackgroundVideo(file)
  })
}

// Close any open panel when its trigger slide goes away or the type no longer
// supports the active panel.
watch(
  () => props.slide?.id,
  () => {
    activePanel.value = null
    backgroundPopoverSize.value = getInitialBackgroundPopoverSize()
  }
)

const slideContents = ref<Array<string>>([])
const verse = ref<string>(props.slide?.title || "")
const searchedBibleBookOptions = ref<string[]>([])
const actionsStrip = ref<HTMLElement | null>(null)
const { start: actionsFadeStart, end: actionsFadeEnd } =
  useScrollEdgeFade(actionsStrip)
const selectedBibleVersion = ref<string>(
  appStore.currentState.settings.defaultBibleVersion
)
const shortcutCleanups: Array<() => void> = []
const {
  getSetlistData,
  refreshSongSetlistSlide,
  removeSongFromSetlist,
  reorderSetlistSongs: reorderSongsInSetlist,
} = useSongSetlist()

watch(
  () => props.slide,
  (newSlide) => {
    if (newSlide) {
      selectedBibleVersion.value =
        newSlide.slideStyle?.bibleVersion ||
        appStore.currentState.settings.defaultBibleVersion
    }
  },
  { immediate: true }
)

// YouTube/Vimeo slides hold a link, not bytes: `background` is only a stand-in
// image and `backgroundType` is "video", so the preview's <video> renders black.
// The link's thumbnail is what the live output shows for these too.
const externalVideo = computed<ExternalVideo | undefined>(() => {
  const data = props.slide?.data as ExternalVideo | undefined
  if (props.slide?.type !== slideTypes.media) return undefined
  return data?.type === "youtube" || data?.type === "vimeo" ? data : undefined
})

// How the slide's fill type sits a video or thumbnail in the pane, matching the
// projector: a media slide fits whole unless a fill type says otherwise, any
// other slide's background video covers.
const mediaFitClass = computed(() => {
  switch (props.slide?.slideStyle?.backgroundFillType) {
    case backgroundFillTypes.crop:
      return "object-cover object-center"
    case backgroundFillTypes.cropTop:
      return "object-cover object-top"
    case backgroundFillTypes.cropBottom:
      return "object-cover object-bottom"
    case backgroundFillTypes.fit:
      return "object-contain object-center"
    case backgroundFillTypes.stretch:
      return "object-fill"
    default:
      return props.slide?.type === slideTypes.media
        ? "object-contain"
        : "object-cover"
  }
})

// ── Video preview ───────────────────────────────────────────────────────────
// The toolbar's play, pause, restart and seek drive these two players while the
// slide is NOT live. Once it is live they go to the projector instead, and the
// preview is stopped here, so one video never plays in both places. Everything
// below reacts to the preview state; nothing polls or listens per frame.
const mediaPreview = useEditorMediaPreview(() => props.slide?.id)
useEditorMediaPreviewGuard(() => props.slide?.id)
const previewVideo = ref<HTMLVideoElement | null>(null)
const previewIframe = ref<HTMLIFrameElement | null>(null)

// The player's address is fixed from the first play until the preview stops, so
// toggling Loop mid-preview does not reload it from the start.
const previewEmbedSrc = ref("")
watch(
  () => [mediaPreview.started.value, externalVideo.value] as const,
  ([started, external]) => {
    previewEmbedSrc.value =
      started && external
        ? externalEmbedUrl(external, {
            muted: true,
            loop: !!props.slide?.slideStyle?.repeatMedia,
            origin: window.location.origin,
          })
        : ""
  },
  { immediate: true }
)

const sendPreviewCommand = (command: ExternalPlayerCommand) => {
  const type = externalVideo.value?.type
  if (type !== "youtube" && type !== "vimeo") return
  safePostMessage(
    previewIframe.value?.contentWindow,
    externalPlayerMessage(type, command),
    "*"
  )
}

// A command sent before the player loads is dropped, so a pause pressed in that
// window is applied once it is ready. The first play is the address's autoplay.
const onPreviewIframeLoad = () => {
  sendPreviewCommand({ kind: "mute", muted: true })
  if (!mediaPreview.playing.value) sendPreviewCommand({ kind: "pause" })
}

watch(mediaPreview.playing, async (playing) => {
  if (externalVideo.value) {
    sendPreviewCommand({ kind: playing ? "play" : "pause" })
    return
  }
  if (playing) {
    // A refused or failed play leaves the toolbar saying "Pause" over a still
    // frame, so tell it.
    if (!(await safePlayMedia(previewVideo.value))) mediaPreview.report(false)
  } else {
    safePauseMedia(previewVideo.value)
  }
})

watch(mediaPreview.seek, (seek) => {
  if (!seek) return
  if (externalVideo.value) {
    sendPreviewCommand({ kind: "seek", seconds: seek.to })
    return
  }
  try {
    if (previewVideo.value) previewVideo.value.currentTime = seek.to
  } catch {
    // Not seekable yet; the next press retries.
  }
})

const setlistData = computed<SongSetlistData>(() => getSetlistData(props.slide))
const isEmptySongSetlist = computed(
  () =>
    props.slide?.type === slideTypes.songSetlist &&
    setlistData.value.songs.length === 0
)

/**
 * Detect media that cannot be restored on this device. Every lookup goes
 * through the shared storage service so legacy IndexedDB bytes are migrated
 * lazily before we show the unavailable notice.
 */
const imageNotAvailable = ref(false)
const imageUnavailableReason = ref<MediaCloudSyncReason>()
const imageUnavailableCopy = ref(unavailableMediaCopy(null, "Image"))
let imageAvailabilityGeneration = 0

// Media this session is still holding is not missing media: an image the
// operator just added keeps its source Blob until compression and the write to
// local storage have both finished, and that whole window used to be reported
// as "added on another device" — a sync failure the operator can do nothing
// about, and the wrong story on a device that is simply offline.
const hasSessionCopy = (slide?: Slide) =>
  (slide?.data as ExtendedFileT)?.blob instanceof Blob

const checkImageAvailability = async () => {
  const requestGeneration = ++imageAvailabilityGeneration
  const slide = props.slide
  const slideId = slide?.id
  // Reset immediately when the slide changes so the notice doesn't stick
  imageNotAvailable.value = false
  imageUnavailableReason.value = undefined
  imageUnavailableCopy.value = unavailableMediaCopy(null, "Image")

  if (!slide || !slideId) return
  if (slide.type !== slideTypes.media) return
  if (slide.backgroundType !== "image") return

  if (hasSessionCopy(slide)) return
  // The write to local storage assigns the playback URL once it lands, and the
  // status change re-runs this check.
  if (transferFor(slideId)?.status === "pending") return

  const bg = slide.background
  if (!bg) return

  // If the background is already a remote URL, it's available everywhere
  if (
    (bg.startsWith("http://") || bg.startsWith("https://")) &&
    !isSessionMediaUrl(bg)
  )
    return

  try {
    const localUrl = await localMedia.ensureLocal(slideId, {
      category: "slide",
      kind: "image",
      groupId: slideId,
    })
    if (!localUrl) {
      const syncState =
        (await localMedia.getCloudSyncState(slideId)) ||
        slide.mediaCloudSync?.[slideId]
      if (
        requestGeneration === imageAvailabilityGeneration &&
        props.slide?.id === slideId
      ) {
        imageUnavailableReason.value = syncState?.reason
        imageUnavailableCopy.value = unavailableMediaCopy(syncState, "Image")
        imageNotAvailable.value = true
      }
    }
  } catch (err) {
    console.error("Error checking media availability:", err)
    const syncState =
      (await localMedia.getCloudSyncState(slideId)) ||
      slide.mediaCloudSync?.[slideId]
    if (
      requestGeneration === imageAvailabilityGeneration &&
      props.slide?.id === slideId
    ) {
      imageUnavailableReason.value = syncState?.reason
      imageUnavailableCopy.value = unavailableMediaCopy(syncState, "Image")
      imageNotAvailable.value = true
    }
  }
}

// Re-checked on the background and transfer status too, not just the slide id:
// a save that finishes (or a resolve pass that fills the URL in) has to clear a
// notice that was raised while the bytes were still on their way to disk.
watch(
  () => [
    props.slide?.id,
    props.slide?.background,
    currentLocalTransfer.value?.status,
  ],
  () => {
    void checkImageAvailability()
  },
  { immediate: true }
)

const { isTeamsPlan } = useSubscription()

// Track total verses in the current Bible chapter for sequential navigation
const chapterVerseCount = ref<number>(0)

const fetchChapterVerseCount = async () => {
  if (props.slide?.type !== slideTypes.bible || !verse.value?.includes(":"))
    return
  const chapter = await useScriptureChapter(verse.value)
  chapterVerseCount.value = Array.isArray(chapter?.content)
    ? (chapter.content as any[]).length
    : 0
}

// Helper to resolve ":LAST" marker to actual last verse number (Bible only)
const resolveLastVerse = async (verseLabel: string): Promise<string> => {
  if (props.slide?.type !== slideTypes.bible || !verseLabel.includes(":LAST"))
    return verseLabel

  const chapterLabel = verseLabel.replace(":LAST", "")
  const chapter = await useScriptureChapter(chapterLabel)
  const lastVerseNumber = Array.isArray(chapter?.content)
    ? (chapter.content as any[]).length
    : 1

  return verseLabel.replace(":LAST", `:${lastVerseNumber}`)
}

// Label arithmetic lives in ~/utils/verseNavigation so the stage display can
// preview the same "next" this toolbar would navigate to.
const nextVerse = computed(() =>
  computeNextVerseLabel(props.slide, verse.value, chapterVerseCount.value)
)

const previousVerse = computed(() =>
  computePreviousVerseLabel(props.slide, verse.value)
)

watch(
  () => props.slide,
  (newSlide, oldSlide) => {
    // Update the verse input when:
    //  • switching to a different slide (id changed) — always reset
    //  • the title changed AND the user is not actively editing the input
    //    (i.e. the document active element is not the verse input field)
    // This prevents the input from snapping back to the last saved title while
    // the user is mid-navigation (the "goes back to recently selected verse" bug),
    // which was caused by the store watcher in PreviewContent re-assigning the
    // same activeSlide object reference, triggering this watcher unnecessarily.
    const verseInputFocused =
      typeof document !== "undefined" &&
      document.getElementById("bible-verse-input") === document.activeElement

    if (newSlide?.id !== oldSlide?.id) {
      // Different slide — always reset verse
      verse.value = newSlide?.title || ""
      slideContents.value = [...(newSlide?.contents || [])]
    } else if (newSlide?.title !== oldSlide?.title && !verseInputFocused) {
      // Same slide, title updated (e.g. after a successful gotoVerse) — update
      verse.value = newSlide?.title || ""
    }

    // Remove toolbar when Slide is updated, if slide.type is not text
    if (props.slide?.type !== slideTypes.text) {
      focusedEditor.value = undefined
    }

    // Fetch chapter verse count for sequential Bible navigation
    fetchChapterVerseCount()
  },
  { immediate: true }
)

// LISTEN TO EVENTS
const emitter = useNuxtApp().$emitter as Emitter<any>

// Presentation page navigation
const handleGotoPage = (page: number) => {
  if (!props.slide) return
  const idx = page - 1
  const objects = props.slide.presentationObjects ?? []
  const updatedSlide: Slide = {
    ...props.slide,
    presentationPageIndex: idx,
    background: objects[idx]?.imageUrl || props.slide.background,
  }
  emit("slide-update", updatedSlide, { navigation: true } satisfies SlideUpdateMeta)
}

const handleNextPage = () => {
  const idx = (props.slide?.presentationPageIndex ?? 0) + 1
  if (idx >= props.slide?.presentationObjects?.length!) return
  handleGotoPage(idx + 1)
}

const handlePreviousPage = () => {
  const idx = (props.slide?.presentationPageIndex ?? 0) - 1
  if (idx < 0) return
  handleGotoPage(idx + 1)
}

/**
 * A voice command may name a translation alongside the navigation
 * ("the next verse in amplified version"). Returns the version to switch to, or
 * null when there is nothing to change — unavailable, already selected, not a
 * Bible slide, or version commands turned off.
 */
const resolveVoiceBibleVersion = (version?: string): string | null => {
  if (!version) return null
  if (
    !(
      appStore.currentState.settings.transcriptionVoiceBibleVersionCommands ??
      true
    )
  )
    return null
  if (props.slide?.type !== slideTypes.bible) return null

  const defaultVersion = appStore.currentState.settings.defaultBibleVersion
  const availableVersion = appStore.currentState.settings.bibleVersions?.find(
    (bibleVersion) =>
      bibleVersion?.id === version &&
      (bibleVersion?.isDownloaded || bibleVersion?.id === defaultVersion)
  )
  if (!availableVersion && version !== defaultVersion) return null
  if (selectedBibleVersion.value === version) return null

  return version
}

/**
 * Navigate, optionally switching translation in the same beat.
 *
 * The version travels with the navigation request. gotoScripture writes it to
 * the returned slide only after the scripture lookup succeeds, keeping the
 * rendered content and version metadata atomic.
 */
const gotoVerseWithVoiceVersion = (title: string, version: string | null) => {
  emit("goto-verse", title, version ?? selectedBibleVersion.value)
}

const handleVoiceNextVerse = async (payload?: { version?: string }) => {
  if (!(appStore.currentState.settings.transcriptionAutoActions ?? true)) return
  if (nextVerse.value) {
    const version = resolveVoiceBibleVersion(payload?.version)
    const resolvedVerse = await resolveLastVerse(nextVerse.value)
    gotoVerseWithVoiceVersion(resolvedVerse, version)
  }
}

const handleVoicePreviousVerse = async (payload?: { version?: string }) => {
  if (!(appStore.currentState.settings.transcriptionAutoActions ?? true)) return
  if (previousVerse.value) {
    const version = resolveVoiceBibleVersion(payload?.version)
    const resolvedVerse = await resolveLastVerse(previousVerse.value)
    gotoVerseWithVoiceVersion(resolvedVerse, version)
  }
}

const handleVoiceGotoVerseNumber = (
  payload: number | { verseNumber?: number; version?: string }
) => {
  if (!(appStore.currentState.settings.transcriptionAutoActions ?? true)) return
  // Older callers (and the shortcut path) pass a bare verse number
  const verseNumber =
    typeof payload === "number" ? payload : payload?.verseNumber
  const version = resolveVoiceBibleVersion(
    typeof payload === "number" ? undefined : payload?.version
  )
  const supportedSlideTypes = [
    slideTypes.bible,
    slideTypes.hymn,
    slideTypes.song,
    slideTypes.songSetlist,
  ]
  if (!props.slide || !supportedSlideTypes.includes(props.slide.type)) return
  if (!Number.isInteger(verseNumber) || !verseNumber || verseNumber < 1) return

  if (props.slide.type === slideTypes.bible) {
    if (chapterVerseCount.value > 0 && verseNumber > chapterVerseCount.value)
      return

    const chapterSeparatorIndex = verse.value.lastIndexOf(":")
    if (chapterSeparatorIndex === -1) return

    const chapterLabel = verse.value.slice(0, chapterSeparatorIndex)
    gotoVerseWithVoiceVersion(`${chapterLabel}:${verseNumber}`, version)
    return
  }

  gotoVerseWithVoiceVersion(`Verse ${verseNumber}`, version)
}

const handleVoiceBibleVersionChange = (version: string) => {
  if (!(appStore.currentState.settings.transcriptionAutoActions ?? true)) return

  const resolvedVersion = resolveVoiceBibleVersion(version)
  if (!resolvedVersion) return

  onUpdateBibleVersion(resolvedVersion)
}

onMounted(() => {
  // With a text box selected the arrow keys nudge it, so they are not verse
  // navigation until the box is deselected.
  shortcutCleanups.push(
    useRegisteredShortcut(shortcutIds.nextVerse, () => {
      if (canvas.selected.value) return false
      if (props.slide?.type === slideTypes.presentation) {
        handleNextPage()
        return true
      }
      if (nextVerse.value) {
        resolveLastVerse(nextVerse.value).then((resolvedVerse) => {
          emit("goto-verse", resolvedVerse, selectedBibleVersion.value)
        })
        return true
      }
      return false
    })
  )
  shortcutCleanups.push(
    useRegisteredShortcut(shortcutIds.previousVerse, () => {
      if (canvas.selected.value) return false
      if (props.slide?.type === slideTypes.presentation) {
        handlePreviousPage()
        return true
      }
      if (previousVerse.value) {
        resolveLastVerse(previousVerse.value).then((resolvedVerse) => {
          emit("goto-verse", resolvedVerse, selectedBibleVersion.value)
        })
        return true
      }
      return false
    })
  )

  // Listen for voice command events
  emitter.on(appWideActions.nextVerse, handleVoiceNextVerse)
  emitter.on(appWideActions.previousVerse, handleVoicePreviousVerse)
  emitter.on(appWideActions.gotoVerseNumber, handleVoiceGotoVerseNumber)
  emitter.on(appWideActions.changeBibleVersion, handleVoiceBibleVersionChange)
})

onUnmounted(() => {
  shortcutCleanups.splice(0).forEach((cleanup) => cleanup())
  emitter.off(appWideActions.nextVerse, handleVoiceNextVerse)
  emitter.off(appWideActions.previousVerse, handleVoicePreviousVerse)
  emitter.off(appWideActions.gotoVerseNumber, handleVoiceGotoVerseNumber)
  emitter.off(appWideActions.changeBibleVersion, handleVoiceBibleVersionChange)
})

// Close an open overlay panel on Escape, ahead of the Quick Actions pane's
// own back-navigation but behind anything layered on top of the editor.
useEscapeKey(
  () => {
    if (!activePanel.value) return false
    activePanel.value = null
    return true
  },
  { priority: escapePriority.panel }
)

emitter.on("pause-inactive-slide-video", () => {
  if (props.slide?.type === slideTypes.media) {
    // console.log("pausing video")
  }
})

// Handlers for navigation buttons
const handleNextVerse = async () => {
  if (nextVerse.value) {
    const resolvedVerse = await resolveLastVerse(nextVerse.value)
    emit("goto-verse", resolvedVerse, selectedBibleVersion.value)
  }
}

const handlePreviousVerse = async () => {
  if (previousVerse.value) {
    const resolvedVerse = await resolveLastVerse(previousVerse.value)
    emit("goto-verse", resolvedVerse, selectedBibleVersion.value)
  }
}

const goToSetlistSong = async (songIndex: number) => {
  if (!props.slide) return
  const item = setlistData.value.songs[songIndex]
  const updatedSlide = await refreshSongSetlistSlide(props.slide, {
    activeSongIndex: songIndex,
    verseIndex: item?.verseIndex || 0,
  })
  emit("slide-update", updatedSlide, { navigation: true } satisfies SlideUpdateMeta)
}

const reorderSetlistSongs = async (songs: SongSetlistItem[]) => {
  if (!props.slide) return
  const updatedSlide = await reorderSongsInSetlist(props.slide, songs)
  if (updatedSlide) emit("slide-update", updatedSlide)
}

const removeSetlistSong = async (songIndex: number) => {
  if (!props.slide) return
  const updatedSlide = await removeSongFromSetlist(props.slide, songIndex)
  if (updatedSlide) emit("slide-update", updatedSlide)
}

// const onSelectLayout = (data: string) => {
//   layoutPopoverOpen.value = false
//   const tempSlide: Slide = {
//     ...props.slide,
//     layout: data,
//   }
//   emit("slide-update", tempSlide)
// }

/**
 * Every way of choosing a background passes through one counter: a tile click
 * in the panel, a file dropped on the preview, and the deferred half of that
 * drop once the bytes are on disk. Whichever the operator started last is the
 * one that lands.
 *
 * Without this, a drop that finished after a tile click still applied itself —
 * the compress/save/upload leg runs for seconds, and the panel's own counter
 * cannot see it because the panel's dropzone reports up to here rather than
 * into BgImageSelection.
 */
let backgroundSelectionGeneration = 0
const claimBackgroundSelection = () => ++backgroundSelectionGeneration
const ownsBackgroundSelection = (generation: number) =>
  generation === backgroundSelectionGeneration

const onSelectBackground = (
  backgroundType: string,
  data:
    | string
    | { image: string; key?: string }
    | { video: string; key?: string }
) => {
  const slide = props.slide
  if (!slide) return

  claimBackgroundSelection()
  const isImage = typeof data !== "string" && "image" in data
  const isVideo = typeof data !== "string" && "video" in data
  const tempSlide: Slide = {
    ...slide,
    slideStyle: slide.slideStyle?.transparentBackground
      ? { ...slide.slideStyle, transparentBackground: false }
      : slide.slideStyle,
    background:
      typeof data === "string" ? data : isImage ? data.image : data.video,
    backgroundImageKey: isImage ? data.key : undefined,
    backgroundVideoKey: isVideo ? data.key : undefined,
    backgroundType,
  }
  emit("slide-update", tempSlide)
}

const onUpdateTransparentBackground = (enabled: boolean) => {
  if (!props.slide) return
  claimBackgroundSelection()
  if (!!props.slide.slideStyle?.transparentBackground === enabled) return

  onUpdateSlideStyle({
    ...props.slide.slideStyle,
    transparentBackground: enabled,
  })
}

// Drag-and-drop a file onto the slide preview — treated as adding a background
// image/video, mirroring what BgImageSelection/BgVideoSelection do for uploads.
const maxDroppedBgImageSize = computed(() => Infinity)
const maxDroppedBgVideoSize = computed(() => Infinity)
const isDraggingBackgroundFile = ref(false)
let bgDragCounter = 0

const isFileDrag = (event: DragEvent) =>
  Array.from(event.dataTransfer?.types || []).includes("Files")

const onBgDragEnter = (event: DragEvent) => {
  if (!props.slide || !isFileDrag(event)) return
  bgDragCounter++
  isDraggingBackgroundFile.value = true
}

const onBgDragOver = (event: DragEvent) => {
  if (!props.slide || !isFileDrag(event)) return
  event.preventDefault()
}

const onBgDragLeave = (event: DragEvent) => {
  if (!props.slide || !isFileDrag(event)) return
  bgDragCounter = Math.max(0, bgDragCounter - 1)
  if (bgDragCounter === 0) isDraggingBackgroundFile.value = false
}

const addDroppedBackgroundImage = async (file: File) => {
  const generation = claimBackgroundSelection()
  const online = useOnline()
  try {
    const compressedBlob = await useCompressedImage(file)
    const compressedFile =
      compressedBlob instanceof File
        ? compressedBlob
        : new File([compressedBlob], file.name, {
            type: compressedBlob.type || file.type,
            lastModified: file.lastModified,
          })

    const id = `/custom-image-bg-${useID(6)}.${file.type?.split("/")?.[1]}`
    await localMedia.saveBlob({
      key: id,
      groupId: id,
      category: "background",
      kind: "image",
      blob: compressedFile,
      originalName: file.name,
      recoverable: false,
      userInitiated: true,
    })
    if (online.value) {
      try {
        const uploadedFile = await useUploadImage(compressedFile)
        await localMedia.setCloudSyncState(id, {
          groupId: id,
          status: "uploaded",
          remoteUrl: uploadedFile.file.url,
        })
      } catch (error) {
        await localMedia.setCloudSyncState(id, {
          groupId: id,
          status: "failed",
          reason: mediaCloudFailureReason(error),
          error,
        })
        console.warn("Background image cloud upload failed:", error)
      }
    }
    const imageUrl = await localMedia.getPlaybackUrl(id)
    if (!imageUrl) throw new Error("The saved image could not be opened.")
    // The file is saved either way — only the selection is in question. A
    // background chosen while these bytes were being written is the newer
    // choice, so this one stays in the library without being applied.
    if (!ownsBackgroundSelection(generation)) return
    onSelectBackground(backgroundTypes.image, { image: imageUrl, key: id })
  } catch (error) {
    console.error("Failed to add dropped background image:", error)
    useToast().add({
      title: "Failed to add background image",
      icon: "i-bx-error",
      color: "red",
    })
  }
}

const addDroppedBackgroundVideo = async (file: File) => {
  const generation = claimBackgroundSelection()
  try {
    const id = `/custom-video-bg-${useID(6)}.${file.type?.split("/")?.[1]}`
    await localMedia.saveBlob({
      key: id,
      groupId: id,
      category: "background",
      kind: "video",
      blob: file,
      originalName: file.name,
      recoverable: false,
      userInitiated: true,
    })
    if (navigator.onLine) {
      try {
        const uploaded = await useUploadFile(file, { name: file.name })
        await localMedia.setCloudSyncState(id, {
          groupId: id,
          status: "uploaded",
          remoteUrl: uploaded.file.url,
        })
      } catch (error) {
        await localMedia.setCloudSyncState(id, {
          groupId: id,
          status: "failed",
          reason: mediaCloudFailureReason(error),
          error,
        })
        if (/quota|storage limit|storage full/i.test(String(error))) {
          useToast().add({
            title: isTeamsPlan.value
              ? "Cloud storage full"
              : "Free cloud storage full",
            description: isTeamsPlan.value
              ? "This video will only be available on this device until you free up cloud storage."
              : "This video will only be available on this device. Upgrade to Teams for 5GB of synced cloud storage.",
            icon: "i-bx-cloud",
            color: "amber",
          })
        } else {
          console.warn("Background video cloud upload failed:", error)
        }
      }
    }
    const videoUrl = await localMedia.getPlaybackUrl(id)
    if (!videoUrl) throw new Error("The saved video could not be opened.")
    // The file is saved either way — only the selection is in question. A
    // background chosen while these bytes were being written is the newer
    // choice, so this one stays in the library without being applied.
    if (!ownsBackgroundSelection(generation)) return
    onSelectBackground(backgroundTypes.video, {
      video: videoUrl,
      key: id,
    })
  } catch (error) {
    console.error("Failed to add dropped background video:", error)
    useToast().add({
      title: "Failed to add background video",
      icon: "i-bx-error",
      color: "red",
    })
  }
}

const onBgDrop = (event: DragEvent) => {
  if (!isFileDrag(event)) return
  event.preventDefault()
  bgDragCounter = 0
  isDraggingBackgroundFile.value = false
  if (!props.slide) return

  const file = event.dataTransfer?.files?.[0]
  if (!file) return

  if (file.type.startsWith("image")) {
    if (file.size > maxDroppedBgImageSize.value * 1024 * 1024) {
      useToast().add({
        title: `Image size exceeds ${maxDroppedBgImageSize.value}MB`,
        icon: "i-bx-info-circle",
        color: "red",
      })
      return
    }
    addDroppedBackgroundImage(file)
  } else if (file.type.startsWith("video")) {
    if (file.size > maxDroppedBgVideoSize.value * 1024 * 1024) {
      useToast().add({
        title: `Video size exceeds ${maxDroppedBgVideoSize.value}MB`,
        icon: "i-bx-info-circle",
        color: "red",
      })
      return
    }
    addDroppedBackgroundVideo(file)
  } else {
    useToast().add({
      title: "Unsupported file type",
      description: "Drop an image or video to set as background",
      icon: "i-bx-error",
      color: "red",
    })
  }
}

const onSelectTheme = (themeId: string) => {
  const tempSlide: Slide = {
    ...props.slide!!,
    slideStyle: {
      ...props.slide?.slideStyle,
      theme: themeId,
    },
  }
  emit("slide-update", tempSlide)
}

// null clears the override so the slide follows the global setting again.
const onSelectTransition = (type: TransitionType | null) => {
  if (!props.slide) return
  const { transition: _previous, ...rest } = props.slide.slideStyle ?? {}
  if ((props.slide.slideStyle?.transition ?? null) === type) return
  emit("slide-update", {
    ...props.slide,
    slideStyle: type ? { ...rest, transition: type } : rest,
  })
  usePosthogCapture("SLIDE_TRANSITION_CHANGED", {
    transitionType: type ?? "default",
    scope: "slide",
  })
}

const onUpdateSlideContent = (editorIndex: number, content: string) => {
  slideContents.value[editorIndex] = content
  const tempSlide: Slide = {
    ...props.slide!!,
    contents: [...slideContents.value],
  }
  // console.log("updated content", tempSlide)
  tempSlide.name = useSlideName(tempSlide)
  emit("slide-update", tempSlide)
  // emit("update-live-output-slides")
}

// Function to update style of slide that is either active or inactive
// `slideStyle.font` is persisted and replayed into every editor by the
// TipTap watcher, so a bad value here would crash the editor on every load.
const onUpdateFont = (value: unknown) => {
  const font = asFontFamily(value, "EditLiveContent.update-font")
  if (!font || !props.slide) return
  if (canvas.patchSelected({ font })) return
  onUpdateSlideStyle({ ...props.slide.slideStyle, font })
}

const onUpdateSlideStyle = (
  slideStyle: SlideStyle,
  isSlideActive: boolean = true
) => {
  const tempSlide: Slide = {
    ...props.slide!!,
    slideStyle,
  }
  tempSlide.name = useSlideName(tempSlide)
  emit(isSlideActive ? "slide-update" : "inactive-slide-update", tempSlide)
}

// For just restarting, to go back to position 0
const onUpdateMediaSeekPosition = (slideStyle: SlideStyle) => {
  onUpdateSlideStyle(slideStyle)

  setTimeout(() => {
    onUpdateSlideStyle({ ...slideStyle, mediaSeekPosition: -1 })
  }, 5000)
}

// For Multiple seek Positions - Technical debt here
// TODO: This function and [onUpdateMediaSeekPosition] need to be merged some way.
const onUpdateMediaSeek = (seekTime: number) => {
  const slideStyle = {
    ...props.slide?.slideStyle,
    mediaSeekPosition: seekTime,
  }
  onUpdateSlideStyle(slideStyle)

  setTimeout(() => {
    onUpdateSlideStyle({ ...slideStyle, mediaSeekPosition: -1 })
  }, 5000)
}

const onUpdateSongLyrics = async (
  song: Song,
  options: { keepFontSize?: boolean } = {}
) => {
  // Defensive: the toolbar already filters failed lookups, but this handler is
  // wired to a template event and must not crash the editor on a null payload.
  if (!song) return

  // A setlist carries a song per entry — swap the refreshed lyrics into the
  // active entry and let the setlist rebuild the slide around it.
  if (props.slide?.type === slideTypes.songSetlist) {
    const data = setlistData.value
    const activeSongIndex = data.activeSongIndex
    const activeItem = data.songs[activeSongIndex]
    if (!activeItem) return

    const songs = data.songs.map((item, index) =>
      index === activeSongIndex
        ? { ...item, song, songId: song._id || song.id }
        : item
    )
    // refreshSongSetlistSlide clamps the verse index, so a refresh that dropped
    // verses lands on the last one instead of blanking the slide.
    const updatedSlide = await refreshSongSetlistSlide(
      { ...props.slide, data: { ...data, songs } },
      { activeSongIndex, verseIndex: activeItem.verseIndex }
    )
    emit("slide-update", updatedSlide)
    return
  }

  const tempSlide: Slide = {
    title: song.title,
    ...props.slide!!,
    data: song,
  }
  const currentSongVerseNumber = Number(verse.value?.split(" ")?.[1])
  const currentSongVerse = song.verses?.[currentSongVerseNumber - 1]

  tempSlide.name = useSlideName(tempSlide)
  if (!options.keepFontSize) {
    let fontSize = useScreenFontSize(currentSongVerse || "")
    tempSlide.slideStyle = {
      ...tempSlide.slideStyle,
      fontSize: Number(fontSize),
    }
  }
  tempSlide.data = song
  tempSlide.contents = useSlideContent(tempSlide, song, currentSongVerse)
  tempSlide.layout = appStore.currentState.settings.songAndHymnLabelsVisibility
    ? slideLayoutTypes.bible
    : slideLayoutTypes.full_text
  emit("slide-update", tempSlide)
}

// Opening a song slide pulls the song again, so lyrics or translations fixed
// since it was added show up without pressing Refresh. Quiet on purpose: no
// toast when the lookup fails (offline), no font size reset, and no update at
// all when nothing changed, so a click does not save or broadcast the slide.
const songContentKey = (song?: Song | null) =>
  song
    ? JSON.stringify([song.title, song.lyrics, song.translations || []])
    : ""

watch(
  () => props.slide?.id,
  async (slideId) => {
    const slide = props.slide
    if (!slideId || !slide) return
    if (slide.type !== slideTypes.song && slide.type !== slideTypes.songSetlist)
      return

    // A setlist refreshes the song it is showing, as the toolbar button does
    const activeItem =
      slide.type === slideTypes.songSetlist
        ? setlistData.value.songs[setlistData.value.activeSongIndex]
        : undefined
    const songId =
      slide.type === slideTypes.songSetlist
        ? activeItem?.songId || activeItem?.song?._id || activeItem?.song?.id
        : slide.songId
    if (!songId) return

    const song = await useSong(songId, slide.slideStyle?.linesPerSlide, {
      silent: true,
    })
    // The operator may have moved to another slide while this was in flight
    if (!song || props.slide?.id !== slideId) return
    const onSlide = songOnSlide(props.slide)
    if (songContentKey(song) === songContentKey(onSlide)) return
    // The slide can hold an edit the copy found by id does not have yet: a
    // song edited here is saved on this device first, and a song the church
    // did not write can never be saved to the server at all. Pulling the older
    // copy back would silently undo the edit, and the update below would then
    // save and broadcast the undo.
    if (isSongNewer(onSlide, song)) return

    await onUpdateSongLyrics(song, { keepFontSize: true })
  },
  { immediate: true }
)

const onUpdateSongLines = async (linesPerSlide: number) => {
  // Captured before anything re-chunks, so the active chunk can be re-pointed
  // at the line the operator is actually reading (see remapChunkIndex)
  const previousLinesPerSlide =
    props.slide?.slideStyle?.linesPerSlide ??
    appStore.currentState.settings.slideStyles.linesPerSlide

  if (props.slide?.type === slideTypes.hymn) {
    if (!props.slide) return
    const hymn = await useHymn(props.slide.songId as string)
    if (!hymn) {
      useToast().add({
        title: "Hymn not found",
        icon: "i-bx-error",
        color: "red",
      })
      return
    }
    const currentTitle = verse.value || props.slide.title || "Verse 1"
    let rawText: string
    if (currentTitle.startsWith("Chorus")) {
      rawText = hymn.chorus as string
    } else {
      const verseIndex = Number(currentTitle?.split(" ")?.[1]) - 1
      rawText = hymn.verses?.[verseIndex]?.trim() ?? ""
    }
    const chunks = splitVerseByLines(rawText, linesPerSlide)
    const activeIdx = remapChunkIndex(
      splitVerseByLines(rawText, previousLinesPerSlide),
      props.slide.hymnSubVerseIndex ?? 0,
      chunks
    )
    const displayVerse = chunks[activeIdx] ?? ""
    const tempSlide: Slide = {
      ...props.slide,
      slideStyle: {
        ...props.slide.slideStyle,
        linesPerSlide,
        fontSize: Number(useScreenFontSize(displayVerse)),
      },
      hymnSubVerseIndex: activeIdx,
      hymnSubVerseTotal: chunks.length,
    }
    tempSlide.contents = useSlideContent(tempSlide, hymn, displayVerse)
    tempSlide.layout = appStore.currentState.settings
      .songAndHymnLabelsVisibility
      ? slideLayoutTypes.bible
      : slideLayoutTypes.full_text
    emit("slide-update", tempSlide)
    return
  }

  if (props.slide?.type === slideTypes.songSetlist) {
    // The refresh chunks at the slide's own `linesPerSlide`, so the new value
    // has to be on the slide going in — and the slideStyle it hands back is
    // the one to emit, since it carries the re-measured font size too.
    const slideWithNewLines: Slide = {
      ...props.slide,
      slideStyle: {
        ...props.slide.slideStyle,
        linesPerSlide,
      },
    }
    const activeSongIndex = setlistData.value.activeSongIndex
    const activeItem = setlistData.value.songs[activeSongIndex]
    // useSong() re-chunks the song object in place, so snapshot the current
    // arrangement before asking for the new one — and hand it a copy, not the
    // stored song
    const previousVerses = [...(activeItem?.song?.verses || [])]
    const previousVerseIndex = activeItem?.verseIndex || 0
    const rechunkedSong = activeItem
      ? await useSong(
          activeItem.song ? { ...activeItem.song } : activeItem.songId,
          linesPerSlide
        )
      : null
    const updatedSlide = await refreshSongSetlistSlide(slideWithNewLines, {
      activeSongIndex,
      verseIndex: rechunkedSong?.verses?.length
        ? remapChunkIndex(
            previousVerses,
            previousVerseIndex,
            rechunkedSong.verses
          )
        : previousVerseIndex,
    })
    emit("slide-update", updatedSlide)
    return
  }

  // console.log("updating song lines", linesPerSlide)
  const song = (props.slide?.data as Song) || props.slide?.songId
  // useSong() re-chunks the song object in place, so snapshot the current
  // arrangement before asking for the new one
  const previousVerses = [...((song as Song)?.verses || [])]
  const currentSongVerseNumber = Number(verse.value?.split(" ")?.[1])
  const previousVerseIndex = Number.isFinite(currentSongVerseNumber)
    ? currentSongVerseNumber - 1
    : 0
  // Hand it a copy: the slide's data is the store's own object.
  const tempSong: Song | null = await useSong(
    song && typeof song === "object" ? { ...song } : song,
    linesPerSlide
  )
  // console.log(tempSong)
  if (tempSong) {
    const activeVerseIndex = previousVerses.length
      ? remapChunkIndex(
          previousVerses,
          previousVerseIndex,
          tempSong.verses || []
        )
      : Math.min(
          Math.max(previousVerseIndex, 0),
          Math.max((tempSong.verses?.length || 1) - 1, 0)
        )
    const currentSongVerse = tempSong.verses?.[activeVerseIndex]
    const tempSlide: Slide = {
      title: tempSong.title,
      ...props.slide!!,
      data: tempSong,
    }
    tempSlide.title = `Verse ${activeVerseIndex + 1}`
    verse.value = tempSlide.title

    tempSlide.name = useSlideName(tempSlide)
    let fontSize = useScreenFontSize(currentSongVerse || "")
    tempSlide.slideStyle = {
      ...tempSlide.slideStyle,
      linesPerSlide,
      fontSize: Number(fontSize),
    }
    tempSlide.data = tempSong
    tempSlide.contents = useSlideContent(tempSlide, tempSong, currentSongVerse)
    tempSlide.layout = appStore.currentState.settings
      .songAndHymnLabelsVisibility
      ? slideLayoutTypes.bible
      : slideLayoutTypes.full_text
    emit("slide-update", tempSlide)
  }
}

const onUpdateBibleVersion = (version: string) => {
  if (!props.slide) return
  emit("update-bible-version", version)
}

const predictVerseInput = (
  element: HTMLInputElement | undefined,
  specificBook?: string
) => {
  if (verse.value?.trim()) {
    const bibleVerseInput = document.getElementById(
      "bible-verse-input"
    ) as HTMLInputElement
    if (typeof specificBook === "string") {
      verse.value = `${specificBook} 1:1`
      setTimeout(() => {
        bibleVerseInput?.setSelectionRange(
          specificBook.length + 1,
          specificBook.length + 2
        )
        bibleVerseInput?.focus()
      }, 1000)
    } else if (verse.value.endsWith(" ")) {
      // DO nothing
    } else if (verse.value?.includes(":")) {
      setTimeout(() => {
        element?.setSelectionRange(
          (verse.value?.indexOf(":") || 0) + 1,
          (verse.value?.indexOf(":") || 0) + 2
        )
        element?.focus()
      }, 100)
    } else if (searchedBibleBookOptions.value?.[0]) {
      const bookOption = searchedBibleBookOptions.value[0]
      verse.value = `${bookOption} 1:1`
      setTimeout(() => {
        element?.setSelectionRange(bookOption.length + 1, bookOption.length + 2)
        element?.focus()
      }, 100)
    } else {
      // do nothing
    }
    bibleVerseInput?.focus()
  }
}
</script>

<style scoped>
.transparent-slide-preview {
  background: conic-gradient(#303748 25%, #222938 0 50%, #303748 0 75%, #222938 0)
    0 0 / 24px 24px;
}

.verse-preview,
.books-preview {
  visibility: hidden;
  max-height: 0px;
  transition: 0.2s;
}
/* .books-preview {
  visibility: visible;
  max-height: 1400px;
} */
.verse-switch:hover + .verse-preview,
.verse-preview:hover,
.books-preview:hover {
  opacity: 1;
  visibility: visible;
  max-height: calc(100% - 3rem);
}

/* Keep the chapter list open while the verse input has focus, so the operator
   can type a reference and still see where they are. Suppressed while the book
   autocomplete is on screen (a bare book name, no ":") — there the chapter list
   has nothing valid to show, and the book list below takes over.
   `~` rather than `+` for .books-preview: .verse-preview sits between them. */
.actions:not(:has(.books-preview)) .verse-switch:focus-within + .verse-preview,
.verse-switch:focus-within ~ .books-preview {
  opacity: 1;
  visibility: visible;
  max-height: calc(100% - 3rem);
}

.preview-pages {
  visibility: hidden;
  max-height: 0px;
  transition: 0.2s;
}

/* ------------------------------------------------------------- MOBILE ---
   The toolbar keeps the desktop structure on a phone: one row, the control
   strip scrolling between the slide's actions menu and Go Live, and the content
   pill floating over the preview at the same offset.

   An earlier attempt wrapped the toolbar onto two rows and dropped the pill
   into the flow below it. That produced three stacked strips of different
   widths, each scrolled to its own offset, which read as three unrelated
   toolbars rather than one. Hiding the slide name (the sheet header already
   shows it) frees the room that wrapping was trying to find. */
@media (max-width: 767px) {
  /* A strip wider than the screen should start at its first control. `mx-auto`
     centres the pill, which on an overflowing row means it opens scrolled to
     the middle of itself — the reason the font picker sat off to the left. */
  .editor-floating-toolbar :deep(.content-toolbar-pill) {
    margin-left: 0;
    margin-right: 0;
  }
}

.page-switch:hover + .preview-pages,
.page-switch:focus-within + .preview-pages,
.preview-pages:hover {
  opacity: 1;
  visibility: visible;
  max-height: 350px;
}

/* Lightweight, selectable preview for generated slide content. This keeps the
   direct-HTML performance path while giving the text an editor-like affordance. */
.text-slide-editor-preview,
.static-slide-editor-preview {
  position: absolute !important;
  inset: 0;
  transform: scale(0.88);
  transform-origin: center;
  pointer-events: auto !important;
  user-select: text !important;
  cursor: text;
}

/* On the canvas the slide is shown at the size the projector shows it, so a
   box sits where it will be. The 88% inset above is for plain editing. */
.text-slide-editor-preview.canvas-stage {
  transform: none;
}
/* The canvas draws the one outline, so the editor's own ring is dropped. */
.text-slide-editor-preview.canvas-stage :deep(.tiptap-editor),
.text-slide-editor-preview.canvas-stage :deep(.tiptap-editor:hover),
.text-slide-editor-preview.canvas-stage :deep(.tiptap-editor:focus),
.text-slide-editor-preview.canvas-stage :deep(.slide-layout-ctn),
.text-slide-editor-preview.canvas-stage :deep(.slide-layout-ctn > *),
.text-slide-editor-preview.canvas-stage :deep(.slide-layout-ctn > *:hover) {
  box-shadow: none !important;
  outline: none !important;
  background-color: transparent !important;
}
/* Free layout boxes are fractions of the slide, so their text is sized the way
   the projector sizes it (3cqw, line height 1.5); otherwise the editor drew it a
   third smaller than the screen does. The editor holding a box's main words
   takes the box's own size and colour instead of the editor's white 1rem, and
   drops the padding that pushed it off where the projector puts it. */
.text-slide-editor-preview.canvas-stage :deep(.slide-boxes) {
  font-size: 3cqw;
  line-height: 1.5;
}
.text-slide-editor-preview.canvas-stage :deep(.slide-boxes .tiptap-editor),
.text-slide-editor-preview.canvas-stage :deep(.slide-boxes .ProseMirror),
.text-slide-editor-preview.canvas-stage :deep(.slide-boxes .ProseMirror p) {
  font-size: inherit;
  line-height: inherit;
  /* The editors set white inline; inside a box the box's colour wins. */
  color: inherit !important;
}
.text-slide-editor-preview.canvas-stage :deep(.slide-boxes .ProseMirror) {
  padding: 0;
}
/* The editor's base .tiptap style draws its own pale border and padding, which
   showed as a second box inside the canvas box. */
.text-slide-editor-preview.canvas-stage :deep(.tiptap) {
  border-color: transparent !important;
}
.template-canvas-frame .text-slide-editor-preview.canvas-stage :deep(.slide-box .tiptap) {
  border-width: 0;
}
.template-canvas-frame .text-slide-editor-preview.canvas-stage :deep(.slide-box p) {
  margin: 0;
}

.canvas-preview {
  position: absolute;
  inset: 0;
}

.text-slide-editor-preview :deep(.tiptap-editor) {
  border-radius: 0.4rem;
  box-shadow: 0 0 0 1px rgba(203, 213, 225, 0.32);
  transition: box-shadow 120ms ease, background-color 120ms ease;
}

.text-slide-editor-preview :deep(.tiptap-editor:hover),
.text-slide-editor-preview :deep(.tiptap-editor:focus) {
  background-color: rgba(255, 255, 255, 0.06);
  box-shadow: 0 0 0 1px rgba(226, 232, 240, 0.72);
}

.text-slide-editor-preview :deep(.ProseMirror::selection),
.text-slide-editor-preview :deep(.ProseMirror *::selection) {
  color: #ffffff;
  background-color: rgba(168, 85, 247, 0.82);
}

.static-slide-editor-preview :deep(.content),
.static-slide-editor-preview :deep(.content *) {
  pointer-events: auto;
  user-select: text !important;
}

.static-slide-editor-preview :deep(.content) {
  border-radius: 0.4rem;
  box-shadow: 0 0 0 1px rgba(203, 213, 225, 0.32);
  transition: box-shadow 120ms ease, background-color 120ms ease;
}

.static-slide-editor-preview :deep(.content:hover) {
  background-color: rgba(255, 255, 255, 0.06);
  box-shadow: 0 0 0 1px rgba(226, 232, 240, 0.72);
}

.static-slide-editor-preview :deep(.content::selection),
.static-slide-editor-preview :deep(.content *::selection) {
  color: #ffffff;
  background-color: rgba(148, 163, 184, 0.62);
}
</style>
