import {defineConfig} from "vite";

export default defineConfig(({command, mode}) => {
    const backend = process.env.PAGORA_DEV_API || "http://127.0.0.1:8000";
    return {
        base: command === "build" && mode !== "pages" ? "/static/pagora/" : "/",
        esbuild: {jsx: "automatic"},
        server: {
            proxy: {
                "/api/": {target: backend},
                "/auth/": {target: backend},
            },
        },
    };
});
