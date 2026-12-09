import {Fragment, memo, useEffect, useRef, useState} from "react";
import {apiUrl} from "./api";
import {offlineImage} from "./offline-books";

function Illustration({image, index, path, owner, viewport, ready, offline}) {
    const figure = useRef(null);
    const [visible, setVisible] = useState(false);
    const source = `${path}images/${image.key}/`;
    const [cachedURL, setCachedURL] = useState(null);
    const [failed, setFailed] = useState(false);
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
    useEffect(() => {
        if (!visible) return;
        let active = true, url;
        offlineImage(owner, source).then(blob => {
            if (!active || !blob) return;
            url = URL.createObjectURL(blob);
            setCachedURL(url);
        }).catch(() => {});
        return () => {
            active = false;
            if (url) URL.revokeObjectURL(url);
        };
    }, [owner, source, visible]);

    return <span className="reader-illustration" ref={figure} data-illustration={index} data-offset={image.offset}
        style={{"--image-ratio": image.width / image.height, "--image-width": `${image.width}px`,
            backgroundColor: image.representativeColor}}>
        {visible && (cachedURL || (!offline && !failed)) && <img src={cachedURL || apiUrl(source)} alt={image.alt}
            width={image.width} height={image.height} decoding="async" onError={() => setFailed(true)}/>}
    </span>;
}

function sectionsOf(text, letters, headings, toc, chapter) {
    const offsets = new Set(headings.map(heading => heading.start));
    function collect(items) {
        for (const item of items) {
            if (item.chapter === chapter) offsets.add(item.offset || 0);
            collect(item.children ?? []);
        }
    }
    collect(toc);
    const breaks = [...offsets].filter(offset => offset > 0 && offset < letters.length).sort((a, b) => a - b);
    let offset = 0, nextBreak = 0;
    return text.split(/(\n\n+)/).flatMap((paragraph, index) => {
        const start = offset;
        offset += Array.from(paragraph).length;
        if (index % 2) return [{start, end: offset, separator: true}];
        const pieces = [];
        let from = start, pageBreak = false;
        while (breaks[nextBreak] < offset) {
            const boundary = Math.max(start, breaks[nextBreak++]);
            if (boundary > from) pieces.push({start: from, end: boundary, pageBreak});
            from = boundary;
            pageBreak = true;
        }
        return [...pieces, {start: from, end: offset, pageBreak}];
    });
}

export const PageText = memo(function PageText({chapter, toc, leadWithSourceHeading, notes, showMarks, focus,
    contentRef, path, owner, viewport, ready}) {
    const {text, headings = [], images} = chapter;
    const letters = Array.from(text);
    const marks = notes.filter(note => (showMarks || note.own) && note.end > note.start);
    let nextImage = 0;
    const paragraphs = sectionsOf(text, letters, headings, toc, chapter.number);
    return <div className="chapter-text" id="chapter-text" ref={contentRef}>{paragraphs.map(({start, end, separator, pageBreak}, index) => {
        const positions = new Map();
        while (images[nextImage] && (images[nextImage].offset < end || index === paragraphs.length - 1)) {
            const image = images[nextImage];
            const position = Math.max(start, Math.min(end, image.offset));
            const atPosition = positions.get(position) || [];
            atPosition.push(<Illustration key={nextImage} image={image} index={nextImage} path={path} owner={owner}
                viewport={viewport} ready={ready} offline={chapter.offline}/>);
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
                fragment = separator ? <span className="reader-separator">{word}</span> : hits.length ?
                    <mark className={hits.some(note => note.own) ? "own-mark" : "shared-mark"}
                        onClick={() => { if (window.getSelection()?.isCollapsed) focus(hits[0].id); }}>{word}</mark> : word;
            }
            return <Fragment key={from}>{positions.get(from)}{fragment}</Fragment>;
        });
        if (separator) return <Fragment key={index}>{pieces}</Fragment>;
        const heading = headings.find(item => item.start < end && item.end > start);
        const Tag = heading ? leadWithSourceHeading && index === 0 ? "h1" : `h${Math.max(2, heading.level)}` : "p";
        return <Tag key={index} data-level={heading?.level} data-page-break={pageBreak || undefined}
            className={`reader-paragraph${heading ? " reader-source-heading" : ""}`} data-offset={start}>{pieces}</Tag>;
    })}</div>;
});
