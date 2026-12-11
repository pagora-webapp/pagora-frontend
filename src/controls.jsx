import {useEffect, useId, useRef, useState} from "react";
import {Icon} from "./ui";
import "./controls.css";

export function Toggle({label, description, checked, onChange, disabled = false, className = ""}) {
    const id = useId();
    return <button type="button" role="switch" className={`control-toggle ${className}`}
        aria-checked={checked} aria-labelledby={id} aria-describedby={description ? id + "-detail" : undefined}
        aria-disabled={disabled} onClick={() => { if (!disabled) onChange(!checked); }}>
        <span className="control-toggle-copy"><strong id={id}>{label}</strong>
            {description && <small id={id + "-detail"}>{description}</small>}</span>
        <span className="control-toggle-track" aria-hidden="true"><span>{checked && <Icon name="check" size={13}/>}</span></span>
    </button>;
}

export function Choices({labelledBy, label, options, value, onChange, disabled = false, className = ""}) {
    const group = useRef(null);
    const selected = options.findIndex(option => option.value === value);

    function move(event, index) {
        const directions = {ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1};
        const step = directions[event.key];
        if (!step) return;
        event.preventDefault();
        const next = (index + step + options.length) % options.length;
        group.current.children[next].focus();
        onChange(options[next].value);
    }

    return <div ref={group} role="radiogroup" aria-labelledby={labelledBy} aria-label={label} className={`control-choices ${className}`}>
        {options.map(({value: id, label, description}, index) => <button key={id} type="button"
            role="radio" aria-checked={index === selected} tabIndex={index === Math.max(0, selected) ? 0 : -1}
            disabled={disabled} onKeyDown={event => move(event, index)} onClick={() => onChange(id)}>
            <span>{label}</span>{description && <small>{description}</small>}
        </button>)}
    </div>;
}

export function Dropdown({label, options, value, onChange}) {
    const id = useId();
    const list = useRef(null);
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(0);
    const selected = Math.max(0, options.findIndex(option => option.value === value));

    useEffect(() => {
        if (open) list.current?.children[active]?.scrollIntoView({block: "nearest"});
    }, [active, open]);

    function show(index) {
        setActive(index);
        setOpen(true);
    }

    function choose(index) {
        onChange(options[index].value);
        setOpen(false);
    }

    function keyboard(event) {
        const {key} = event;
        if (key === "Escape" && open) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
        } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) {
            event.preventDefault();
            if (key === "Home") show(0);
            else if (key === "End") show(options.length - 1);
            else show(open ? Math.min(options.length - 1, Math.max(0, active + (key === "ArrowDown" ? 1 : -1))) : selected);
        } else if (key === "Enter" || key === " ") {
            event.preventDefault();
            if (open) choose(active);
            else show(selected);
        }
    }

    return <div className="control-dropdown">
        <span className="control-dropdown-label" id={id}>{label}</span>
        <button type="button" role="combobox" aria-labelledby={id} aria-controls={id + "-options"}
            aria-expanded={open} aria-activedescendant={open ? id + "-" + active : undefined}
            onKeyDown={keyboard} onBlur={() => setOpen(false)} onClick={() => open ? setOpen(false) : show(selected)}>
            <span>{options[selected].label}</span><Icon name="down" size={17}/>
        </button>
        <ul className="control-dropdown-options" ref={list} id={id + "-options"} role="listbox"
            aria-labelledby={id} hidden={!open}>
            {options.map(({value: option, label: name}, index) => <li key={option} id={id + "-" + index}
                role="option" aria-selected={index === selected} data-active={index === active}
                onMouseDown={event => event.preventDefault()} onClick={() => choose(index)}>
                <span>{name}</span>{index === selected && <Icon name="check" size={16}/>}
            </li>)}
        </ul>
    </div>;
}

export function Slider({label, min = 0, max, step = 1, value, valueText, onChange, disabled = false, continuous = false,
    snap, marks = [], onCommit}) {
    const position = (value - min) / (max - min);
    const update = next => {
        const bounded = Math.min(max, Math.max(min, next));
        if (bounded !== value) onChange(bounded);
    };

    function fromPointer(event) {
        const {left, width} = event.currentTarget.getBoundingClientRect();
        const fraction = (event.clientX - left) / width;
        const raw = fraction * (max - min);
        update(snap ? snap(min + raw) : fraction >= 1 ? max : min + (continuous ? raw : Math.round(raw / step) * step));
    }

    function keyboard(event) {
        const offsets = {ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step,
            PageDown: -step * 5, PageUp: step * 5};
        const offset = offsets[event.key];
        if (!offset && !["Home", "End"].includes(event.key)) return;
        event.preventDefault();
        update(event.key === "Home" ? min : event.key === "End" ? max : value + offset);
        onCommit?.();
    }

    return <div role="slider" className="control-slider" aria-label={label} aria-disabled={disabled}
        aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={valueText}
        tabIndex={disabled ? -1 : 0} style={{"--control-progress": `${position * 100}%`}}
        onKeyDown={disabled ? undefined : keyboard}
        onPointerDown={event => {
            if (disabled || !event.isPrimary || event.button !== 0) return;
            event.currentTarget.focus({preventScroll: true});
            event.currentTarget.setPointerCapture(event.pointerId);
            fromPointer(event);
        }}
        onPointerMove={event => {
            if (!disabled && event.currentTarget.hasPointerCapture(event.pointerId)) fromPointer(event);
        }}
        onLostPointerCapture={event => {
            if (!disabled && event.isPrimary) onCommit?.();
        }}>
        <span className="control-slider-track" aria-hidden="true"/>
        {marks.map(mark => <i key={mark} className="control-slider-mark" aria-hidden="true"
            style={{"--control-mark": `${(mark - min) / (max - min) * 100}%`}}/>)}
    </div>;
}
