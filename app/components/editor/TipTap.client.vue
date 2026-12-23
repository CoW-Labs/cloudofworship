<template>
  <!-- Free-form layout: each box carries one of the editors below (or its own
       text), so a text slide is edited in place wherever its boxes sit. -->
  <div
    v-if="boxes"
    class="slide-layout-ctn slide-boxes relative h-[100%]"
  >
    <div
      v-for="box in boxes"
      :key="box.id"
      class="slide-box absolute flex flex-col justify-center"
      :class="[boxStyleClasses(box), { 'slide-box-own-color': box.color }]"
      :style="boxFrameStyle(box)"
      :data-box="box.id"
    >
      <TiptapEditorContent v-if="editorForBox(box)" :editor="editorForBox(box) ?? undefined" />
      <div v-else v-html="withAnnotations(box.html ?? '', slide.slideStyle?.annotations, box.id)"></div>
    </div>
  </div>
  <div
    v-else-if="slide?.layout === slideLayoutTypes.heading_sub"
    :class="inheritsGlobalTextStyles ? {
      'outlined-live-content': slide?.slideStyle?.textOutlined,
      'bold-live-content': slide?.slideStyle?.textBold,
      'center-live-content': slide?.slideStyle?.alignment === 'center',
      'left-live-content': slide?.slideStyle?.alignment === 'left',
      'right-live-content': slide?.slideStyle?.alignment === 'right',
      'uppercase-live-content': slide?.slideStyle?.lettercase === 'uppercase',
      'double-line-spacing':
        slide?.slideStyle?.lineSpacing === lineSpacingTypes.double,
      'normal-line-spacing':
        slide?.slideStyle?.lineSpacing === lineSpacingTypes.normal,
      'single-line-spacing':
        slide?.slideStyle?.lineSpacing === lineSpacingTypes.single,
    } : {}"
    class="slide-layout-ctn flex flex-col gap-2 h-[100%] justify-center rounded-md px-12"
  >
    <TiptapEditorContent :editor="editorOne" />
    <TiptapEditorContent :editor="editorTwo" />
  </div>
  <div
    v-else-if="slide?.layout === slideLayoutTypes.full_text"
    :class="inheritsGlobalTextStyles ? {
      'outlined-live-content': slide?.slideStyle?.textOutlined,
      'bold-live-content': slide?.slideStyle?.textBold,
      'center-live-content': slide?.slideStyle?.alignment === 'center',
      'left-live-content': slide?.slideStyle?.alignment === 'left',
      'right-live-content': slide?.slideStyle?.alignment === 'right',
      'uppercase-live-content': slide?.slideStyle?.lettercase === 'uppercase',
      'double-line-spacing':
        slide?.slideStyle?.lineSpacing === lineSpacingTypes.double,
      'normal-line-spacing':
        slide?.slideStyle?.lineSpacing === lineSpacingTypes.normal,
      'single-line-spacing':
        slide?.slideStyle?.lineSpacing === lineSpacingTypes.single,
    } : {}"
    class="slide-layout-ctn flex flex-col gap-2 h-[100%] justify-center rounded-md px-12"
  >
    <TiptapEditorContent
      v-if="slide?.type === slideTypes.song || slide?.type === slideTypes.hymn"
      :editor="uneditableEditorTwo"
      :class="useURLFriendlyString(slide?.slideStyle?.font || '')"
    />
    <TiptapEditorContent v-else :editor="editorTwo" />
  </div>
  <div
    v-else-if="slide?.layout === slideLayoutTypes.two_column"
    class="slide-layout-ctn flex gap-4 h-[100%] justify-around items-center rounded-md px-12"
    :class="inheritsGlobalTextStyles ? {
      'outlined-live-content': slide?.slideStyle?.textOutlined,
      'bold-live-content': slide?.slideStyle?.textBold,
      'center-live-content': slide?.slideStyle?.alignment === 'center',
      'left-live-content': slide?.slideStyle?.alignment === 'left',
      'right-live-content': slide?.slideStyle?.alignment === 'right',
      'double-line-spacing':
        slide?.slideStyle?.lineSpacing === lineSpacingTypes.double,
      'normal-line-spacing':
        slide?.slideStyle?.lineSpacing === lineSpacingTypes.normal,
      'single-line-spacing':
        slide?.slideStyle?.lineSpacing === lineSpacingTypes.single,
    } : {}"
  >
    <TiptapEditorContent :editor="editorOne" />
    <TiptapEditorContent :editor="editorTwo" />
  </div>
  <div
    v-else-if="slide?.layout === slideLayoutTypes.bible"
    class="slide-layout-ctn flex flex-col gap-2 h-[100%] justify-center rounded-md px-12"
    :class="inheritsGlobalTextStyles ? {
      'outlined-live-content': slide?.slideStyle?.textOutlined,
      'bold-live-content': slide?.slideStyle?.textBold,
      'center-live-content': slide?.slideStyle?.alignment === 'center',
      'left-live-content': slide?.slideStyle?.alignment === 'left',
      'right-live-content': slide?.slideStyle?.alignment === 'right',
      'uppercase-live-content': slide?.slideStyle?.lettercase === 'uppercase',
      'double-line-spacing':
        slide?.slideStyle?.lineSpacing === lineSpacingTypes.double,
      'normal-line-spacing':
        slide?.slideStyle?.lineSpacing === lineSpacingTypes.normal,
      'single-line-spacing':
        slide?.slideStyle?.lineSpacing === lineSpacingTypes.single,
    } : {}"
  >
    <TiptapEditorContent
      :editor="uneditableEditorOne"
      :class="useURLFriendlyString(slide?.slideStyle?.font || '')"
    />
    <TiptapEditorContent :editor="uneditableEditorTwo" />
  </div>
  <div
    v-else-if="slide?.layout === slideLayoutTypes.countdown"
    class="slide-layout-ctn flex flex-col gap-2 h-[100%] justify-center rounded-md px-12"
    :class="inheritsGlobalTextStyles ? {
      'outlined-live-content': slide?.slideStyle?.textOutlined,
      'bold-live-content': slide?.slideStyle?.textBold,
      'center-live-content': slide?.slideStyle?.alignment === 'center',
      'left-live-content': slide?.slideStyle?.alignment === 'left',
      'right-live-content': slide?.slideStyle?.alignment === 'right',
      'uppercase-live-content': slide?.slideStyle?.lettercase === 'uppercase',
      'double-line-spacing':
        slide?.slideStyle?.lineSpacing === lineSpacingTypes.double,
      'normal-line-spacing':
        slide?.slideStyle?.lineSpacing === lineSpacingTypes.normal,
      'single-line-spacing':
        slide?.slideStyle?.lineSpacing === lineSpacingTypes.single,
    } : {}"
  >
    <TiptapEditorContent
      v-if="hasCountdownLabel"
      :editor="uneditableEditorTwo"
      class="jost"
    />
    <TiptapEditorContent
      :editor="uneditableEditorThree"
      :class="useURLFriendlyString(slide?.slideStyle?.font || '')"
    />
  </div>
</template>

<script setup lang="ts">
import type { Slide, TextBox } from "~/types"
import { withAnnotations } from "~/utils/annotations"
import { boxFrameStyle, boxStyleClasses, textBoxesOf } from "~/utils/textBoxes"
import { useAppStore } from "~/store/app"
import { Color } from "@tiptap/extension-color"
import { Highlight as TiptapHighlight } from "@tiptap/extension-highlight"
import { TextAlign as TiptapTextAlign } from "@tiptap/extension-text-align"
import { Placeholder as TiptapPlaceholder } from "@tiptap/extension-placeholder"
import {
  TextStyle as TipTapTextStyle,
  FontSize as TipTapFontSize,
} from "@tiptap/extension-text-style"
import { FontFamily as TipTapFontFamily } from "@tiptap/extension-font-family"
import { FontWeight as TipTapFontWeight } from "~/utils/tiptapFontWeight"
import { asFontFamily } from "~/utils/fontFamily"

const props = defineProps<{
  slide: Slide
  editable: boolean
}>()

const emit = defineEmits(["update", "change-focused-editor"])

const boxes = computed(() => textBoxesOf(props.slide))
// The editor behind a box's content slot, matching the flow layouts below.
const editorForBox = (box: TextBox) => {
  if (box.source === "custom") return null
  const readOnly =
    props.slide.layout === slideLayoutTypes.bible ||
    props.slide.type === slideTypes.song ||
    props.slide.type === slideTypes.hymn
  if (box.source === 0)
    return props.slide.layout === slideLayoutTypes.bible
      ? uneditableEditorOne.value
      : editorOne.value
  if (box.source === 1)
    return readOnly ? uneditableEditorTwo.value : editorTwo.value
  return null
}
const appStore = useAppStore()
const inheritsGlobalTextStyles = computed(
  () => props.slide.type !== slideTypes.text
)

// TipTap v3 moved strikethrough to Mod-Shift-S. Google Docs, Slack and TipTap
// v2 all use Mod-Shift-X, which is what our toolbar advertises and what people
// actually reach for — so bind it here.
//
// TipTap sorts extensions by priority descending and gives each its own keymap
// plugin, so this one (1000) is consulted before StarterKit's Strike (100).
// That also lets us hand Mod-Shift-S back to the app: returning true marks it
// handled, which stops Strike from toggling, while the event still bubbles to
// the window listener that opens the schedules list.
const EditorKeymap = TiptapExtension.create({
  name: "cowEditorKeymap",
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      "Mod-Shift-x": () => this.editor.commands.toggleStrike(),
      // Reserved app-wide for "open schedules" — see ~/utils/shortcuts.
      "Mod-Shift-s": () => true,
    }
  },
})

// Common extensions configuration for better code reusability
const getCommonExtensions = (placeholder: string, includeHeading = true) => {
  const extensions = [
    TiptapStarterKit.configure({
      heading: {
        levels: [1, 2, 3],
      },
    }),
    TiptapTextAlign.configure({
      types: ["heading", "paragraph"],
    }),
    TiptapHighlight.configure({
      multicolor: true,
    }),
    TiptapPlaceholder.configure({
      placeholder,
      showOnlyWhenEditable: true,
      emptyEditorClass: "is-editor-empty",
    }),
    TipTapTextStyle,
    // Toolbar font sizes are written as `em` on a textStyle mark, so they stay
    // relative to whatever base size the surrounding context sets (rem in the
    // editor, cqw on the projector, vw in the thumbnails).
    TipTapFontSize.configure({
      types: ["textStyle"],
    }),
    TipTapFontFamily.configure({
      types: ["textStyle"],
    }),
    TipTapFontWeight,
    Color.configure({
      types: ["textStyle"],
    }),
    EditorKeymap,
  ]
  return extensions
}

const isEditorViewReady = (editor: any) => {
  if (!editor || editor.isDestroyed) return false

  try {
    return Boolean(editor.view?.dom?.isConnected)
  } catch {
    return false
  }
}

const isEditorUsable = (editor: any) => Boolean(editor && !editor.isDestroyed)

const hasCountdownLabel = computed(() =>
  Boolean(
    (props.slide?.contents?.[1] || "")
      .replace(/<[^>]*>/g, "")
      .trim()
  )
)

const isDefaultEditableEditor = (editorIndex: number) => {
  if (!props.editable || props.slide.type !== slideTypes.text) return false

  return props.slide.layout === slideLayoutTypes.full_text
    ? editorIndex === 1
    : editorIndex === 0
}

const emitDefaultEditableEditor = (editorIndex: number, editor: any) => {
  if (isDefaultEditableEditor(editorIndex) && isEditorUsable(editor)) {
    emit("change-focused-editor", editor)
  }
}

// Helper to safely call a command on an editor, guarding against destroyed / unmounted state
const safeEditorCommand = (editor: any, fn: (e: any) => void) => {
  if (!isEditorViewReady(editor)) return

  try {
    fn(editor)
  } catch (err) {
    console.warn("[TipTap] Editor command failed:", err)
  }
}

const queueEditorCommand = (editor: any, fn: (e: any) => void) => {
  if (isEditorViewReady(editor)) {
    safeEditorCommand(editor, fn)
    return
  }

  nextTick(() => {
    requestAnimationFrame(() => safeEditorCommand(editor, fn))
  })
}

const syncEditorContent = (editor: any, content = "") => {
  if (!isEditorUsable(editor)) return

  try {
    editor.commands.setContent(content)
  } catch (err) {
    console.warn("[TipTap] Editor content sync failed:", err)
  }
}

const syncAllEditorContents = (contents: Array<string | undefined> = []) => {
  syncEditorContent(editorOne.value, contents[0] || "")
  syncEditorContent(editorTwo.value, contents[1] || "")
  syncEditorContent(editorThree.value, contents[2] || "")
  syncEditorContent(uneditableEditorOne.value, contents[0] || "")
  syncEditorContent(uneditableEditorTwo.value, contents[1] || "")
  syncEditorContent(uneditableEditorThree.value, contents[2] || "")
}

// Whether the free layout box showing a content slot sets its own colour.
const slotHasOwnColour = (slot: number) =>
  !!textBoxesOf(props.slide)?.some((box) => box.source === slot && box.color)

// The editors paint new text white by default. Inside a box with its own colour
// that white would leak into typed words (the browser copies the element's
// inline colour when it inserts text), so those editors set none.
const editorColourStyle = (slot: number) =>
  slotHasOwnColour(slot) ? "" : "color: #ffffff;"

// Function to apply default white color to editor. A free layout box that sets
// its own colour (a template's dark words on a light ground) keeps it instead,
// or every word typed into it would come out white.
const applyDefaultWhiteColor = (editor: any, slot?: number) => {
  if (slot !== undefined && slotHasOwnColour(slot)) return
  queueEditorCommand(editor, (e) => e.chain().setColor("#ffffff").run())
}

watch(
  () => props.slide,
  (newVal, oldVal) => {
    if (!newVal) return

    if (newVal?.id !== oldVal?.id && newVal.type === slideTypes.text) {
      syncAllEditorContents(newVal?.contents)
    } else if (newVal.type !== slideTypes.text) {
      syncAllEditorContents(newVal?.contents)
    }
  }
)

watch(
  () => props.slide?.slideStyle?.font,
  (newFont) => {
    const font = asFontFamily(newFont, "TipTap.slideStyle.font")
    if (!font || !inheritsGlobalTextStyles.value) return
    const allEditors = [
      editorOne.value,
      editorTwo.value,
      editorThree.value,
      uneditableEditorOne.value,
      uneditableEditorTwo.value,
      uneditableEditorThree.value,
    ]
    allEditors.forEach((editor) => {
      safeEditorCommand(editor, (e) => e.commands.setFontFamily(font))
    })
  }
)

watch(
  () => props.slide?.contents,
  (newVal, oldVal) => {
    // Only update if the slide ID hasn't changed and we have new content
    if (newVal && oldVal && props.slide?.type === slideTypes.text) {
      // Check if content actually changed to avoid unnecessary updates
      const content0Changed = newVal[0] !== oldVal[0]
      const content1Changed = newVal[1] !== oldVal[1]
      const content2Changed = newVal[2] !== oldVal[2]

      // Update editors only if content changed and editor is not currently focused
      // This prevents conflicts when user is actively typing
      if (content0Changed && !editorOne.value?.isFocused) {
        syncEditorContent(editorOne.value, newVal[0] || "")
      }
      if (content1Changed && !editorTwo.value?.isFocused) {
        syncEditorContent(editorTwo.value, newVal[1] || "")
      }
      if (content2Changed && !editorThree.value?.isFocused) {
        syncEditorContent(editorThree.value, newVal[2] || "")
      }

      // Always update uneditable editors for preview
      if (content0Changed) {
        syncEditorContent(uneditableEditorOne.value, newVal[0] || "")
      }
      if (content1Changed) {
        syncEditorContent(uneditableEditorTwo.value, newVal[1] || "")
      }
      if (content2Changed) {
        syncEditorContent(uneditableEditorThree.value, newVal[2] || "")
      }
    }
  },
  { deep: true }
)

const editorOne = ref(
  useEditor({
    content: props.slide.contents[0] || "",
    editable: props.editable,
    extensions: getCommonExtensions("Untitled", true),
    editorProps: {
      attributes: {
        class: "tiptap-editor focus:outline-none min-h-[40px] px-4",
        get style() {
          return editorColourStyle(0)
        },
      },
    },
    onCreate: ({ editor }) => {
      emitDefaultEditableEditor(0, editor)

      // Apply default white color
      applyDefaultWhiteColor(editor, 0)

      // Apply default font if set
      if (
        inheritsGlobalTextStyles.value &&
        appStore.currentState?.settings?.defaultFont
      ) {
        queueEditorCommand(editor, (e) =>
          e.commands.setFontFamily(appStore.currentState.settings.defaultFont)
        )
      }

      // Auto-apply heading if empty
      if (!editor.getText()?.trim()) {
        queueEditorCommand(editor, (e) =>
          e.chain().focus().toggleHeading({ level: 1 }).run()
        )
      }
    },
    onBlur: ({ editor }) => {
      if (editor.isDestroyed) return
      emit("update", 0, editor.getHTML())
    },
    onFocus: ({ editor }) => {
      emit("change-focused-editor", editor)
    },
  })
)

const editorTwo = ref(
  useEditor({
    content: props.slide.contents[1] || "",
    editable: props.editable,
    extensions: getCommonExtensions(
      "Press '/' for commands, or start typing..."
    ),
    editorProps: {
      attributes: {
        class: "tiptap-editor focus:outline-none min-h-[100px] px-4",
        get style() {
          return editorColourStyle(1)
        },
      },
    },
    onCreate: ({ editor }) => {
      emitDefaultEditableEditor(1, editor)

      // Apply default white color
      applyDefaultWhiteColor(editor, 1)

      // Apply default font if set
      if (
        inheritsGlobalTextStyles.value &&
        appStore.currentState?.settings?.defaultFont
      ) {
        queueEditorCommand(editor, (e) =>
          e.commands.setFontFamily(appStore.currentState.settings.defaultFont)
        )
      }
    },
    onBlur: ({ editor }) => {
      if (editor.isDestroyed) return
      emit("update", 1, editor.getHTML())
    },
    onFocus: ({ editor }) => {
      emit("change-focused-editor", editor)
    },
  })
)

const editorThree = ref(
  useEditor({
    content: props.slide.contents[2] || "",
    editable: props.editable,
    extensions: getCommonExtensions("Start writing your content here...", true),
    editorProps: {
      attributes: {
        class: "tiptap-editor focus:outline-none min-h-[150px] px-4",
        get style() {
          return editorColourStyle(2)
        },
      },
    },
    onCreate: ({ editor }) => {
      // Apply default white color
      applyDefaultWhiteColor(editor, 2)

      // Apply default font if set
      if (
        inheritsGlobalTextStyles.value &&
        appStore.currentState?.settings?.defaultFont
      ) {
        queueEditorCommand(editor, (e) =>
          e.commands.setFontFamily(appStore.currentState.settings.defaultFont)
        )
      }
    },
    onBlur: ({ editor }) => {
      if (editor.isDestroyed) return
      emit("update", 2, editor.getHTML())
    },
    onFocus: ({ editor }) => {
      emit("change-focused-editor", editor)
    },
  })
)

watch(
  () => [props.slide.id, props.slide.type, props.slide.layout] as const,
  () => {
    if (!props.editable || props.slide.type !== slideTypes.text) return

    nextTick(() => {
      const editor =
        props.slide.layout === slideLayoutTypes.full_text
          ? editorTwo.value
          : editorOne.value

      if (isEditorUsable(editor)) {
        emit("change-focused-editor", editor)
      }
    })
  },
  { immediate: true, flush: "post" }
)

const uneditableEditorOne = ref(
  useEditor({
    content: props.slide.contents[0] || "",
    editable: false,
    extensions: getCommonExtensions("", true),
    editorProps: {
      attributes: {
        class: "tiptap-editor focus:outline-none px-4",
        style: "color: #ffffff;",
      },
    },
  })
)

const uneditableEditorTwo = ref(
  useEditor({
    content: props.slide.contents[1] || "",
    editable: false,
    extensions: getCommonExtensions(""),
    editorProps: {
      attributes: {
        class: "tiptap-editor focus:outline-none px-4",
        style: "color: #ffffff;",
      },
    },
  })
)

const uneditableEditorThree = ref(
  useEditor({
    content: props.slide.contents[2] || "",
    editable: false,
    extensions: getCommonExtensions(""),
    editorProps: {
      attributes: {
        class: "tiptap-editor focus:outline-none px-4",
        style: "color: #ffffff;",
      },
    },
  })
)
</script>

<style>
/* Free-form boxes are framed by the user, so the editors inside them carry no
   inherited horizontal padding (the flow layouts keep their px-4). */
.slide-boxes .tiptap-editor {
  padding-left: 0;
  padding-right: 0;
}

/* Notion-like editor styles */
.tiptap-editor {
  color: #ffffff;
  font-size: 1rem;
  line-height: 1.5;
}

.ProseMirror {
  outline: none !important;
  min-height: inherit;
  padding: 0.5rem 0;
  color: #ffffff;
}

/* Base elements inherit white by default */
.ProseMirror p,
.ProseMirror h1,
.ProseMirror h2,
.ProseMirror h3,
.ProseMirror ul,
.ProseMirror ol,
.ProseMirror li {
  color: #ffffff;
}

.slide-box-own-color .tiptap-editor,
.slide-box-own-color .ProseMirror :is(p, h1, h2, h3, ul, ol, li) {
  color: inherit;
}

/* Empty editor placeholder styling */
.ProseMirror p.is-editor-empty:first-child::before {
  color: #6b7280;
  content: attr(data-placeholder);
  float: left;
  height: 0;
  pointer-events: none;
}

/* Better focus styles */
.ProseMirror:focus {
  outline: none;
}

/* Heading styles for better hierarchy */
.ProseMirror h1 {
  font-size: 1.875rem;
  font-weight: 700;
  line-height: 1.2;
  margin-top: 0.5em;
  margin-bottom: 0.5em;
}

.ProseMirror h2 {
  font-size: 1.5rem;
  font-weight: 600;
  line-height: 1.3;
  margin-top: 0.5em;
  margin-bottom: 0.5em;
}

.ProseMirror h3 {
  font-size: 1.25rem;
  font-weight: 600;
  line-height: 1.4;
  margin-top: 0.5em;
  margin-bottom: 0.5em;
}

/* Paragraph spacing - reduced size */
.ProseMirror p {
  margin-top: 0.5em;
  margin-bottom: 0.5em;
  line-height: 1.5;
  font-size: 1rem;
}

/* List styling */
.ProseMirror ul,
.ProseMirror ol {
  padding-left: 1.5em;
  margin-top: 0.5em;
  margin-bottom: 0.5em;
}

.ProseMirror li {
  margin-top: 0.25em;
  margin-bottom: 0.25em;
}

/* Allow custom colors via inline styles to override default white */
.ProseMirror span[style*="color"] {
  /* Inline color styles will naturally take precedence */
}

/* Code block styling */
.ProseMirror pre {
  background: #f6f8fa;
  border-radius: 6px;
  color: #24292e;
  font-family: "JetBrains Mono", "Fira Code", Consolas, Monaco, monospace;
  padding: 0.75rem 1rem;
  margin: 0.5em 0;
}

.dark .ProseMirror pre {
  background: #161b22;
  color: #c9d1d9;
}

/* Blockquote styling */
.ProseMirror blockquote {
  border-left: 3px solid #e5e7eb;
  padding-left: 1rem;
  margin-left: 0;
  margin-right: 0;
  font-style: italic;
  color: #6b7280;
}

.dark .ProseMirror blockquote {
  border-left-color: #374151;
  color: #9ca3af;
}

/* Highlight/mark styling */
.ProseMirror mark {
  background-color: #fef08a;
  border-radius: 0.25em;
  box-decoration-break: clone;
  padding: 0.125em 0;
}

.dark .ProseMirror mark {
  background-color: #854d0e;
}

/* Selection styling */
.ProseMirror ::selection {
  color: #ffffff;
  background: rgba(168, 85, 247, 0.82);
}

/* Smooth transitions */
.ProseMirror * {
  transition: all 0.1s ease;
}

/* Better spacing for nested lists */
.ProseMirror li > p {
  margin: 0;
}

.ProseMirror li > ul,
.ProseMirror li > ol {
  margin-top: 0.25em;
}
</style>
