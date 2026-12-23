<template>
  <div v-if="scene" class="relative h-screen w-screen overflow-hidden bg-black">
    <div v-if="source === 'stage'" class="flex h-screen flex-col bg-black">
      <StageBoard :now="scene.stage.now" :next="scene.stage.next" :now-slide="scene.stageNow" :next-slide="scene.stageNext">
        <template #timer>
          <StageTimerPanel :stream="stageClock" :slide-position="scene.stage.position" :slide-count="scene.stage.count" class="min-h-0" />
        </template>
      </StageBoard>
    </div>
    <template v-else>
      <Transition name="cow-pair">
        <LivePairProjection v-if="pair" :id="state.liveSlideId" :slides="pair" :full-screen="true" :slide-styles="state.settings.slideStyles" camera-mode="capture" />
      </Transition>
      <Transition name="cow-single" :css="!pairCuts(pair)">
        <LiveProjectionOnly v-if="!pair" :content-visible="true" :id="state.liveSlideId" :full-screen="true" :slide="single" :slide-label="false" :slide-styles="state.settings.slideStyles" :audio-muted="!!single?.slideStyle?.isMediaMuted" :camera-mode="source === 'slides' ? 'placeholder' : 'capture'" />
      </Transition>
      <AlertView />
    </template>
  </div>
  <div v-else class="h-screen w-screen bg-black" />
</template>
<script setup lang="ts">
import {useAppStore} from "~/store/app"
import type {NdiRenderScene} from "~/utils/ndiScene"
import {ndiSlidesPayload} from "~/utils/ndiScene"
import {isPairPayload, pairCuts} from "~/utils/slidePairs"
import {publicStylesheet} from "~/utils/publicStylesheet"
import {startInAppNdiAudio} from "~/utils/ndiInAppAudio"

definePageMeta({layout:"live"})
useHead({meta:[{name:"robots",content:"noindex"}],link:[{rel:"stylesheet",href:publicStylesheet("/css/fonts.css")},{rel:"stylesheet",href:publicStylesheet("/css/main.css")}]})
const route=useRoute()
const source=route.query.source
provide("overlayOutput","ndi")
const app=useAppStore()
const scene=shallowRef<NdiRenderScene|null>(null)
const state=computed(()=>app.currentState)
const payload=computed(()=>source === "slides" ? ndiSlidesPayload(scene.value?.live ?? null) : scene.value?.live ?? null)
const pair=computed(()=>isPairPayload(payload.value) ? payload.value : null)
const single=computed(()=>isPairPayload(payload.value) ? null : payload.value)
const stageClock=computed(()=>scene.value ? {
  timer:scene.value.stage.timer,countdown:scene.value.stage.countdown,slideName:scene.value.stage.slideName,sentAt:scene.value.stage.sentAt,offsetMs:0,
} : null)
let disposed=false
let stopAudio:(()=>void)|undefined
onMounted(()=>{
  const bridge=window.cowNdi
  bridge?.onScene(next=>{
    if(disposed || !next?.state || !next.stage) return
    app.$patch({currentState:next.state})
    scene.value=next
  })
  // In the Windows app the page sends its own sound; Electron captures its
  // tab instead. Stage is silent on NDI either way.
  if(bridge?.inApp && bridge.audio && bridge.audioError && source !== "stage"){
    const sink={audio:bridge.audio,audioError:bridge.audioError}
    startInAppNdiAudio(sink)
      .then(stop=>{ if(disposed) stop(); else stopAudio=stop })
      .catch(error=>sink.audioError(error instanceof Error ? error.message : String(error)))
  }
})
// Windows records this app's sound while a YouTube or Vimeo slide is live,
// because the page cannot read those players itself.
const embedLive=computed(()=>{
  const members=pair.value ?? (single.value ? [single.value] : [])
  return members.some(slide=>["youtube","vimeo"].includes((slide?.data as any)?.type))
})
watch(embedLive,live=>{
  if(source !== "stage") window.cowNdi?.embedLive?.(live)
})
onBeforeUnmount(()=>{
  disposed=true
  stopAudio?.()
  if(embedLive.value && source !== "stage") window.cowNdi?.embedLive?.(false)
})
</script>

<style>
body {
  overflow: hidden;
}
</style>

<style scoped>
.window-actions {
  visibility: hidden;
  opacity: 0;
  transition: 0.3s;
}

.main:hover .window-actions,
.window-actions.menu-open {
  visibility: visible;
  opacity: 1;
}

/* Touch screens have no hover state to reveal the menu */
@media (hover: none) {
  .window-actions {
    visibility: visible;
    opacity: 1;
  }
}
</style>
