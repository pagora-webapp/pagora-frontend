import {useCallback, useEffect, useSyncExternalStore} from "react";
import {bookDownloadStatus, cacheBook, checkBookDownload, offlineBooksEvent} from "./offline-books";
import {Icon, useApp} from "./ui";

export function BookDownload({data, path}) {
    const {session} = useApp();
    const owner = session.user?.id;
    const subscribe = useCallback(listener => {
        function update(event) {
            if (event.detail.owner === owner && event.detail.path === path) listener();
        }
        window.addEventListener(offlineBooksEvent, update);
        return () => window.removeEventListener(offlineBooksEvent, update);
    }, [owner, path]);
    const status = useSyncExternalStore(subscribe, () => bookDownloadStatus(owner, path));
    useEffect(() => { checkBookDownload(owner, path); }, [owner, path]);
    if (!("caches" in window)) return null;
    const downloading = status?.state === "downloading";
    const complete = status?.state === "ready";
    const failed = status?.state === "failed";
    const progress = downloading && status.total ? Math.min(99, Math.round(status.done / status.total * 100)) : null;
    const activeChapter = data.book.progress?.chapter ?? data.readingStart?.chapter ?? data.chapters[0]?.number ?? 0;
    return <div className="book-download">
        <div className="book-download-main"><Icon name={complete ? "check" : "download"} size={19}/>
            <div><strong>{complete ? "已下载到此设备" : "离线阅读"}</strong>
                <p role="status">{complete ? "断网后仍可打开正文。" : downloading ? "正在下载正文和插图" : failed ?
                    "下载中断，已完成的部分会保留。" : session.offline ? "联网后可以下载。" : "出门前下载整本书，随时接着读。"}</p></div>
        </div>
        {downloading ? <span className="download-status" aria-label={progress === null ? "正在准备下载" : `已下载 ${progress}%`}>
            {progress === null ? "准备中…" : `${progress}%`}</span> : !complete && !session.offline &&
            <button type="button" className="text-link" onClick={() => cacheBook(owner, path, data, activeChapter)}>
                {failed ? "重试下载" : "下载"}</button>}
    </div>;
}
