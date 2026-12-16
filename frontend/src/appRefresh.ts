export const APP_REFRESH_AFTER_MS = 15 * 60 * 1000;

export function installAppRefresh(canReload: () => boolean) {
  let hiddenAt: number | null = document.visibilityState === "hidden" ? Date.now() : null;
  let refreshNeeded = false;
  let reloading = false;
  let retryTimer: number | undefined;

  function check() {
    if (document.visibilityState !== "visible" || reloading) return;
    if (hiddenAt !== null) {
      refreshNeeded ||= Date.now() - hiddenAt >= APP_REFRESH_AFTER_MS;
      hiddenAt = null;
    }
    if (!refreshNeeded || !navigator.onLine) return;
    if (!canReload()) {
      retryTimer ??= window.setTimeout(() => {
        retryTimer = undefined;
        check();
      }, 1000);
      return;
    }
    reloading = true;
    window.location.reload();
  }

  function onVisibilityChange() {
    if (document.visibilityState === "hidden") {
      hiddenAt ??= Date.now();
    } else {
      check();
    }
  }

  function onPageHide() {
    hiddenAt ??= Date.now();
  }

  function onPageShow(event: PageTransitionEvent) {
    // A restored page can still be running a bundle from before a deployment.
    refreshNeeded ||= event.persisted;
    check();
  }

  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("pagehide", onPageHide);
  window.addEventListener("pageshow", onPageShow);
  window.addEventListener("focus", check);
  window.addEventListener("online", check);
  return () => {
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("pagehide", onPageHide);
    window.removeEventListener("pageshow", onPageShow);
    window.removeEventListener("focus", check);
    window.removeEventListener("online", check);
    window.clearTimeout(retryTimer);
  };
}
