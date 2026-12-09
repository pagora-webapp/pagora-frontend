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

执行 `npm ci` 与 `npm run build:pages`，将 `dist-pages/` 内的构建产物发布到 `pagora-webapp/pagora-webapp.github.io` 的 `main` 分支根目录。`.env.pages` 配置腾讯云 API 地址。Pages 构建同时生成自定义域名文件 `CNAME`、直接访问 `/shelf/` 与 `/feed/` 的入口，以及用于 `/read/<书籍 ID>/` 的 `404.html` 路由回退。

[阅读与社交产品设计](docs/product-design.md)
