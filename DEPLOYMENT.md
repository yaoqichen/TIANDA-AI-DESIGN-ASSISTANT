# 天达 V3 · Windows 部署

## 给使用者

将 `release/Tianda-Setup-0.3.0.exe` 复制到 Windows 10/11 的 64 位电脑，双击安装。无需安装 Python、Node.js 或 Blender。

1. 启动桌面的“天达AI设计助手”。
2. 在“软件设置”中填入具有相应模型权限与额度的 OpenAI API 密钥，选择出图质量并保存。
3. 点击“检查已保存的连接”。此检查只验证模型可见性，不产生图片；实际生成仍可能受到额度、网络或内容限制。
4. 填写房间信息、文字需求或上传 PNG/JPEG/WebP 参考图，生成设计概要。
5. 手动点击生成图片，随后点击“放大查看 / 标注修改”进入图片工作台；也可导入已有图片。
6. 在工作台选择局部修正、风格色调或房间 3D。每次生成保留一个新版本，可从任意历史版本继续修改。
7. 使用“下载 PNG”保存当前版本，详细操作见 `STUDIO_GUIDE.md`。

软件界面在本机运行，模型请求需要联网，API 费用由所配置账户承担。高质量通常比草稿质量耗时、费用更高。关闭软件时未完成的请求可能已由远端处理并计费；超时后不要连续点击重试。

密钥不会放入安装包。设置使用 Windows 当前账户加密，保存在 `%APPDATA%/tianda-ai-design-assistant/settings.json`，不能把这个文件直接复制到其他账户使用。每台电脑首次配置自己的密钥。卸载保留设置；需要彻底移除时，先关闭软件，再删除该应用自己的配置文件夹。

安装包尚未进行商业代码签名，Windows 可能提示未知发布者。仅使用可信来源提供的安装包，并可核对同目录的 SHA-256 文件。

本版本输出前期沟通概念图。尺寸、门窗位置、承重结构及通道应人工复核；换模型不能保证施工精度。V3 工作台图片、版本和已保存标注保存在本机应用数据目录的 `studio/projects.sqlite3`，重启或升级后可继续使用。V1/V2 运行中的表单和图片仍需先下载，再导入 V3。

## 常见问题

- 无法启动：重新启动软件；查看应用配置目录下的 `backend.log`。后台仅绑定本机地址，自动选择端口。
- 密钥无效：重新输入并保存；ChatGPT 订阅与 API 额度不是同一项。
- 模型无权限：检查 API 组织验证、项目权限与额度。
- 网络超时：检查到模型服务的网络连通性，先检查账户用量再重试。
- 图片分析失败：重新上传清晰图片。正式版不会用模拟方案掩盖分析失败。
- 不同电脑：安装包面向 Windows x64，不是 macOS、Linux 或原生 Windows ARM 安装包。

## 开发与可重复构建

构建机器需要 Node.js/npm 和 Python 3.13。首次安装构建工具需要网络。

```powershell
npm.cmd run dist:win
```

构建脚本在 `.build-venv` 建立独立 Python 环境，构建 Next.js 静态页面，通过 PyInstaller 打包 Python 后端，再通过 Electron Builder 生成 NSIS 安装包。

如 Electron 官方二进制下载受网络影响，可先运行 `.build-venv/Scripts/python.exe scripts/download-electron.py`，从镜像分段下载并按 npm 包内的官方 SHA-256 清单校验。构建工具镜像可通过当前终端的 `ELECTRON_BUILDER_BINARIES_MIRROR` 设置；不要关闭 TLS 或校验。

只打包 `desktop/` 和已冻结的后端与静态页面，不打包 `backend/.env`、源项目资料、开发虚拟环境或客户文件。桌面界面与 API 使用同一动态本机端口；每次启动生成独立会话令牌。软件不运行 Next.js 开发服务器。

```powershell
.build-venv/Scripts/python.exe -m unittest discover -s backend/tests -v
npm.cmd run lint
```

真实接口测试会产生费用，仅在准备好测试时运行：

```powershell
.build-venv/Scripts/python.exe scripts/live-smoke.py
```

它从开发目录 `backend/.env` 读取密钥，运行一次文字方案、一次出图和一次参考图风格转换，结果保存在不参与打包的 `test-results/`。

包内启动测试支持 `--smoke-test`，在独立临时用户目录中运行，不使用生产密钥；结果路径由 `TIANDA_SMOKE_OUTPUT` 指定。

桌面发行默认模型为 `gpt-image-2.5-sunburst`，默认质量 `high`，图片格式 PNG。文本设计与图像理解使用 `gpt-4o-mini`。不自动重试计费请求。
