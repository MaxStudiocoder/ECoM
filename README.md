<p align="center"><img src="icons/icon-128.png" width="112" alt="ECoM Forge"></p>

# ECoM Forge

**ECoM — EPUB Crawler of Miniux**

A local-first, open-source Chrome extension for turning readable web novels and comics into EPUB 3 books.

[中文](#中文) · [English](#english) · [GPL-3.0-only](LICENSE)

## 中文

ECoM Forge（原 Miniux Web EPUB）是 Miniux 的独立网页电子书构建工具。

- 自动识别目录、分卷、章节及常见阅读器结构。
- 按卷或目录序号快速选择；支持分卷 EPUB 与多卷 ZIP。
- 本地磁盘缓存、断点续传、暂停及缓存部分导出。
- 小说、漫画及图文混排；实际缓存内容预览。
- 专业模式支持手动 CSS 选择器及分类 JSON 调试日志。
- 不依赖云端服务或 AI API。

### 安装

1. 克隆本仓库，或在 GitHub 点击 Code → Download ZIP 并解压。
2. 在 Chrome 打开 `chrome://extensions/`，开启开发者模式。
3. 点击「加载已解压的扩展程序」，选择包含 `manifest.json` 的目录。
4. 在正常可阅读的书籍页面点击 ECoM Forge 图标，识别目录、勾选范围并开始导出。

原插件用户：在原安装路径更新后点击「重新加载」可保留原扩展标识与缓存。另行安装新目录会创建独立扩展缓存，旧缓存不会自动迁移。

### 当前限制

动态阅读器及漫画的整卷完整性尚未经过广泛真实网站验证。部分网站的目录结构、图片懒加载和分页可能仍需适配；无法核实完整性时输出会标注片段或缓存部分。旧版错误占位图片缓存需要重新读取对应页面。遇到登录、安全验证或解锁提示，请正常完成网站要求。仅转换自己有权保存的内容。

## English

Features include catalog detection, chapter selection, volume splitting, local checkpoints, resumable extraction, partial export, mixed text/image EPUBs, previews and exportable diagnostics. No hosted backend is required.

### Install

Clone or download this repository, open `chrome://extensions/`, enable Developer mode and choose **Load unpacked**. Select the directory containing `manifest.json`. Open a readable book page and click the extension icon.

### Development

The extension is implemented in JavaScript using Chrome Manifest V3 APIs. No JavaScript build step is required.

Node.js (recent version) is used for unit/integration tests. Browser tests use Python and Playwright with Google Chrome installed; the current browser fixtures default to the macOS Chrome executable. Tests use local synthetic pages rather than downloading books.

```sh
node tests/test_selection.mjs
node tests/test_debug.mjs
node tests/test_cleanup.mjs
node tests/test_pagination.mjs
node tests/test_mhtml.mjs
node tests/test_resume.mjs
```

### Privacy and permissions

The selected website is granted access on request. Book checkpoints are stored in browser-local storage (OPFS). The optional pageCapture permission enables saving already-loaded images from a browser archive. Diagnostic logs omit body text, cookies and image data, and remove query strings and fragments from recorded URLs. Review paths before sharing logs. No automatic captcha solving or access-control bypass is implemented.

### License and acknowledgements

GPL-3.0-only. See [LICENSE](LICENSE). WebToEpub is an important reference project: [dteviot/WebToEpub](https://github.com/dteviot/WebToEpub), licensed under GNU GPL v3. This repository is an independent snapshot of the Miniux extension, not a GitHub fork of WebToEpub. No books, browser cache, credentials or private Miniux project files are included.
