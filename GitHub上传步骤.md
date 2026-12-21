# 把「拾味山河」上传到 GitHub 的完整步骤

本文按实际执行顺序记录，每一步都带有可直接复制运行的命令（Windows 下使用 Git Bash 或 PowerShell 均可）。
仓库地址：<https://github.com/cd-06/shiwei>

## 第 1 步：确认 Git 与提交身份

```bash
git --version
git config --global user.name "cd-06"
git config --global user.email "1246691777@qq.com"
```

说明：`user.name` 与 `user.email` 会写进每一次提交记录，必须和 GitHub 账号一致。

## 第 2 步：整理要上传的文件

在项目根目录 `.gitignore` 中排除不需要上传的内容：

| 排除项 | 原因 |
| --- | --- |
| `node_modules/`、`.npm-cache/` | 依赖可重新安装，体积大 |
| `data/*.db`、`data/*.db-wal`、`data/*.db-shm` | 本地运行数据库，不同电脑各自生成 |
| `data/uploads/`、`data/test-uploads/` | 用户上传的照片属于运行时数据 |
| `data/poi-source/` | 原始 POI 素材 21MB，清洗后的结果已在 `public/data/` |
| `BaiduNetdisk*.exe`、`*.zip` | 515MB 安装包与素材压缩包，不是项目源码 |
| `.workbuddy/` | 工作区工具缓存与日志 |
| `*.log`、`.DS_Store` | 系统或运行日志 |

检查命令：

```bash
git status --short          # 查看将被纳入的文件
git check-ignore -v 文件名  # 查看某个文件被哪条规则忽略
```

## 第 3 步：在 GitHub 创建新仓库

- 账号：`cd-06`
- 仓库名：`shiwei`（即「拾味」的拼音）
- 可见性：公开（Public），默认分支 `main`

> 说明：GitHub 只接受字母、数字、`-`、`_`、`.` 作为仓库名，中文名「拾味」会被拒绝或规范成 `-`，因此仓库地址使用拼音 `shiwei`，仓库描述与项目标题仍写作「拾味 · 拾味山河」。

也可以在网页上创建：打开 <https://github.com/new>，仓库名填 `shiwei`，不要勾选 “Add a README file”，点击 **Create repository**。

## 第 4 步：初始化本地仓库并完成首次提交

在项目根目录执行：

```bash
git init -b main
git add .
git commit -m "feat: 初始化拾味山河旅行地图项目"
```

提交前可用下面命令确认没有把数据库、安装包等大文件加进去：

```bash
git status --short
git ls-files | wc -l
```

## 第 5 步：关联远程仓库并推送

```bash
git remote add origin https://github.com/cd-06/shiwei.git
git push -u origin main
```

首次推送需要登录 GitHub 授权（浏览器弹窗或 Personal Access Token）。
授权成功后 Windows 会把凭据保存到「凭据管理器」，后续 `git push` 无需重复输入。

## 第 6 步：在 GitHub 上核对

打开 <https://github.com/cd-06/shiwei>，检查以下内容：

1. 分支为 `main`，文件列表包含 `README.md`、`server.mjs`、`public/`、`data/`、`docs/`、`scripts/` 等；
2. README 能正常显示，配图可以加载；
3. 仓库里没有 `node_modules/`、`data/travel.db`、`BaiduNetdisk_*.exe`、`*.zip`。

## 第 7 步：以后修改代码如何更新

```bash
git add -A
git commit -m "描述本次改动"
git push
```

如果改了 `public/app.js`、`public/styles.css` 等静态资源，记得顺手把 `public/index.html` 里的 `?v=` 版本号加一，避免浏览器继续用旧缓存。

## 常见问题

- **仓库名为什么不是「拾味」？**
  GitHub 仓库名只支持 ASCII 字符，中文会被规范成 `-`；项目名、仓库描述、README 标题仍然都是「拾味山河」。
- **`git push` 提示找不到仓库或 404？**
  先确认仓库已经在 `cd-06` 账号下创建，再检查远程地址：`git remote -v`。
- **推送很慢或报 `CONNECT tunnel failed, response 502`？**
  本机环境变量里配置了代理，而代理没有放行 `github.com`。可以临时去掉代理执行：
  `env -u https_proxy -u http_proxy -u HTTPS_PROXY -u HTTP_PROXY -u ALL_PROXY -u all_proxy git push -u origin main`
- **推送被拒绝（rejected / fetch first）？**
  远程仓库里已有文件（例如建库时勾选了 README）。先执行 `git pull --rebase origin main` 再推送。
- **以后想改成私有仓库？**
  在仓库页面 **Settings → General → Danger Zone → Change visibility** 中切换，不需要重新上传。
- **数据库和照片为什么没上传？**
  `data/travel.db` 与 `data/uploads/` 属于本地运行数据，已在 `.gitignore` 中排除；首次启动 `node server.mjs` 会自动建库并导入 `data/seed.mjs` 的初始数据。

## 本次上传结果

- 仓库：<https://github.com/cd-06/shiwei>
- 分支：`main`
- 首次提交：`123576b` — `feat: 初始化拾味山河旅行地图项目`
- 上传文件：128 个（`README.md`、`server.mjs`、`public/`、`data/`、`docs/`、`scripts/`、`start.bat` 等），仓库体积约 50MB，最大的单个文件是 `public/data/pois.geojson`（5MB）
- 服务入口：`start.bat` 或 `npm start`（需要 Node.js 24+），浏览器访问 <http://localhost:4173>
