# 从 OSS 发布问小达桌面更新

桌面端从 `https://tdcunchu.oss-cn-beijing.aliyuncs.com/td-agent/desktop/latest.json` 检查正式版本，从同一目录的版本子目录下载安装包。这里的清单是本项目自定义协议，不是 Tauri updater 的 `latest.json`。macOS 下载后支持自动替换原位置的应用并重新启动；Windows 继续使用系统安装器。这是应用整包更新，不是前端热更新。

## 首次接入

先发布并让用户安装一次包含 OSS 更新逻辑的版本。仍指向原 GitHub 仓库的旧客户端无法通过修改 OSS 文件自动迁移。此前仅会打开 DMG 的 macOS 客户端，也需手动升级一次到包含自动安装流程的版本，之后才支持自动替换。

客户端只需要 HTTPS 读取权限，不配置 AccessKey。为 `td-agent/desktop/` 内的安装包和 JSON 配置匿名可读，上传凭证只保留在发布者本机或 CI。无需开放桶列表或匿名写入。下载由 Rust 发起，无需浏览器 CORS 配置。

`latest.json` 设置 `Content-Type: application/json` 和 `Cache-Control: no-cache`，避免长缓存延迟更新。若以后使用 CDN，还需在发布清单后刷新清单缓存。

## 每次发布

1. 运行 `pnpm release`，统一升级版本号，例如从 `1.0.0` 到 `1.0.1`。正式更新只接收纯数字版本；测试版、夜间版和带 build metadata 的版本不进入此渠道。
2. 提交后运行已有桌面打包流水线。`Package 问小达` 产出 macOS 与 Windows 安装包；`Build & Release` 还包括 Linux。macOS 沿用现有签名、公证配置。等待所有本次计划发布的平台成功。
3. 将本次同一个构建的安装包收集到 `.temp/desktop-installers/`，可以有子目录。保留带版本和架构的原文件名，例如 `问小达_1.0.1_aarch64.dmg`、`问小达_1.0.1_x64-setup.exe`。不要混入其他版本。
4. 生成校验值、版本归档清单和线上清单：

```bash
node scripts/prepare-desktop-release.mjs .temp/desktop-installers .temp/desktop-release
```

脚本读取项目当前版本，对每个安装包计算 SHA-256，输出 `.temp/desktop-release/1.0.1/` 和 `.temp/desktop-release/latest.json`。已经生成过的同版本目录会拒绝覆盖，避免意外改写发布内容。

macOS 更新器挂载 DMG 时没有交互输入。许可协议随应用放在 `Contents/Resources/INSTALLER-LICENSE.txt`，不能改成挂载时弹窗，否则会出现 `hdiutil: attach canceled`。GitHub 正式打包会验证无交互挂载和协议原文。本地打包时，在仓库根目录对每个 DMG 运行 `bash scripts/verify-macos-update-dmg.sh <DMG路径>`，通过后再上传。

5. 配置好发布者自己的 ossutil 后，先上传版本目录。下面命令在项目根目录用 Bash 或 zsh 执行，版本号改为本次版本。循环中任何一个文件上传失败都会中止，不更新线上清单。

```bash
(
  set -e
  version=1.0.1
  for file in ".temp/desktop-release/$version/"*; do
    ossutil cp "$file" "oss://tdcunchu/td-agent/desktop/$version/${file##*/}"
  done
  ossutil cp .temp/desktop-release/latest.json \
    oss://tdcunchu/td-agent/desktop/latest.json \
    -f --meta 'Content-Type:application/json#Cache-Control:no-cache'
)
```

以上 `--meta` 使用 ossutil 1.x 的元数据语法。若安装 ossutil 2.x，请按其 `cp --help` 使用对应的 Content-Type 与 Cache-Control 参数。版本目录不要覆盖发布过的安装包；修复包必须升新版本。清单最后上传，避免客户端先发现版本再遇到文件不存在。

6. 打开一台已安装较旧 OSS 版本的客户端，检查更新、下载并完成安装，重启确认版本号。也可先检查清单读取是否成功：

```bash
curl --fail --silent --show-error https://tdcunchu.oss-cn-beijing.aliyuncs.com/td-agent/desktop/latest.json
```

## 清单协议

```json
{
  "schemaVersion": 1,
  "version": "1.0.1",
  "publishedAt": "2026-11-30T04:00:00Z",
  "assets": [
    {
      "platform": "macos",
      "arch": "arm64",
      "name": "问小达_1.0.1_aarch64.dmg",
      "sha256": "由脚本根据真实安装包生成的64位十六进制校验值"
    }
  ]
}
```

`platform` 支持 `macos`、`windows`、`linux`，`arch` 支持 `x64`、`arm64`，macOS 另支持 `universal`。清单列出的文件必须事先上传到 `desktop/<version>/<name>`。客户端按系统和架构筛选，同平台内继续沿用现有安装包格式优先级。缺少某平台的文件时，该平台没有可用更新。

元数据或网络错误会报告检查失败；不会回退到 GitHub，也不会把解析失败当成已是最新。下载包及已缓存安装包均检查 SHA-256，校验失败不会标为可安装。SHA-256 用于校验文件完整性，信任来源仍是 OSS 的 HTTPS 和发布权限，不能代替系统代码签名。

每个版本保存自己的 `manifest.json`，用于显示该安装版本的发布时间。需要停止分发有问题的版本时，将 `latest.json` 恢复成旧版本的 `manifest.json`，尚未下载的客户端会停止收到问题版本；已经升级的客户端不会自动降级，应发布更高版本修复。

自动更新开关沿用现有设置，默认关闭。开启后后台检查、下载，完全退出时安装；macOS 在退出后替换应用且不主动重新打开，Windows 仍需完成系统安装。本文不涉及模型、插件或内核运行时的更新。

## 客户端交互

“帮助 → 检查更新”和“关于 → 检查更新”可手动检查，macOS 也可从应用原生菜单进入。检查中、已是最新版本、检查失败可重试、新版本可下载、下载进度、校验失败可重试和已下载可安装分别展示；网络错误不会显示为已是最新版。

开启“自动更新”后，主窗口在设置读取完成时和每 10 分钟检查一次。发现更新显示通知及导航栏入口，同一版本本次运行只通知一次；下载完成原通知更新为可安装。关闭弹窗不取消后台下载。“自动更新”默认关闭，保持用户现有选择；关闭后仍可手动检查并更新。夜间版渠道不安装正式版更新。

安装前保存工作：macOS 点击“安装并重启”后，先只读挂载并验证 DMG，把新版应用暂存到原应用同一磁盘，再停止各档案服务并退出。安装辅助进程从保留完整签名结构的应用副本启动，等待原应用及 Electron 进程退出后，原子交换新旧应用并重新启动；交换后的校验或系统启动交接失败会交换回旧版。安装日志保存在应用数据目录的 `updates/macos-install.log`，安装失败的暂存目录保留在应用旁边，便于恢复。系统接受启动请求不代表应用全部业务已就绪，不承诺启动后运行故障的自动回滚。

安装包仍使用相同的 DMG 和 OSS 清单，无需增加 OSS 依赖。应用标识、目标版本和 SHA-256 必须匹配；当前应用与更新应用必须通过同一 Developer ID 团队的签名及 Gatekeeper 校验。未签名包、签名团队变化、降级、预发布版本均拒绝自动安装。发布后不要覆盖同版本文件，应升新版本。

应用必须从已安装的 `.app` 运行，且应用所在文件夹可写；DMG、App Translocation 和无权限目录会在退出前提示，原应用保持不变。标准账户可将应用安装到 `~/Applications`，不会自动提权或绕过系统检查。会话、设置及内核运行目录不参与应用替换。

Windows 仍需完成安装向导；界面不将“已打开安装包”当成“已安装成功”。自动更新开启且有待安装包时，完全退出才触发安装，关闭窗口驻留后台不等于退出。
