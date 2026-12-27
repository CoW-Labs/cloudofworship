import posthog from "posthog-js";
import { useAuthStore } from "~/store/auth";
import { useAppStore } from "~/store/app";
import { shouldSuppressExceptionEvent } from "~/utils/errorFilters";
import useAppVersion from "~/composables/useAppVersion";
import { useTauri } from "~/composables/useTauri";
import { BUILD_LINEAGE, isForeignHost } from "~/utils/deploymentHost";
import { identifyPosthogUser } from "~/utils/posthogIdentity";
import { scrubEventUrls, scrubUrlSecrets, scrubbedFirstVisit } from "~/utils/scrubUrlSecrets";

export default defineNuxtPlugin(nuxtApp => {
  const auth = useAuthStore();
  const appStore = useAppStore();

  // Dev servers only. `tauri.localhost` is the Windows desktop app itself.
  if (
    !/^((?!tauri\.)(?:.+\.)?localhost|127\.\d+\.\d+\.\d+|\[?::1\]?)$/i.test(window.location.hostname)
  ) {
    posthog.init("phc_sZj5IKRKRCd6Mv8GrthWQOlWu4ihmCFry3oQAIKrW9T", {
      api_host: "https://intel.cloudofworship.com",
      person_profiles: "identified_only",
      enable_recording_console_log: true,
      before_send: (event) => {
        if (event?.event === "$exception" && shouldSuppressExceptionEvent(event)) {
          return null
        }
        // Drop generic DOM click/input/submit/copy events so only the app's
        // own events show up. Autocapture itself stays on because $rageclick
        // is emitted through it; dead clicks, heatmaps and page views are
        // separate events and still flow.
        if (event?.event === "$autocapture" || event?.event === "$copy_autocapture") {
          return null
        }
        // Reset and sign-in tokens ride in the address bar; keep them out of
        // every event's URL properties.
        return scrubEventUrls(event)
      },
      // Recordings keep page and request addresses, outside before_send too.
      session_recording: {
        maskCapturedNetworkRequestFn: (request) => ({
          ...request,
          name: request.name && scrubUrlSecrets(request.name),
        }),
      },
      // Feature flag requests send the first address and skip before_send.
      loaded: (client) => {
        const first = scrubbedFirstVisit(document.referrer, window.location.href)
        if (first) client.register_once({ $initial_person_info: first })
      },
    });
    // Stamped on every event, so a failure can be traced to the build that
    // produced it. `$app_version` is only populated by the mobile SDKs.
    // The hardware pair sizes performance work against what churches run.
    // deviceMemory is Chromium-only (GB, rounded to a power of two and capped
    // by the browser, 8 in most), so it is left off where it isn't reported.
    const nav = navigator as Navigator & { deviceMemory?: number };
    posthog.register({
      app_version: useAppVersion().appVersion,
      app_platform: useTauri().isTauri ? "desktop" : "web",
      build_lineage: BUILD_LINEAGE,
      ...(nav.deviceMemory ? { device_memory_gb: nav.deviceMemory } : {}),
      ...(nav.hardwareConcurrency
        ? { hardware_concurrency: nav.hardwareConcurrency }
        : {}),
    });
    // From here on the auth store re-identifies whenever the user or church
    // changes (sign-in, sign-up, a plan change).
    identifyPosthogUser(
      auth.user,
      auth.church,
      appStore.currentState.settings.appVersion
    );
    // A deployment on a domain we don't run is reported once per page load,
    // with only where it is running. Nothing about the person using it.
    if (isForeignHost(window.location.hostname)) {
      posthog.capture("foreign_host_detected", {
        host: window.location.host,
        origin: window.location.origin,
        build_lineage: BUILD_LINEAGE,
      });
    }
    nuxtApp.provide("posthog", posthog);
  }
});
