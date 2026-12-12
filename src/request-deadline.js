export async function withDeadline(task, signal, milliseconds) {
    signal?.throwIfAborted();
    const controller = new AbortController();
    const cancel = () => controller.abort(signal.reason);
    const timer = setTimeout(() => controller.abort(new DOMException("连接超时，请重试。", "TimeoutError")), milliseconds);
    signal?.addEventListener("abort", cancel, {once: true});
    try { return await task(controller.signal); }
    catch (error) {
        controller.signal.throwIfAborted();
        throw error;
    }
    finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancel);
    }
}
