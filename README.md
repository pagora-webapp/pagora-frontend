# Pagora 前端

Pagora · 页间

在字里行间，与思想相遇。

*Meet between the lines.*

`templates/reading/index.html` 是页面入口。`static/reading/` 包含发现、书架、读者笔记和阅读器的 ES Modules 与样式。页面由相邻的 `pagora-backend` 提供，页面、`/api/`、`/auth/` 和静态资源共用来源、会话与 CSRF Cookie。

在后端仓库启动 Django 开发服务即可联调。前端工作树位于其他路径时，将 `PAGORA_FRONTEND_ROOT` 指向当前目录。发布前在后端运行 `manage.py collectstatic`，将收集到的静态资源与对应版本的模板一起发布。

```sh
npm run check
```

[阅读与社交产品设计](docs/product-design.md)
