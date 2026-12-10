export function ReaderLoading({fontProgress, activateSystemFont}) {
    if (!fontProgress) return <p className="reader-page-loading" role="status">正在排版本节…</p>;
    const {loaded, total} = fontProgress;
    return <div className="reader-page-loading">
        <div className="reader-font-status">
            <p>正在下载阅读字体 {total > 0 && <span>{loaded}/{total} 个文件</span>}</p>
            <div className="reader-font-progress" role="progressbar" aria-label="阅读字体下载进度"
                aria-valuemin={total ? 0 : undefined} aria-valuemax={total || undefined} aria-valuenow={total ? loaded : undefined}>
                {total > 0 && <span style={{width: `${100 * loaded / total}%`}}/>}
            </div>
            <button type="button" className="text-link" onClick={activateSystemFont}>先用系统字体</button>
        </div>
    </div>;
}
