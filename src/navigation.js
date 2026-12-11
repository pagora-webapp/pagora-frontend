export function readingBook(path) {
    return /^\/read\/([a-f0-9-]+)\/?$/i.exec(path)?.[1];
}

export function readerHistory(current, target, currentState, replace) {
    const book = readingBook(target.pathname);
    const previousBook = readingBook(current.pathname);
    if (!book) return {replace, state: {}};
    if (previousBook) {
        const source = currentState?.readerSource;
        return {replace: true, state: source ? {readerSource: source} : {}};
    }
    return {replace, state: {readerSource: {path: current.pathname + current.search, back: !replace}}};
}

export function viewLink(path, view, fallback) {
    return view === fallback ? path : `${path}?view=${view}`;
}
