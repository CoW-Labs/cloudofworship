<script lang="ts">
import { readStackContext } from "~/composables/useModalStack"

// Sits inside a CowModal's panel and reports the stack-context function of the
// Headless UI dialog around it, so a modal opened later can be linked beneath
// it. Renders only its slot.
export default defineComponent({
  name: "CowModalProbe",
  emits: ["notify"],
  setup(_, { slots, emit }) {
    const instance = getCurrentInstance() as any
    const notify = instance ? readStackContext(instance.provides) : null
    if (notify) emit("notify", notify)
    return () => slots.default?.()
  },
})
</script>
