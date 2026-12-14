import {Fragment, memo, useEffect, useRef, useState} from "react";
import {apiUrl} from "./api";
import {offlineImage} from "./offline-books";
import {asCornerQuotes, offsetAtPoint, sentenceAt} from "./reader-text";
import {locateEntry} from "./reader-toc";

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

const noAudio = [];

const PageText = memo(function PageText({chapter, toc, leadWithSourceHeading, notes = [], marks, showMarks, cornerQuotes, focus,
    contentRef, path, owner, viewport, ready, measuring, showFootnote, activeSentence, waitingSentence, listening, audioRanges = noAudio}) {
    const {text, headings = [], images, footnotes = []} = chapter;
    const display = cornerQuotes ? asCornerQuotes(text) : text;
    const letters = Array.from(display);
    const ranges = marks ? [...marks.own, ...(showMarks ? marks.shared : [])] :
        notes.filter(note => (showMarks || note.own) && note.end > note.start).map(note => [note.start, note.end]);
    let nextImage = 0, nextFootnote = 0;
    const paragraphs = sectionsOf(text, letters, headings, toc, chapter.number);
    return <div className="chapter-text" data-listening={listening || undefined} id={measuring ? undefined : "chapter-text"} ref={contentRef}>{paragraphs.map(({start, end, separator, pageBreak}, index) => {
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
        const references = [];
        while (nextFootnote < footnotes.length && footnotes[nextFootnote].start < end) {
            const note = footnotes[nextFootnote++];
            if (!separator && note.start >= start && note.end <= end) references.push(note);
        }
        const active = ranges.filter(([from, to]) => from < end && to > start);
        const audio = separator ? [] : audioRanges.filter(range => range.start < end && range.end > start);
        for (const [sentence, state] of [[activeSentence, "playing"], [waitingSentence, "waiting"]]) {
            if (!separator && sentence && sentence.offset < end && sentence.end > start) {
                audio.unshift({start: sentence.offset, end: sentence.end, state});
            }
        }
        const boundaries = [...active, ...audio.map(range => [range.start, range.end])];
        const breaks = [...new Set([start, end, ...positions.keys(), ...references.flatMap(note => [note.start, note.end]),
            ...boundaries.flatMap(([from, to]) => [Math.max(start, from), Math.min(end, to)])])]
            .filter(at => !references.some(note => note.start < at && at < note.end)).sort((a, b) => a - b);
        const pieces = breaks.map((from, step) => {
            const to = breaks[step + 1];
            let fragment;
            if (to !== undefined) {
                const word = letters.slice(from, to).join("");
                const marked = active.some(([left, right]) => left <= from && right >= to);
                function openSentence(event, keyboard = false) {
                    if (!keyboard && !window.getSelection()?.isCollapsed) return;
                    const paragraph = event.currentTarget.closest(".reader-paragraph");
                    const point = keyboard ? null : offsetAtPoint(paragraph, event.clientX, event.clientY);
                    const offset = Math.max(from, Math.min(to - 1, start + (point ?? from - start)));
                    const sentence = sentenceAt(letters.slice(start, end).join(""), offset - start);
                    if (sentence) focus({...sentence, start: start + sentence.start, end: start + sentence.end});
                }
                const note = references.find(item => item.start === from);
                fragment = note ? <button type="button" className="reader-footnote-ref" aria-label={`原书注释 ${word}`}
                    aria-haspopup="dialog" tabIndex={measuring ? -1 : 0}
                    onClick={event => showFootnote?.({anchor: event.currentTarget, label: word, body: note.body})}>{word}</button> :
                    separator ? <span className="reader-separator">{word}</span> : marked ?
                    <mark role="button" tabIndex={0} title="查看句子点评" onClick={openSentence}
                        onKeyDown={event => {
                            if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                openSentence(event, true);
                            }
                        }}>{word}</mark> : word;
            }
            const audioState = audio.find(range => range.start <= from && range.end >= to)?.state;
            return <Fragment key={from}>{positions.get(from)}{audioState ?
                <span data-audio-state={audioState} className={audioState === "playing" ? "reading-aloud" : undefined}>{fragment}</span> : fragment}</Fragment>;
        });
        if (separator) return <Fragment key={index}>{pieces}</Fragment>;
        const heading = headings.find(item => item.start < end && item.end > start);
        const Tag = heading ? leadWithSourceHeading && index === 0 ? "h1" : `h${Math.max(2, heading.level)}` : "p";
        return <Tag key={index} data-level={heading?.level} data-page-break={pageBreak || undefined}
            className={`reader-paragraph${heading ? " reader-source-heading" : ""}`} data-offset={start}>{pieces}</Tag>;
    })}</div>;
});

export const ChapterColumns = memo(function ChapterColumns({columnsRef, chapter, toc, ...props}) {
    const path = locateEntry(toc, chapter.number, 0)?.path ?? [];
    const parent = path.slice(0, -1).reduce((item, index) => item.children[index], {children: toc});
    const leading = chapter.headings?.[0];
    const sourceTitle = leading?.start === 0 ? Array.from(chapter.text).slice(0, leading.end).join("").trim() : "";
    const context = parent.title && parent.title !== sourceTitle && parent.title !== chapter.title ? parent.title : "";
    return <div className="reader-page-columns" ref={columnsRef}>
        {chapter.text && <header className={sourceTitle ? "chapter-header-compact" : undefined}>
            {context && <p className="chapter-context">{context}</p>}
            {!sourceTitle && <h1>{chapter.title}</h1>}
        </header>}
        <PageText chapter={chapter} toc={toc} leadWithSourceHeading={Boolean(sourceTitle)} {...props}/>
    </div>;
});
