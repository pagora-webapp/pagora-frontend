import {useEffect, useMemo, useRef} from "react";

function pageFace(viewport, side, paper, name) {
    const face = document.createElement("div");
    face.className = `page-turn-face ${name}`;
    face.dataset.side = side;
    const area = viewport.getBoundingClientRect();
    const columns = viewport.querySelector(".reader-page-columns").cloneNode(true);
    columns.querySelectorAll("[id]").forEach(element => element.removeAttribute("id"));
    Object.assign(columns.style, {
        width: `${area.width}px`,
        height: `${area.height}px`,
        left: `${area.left - paper.left - (side === "right" ? paper.width / 2 : 0) - viewport.scrollLeft}px`,
        top: `${area.top - paper.top}px`,
    });
    columns.style.setProperty("--reader-page-height", `${area.height}px`);
    face.append(columns);
    return face;
}

export function useSpreadTurn(host) {
    const active = useRef(null);
    const turn = useMemo(() => {
        function cancel() {
            const current = active.current;
            if (!current) return;
            active.current = null;
            clearTimeout(current.timeout);
            current.animation?.cancel();
            current.overlay.remove();
        }

        function begin(viewport, direction) {
            if (!host.current || viewport.dataset.spread !== "2" || !Element.prototype.animate ||
                matchMedia("(prefers-reduced-motion: reduce)").matches) return false;

            const article = viewport.closest(".reading-paper");
            const paper = article.getBoundingClientRect();
            const reader = article.closest(".reader");
            const overlay = document.createElement("div");
            overlay.className = "reader page-turn";
            overlay.dataset.theme = reader.dataset.theme;
            overlay.dataset.font = reader.dataset.font;
            overlay.dataset.direction = direction > 0 ? "forward" : "backward";
            overlay.setAttribute("aria-hidden", "true");
            overlay.inert = true;
            Object.assign(overlay.style, {
                top: `${paper.top}px`, left: `${paper.left}px`,
                width: `${paper.width}px`, height: `${paper.height}px`,
                perspective: `${paper.width * 4.2}px`,
            });
            for (const property of ["--reading-size", "--reading-spacing"]) {
                overlay.style.setProperty(property, reader.style.getPropertyValue(property));
            }

            const leaf = document.createElement("div");
            leaf.className = "page-turn-leaf";
            const shadow = document.createElement("div");
            shadow.className = "page-turn-shadow";
            const stationarySide = direction > 0 ? "left" : "right";
            const turningSide = direction > 0 ? "right" : "left";
            const held = pageFace(viewport, stationarySide, paper, "page-turn-held");
            leaf.append(pageFace(viewport, turningSide, paper, "page-turn-front"));
            overlay.append(held, shadow, leaf);
            host.current.append(overlay);
            const focused = article.contains(document.activeElement) && document.activeElement.closest(".reader-turn");
            active.current = {direction, stationarySide, paper, overlay, leaf, shadow,
                focusClass: focused && (focused.classList.contains("reader-turn-next") ? "reader-turn-next" : "reader-turn-previous"),
                timeout: setTimeout(cancel, 1600)};
            return true;
        }

        function finish(viewport) {
            const current = active.current;
            if (!current || current.animation) return;
            if (viewport.dataset.spread !== "2") return cancel();
            const {direction, stationarySide, paper, leaf, shadow, focusClass} = current;
            const nextPaper = viewport.closest(".reading-paper");
            const nextBounds = nextPaper.getBoundingClientRect();
            if (Math.abs(paper.width - nextBounds.width) > 1 || Math.abs(paper.height - nextBounds.height) > 1) return cancel();
            clearTimeout(current.timeout);
            leaf.append(pageFace(viewport, stationarySide, nextBounds, "page-turn-back"));
            const duration = 460;
            current.animation = leaf.animate([
                {transform: "rotateY(0deg)"},
                {transform: `rotateY(${direction * -180}deg)`},
            ], {duration, easing: "cubic-bezier(.42,.06,.25,1)", fill: "forwards"});
            shadow.animate([
                {opacity: 0, transform: "scaleX(1)"},
                {opacity: .22, transform: "scaleX(.56)", offset: .32},
                {opacity: 0, transform: "scaleX(.12)"},
            ], {duration});
            current.animation.finished.then(() => {
                if (active.current === current) cancel();
            }, () => {});
            if (focusClass && document.activeElement === document.body) {
                nextPaper.querySelector(`.${focusClass}:enabled`)?.focus({preventScroll: true});
            }
        }

        return {begin, finish, cancel, busy: () => active.current !== null};
    }, [host]);

    useEffect(() => {
        const motion = matchMedia("(prefers-reduced-motion: reduce)");
        motion.addEventListener("change", turn.cancel);
        window.addEventListener("resize", turn.cancel);
        window.addEventListener("pagehide", turn.cancel);
        return () => {
            motion.removeEventListener("change", turn.cancel);
            window.removeEventListener("resize", turn.cancel);
            window.removeEventListener("pagehide", turn.cancel);
            turn.cancel();
        };
    }, [turn]);

    return turn;
}
