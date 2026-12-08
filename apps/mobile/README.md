# Magic Resume 助手 · Expo Android MVP

任务编号 **EXPO-01**。Android 简历助手，严格使用 Expo managed workflow（React Native + Expo Router），
不包含手写原生 Android/Kotlin 源码，也未使用 Capacitor/WebView 包壳。

它复用网页端的 `POST /api/assistant` 契约：
`{ connection, context, targets, instruction, jobDescription, previousDraft } → { draft }`。
模型调用仍由自建的 Magic Resume Web 服务完成，手机端不直接请求模型服务商，也不把 API Key 打进安装包。

## 功能（MVP）

- 设置 Web 服务 Base URL、模型服务商、模型名、API Key（Expo SecureStore）。
- 从 JSON 文件导入网页端导出的简历；本地持久化（AsyncStorage）；可载入合成示例简历。
- 列表切换当前简历；助手对话基于当前简历。
- 勾选修改范围：个人优势、单个项目、单段工作经历；只有勾选内容会发送给模型。
- 自然语言指令 + 可选岗位 JD；服务端返回草稿；卡片展示每处修改、可对照原文。
- 多轮追改（上一版草稿作为基线）、澄清选项、应用并保存、另存岗位副本、一次撤销。
- 预览草稿快照；导出 JSON / Markdown（系统分享）；PDF 由设备打印引擎生成，可预览或分享。
- 窄屏原生 UI、安全区、键盘避让。

## 目录

```
apps/mobile/
  app.json                  # Expo 配置，Android package=com.magicresume.assistant
  src/app/(tabs)/           # 简历 / 助手 / 设置
  src/app/preview.tsx       # 预览与导出
  src/core/                 # 纯 TypeScript 契约（可单测，无 RN 依赖）
  src/state/                # 本地存储、简历与设置状态
  src/services/             # 文件导出 / 系统分享
```

`src/core` 是网页 `src/lib/assistant/*` 的移植：`types`、`text`、`contract`、`resume`、`export`、`api`。
协议改动时请同步两处。

## 安装与运行

要求：Node.js 20+、Android SDK、JDK 17、一个 Android 模拟器或真机。

```bash
cd apps/mobile
npm install

# 类型检查与核心单测
npm run typecheck
npm test

# 打包 JS（验证 Metro 能完整编译）
npm run export

# 本机原生构建并安装到已启动的模拟器（Expo 自动 prebuild，不手写 android/）
npm run android:native
```

启动模拟器（AVD 名按本机实际情况替换）：

```bash
export ANDROID_HOME=$HOME/Library/Android/sdk
$ANDROID_HOME/emulator/emulator -avd Pixel_9_Pro_XL -no-snapshot-save -no-audio
```

同一命令可直接指定设备：

```bash
npx expo run:android --device emulator-5554
```

### Web 服务地址

“设置”页填写已运行的 Magic Resume Web 站地址，例如：

- Android 模拟器访问电脑本机服务：`http://10.0.2.2:5173`
- 真机访问电脑：`http://<电脑局域网 IP>:5173`（手机与电脑同一网络）
- 生产：`https://<你的域名>`

应用不会自动使用 `localhost`；`10.0.2.2` 只是 Android 模拟器到宿主机的固定映射，需自行填写。

### 模型配置

在“设置”中选择服务商（DeepSeek / OpenAI / Gemini / Anthropic / Qwen / Doubao），填写模型名与 API Key。
API Key 保存在 `expo-secure-store`，不进入 AsyncStorage、源码或 APK；Base URL 可留空使用服务商默认地址。

### 无真实模型的本地联调

用假服务验证完整链路（不会调用模型，也不会保存任何数据）：

```bash
npm run mock          # http://0.0.0.0:8787/api/assistant
```

然后在应用“设置”里填 Web Base URL `http://10.0.2.2:8787`、任意模型名和任意非空 API Key，
即可在模拟器里走通“选简历 → 勾选范围 → 生成草稿 → 应用/撤销 → 预览 → 导出”。

## EAS preview APK

需要 Expo 账号并登录（`npx eas login`）。`eas.json` 已包含 `preview` profile（APK）：

```bash
cd apps/mobile
npx eas-cli@latest init          # 首次：生成 projectId 写入 app.json
npx eas-cli@latest build -p android --profile preview
```

APK 下载链接由 EAS 构建完成后给出。

## 未完成 / 已知限制

- PDF 使用设备本地打印引擎 + 简化的 A4 HTML，与网页端主题模板不是同一版式；网页端 `/generate-pdf`
  服务接收的是浏览器 DOM 片段，移动端没有等价 DOM，因此未接该服务。
- 未实现云端同步 / 账号；简历只在本机。网页与手机之间通过 JSON 文件手动迁移。
- 未实现网页端全部模板、证书/出版物的完整编辑；只读预览 + 三字段应用。
- 未做真机键盘、分享菜单、安全区的完整真机回归（模拟器已验收）。
- 对话记录不持久化；草稿仅存在当前会话内存中。应用/撤销持久化简历本体。
- EAS APK 需用户自己的 Expo 账号；本机优先验证 `expo run:android` 调试安装包。
