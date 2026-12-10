# Pagora 前端

Pagora · 页间

在字里行间，与思想相遇。

*Meet between the lines.*

前端使用 React 和 Vite。页面入口为 `index.html`，发现、书架、读者笔记和阅读器在 `src/`。后端提供用户、授权、导入、阅读和共读 API。

## 本地开发

在 `pagora-backend` 启动 Django 服务，再在本仓库运行以下命令。

```sh
npm ci
npm run dev
```

打开 [Vite 开发站](http://127.0.0.1:5173)。Vite 将 `/api/` 和 `/auth/` 转发到 `http://127.0.0.1:8000`。后端使用其他地址时可设置 `PAGORA_DEV_API`。联调 Frienden 时，回调地址须与 Frienden 登记的开发地址一致。

## 生产构建

```sh
npm ci
npm run build
```

Vite 将 SPA 入口和带哈希的静态资源输出到 `dist/`。Django 从该目录返回页面入口并收集静态资源，浏览器经同一域名访问页面和 API。构建产物位于其他路径时，在后端设置 `PAGORA_FRONTEND_DIST`。

## GitHub Pages

在 `pagora-webapp/pagora-frontend` 的 Settings → Pages 中选择 GitHub Actions，设置自定义域名 `pagora.jyonn.space`。推送 `main` 后，工作流执行 `npm ci` 和 `npm run build:pages`，并发布 `dist-pages/`。`.env.pages` 指向腾讯云 API `https://api.pagora.jyonn.space`。构建产物包含 `/shelf/` 与 `/friends/` 的入口，旧 `/feed/` 仍能进入好友圈。阅读链接使用 `404.html` 路由回退。

同一套构建由腾讯云同步到 `https://pagora.6-79.cn`，镜像通过同源 API 访问同一份数据。两边的 `/release.json` 对应同一个提交和工作流运行号，GitHub Actions 验证镜像版本后才报告发布成功。服务器配置见 [Pagora 生产部署](https://github.com/pagora-webapp/pagora-backend/blob/main/docs/deployment.md#腾讯云镜像)。

[阅读与社交产品设计](docs/product-design.md)
