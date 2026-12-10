import {useId, useLayoutEffect, useRef} from "react";
import {Icon} from "./ui";

function DialogSurface({title, leading, open = true, close, children, placement = "modal", className = ""}) {
    const dialog = useRef(null);
    const heading = useRef(null);
    const previousTitle = useRef(title);
    const titleId = useId();
    const gesture = useRef(null);

    useLayoutEffect(() => {
        const element = dialog.current;
        if (open && !element.open) element.showModal();
        if (!open && element.open) element.close();
        return () => { if (element.open) element.close(); };
    }, [open]);
    useLayoutEffect(() => {
        if (open && title !== previousTitle.current) heading.current?.focus({preventScroll: true});
        previousTitle.current = title;
    }, [open, title]);

    function dismissBackdrop(event) {
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close();
    }

    return <dialog ref={dialog} className={`dialog-surface ${placement} ${className}`} aria-labelledby={titleId}
        onCancel={event => { event.preventDefault(); close(); }} onClick={dismissBackdrop}>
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
