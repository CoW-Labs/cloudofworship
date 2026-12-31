<template>
  <div
    ref="editorRoot"
    data-cow-popover-boundary
    class="main relative h-full min-h-0 flex flex-col bg-[#f1f3f6] dark:bg-[#222938]"
    :class="mobile ? 'mobile-editor' : 'rounded-xl p-1'"
    @dragenter="onBgDragEnter"
    @dragover="onBgDragOver"
    @dragleave="onBgDragLeave"
    @drop="onBgDrop"
  >
    <DefineEditorPanel v-slot="{ panelKey }">
      <GotoScripture
        v-if="panelKey === 'scripture'"
        :verse="verse"
        :version="selectedBibleVersion"
        @goto-verse="onScriptureGoto"
        @close="closeEditorPanel()"
        @resize="scripturePopoverSize = $event"
      />
      <SlideBackgroundPanel
        v-else-if="panelKey === 'background'"
        :slide="slide"
        :inline="mobile"
        :class="{ 'min-h-60 flex-1': mobile }"
        show-transparency
        @select="onSelectBackground"
        @select-theme="onSelectTemplateTheme"
        @update:transparent-background="onUpdateTransparentBackground"
        @loading-change="onBgPanelLoading"
        @upload-files="onPanelUploadFiles"
        @resize="backgroundPopoverSize = $event"
        @close="closeEditorPanel()"
      />
      <InterludeBackgroundPanel
        v-else-if="panelKey === 'interlude'"
        :slide="slide"
        :inline="mobile"
        @select="onSelectInterludeVariant"
        @save-texts="onSaveInterludeTexts"
        @save-style="patchInterlude"
        @resize="interludePopoverSize = $event"
        @close="closeEditorPanel()"
      />
      <div
        v-else-if="panelKey === 'pair' && slidePair"
        class="h-full min-h-0 flex flex-col"
      >
        <div
          :class="mobile ? 'shrink-0' : 'shrink-0 px-3 pt-3'"
          :style="{ height: `${PAIR_TABS_HEIGHT}px` }"
        >
          <CowMobileEditorTabs v-if="mobile" v-model="pairSection" label="Pair settings" :items="pairSections" secondary />
          <UTabs v-else v-model="pairSection" :items="pairSections" />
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
          :inline="mobile"
          @select="onSelectPairBackground"
          @upload-files="onPairBackgroundUpload"
          @resize="pairBackgroundPopoverSize = $event"
          @close="closeEditorPanel()"
        />
      </div>
      <div
        v-else-if="panelKey === 'camera'"
        class="h-full overflow-y-auto p-3"
      >
        <CameraForm
          :ref="(el: any) => (cameraPanelContent = el?.$el ?? null)"
          :model-value="cameraInput"
          @update:model-value="patchCamera"
        />
      </div>
      <SlideTransitionPanel
        v-else-if="panelKey === 'transition'"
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
    </DefineEditorPanel>
    <DefineEditorToolbar v-slot="{ section }">
      <TipTapToolbar
        v-if="slide?.type === slideTypes.text"
        :editor="focusedEditor"
        :slide-id="slide?.id"
        :inline="mobile"
      />
      <SlideContentToolbar
        v-else-if="
          slide &&
          !isEmptySongSetlist &&
          slide.type !== slideTypes.interlude
        "
        :slide="toolbarSlide!"
        :mobile="mobile"
        :section="section"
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
    </DefineEditorToolbar>
    <CowMobileEditorHeader
      v-if="mobile && slide"
      :title="slide.type === slideTypes.bible ? slide.title || slide.name : slide.name || 'Slide'"
      :scripture="slide.type === slideTypes.bible"
      :scripture-open="mobilePanel === 'scripture'"
      :can-edit="mobileEditorTabs.length > 0"
      :editing="mobilePanel !== null && mobilePanel !== 'scripture'"
      :can-undo="mobileHistory.canUndo"
      :can-redo="mobileHistory.canRedo"
      @undo="onMobileHistory('undo')"
      @redo="onMobileHistory('redo')"
      @close="$emit('close')"
      @scripture="mobilePanel === 'scripture' ? closeEditorPanel() : selectMobilePanel('scripture')"
      @edit="mobilePanel && mobilePanel !== 'scripture' ? closeEditorPanel() : selectMobilePanel(mobileEditorTabs[0]?.key)"
    >
      <SlideActionsMenu
        :slide="slide"
        mobile
        trigger-class="min-h-11 min-w-11 justify-center rounded-full"
        icon-class="size-5"
        @duplicate="$emit('duplicate', $event)"
        @duplicate-as-overlay="$emit('duplicate-as-overlay', $event)"
        @save-slide="$emit('save-slide', $event)"
        @save-as-template="$emit('save-as-template', $event)"
      >
        <ReportIssueButton :slide="slide" menu-item />
      </SlideActionsMenu>
    </CowMobileEditorHeader>
    <p v-if="mobile && editingBy" class="shrink-0 px-3 py-1 text-xs text-gray-600 dark:text-gray-300" role="status">
      {{ editingBy.userName }} is on this slide
    </p>
    <!-- MEDIA DOWNLOAD PROGRESS — shown while this slide's video/media is being
         fetched into the local cache. Mirrors the loading bar in the Navbar. -->
    <UProgress
      v-if="mediaDownloadProgress !== null"
      :class="mobile ? 'shrink-0 rounded-none' : 'absolute inset-x-0 top-0 z-50 rounded-none'"
      :value="mediaDownloadValue"
      :max="100"
      size="xs"
    />
    <div
      v-if="currentLocalTransfer?.status === 'failed'"
      class="flex items-center justify-between gap-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 shadow dark:bg-red-950/90 dark:text-red-200"
      :class="mobile ? 'mx-2 shrink-0' : 'absolute inset-x-2 top-2 z-50'"
    >
      <span :class="{ truncate: !mobile }">
        This media is only available for this session and is not durably saved.
      </span>
      <div class="flex shrink-0 items-center gap-2">
        <button class="font-semibold hover:underline" :class="{ 'min-h-11 min-w-11': mobile }" @click="retryLocalSave">
          Retry
        </button>
        <button
          class="font-semibold hover:underline" :class="{ 'min-h-11 min-w-11': mobile }"
          @click="removeFailedMedia"
        >
          Remove
        </button>
      </div>
    </div>
    <EmptyState
      v-if="!mobile && isDraggingBackgroundFile && slide"
      tinted
      icon="i-bx-cloud-upload"
      sub="Drop to set as slide background"
      class="absolute inset-0 z-40 pointer-events-none"
    />
    <div v-if="slide && !mobile" class="editor-header z-20 shrink-0">
      <div
        v-if="slide"
        class="toolbar w-[100%] px-3 py-1 min-h-[44px] bg-[#f1f3f6] dark:bg-[#222938] flex items-center justify-between gap-1"
      >
        <template v-if="slide">
          <div
            class="slide-name flex items-center gap-1 top-1 text-gray-700 dark:text-[#d5dae3] shrink-0"
          >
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
                        <span
                          v-if="tab.key === 'background' && backgroundStatusLabel"
                          class="ml-1.5 text-xs font-normal"
                          :class="
                            backgroundUpload?.state === 'failed'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-primary-600 dark:text-primary-300'
                          "
                          role="status"
                          >{{ backgroundStatusLabel }}</span
                        >
                      </button>
                    </CowTooltip>

                    <template #panel>
                      <div class="h-full w-full bg-[#f1f3f6] dark:bg-[#131724]">
                        <ReuseEditorPanel :panel-key="tab.key" />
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

      <ReuseEditorToolbar />
    </div>

    <!-- MAIN CONTENT — preview region (overlay panels layer on top) -->
    <div
      ref="previewBody"
      class="body relative z-0 min-h-0 overflow-hidden isolate"
      :class="mobile
        ? ['mobile-editor-preview mx-auto rounded-2xl', { 'mobile-editor-preview--swipes': canSwipeSlide }]
        : 'flex-1'"
      v-on="mobile ? slideSwipe.handlers : {}"
      @click="onMobilePreviewClick"
    >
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
            'bg-black': usesTemplateCanvas(slide) && !backgroundPreviewSlide?.slideStyle?.transparentBackground,
            'transparent-slide-preview': backgroundPreviewSlide?.slideStyle?.transparentBackground,
          }"
        >
          <div
            class="slide-preview-frame h-[100%] relative text-white bg-no-repeat transition-all rounded-b-2xl overflow-hidden"
            :class="{
              'template-canvas-frame': usesTemplateCanvas(slide),
              'bg-[#222938]': !backgroundPreviewSlide?.slideStyle?.transparentBackground,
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
              useSlideBackground(backgroundPreviewSlide ?? slide),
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
                backgroundPreviewSlide?.backgroundType === backgroundTypes.video &&
                !backgroundPreviewSlide?.slideStyle?.transparentBackground
              "
              ref="previewVideo"
              :data-media-editor="slide?.id"
              :src="backgroundPreviewSlide?.background"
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
              v-if="!usesTemplateCanvas(slide) && !backgroundPreviewSlide?.slideStyle?.transparentBackground"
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
              <!-- On a phone the boxes can be grabbed only in the Text tab, so
                   a thumb browsing verses never moves the words. -->
              <CanvasSlideEditor
                v-if="!mobile || mobilePanel === 'text'"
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

    <template v-if="mobile && slide">
      <div v-if="mobilePanel" class="mobile-panel-in flex min-h-0 flex-1 flex-col gap-4 px-4 pt-5">
        <div
          v-if="mobilePanel === 'scripture'"
          class="flex shrink-0 items-center gap-2"
        >
          <BibleVerseSwitch
            v-model="verse"
            :slide="slide"
            inline
            @goto-verse="onScriptureGoto(verse)"
            @take-live="$emit('take-live')"
            @predict="predictVerseInput($event as HTMLInputElement)"
          />
        </div>
        <BibleAutoComplete
          v-if="mobilePanel === 'scripture' && !verse?.includes(':')"
          class="mobile-editor-books"
          :verse="verse"
          @goto-book="predictVerseInput(undefined, $event)"
          @book-options="searchedBibleBookOptions = $event"
        />
        <CowMobileEditorTabs
          v-if="mobilePanel !== 'scripture' && mobileEditorTabs.length > 1"
          label="Slide editing tools"
          :items="mobileEditorTabs"
          :model-value="mobileEditorTabs.findIndex(tab => tab.key === mobilePanel)"
          @update:model-value="selectMobilePanel(mobileEditorTabs[$event]?.key)"
        />
        <div
          v-if="mobilePanel === 'background' && backgroundStatusLabel"
          class="shrink-0 px-3 pb-1 text-xs text-gray-600 dark:text-gray-300"
          role="status"
        >
          {{ backgroundStatusLabel }}
        </div>
        <div
          :key="mobilePanel"
          class="mobile-tab-in flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain"
          :style="{ '--tab-from': `${mobileTabDirection * 20}px` }"
        >
          <ReuseEditorToolbar v-if="mobilePanel === 'text'" section="text" />
          <template v-else>
            <ReuseEditorToolbar v-if="mobilePanel === 'camera'" section="camera" />
            <ReuseEditorToolbar v-if="mobilePanel === 'background' && showMobileFill" section="background" />
            <SlidePairVisibility v-if="mobilePanel === 'pair' && slidePair" :pair-id="slidePair.id" class="mobile-pair-visibility mb-3" />
            <ReuseEditorPanel
              v-if="mobilePanel !== 'background' || hasMobileBackground"
              :panel-key="mobilePanel"
              :key="mobilePanel"
            />
          </template>
        </div>
      </div>
      <div v-else class="mobile-panel-in flex min-h-0 flex-1 flex-col gap-3 px-4 pt-5">
        <div v-if="slide.type === slideTypes.bible" class="flex shrink-0 items-center gap-2">
          <!-- Type a reference to jump to it, without opening anything first. -->
          <BibleVerseSwitch
            v-model="verse"
            :slide="slide"
            inline
            @goto-verse="onScriptureGoto(verse)"
            @take-live="$emit('take-live')"
            @predict="predictVerseInput($event as HTMLInputElement)"
          />
          <BibleVersionSelect
            compact
            data-tour="bible-version"
            :bible-version-inherited="selectedBibleVersion"
            @change="onUpdateBibleVersion"
          />
        </div>
        <!-- v-show, so it is already listening when the first letter lands. -->
        <BibleAutoComplete
          v-if="slide.type === slideTypes.bible"
          v-show="!verse?.includes(':')"
          class="mobile-editor-books"
          :verse="verse"
          @goto-book="predictVerseInput(undefined, $event)"
          @book-options="searchedBibleBookOptions = $event"
        />
        <div
          v-if="slide.type === slideTypes.songSetlist || chorusVerse"
          class="mobile-song-actions flex shrink-0 flex-wrap items-center gap-2"
        >
          <CowMobileEditorTabs
            v-if="slide.type === slideTypes.songSetlist && !isEmptySongSetlist"
            label="Setlist navigation"
            class="flex-[1_0_150px]"
            :items="[{ label: 'Verses' }, { label: 'Songs' }]"
            :model-value="showSetlistSongs ? 1 : 0"
            @update:model-value="showSetlistSongs = $event === 1"
          />
          <CowButton
            v-if="slide.type === slideTypes.songSetlist && (showSetlistSongs || isEmptySongSetlist)"
            variant="secondary"
            size="sm"
            class="min-h-11 !gap-1 !px-4 !text-sm"
            @click="$emit('add-setlist-song')"
          >
            <UIcon name="i-tabler-plus" class="size-4" aria-hidden="true" />
            Add song
          </CowButton>
          <CowButton
            v-if="chorusVerse"
            variant="secondary"
            size="sm"
            class="min-h-11 !px-4 !text-sm"
            @click="selectMobileVerse(chorusVerse)"
          >
            Chorus
          </CowButton>
        </div>
        <PreviewVerses
          v-if="hasMobileVerses"
          :key="showSetlistSongs ? 'songs' : 'verses'"
          inline
          class="min-h-0 flex-1"
          :slide="slide"
          :verse="slide.title || ''"
          :on-screen="mobileOnScreen"
          :section="showSetlistSongs ? 'songs' : 'verses'"
          @goto-verse="selectMobileVerse"
          @goto-song="selectMobileSong"
          @remove-song="removeSetlistSong"
          @reorder-songs="reorderSetlistSongs"
        />
        <PreviewPages
          v-else-if="slide.type === slideTypes.presentation"
          inline
          class="min-h-0 flex-1"
          :slide="slide"
          @goto-page="handleGotoPage"
        />
        <div v-else-if="showMobilePlayback" class="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
          <div class="mt-auto"><ReuseEditorToolbar section="playback" /></div>
        </div>
      </div>
      <button
        v-if="transcribing"
        type="button"
        class="mx-4 flex min-h-11 shrink-0 items-center gap-2 self-start rounded-full px-3 text-xs font-semibold text-red-700 hover:bg-white dark:text-red-300 dark:hover:bg-[#222938]"
        @click="$emit('open-transcript')"
      >
        <span class="size-2 rounded-full bg-red-500" aria-hidden="true" />
        Transcribing
      </button>
      <CowMobileEditorFooter
        :navigation="mobileNavigation"
        :previous-disabled="!canStepSlide(-1)"
        :next-disabled="!canStepSlide(1)"
        :live-label="mobileLiveLabel"
        :on-screen="mobileOnScreen"
        :taking-live="takingLive"
        :live-disabled="currentLocalTransfer?.status === 'pending' || currentLocalTransfer?.status === 'failed'"
        @previous="stepSlide(-1)"
        @next="stepSlide(1)"
        @take-live="$emit('take-live')"
      />
    </template>
    <ReportIssueButton v-else-if="!mobile" :slide="slide" class="absolute bottom-3 right-3 z-30" />
  </div>
</template>

<script setup lang="ts">
import { createReusableTemplate, useOnline, useResizeObserver } from "@vueuse/core"
import { remapChunkIndex, splitVerseByLines } from "~/composables/useHymn"
import CoWPopover from "~/components/cow/CoWPopover.vue"
import type { Editor } from "@tiptap/core"
import type { Emitter } from "mitt"
import { asFontFamily } from "~/utils/fontFamily"
import useScrollEdgeFade from "~/composables/useScrollEdgeFade"
import { isSessionMediaUrl } from "~/utils/mediaTransport"
import { useAppStore } from "~/store/app"
import { useAuthStore } from "~/store/auth"
import { unavailableMediaCopy } from "~/utils/mediaCloudSync"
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
  Scripture,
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
import { SECTION_LABEL, songOnSlide } from "~/utils/songTranslation"
import { bundledChorusOpening } from "~/utils/scheduleTemplates"
import { isSongNewer } from "~/utils/songVersion"
import { pairBackgroundOf } from "~/utils/slidePairs"
import { usesTemplateCanvas } from "~/utils/templates/apply"
import { templateGapColor } from "~/utils/templates/gapFill"
import { loadThemeArt, withSlideTheme } from "~/utils/templates/themes"
import { withFootnoteSettings } from "~/utils/slideFootnotes"
import { stripInline, supportsTextBoxes } from "~/utils/textBoxes"
import { useCanvasEditor } from "~/composables/useCanvasEditor"
import {
  redoLastStep,
  slideHistory,
  undoLastStep,
  type SlideUpdateMeta,
} from "~/utils/undoHistory"
import { haptic, verseDirection, type StepDirection } from "~/utils/motion"
import { useSlideSwipe } from "~/composables/useSlideSwipe"
import { cameraCaptureIsExclusive } from "~/composables/useCameraStream"
import useCameraOnAir from "~/composables/useCameraOnAir"
import useCameraShare from "~/composables/useCameraShare"
import {
  computeNextVerseLabel,
  computePreviousVerseLabel,
} from "~/utils/verseNavigation"

const props = defineProps<{
  slide?: Slide
  mobile?: boolean
  transcribing?: boolean
  overlayOnScreen?: boolean
  takingLive?: boolean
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
  "close",
  "open-transcript",
  "add-setlist-song",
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
type MobilePanel = PanelKey | "text"
const [DefineEditorPanel, ReuseEditorPanel] = createReusableTemplate<{ panelKey: PanelKey | "text" }>({ inheritAttrs: false })
const [DefineEditorToolbar, ReuseEditorToolbar] = createReusableTemplate<{
  section?: "text" | "playback" | "background" | "camera"
}>({ inheritAttrs: false })
type PopoverSize = { width: number; height: number }
const activePanel = ref<PanelKey | null>(null)
const mobilePanel = ref<MobilePanel | null>(null)
const mobileTabDirection = ref<StepDirection>(0)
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
// New pairs start with the last background picked here. The settings modal is
// closed, so its watcher won't save this: save it from here.
const { saveSettingsLocally, debouncedSaveSettings } = useUserSettings()
const rememberPairBackground = (chosen: {
  background: string
  backgroundType: string
  backgroundImageKey: string | null
  backgroundVideoKey: string | null
}) => {
  appStore.setDefaultSlideBackground(
    chosen.backgroundType,
    chosen.background,
    chosen.backgroundVideoKey,
    chosen.backgroundImageKey,
    "pair"
  )
  saveSettingsLocally(appStore.currentState.settings)
  debouncedSaveSettings()
}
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
  const chosen = {
    background:
      typeof data === "string" ? data : isImage ? data.image : data.video,
    backgroundType,
    backgroundImageKey: isImage ? data.key ?? null : null,
    backgroundVideoKey: isVideo ? data.key ?? null : null,
  }
  void updatePair(pair.id, chosen)
  rememberPairBackground(chosen)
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
    previewHovered.value || activePanel.value === "interlude" || mobilePanel.value === "interlude"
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
  closeEditorPanel()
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
  closeEditorPanel()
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
const hasMobileVerses = computed(() =>
  !!props.slide &&
  [slideTypes.bible, slideTypes.song, slideTypes.songSetlist, slideTypes.hymn].includes(props.slide.type) &&
  !isEmptySongSetlist.value
)
const showSetlistSongs = ref(false)
const mobileNavigation = computed(() =>
  props.slide?.type === slideTypes.presentation
    ? "page"
    : hasMobileVerses.value
      ? "verse"
      : undefined
)
const showMobileFill = computed(() => {
  const data = props.slide?.data as ExtendedFileT | undefined
  return props.slide?.type === slideTypes.media &&
    data?.type !== "youtube" && data?.type !== "vimeo"
})
const showMobilePlayback = computed(() => {
  const type = (props.slide?.data as ExtendedFileT | undefined)?.type
  return props.slide?.type === slideTypes.countdown ||
    (props.slide?.type === slideTypes.media &&
      (type?.includes("video") || type?.includes("audio") || type === "youtube" || type === "vimeo"))
})
const mobileEditorTabs = computed(() => {
  const tabs: { key: MobilePanel; label: string }[] = []
  const type = props.slide?.type
  if (!type) return tabs
  if (!isEmptySongSetlist.value &&
    type !== slideTypes.media && type !== slideTypes.presentation &&
    type !== slideTypes.camera && type !== slideTypes.interlude) {
    tabs.push({ key: "text", label: "Text" })
  }
  for (const tab of visibleTabs.value) {
    if (tab.key === "scripture") continue
    const label = tab.key === "pair" ? "Pair" : tab.key === "camera" ? "Camera" : tab.label
    tabs.push({ key: tab.key, label })
  }
  if (showMobileFill.value && !tabs.some((tab) => tab.key === "background")) {
    tabs.push({ key: "background", label: "Background" })
  }
  return tabs
})
const hasMobileBackground = computed(() => visibleTabs.value.some((tab) => tab.key === "background"))
const mobileOnScreen = computed(() =>
  props.slide?.slideMode !== "overlay" && appStore.isSlideLive(props.slide?.id)
)
const mobileLiveLabel = computed(() => {
  if (props.slide?.slideMode === "overlay") {
    return props.overlayOnScreen ? "Clear overlay" : "Show overlay"
  }
  if (mobileOnScreen.value) return "On screen"
  return slidePair.value ? "Take pair live" : "Go live"
})
const closeEditorPanel = () => {
  if (props.mobile) {
    if (mobilePanel.value === "scripture") verse.value = props.slide?.title || ""
    mobilePanel.value = null
  } else {
    activePanel.value = null
  }
}
const selectMobilePanel = (panel?: MobilePanel) => {
  if (!panel || mobilePanel.value === panel) return
  if (mobilePanel.value === "scripture") closeEditorPanel()
  // A tab's tools come in from the side the tab is on. Opening Edit has none.
  const tabIndex = (key: MobilePanel | null) =>
    mobileEditorTabs.value.findIndex((tab) => tab.key === key)
  const from = tabIndex(mobilePanel.value)
  mobileTabDirection.value =
    from < 0 ? 0 : (Math.sign(tabIndex(panel) - from) as StepDirection)
  mobilePanel.value = panel
  usePosthogCapture("MOBILE_EDITOR_TAB_SELECTED", { tab: panel })
}
// Undo and redo for this slide's edits. A phone has no keys for them.
const mobileHistory = computed(() => slideHistory(props.mobile ? props.slide?.id : undefined))
const onMobileHistory = (action: "undo" | "redo") => {
  // A focused text box keeps its own words, so it has to let go first.
  const focused = document.activeElement
  if (focused instanceof HTMLElement && focused.isContentEditable) focused.blur()
  const step = action === "undo" ? undoLastStep : redoLastStep
  if (!step(props.slide?.id)) return
  usePosthogCapture("MOBILE_EDIT_UNDO_USED", { action, slideType: props.slide?.type })
}

const onMobilePreviewClick = (event: MouseEvent) => {
  if (!props.mobile || slideSwipe.wasSwipe()) return
  if (mobilePanel.value || props.slide?.type === slideTypes.text) return
  if (!mobileEditorTabs.value.some((tab) => tab.key === "text")) return
  const target = event.target
  if (!(target instanceof Element) || target.closest("button, a, input, [contenteditable], .slide-box")) return
  if (window.getSelection()?.toString()) return
  selectMobilePanel("text")
}
const selectMobileVerse = (label: string) => {
  haptic()
  steppedDirection = 0
  showSetlistSongs.value = false
  usePosthogCapture("MOBILE_VERSE_SELECTED", { slideType: props.slide?.type })
  emit("goto-verse", label, selectedBibleVersion.value)
}
const selectMobileSong = (index: number) => {
  showSetlistSongs.value = false
  void goToSetlistSong(index)
}
if (props.mobile) {
  watch(() => props.slide?.id, () => {
    closeEditorPanel()
    showSetlistSongs.value = false
  })
}

const chorusVerse = computed(() => {
  if (!props.mobile || !hasMobileVerses.value) return ""
  if (props.slide?.type === slideTypes.hymn) return props.slide.hasChorus ? "Chorus" : ""
  const song = songOnSlide(props.slide)
  if (!song) return ""
  const bundledOpening = bundledChorusOpening(song.id)
  const index = song.verses?.findIndex((chunk) => chunk.split(/\r?\n/).some((line) => {
    const text = line.trim()
    const section = text.match(SECTION_LABEL)?.[1]
    return /^(chorus|refrain)$/i.test(section || "") || text === bundledOpening
  })) ?? -1
  return index >= 0 ? `Verse ${index + 1}` : ""
})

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
  const chapter = await useScriptureChapter(props.mobile ? props.slide.title : verse.value)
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
  computeNextVerseLabel(props.slide, props.mobile ? props.slide?.title || "" : verse.value, chapterVerseCount.value)
)

const previousVerse = computed(() =>
  computePreviousVerseLabel(props.slide, props.mobile ? props.slide?.title || "" : verse.value)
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
  emitter.on(appWideActions.footnoteSettingsChanged, onFootnoteSettingsChanged)
})

onUnmounted(() => {
  shortcutCleanups.splice(0).forEach((cleanup) => cleanup())
  emitter.off(appWideActions.nextVerse, handleVoiceNextVerse)
  emitter.off(appWideActions.previousVerse, handleVoicePreviousVerse)
  emitter.off(appWideActions.gotoVerseNumber, handleVoiceGotoVerseNumber)
  emitter.off(appWideActions.changeBibleVersion, handleVoiceBibleVersionChange)
  emitter.off(appWideActions.footnoteSettingsChanged, onFootnoteSettingsChanged)
})

// Close an open overlay panel on Escape, ahead of the Quick Actions pane's
// own back-navigation but behind anything layered on top of the editor.
useEscapeKey(
  () => {
    if (mobilePanel.value) {
      closeEditorPanel()
      return true
    }
    if (!activePanel.value) return false
    activePanel.value = null
    return true
  },
  { priority: props.mobile ? escapePriority.modal + 1 : escapePriority.panel }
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

// ── Moving through the slide on a phone ─────────────────────────────────────
// The arrows and a swipe on the preview are the same step.
const canStepSlide = (direction: 1 | -1) => {
  if (mobileNavigation.value === "page") {
    const page = (props.slide?.presentationPageIndex ?? 0) + direction
    return page >= 0 && page < (props.slide?.presentationObjects?.length ?? 1)
  }
  if (mobileNavigation.value !== "verse") return false
  const target = direction === 1 ? nextVerse.value : previousVerse.value
  return !!target && target !== props.slide?.title
}
let steppedDirection: StepDirection = 0
const stepSlide = (direction: 1 | -1) => {
  steppedDirection = direction
  if (mobileNavigation.value === "page") {
    return direction === 1 ? handleNextPage() : handlePreviousPage()
  }
  void (direction === 1 ? handleNextVerse() : handlePreviousVerse())
}

const previewBody = ref<HTMLElement | null>(null)
const canSwipeSlide = computed(() => !!props.mobile && !mobilePanel.value && !!mobileNavigation.value)
const slideSwipe = useSlideSwipe({
  // A presentation page is its picture; every other slide's words move over a
  // background that stays put.
  layer: () =>
    previewBody.value?.querySelector<HTMLElement>(
      mobileNavigation.value === "page"
        ? ".slide-preview-frame"
        : ".canvas-stage, .static-slide-editor-preview"
    ),
  enabled: () => canSwipeSlide.value,
  canStep: canStepSlide,
  step: (direction) => {
    usePosthogCapture("MOBILE_SLIDE_SWIPED", {
      slideType: props.slide?.type,
      direction: direction === 1 ? "next" : "previous",
    })
    stepSlide(direction)
  },
})

if (props.mobile) {
  watch(
    () => ({
      id: props.slide?.id,
      title: props.slide?.title || "",
      page: props.slide?.presentationPageIndex ?? 0,
      song: setlistData.value.activeSongIndex,
      version: selectedBibleVersion.value,
    }),
    (now, before) => {
      const direction =
        steppedDirection ||
        (Math.sign(now.page - before.page || now.song - before.song) as StepDirection) ||
        verseDirection(before.title, now.title)
      if (now.id === before.id &&
        now.title === before.title && now.page === before.page &&
        now.song === before.song && now.version === before.version) return
      steppedDirection = 0
      if (now.id === before.id && mobileNavigation.value) slideSwipe.arrive(direction)
    },
    { flush: "post" }
  )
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
type BackgroundSelectionData =
  | string
  | { image: string; key?: string }
  | { video: string; key?: string }

const onSelectBackground = (
  backgroundType: string,
  data: BackgroundSelectionData
) => {
  const slide = props.slide
  if (!slide) return
  cancelPreview(slide.id)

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

// A template slide in another colour theme. The pictures are fetched first, so
// a live slide never goes blank, and only the last theme clicked is applied.
let themePick = 0
const onSelectTemplateTheme = async (themeId: string | null) => {
  const slideId = props.slide?.id
  const wanted = props.slide && withSlideTheme(props.slide, themeId)
  if (!wanted) return
  const pick = ++themePick
  const loaded = await loadThemeArt(wanted)
  if (pick !== themePick || props.slide?.id !== slideId) return
  if (!loaded) {
    useToast().add({
      icon: "i-bx-wifi-off",
      title: "Could not load that theme. Check your connection and try again.",
    })
    return
  }
  // From the slide as it is now: it may have been edited while loading.
  const themed = withSlideTheme(props.slide!, themeId)
  if (!themed) return
  cancelPreview(themed.id)
  emit("slide-update", themed)
  usePosthogCapture("TEMPLATE_THEME_CHANGED", {
    themeId: themeId ?? "default",
    from: "editor",
    slideType: themed.type,
  })
}

const onUpdateTransparentBackground = (enabled: boolean) => {
  if (!props.slide) return
  cancelPreview(props.slide.id)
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

const { addBackgroundFile } = useBackgroundUpload()
const { backgroundUploadFor, cancelPreview, withBackgroundPreview } = useBackgroundUploadState()
const backgroundUpload = computed(() => backgroundUploadFor(props.slide))
const backgroundPreviewSlide = computed(() =>
  props.slide ? withBackgroundPreview(props.slide) : undefined
)
const backgroundStatusLabel = computed(() => {
  const status = backgroundUpload.value
  if (!status) return null
  if (status.state === "failed") return "Stayed behind"
  const percent = Math.round(status.progress * 100)
  return percent ? `Uploading ${percent}%` : "Uploading"
})

const addDroppedBackground = (
  file: File,
  kind: "image" | "video",
  source: "panel" | "preview-drop" = "panel"
) => {
  if (!props.slide) return
  return addBackgroundFile(file, props.slide, kind, source)
}

const addDroppedBackgroundImage = (
  file: File,
  source: "panel" | "preview-drop" = "panel"
) => addDroppedBackground(file, "image", source)

const addDroppedBackgroundVideo = (
  file: File,
  source: "panel" | "preview-drop" = "panel"
) => addDroppedBackground(file, "video", source)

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
    addDroppedBackgroundImage(file, "preview-drop")
  } else if (file.type.startsWith("video")) {
    if (file.size > maxDroppedBgVideoSize.value * 1024 * 1024) {
      useToast().add({
        title: `Video size exceeds ${maxDroppedBgVideoSize.value}MB`,
        icon: "i-bx-info-circle",
        color: "red",
      })
      return
    }
    addDroppedBackgroundVideo(file, "preview-drop")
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
    // The operator may have moved to another slide or song while this was in flight.
    if (!song || props.slide?.id !== slideId) return
    if (activeItem && setlistData.value.songs[setlistData.value.activeSongIndex]?.id !== activeItem.id) return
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

// The open slide picks up a footnote setting at once; the others keep theirs
// until they are next moved to another verse.
const onFootnoteSettingsChanged = async () => {
  const slideId = props.slide?.id
  const type = props.slide?.type
  if (
    type !== slideTypes.song &&
    type !== slideTypes.songSetlist &&
    type !== slideTypes.hymn &&
    type !== slideTypes.bible
  )
    return
  const hymn =
    type === slideTypes.hymn ? await useHymn(props.slide!.songId as string) : null

  // Read again: the operator may have moved on while the hymn was looked up.
  const slide = props.slide
  if (!slide || slide.id !== slideId) return
  const source =
    type === slideTypes.hymn
      ? hymn
      : type === slideTypes.bible
        ? (slide.data as Scripture | undefined)
        : songOnSlide(slide)
  const updated = withFootnoteSettings(
    slide,
    source,
    appStore.currentState.settings.songAndHymnLabelsVisibility
  )
  if (updated !== slide) emit("slide-update", updated)
}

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
      // A phone has no Tab key to move on to the verse, so both numbers are
      // selected there, ready to be typed over.
      setTimeout(() => {
        bibleVerseInput?.setSelectionRange(
          specificBook.length + 1,
          props.mobile ? verse.value.length : specificBook.length + 2
        )
        bibleVerseInput?.focus()
      }, props.mobile ? 50 : 1000)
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
.mobile-editor :deep(.slide-pair-panel button),
.mobile-editor :deep(.goto-scripture button) {
  min-height: 44px;
}
.mobile-editor :deep(.goto-scripture .grid-cols-5) {
  grid-template-columns: repeat(auto-fit, minmax(44px, 1fr));
}
.mobile-pair-visibility {
  min-height: 48px;
  justify-content: space-around;
}
.mobile-pair-visibility :deep(button) {
  min-height: 44px;
  min-width: 64px;
  justify-content: center;
}
.mobile-editor-preview {
  width: min(calc(100% - 1rem), 620px, 76dvh);
  width: min(calc(100% - 1rem), 620px, 76cqh);
  aspect-ratio: 16 / 9;
  flex: none;
}
/* Up and down still scroll the page; sideways belongs to the swipe. */
.mobile-editor-preview--swipes {
  touch-action: pan-y;
  cursor: grab;
}
/* A page follows the finger exactly, without easing towards it. */
.mobile-editor-preview .slide-preview-frame {
  transition-property: background-color;
}
.mobile-editor .mobile-editor-preview.mobile-editor-preview--swipes :deep(*) {
  -webkit-user-select: none !important;
  user-select: none !important;
  cursor: inherit;
}
/* Every control gives a little under the finger. `scale` leaves alone any
   transform a button already has. */
.mobile-editor :deep(button:not(.cow-button):not(.mobile-verse-row)) {
  transition: scale 0.16s cubic-bezier(0.2, 0.7, 0.2, 1), opacity 0.16s ease,
    background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease,
    box-shadow 0.2s ease;
}
.mobile-editor :deep(button:not(.cow-button):not(.mobile-verse-row):active:not(:disabled)) {
  scale: 0.94;
}
/* These run once and leave no transform behind: the pickers inside open with
   fixed positions, which a transformed parent would throw off. */
.mobile-panel-in {
  animation: mobile-panel-in 0.28s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.mobile-tab-in {
  animation: mobile-tab-in 0.24s cubic-bezier(0.2, 0.7, 0.2, 1);
}
@keyframes mobile-panel-in {
  from {
    opacity: 0;
    transform: translateY(14px);
  }
}
@keyframes mobile-tab-in {
  from {
    opacity: 0;
    transform: translateX(var(--tab-from, 0));
  }
}
@media (prefers-reduced-motion: reduce) {
  .mobile-panel-in,
  .mobile-tab-in {
    animation: none;
  }
  .mobile-editor :deep(button:not(.cow-button):not(.mobile-verse-row):active:not(:disabled)) {
    scale: none;
  }
}
/* A tap leaves a phone's button in its hover state, so it stayed lifted. */
.mobile-editor :deep(.cow-button:hover:not(:disabled):not(:active)) {
  transform: none;
  box-shadow: var(--cb-inset), 0 var(--cb-ledge-h) 0 0 var(--cb-ledge),
    0 var(--cb-shadow) var(--cb-glow);
}
/* Short phones: a smaller preview while editing leaves room for the tools. */
@container (max-height: 700px) {
  .mobile-editor:has(.editor-tabs) .mobile-editor-preview {
    width: min(calc(100% - 1rem), 39cqh);
  }
}
/* The "/" hint is for a keyboard, and it overflows a phone's text box. */
.mobile-editor :deep(.ProseMirror p.is-editor-empty:first-child::before) {
  content: "Tap to type";
}
.mobile-editor {
  container-type: size;
  background: var(--cow-m-page);
  color: var(--cow-m-body);
  padding-inline: env(safe-area-inset-left) env(safe-area-inset-right);
}
.mobile-editor-books :deep(button) {
  min-height: 44px;
  min-width: 44px;
}
.mobile-editor-books {
  position: static;
  visibility: visible;
  max-height: min(16rem, 30cqh);
  flex-shrink: 0;
}
/* The keyboard hint above the books is hidden here, leaving an empty strip. */
.mobile-editor-books > :deep(div:first-child) {
  padding-block: 4px;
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
