export function lastRead(first, second) {
    return (Date.parse(second.progress?.readingAt) || 0) - (Date.parse(first.progress?.readingAt) || 0);
}

export function percentRead(progress) {
    if (progress?.finished) return 100;
    return Number.isInteger(progress?.percentage) ? Math.max(0, Math.min(100, progress.percentage)) : null;
}

export function searchBooks(books, query) {
    const normal = text => text.normalize("NFKC").toLocaleLowerCase();
    const terms = normal(query).trim().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    return books.filter(book => {
        const text = normal(`${book.title} ${book.author ?? ""}`);
        return terms.every(term => text.includes(term));
    });
}
