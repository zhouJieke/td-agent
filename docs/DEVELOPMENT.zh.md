# 开发

[English](<./DEVELOPMENT.md>) · [中文](<./DEVELOPMENT.zh.md>) · [README](<../README.md>)

Tauri 2 + React 19：前端位于 [`apps/desktop/src/`](<../apps/desktop/src/>)，Rust 后端位于 [`apps/desktop/src-tauri/`](<../apps/desktop/src-tauri/>)，插件位于 [`packages/`](<../packages/>)。最低支持内核：`0.3.0-alpha.1`，随包下载跟随最新稳定内核；桌面运行时改用 Electron 内核。更早内核不再支持，旧兼容日志只记录历史，不构成当前支持承诺；本轮范围见[当前兼容记录](<../packages/builtin-plugin-tauri/docs/compatibility-0.3.0-alpha.1.md>)。

修改前先读 [AGENTS.md](<../AGENTS.md>) 与[路由规范](<./specs/devlopment.md>)。禁止查看受限归档目录，插件改动期间禁止执行构建。

Apple Silicon Mac 的托管内核直接从 `https://ethan-zmj.oss-cn-beijing.aliyuncs.com/deepseek-harness-pkg-macos-arm64.zip` 下载，并要求相邻的 `.zip.sha256` 校验文件。架构按本机芯片识别，x64 桌面程序通过 Rosetta 运行时也使用 ARM64 内核与托管 Node。校验值用于区分每次发布，包括同版本替换；校验文件缺失或无效时停止安装。此固定地址只提供当前构建，不提供远端历史版本下载；内核版本必须与 `apps/desktop/src-tauri/resources/manifest.jsonc` 的 `engines.dsh.recommend` 一致，升级版本时需同步更新 ZIP、校验文件和推荐版本。其他平台继续使用既有 GitHub 来源。

## 环境要求

| 工具 | 要求 / 来源 |
| --- | --- |
| Node.js | 托管运行时要求 `22.22.0+`，CI 使用 Node 22.x（[清单](<../apps/desktop/src-tauri/resources/manifest.jsonc>)、[CI 配置](<../.github/actions/setup-node-pnpm/action.yml>)） |
| pnpm | `11.7.0`，由 [package.json](<../package.json>) 固定 |
| Rust | `1.93+`，推荐当前 stable；本地修补的[通知 crate](<../apps/desktop/src-tauri/vendor/tauri-plugin-notifications/Cargo.toml#L14>) 声明了该最低版本。 |

| 平台 | 编译工具链 |
| --- | --- |
| Windows | MSVC C++ 构建工具与 WebView2 |
| macOS | Xcode 16+、Swift 6；通知后端不能仅靠 Command Line Tools 编译（[Cargo.toml](<../apps/desktop/src-tauri/Cargo.toml#L46-L48>)） |
| Linux | WebKit2GTK 4.1 开发库；CI 安装 `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf`（[CI](<../.github/workflows/ci.yml>)） |

macOS 运行时最低版本为 12+，Web 界面需要 Safari 17.4+ 能力。Linux 运行问题的处理见[在线文档](https://dshtauri.mintlify.site)。

## 开发命令

在仓库根目录执行：

| 命令 | 用途 |
| --- | --- |
| `pnpm install` | 安装工作区依赖 |
| `pnpm dev` | 仅启动 Vite 前端 |
| `pnpm dev:plugins` | 监听插件；修改时复用已有 watcher |
| `pnpm tauri dev` | 调试桌面端；通过 `beforeDevCommand` 启动 Vite |
| `pnpm dev:desktop` | 插件监听与桌面组合命令；`&` 行为取决于 shell |
| `pnpm typecheck` | 前端 TypeScript 检查 |
| `pnpm lint` | ESLint |

跨平台开发建议分别在两个终端运行插件 watcher 与 `pnpm tauri dev`。

`pnpm typecheck` 通过 `tsconfig.typecheck.json` 检查工作区包源码，因此全新检出后只需 `pnpm install`，不依赖生成的声明文件或插件 watcher。构建和运行时仍通过包 exports 解析；CI 会单独构建共享包并验证其产物入口。

**构建保护：** [AGENTS.md](<../AGENTS.md>) 禁止在插件改动期间执行构建。`pnpm build:plugins`、`pnpm build`、`pnpm build:debug`、`pnpm tauri build` 仅用于明确的产物准备 / 发布；`pnpm build` 还会触发插件 prebuild。

## 第三方插件成品包与升级

GenUI、Chinese Thinking、NanmiCoder Agent Teams、DSH IM、Inner Browser Use 和 Univer Office 均使用 `https://tdcunchu.oss-cn-beijing.aliyuncs.com/agent/` 下已编译的 npm `.tgz`，地址统一配置在 `pnpm-workspace.yaml` 的 `catalogs.plugins`。依赖安装时下载，桌面打包时将插件和生产依赖一起放进安装包，用户运行时不再下载，无需拉取插件源码或重新编译。Windows、macOS、Linux 使用同一份 `.tgz`，原生可选依赖由各平台自行安装，成品包不要夹带开发机器的 `node_modules`。

Better Sidebar 保持原来的可选 npm 预设，包名和按内核选择版本的规则配置在 `apps/desktop/src-tauri/resources/manifest.jsonc`：内核 `^0.1.7-rc.1` 对应插件 `^0.21.1`，内核 `^0.2.0-rc.1` 对应 `latest`。用户选择安装时从 npm 下载，保留正常的版本更新检测。固定 OSS tarball 来源不向 npm 探测新版本。

升级时先上传包含编译产物的新版本包，使用带版本号的新地址，保留旧文件且不覆盖同名对象；同时修改对应 catalog 地址，以及 `apps/desktop/src-tauri/resources/manifest.jsonc` 中插件的版本和内核兼容声明，然后执行：

```bash
pnpm install --no-frozen-lockfile --ignore-scripts
```

提交这两份配置及更新后的 `pnpm-lock.yaml`。锁文件记录内置插件包的 SHA-512 校验值，CI 使用 `--frozen-lockfile`；打包前后会核对实际包版本与清单，版本不一致或未声明支持推荐内核时直接失败。内置插件更新随下一版桌面安装包交付，单独上传 OSS 不会更新已安装应用；回退时一起还原上述三份文件。成品包内容与升级约定详见[资源指南](<../apps/desktop/src-tauri/resources/README.md#dsh-im-from-oss>)。

## 验证

[package.json](<../package.json>) 中的测试脚本对应以下显式非 watch 命令（[测试规范](<./specs/testing.md>)）：

| 脚本 | 直接执行命令 |
| --- | --- |
| `test` | `node node_modules/vitest/vitest.mjs run` |
| `test:unit` | `node node_modules/vitest/vitest.mjs run --project unit` |
| `test:e2e:desktop:heavy` | `node node_modules/vitest/vitest.mjs run --project desktop-heavy` |
| `test:e2e:desktop` | `node node_modules/vitest/vitest.mjs run --project desktop` |

E2E 需要已准备好的夹具与运行时，桌面测试还需要 Debug 二进制。请遵循[插件测试指南](<./specs/plugin.test.md>)与[桌面测试指南](<./specs/desktop.test.md>)；不要仅为验证文档或插件修改触发构建。

Rust 检查（仓库根目录）：

```bash
cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml --locked
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --all-features --locked
```

文档修改使用 `git diff --check`。测试数据必须隔离，不能使用真实用户档案。

## 聊天跟随的减弱动效

桌面端启动时对兼容的托管聊天包施加`apps/desktop/src-tauri/src/service/patch/` 滚动跟随补丁（[#1114](https://github.com/dsh-tauri/deepseek-harness-desktop/issues/1114)）：聊天和进程组的跟随滚动在 DSH 文档根节点存在 `data-reduce-motion` 或系统开启 `prefers-reduced-motion: reduce` 时，通过原有 `jump` 即时落位并取消正在进行的平滑滚动。常规启动、早启动与 `--patch-core` 均覆盖；缺文件或上游锚点变化时记录日志并跳过，不修改未知版本。

该属性由部署方设置；本补丁不默认禁用动画，不注入 CSS，也不实现 `?reduce-motion=0` 或浏览器记忆。官方页面没有该属性且系统未要求减弱时，原有平滑行为保持不变。部署方应在 **DSH 页面 / 帧** 内设置；临时验证可在对应控制台执行 `document.documentElement.setAttribute('data-reduce-motion', '')`。属性值为 `0` 或 `false` 仍表示存在；恢复用 `document.documentElement.removeAttribute('data-reduce-motion')`，且系统偏好也必须关闭。手动设置不跨刷新保存，下一次跟随调用才读取新状态。

回归测试对比原版与生产替换体；Rust 测试执行真实 `apply_at` 文件产物上的同一套 JavaScript 契约。它们验证逻辑，不代表 M5 / 多屏 GPU 实测，也不覆盖完整浏览器分页界面；性能结论仍需同设备前后对照。

## 聊天跟随锚定

[#1187](https://github.com/dsh-tauri/deepseek-harness-desktop/issues/1187) 报告 macOS WKWebView 里滚动与指针移动慢半拍，同一页面在 Chrome 正常。兼容聊天包用 `[data-conversation-scroll]:has(.EvIC1a_root[data-chat-following-tail])` 决定 `overflow-anchor: none`，跟随期间滚动容器内每次节点移除都会让 WebKit 对整棵会话子树重做选择器匹配。桌面端 `apps/desktop/src-tauri/src/service/patch/` 锚点补丁在 `ScrollFollow.bind` / `setFollowing` 里把跟随意图镜像到外层 `[data-conversation-scroll]`，规则换成普通属性选择器。同一滚动容器可能有多个跟随实例（主会话、过程分组），属性由仍在前台跟随的实例共同决定，只在结果变化时写；解绑时按剩余实例重算。最佳努力、幂等、锚点缺失跳过与上文一致；回归测试对原版与补丁后的类跑同一套镜像契约。

## 运行时隔离

| 模式 | Harness 数据 | Store | 默认回环端口 |
| --- | --- | --- | --- |
| Debug | `~/.dsh.dev` | `.store.dev.dat` | `3081` |
| Release | `~/.dsh` | `.store.dat` | `3080` |

- Debug 的运行时、内核与依赖位于 `<AppData>/dev/`；日志为 `<AppData>/dev/logs/dsh-web.dev.log`。
- Debug 忽略继承的 `DSH_HOME`，固定使用 `~/.dsh.dev`，不迁移正式版数据或修改生产 CLI PATH。
- 正式版数据目录由**用户级 `DSH_HOME`** 决定（未设置时是 `~/.dsh`）。Windows 安装器可直接设置该变量；三个平台的「设置 → 数据目录」都能复制数据、校验副本、把旧目录改名保底并改写变量；回滚会用该改名目录还原到原位置。
- 该变量的持久化方式按平台不同：Windows 写 `HKCU\Environment`；macOS 写 `~/Library/LaunchAgents/dsh-tauri.env.plist`，由 LaunchAgent 在登录时重放 `launchctl setenv`（plist 自带的 `EnvironmentVariables` 键到不了 Finder/Dock 启动的应用）；Linux 写 `~/.config/environment.d/dsh-tauri.conf` 与 `~/.profile` 里的标记块。由 launchd 或显示管理器启动的 GUI 应用不继承登录 shell 的环境，因此应用启动时还会自己从磁盘回读一次该变量。
- 端口可配置，占用时可能回退；不保证并行启动时始终使用上述值。
- 档案隔离的是配置，不是操作系统权限。

## 发布参考

- [内置插件与资源指南](<../apps/desktop/src-tauri/resources/README.md#built-in-internal-plugins>) — 注册与随包资源
- [macOS 工作流](<../.github/workflows/build-macos.yml>)与[发布工作流](<../.github/workflows/release.yml>) — Developer ID 签名、公证与 CI Secrets
- [资源清单](<../apps/desktop/src-tauri/resources/manifest.jsonc>) — 运行时版本、插件清单与预设兼容规则
