const nativeText = '.chapter-text, .note-card blockquote, .note-card > p, .comment p, input, textarea, select, [contenteditable]:not([contenteditable="false"])';

export function installMobileInteractions() {
    const mobile = window.matchMedia("(pointer: coarse)");
    const viewport = window.visualViewport;
    const root = document.documentElement;
    const controller = new AbortController();
    const {signal} = controller;
    const gestures = {passive: false, signal};
    let lastTouch = -Infinity;

    function preventZoom(event) {
        if (mobile.matches && event.cancelable) event.preventDefault();
    }

    for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
        document.addEventListener(type, preventZoom, gestures);
    }
    document.addEventListener("touchmove", event => {
        if (event.touches.length > 1) preventZoom(event);
    }, gestures);
    document.addEventListener("touchstart", () => { lastTouch = performance.now(); }, {passive: true, signal});
    document.addEventListener("contextmenu", event => {
        const fromTouch = event.pointerType ? event.pointerType === "touch" : performance.now() - lastTouch < 1500;
        if (!mobile.matches || !fromTouch) return;
        const target = event.target instanceof Element ? event.target : event.target?.parentElement;
        if (target?.closest("img") || !target?.closest(nativeText)) event.preventDefault();
    }, {signal});
    document.addEventListener("dragstart", event => {
        if (mobile.matches && event.target instanceof HTMLImageElement) event.preventDefault();
    }, {signal});

    const viewportProperties = ["--mobile-viewport-height", "--mobile-viewport-top", "--mobile-viewport-bottom"];
    const clearViewport = () => viewportProperties.forEach(property => root.style.removeProperty(property));
    function updateViewport() {
        if (!mobile.matches || !viewport) return clearViewport();
        const top = Math.max(0, viewport.offsetTop);
        const bottom = Math.max(0, window.innerHeight - viewport.height - top);
        [viewport.height, top, bottom].forEach((value, index) => {
            root.style.setProperty(viewportProperties[index], `${Math.round(value)}px`);
        });
    }

    updateViewport();
    mobile.addEventListener("change", updateViewport, {signal});
    window.addEventListener("resize", updateViewport, {signal});
    viewport?.addEventListener("resize", updateViewport, {signal});
    viewport?.addEventListener("scroll", updateViewport, {signal});
    return () => {
        controller.abort();
        clearViewport();
    };
}
