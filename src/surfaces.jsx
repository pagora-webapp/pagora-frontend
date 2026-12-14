import {useId, useLayoutEffect, useRef} from "react";
import {Icon} from "./ui";

function isBackdrop(event, point = event) {
    if (event.target !== event.currentTarget) return false;
    const {left, right, top, bottom} = event.currentTarget.getBoundingClientRect();
    const {clientX, clientY} = point;
    return clientX < left || clientX >= right || clientY < top || clientY >= bottom;
}

function DialogSurface({title, leading, anchor, open = true, close, children, placement = "modal", className = ""}) {
    const dialog = useRef(null);
    const heading = useRef(null);
    const previousTitle = useRef(title);
    const titleId = useId();
    const gesture = useRef(null);
    const backdropPointer = useRef(null);

    useLayoutEffect(() => {
        const element = dialog.current;
        backdropPointer.current = null;
        if (open && !element.open) element.showModal();
        if (!open && element.open) element.close();
        return () => { if (element.open) element.close(); };
    }, [open]);
    useLayoutEffect(() => {
        if (open && title !== previousTitle.current) heading.current?.focus({preventScroll: true});
        previousTitle.current = title;
    }, [open, title]);
    useLayoutEffect(() => {
        if (!open) return;
        const element = dialog.current;
        function dismissTouch(event) {
            if (event.touches.length || event.changedTouches.length !== 1) {
                backdropPointer.current = null;
                return;
            }
            if (backdropPointer.current === null || !event.cancelable || !isBackdrop(event, event.changedTouches[0])) return;
            // Consume the touch before closing so the synthesized click cannot reach the page underneath.
            event.preventDefault();
            backdropPointer.current = null;
            close();
        }
        element.addEventListener("touchend", dismissTouch, {passive: false});
        return () => element.removeEventListener("touchend", dismissTouch);
    }, [open, close]);

    useLayoutEffect(() => {
        if (!open || !anchor) return;
        const element = dialog.current;
        function position() {
            const box = anchor.getBoundingClientRect();
            const {width, height} = element.getBoundingClientRect();
            const center = box.left + box.width / 2;
            const left = Math.max(12, Math.min(center - width / 2, innerWidth - width - 12));
            const above = box.bottom + 12 + height > innerHeight - 12 && box.top > innerHeight - box.bottom;
            const top = above ? box.top - height - 12 : box.bottom + 12;
            element.style.left = left + "px";
            element.style.top = Math.max(12, Math.min(top, innerHeight - height - 12)) + "px";
            element.style.setProperty("--anchor-x", Math.max(18, Math.min(center - left, width - 18)) + "px");
            element.dataset.side = above ? "above" : "below";
        }
        position();
        const observer = new ResizeObserver(position);
        observer.observe(element);
        window.addEventListener("resize", position);
        return () => {
            observer.disconnect();
            window.removeEventListener("resize", position);
        };
    }, [anchor, open]);

    function startBackdropPress(event) {
        if (!event.isPrimary || event.button !== 0) return;
        backdropPointer.current = isBackdrop(event) ? event.pointerId : null;
    }

    function dismissClick(event) {
        if (backdropPointer.current === null) return;
        backdropPointer.current = null;
        if (isBackdrop(event)) close();
    }

    return <dialog ref={dialog} className={`dialog-surface ${placement} ${className}`} aria-labelledby={titleId}
        onCancel={event => { event.preventDefault(); close(); }}
        onPointerDown={startBackdropPress} onClick={dismissClick}
        onPointerCancel={event => { if (backdropPointer.current === event.pointerId) backdropPointer.current = null; }}>
        {open && <>
            {placement === "bottom-sheet" && <div className="sheet-handle" aria-hidden="true"
                onPointerDown={event => {
                    if (!event.isPrimary || event.button !== 0) return;
                    gesture.current = event.clientY;
                    event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onLostPointerCapture={() => { gesture.current = null; }}
                onPointerUp={event => {
                    if (gesture.current != null && event.clientY - gesture.current > 60) close();
                    gesture.current = null;
                }}><span/></div>}
            <div className="dialog-top">{leading}<h2 id={titleId} ref={heading} tabIndex={-1}>{title}</h2>
                <button type="button" className="icon-button" aria-label="关闭" onClick={close}><Icon name="close"/></button></div>
            {children}
        </>}
    </dialog>;
}

export function Modal(props) {
    return <DialogSurface {...props}/>;
}

export function Drawer({side = "end", ...props}) {
    return <DialogSurface {...props} placement={`drawer drawer-${side}`}/>;
}

export function BottomSheet(props) {
    return <DialogSurface {...props} placement="bottom-sheet"/>;
}

export function Toast({message}) {
    const toast = useRef(null);
    useLayoutEffect(() => {
        const element = toast.current;
        if (message && element.showPopover) element.showPopover();
        if (!message && element.hidePopover) element.hidePopover();
    }, [message]);
    return <div id="toast" ref={toast} popover="manual" role="status" aria-live="polite"
        className={message ? "visible" : ""}>{message}</div>;
}
