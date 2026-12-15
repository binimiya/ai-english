# ai英语

一个面向英语学习者的 AI 学习工具：拍照拍单词、导入作文、AI 批改与翻译、间隔重复复习、多端云同步。支持网页端、Windows 桌面端（Electron）和 Android App（Capacitor）。

## 功能

- **拍照背单词**：拍照/截图识别单词，自动抓取释义、音标、发音、例句，自动归类
- **间隔重复复习**：记忆曲线安排每日复习任务，支持认识/模糊/忘记反馈
- **作文导入与批改**：导入英文作文，AI 翻译、提炼好词好句与万能句型
- **自然语音朗读**：集成 Edge TTS 神经音色（Aria / Jenny / Ava / Guy 等），支持音色选择与试听
- **多端云同步**：基于 Supabase，登录后作文、复习计划、词库、共享合集自动同步
- **自动更新**：手机端检测新版本自动下载 APK；电脑端拉取网页增量包热更新
- **AI 助手**：内置英语学习问答与写作辅助

## 技术栈

- 前端：React 19 + TypeScript + Vite + Tailwind CSS
- 本地存储：Dexie（IndexedDB）
- 云端：Supabase（Auth / Postgres + RLS / Storage）
- 桌面端：Electron 打包，内置本地查词 / 发音 / AI 代理
- 移动端：Capacitor 打包 Android APK
- 本地代理：`server/proxy.ts`（免费词典、发音、Edge TTS、AI 接口转发）

## 本地开发

```bash
npm install
npm run dev        # 启动开发服务器（默认 http://localhost:5173）
npm run build      # 构建网页产物到 dist/
```

### 环境变量

复制 `.env.example` 为 `.env.local` 并填写：

```
VITE_SUPABASE_URL=你的 Supabase 项目地址
VITE_SUPABASE_ANON_KEY=你的 Supabase anon key
SUPABASE_SERVICE_ROLE_KEY=服务端密钥（仅发布脚本使用，切勿提交或暴露到前端）
```

云端表结构初始化脚本位于 `supabase/`：

- `schema.sql`：核心表与 RLS 策略（`essays / plans / packs / feedback` 位于 `api` schema）
- `owner-lock.sql`：站主权限与反馈箱
- `shared_packs.sql`：共享合集
- `updates_bucket.sql`：自动更新 Storage 桶

## 打包发布

```bash
npm run cap:apk            # 构建并打包 Android APK（输出到 release/）
node scripts/build-electron.mjs   # 打包 Windows 桌面版
node scripts/publish-update.mjs "更新说明"   # 上传更新包并刷新 latest.json
```

## 目录结构

```
src/            前端源码（pages / components / lib / db）
server/         本地开发代理（查词、发音、Edge TTS、AI）
electron/       桌面端外壳与更新逻辑
android/        Capacitor Android 原生工程
supabase/       数据库初始化 SQL
scripts/        打包、发布、托盘与守护脚本
public/         静态资源
```

## 说明

- 查词、发音、导入依赖本地代理，需在电脑端运行 `npm run dev` 或使用打包后的桌面版；纯静态部署仅支持查看与复习。
- 项目中的站主邮箱与 Supabase 配置仅为个人部署使用，自行部署时请替换为你的账号与项目配置。
- 安卓安装包为调试签名，如需上架应用商店请自行配置正式签名。
