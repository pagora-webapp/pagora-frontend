const corners = {"“": "『", "”": "』", "‘": "「", "’": "」"};
const latin = /\p{Script=Latin}/u;
const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("zh", {granularity: "sentence"}) : null;

export function asCornerQuotes(text) {
    let openSingle = 0;
    return text.replace(/[“”‘’]/g, (symbol, index) => {
        if (symbol === "‘") openSingle++;
        if (symbol === "’") {
            const before = latin.test(text[index - 1] ?? "");
            const after = latin.test(text[index + 1] ?? "");
            if ((before && after) || (!openSingle && (before || after))) return symbol;
            openSingle = Math.max(0, openSingle - 1);
        }
        return corners[symbol];
    });
}

export function textCaretAtPoint(root, x, y) {
    const caret = document.caretPositionFromPoint?.(x, y) ?? document.caretRangeFromPoint?.(x, y);
    const node = caret?.offsetNode ?? caret?.startContainer;
    if (node?.nodeType !== Node.TEXT_NODE || !root.contains(node)) return null;
    return {node, offset: caret.offset ?? caret.startOffset};
}

export function offsetAtPoint(paragraph, x, y) {
    const caret = textCaretAtPoint(paragraph, x, y);
    if (!caret) return null;
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    range.setEnd(caret.node, caret.offset);
    return Array.from(range.toString()).length;
}

export function sentenceAt(text, point) {
    const letters = Array.from(text);
    if (!letters.length) return null;
    const cursor = Math.min(Math.max(0, point), letters.length - 1);
    const utf16 = letters.slice(0, cursor).join("").length;
    const part = segmenter?.segment(text).containing(utf16);
    let start, end;
    if (part) {
        start = Array.from(text.slice(0, part.index)).length;
        end = start + Array.from(part.segment).length;
    } else {
        const sentence = [...text.matchAll(/[^。！？!?\n]+[。！？!?]*[”’』」»）)】]*/g)]
            .find(row => row.index <= utf16 && row.index + row[0].length > utf16);
        start = sentence ? Array.from(text.slice(0, sentence.index)).length : cursor;
        end = sentence ? start + Array.from(sentence[0]).length : cursor + 1;
    }
    if (end - start > 800) {
        start = Math.max(start, cursor - 360);
        end = Math.min(end, start + 800);
    }
    while (start < end && !letters[start].trim()) start++;
    while (end > start && !letters[end - 1].trim()) end--;
    return end > start ? {start, end, quote: letters.slice(start, end).join("")} : null;
}
