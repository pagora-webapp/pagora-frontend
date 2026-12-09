import {Fragment, memo, useEffect, useRef, useState} from "react";
import {apiUrl} from "./api";

function Illustration({image, index, path, viewport, ready}) {
    const figure = useRef(null);
    const [visible, setVisible] = useState(false);
    useEffect(() => {
        if (!ready || visible) return;
        const observer = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) {
                setVisible(true);
                observer.disconnect();
            }
        }, {root: viewport.current, rootMargin: "0px 45%"});
        observer.observe(figure.current);
        return () => observer.disconnect();
    }, [ready, visible, viewport]);

    return <span className="reader-illustration" ref={figure} data-illustration={index} data-offset={image.offset}
        style={{"--image-ratio": image.width / image.height, "--image-width": `${image.width}px`,
            backgroundColor: image.representativeColor}}>
        {visible && <img src={apiUrl(`${path}images/${image.key}/`)} alt={image.alt} width={image.width}
            height={image.height} decoding="async"/>}
    </span>;
}

export const PageText = memo(function PageText({chapter, leadWithSourceHeading, notes, showMarks, focus, contentRef, path, viewport, ready}) {
    const {text, headings = [], images} = chapter;
    const letters = Array.from(text);
    const marks = notes.filter(note => (showMarks || note.own) && note.end > note.start);
    let offset = 0, nextImage = 0;
    const paragraphs = text.split(/(\n\n+)/);
    return <div className="chapter-text" id="chapter-text" ref={contentRef}>{paragraphs.map((paragraph, index) => {
        const start = offset;
        const end = start + Array.from(paragraph).length;
        offset = end;
        const positions = new Map();
        while (images[nextImage] && (images[nextImage].offset < end || index === paragraphs.length - 1)) {
            const image = images[nextImage];
            const position = Math.max(start, Math.min(end, image.offset));
            const atPosition = positions.get(position) || [];
            atPosition.push(<Illustration key={nextImage} image={image} index={nextImage} path={path} viewport={viewport} ready={ready}/>);
            positions.set(position, atPosition);
            nextImage++;
        }
        const active = marks.filter(note => note.start < end && note.end > start);
        const breaks = [...new Set([start, end, ...positions.keys(), ...active.flatMap(note =>
            [Math.max(start, note.start), Math.min(end, note.end)])])].sort((a, b) => a - b);
        const pieces = breaks.map((from, step) => {
            const to = breaks[step + 1];
            let fragment;
            if (to !== undefined) {
                const word = letters.slice(from, to).join("");
                const hits = active.filter(note => note.start <= from && note.end >= to);
                fragment = index % 2 ? <span className="reader-separator">{word}</span> : hits.length ?
                    <mark className={hits.some(note => note.own) ? "own-mark" : "shared-mark"}
                        onClick={() => { if (window.getSelection()?.isCollapsed) focus(hits[0].id); }}>{word}</mark> : word;
            }
            return <Fragment key={from}>{positions.get(from)}{fragment}</Fragment>;
        });
        if (index % 2) return <Fragment key={index}>{pieces}</Fragment>;
        const heading = headings.find(item => item.start < end && item.end > start);
        const Tag = heading ? leadWithSourceHeading && index === 0 ? "h1" : `h${Math.max(2, heading.level)}` : "p";
        return <Tag key={index} data-level={heading?.level}
            className={`reader-paragraph${heading ? " reader-source-heading" : ""}`} data-offset={start}>{pieces}</Tag>;
    })}</div>;
});
