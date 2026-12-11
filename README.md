# luci-app-wolplus（网络唤醒++）

<br>中文 | [English](README_en.md)

一款更方便的 **OpenWrt 网络唤醒（Wake on LAN）** 插件 —— 在 LuCI 后台管理待唤醒设备，并支持开启独立的免登录唤醒端口，随时通过手机或浏览器一键开机。

> 🤖 **OpenWrt 24.10 / 25.12 适配及独立端口唤醒功能由 AI 辅助完成**（ucode 后端 + 新版 LuCI JS 前端）。

## 🙏 致谢与来源

本项目改编自 **[@sundaqiang](https://github.com/sundaqiang/openwrt-packages/tree/master/luci-app-wolplus)** 的 `luci-app-wolplus`，在原版基础上适配 **OpenWrt 24.10 / 25.12**（新版 LuCI JS/ucode 架构），并新增了带独立密码保护的免登录唤醒端口服务。

原版采用 Apache-2.0 授权，本项目**沿用同一协议**，并保留原作者署名。

## ✨ 特性

- 🖥️ **双 Tab 清爽布局** —— LuCI 原生顶部双标签页，分离「设备列表」与「独立端口访问」配置
- 🔍 **主机管理与 MAC 补全** —— 增删改、拖动排序、从局域网主机表自动补全 MAC、指定发包网卡、一键唤醒、**纯手动按需查询设备在线状态**（绝不自动后台轮询）
- 🌐 **独立端口免登 OpenWrt 唤醒** —— 独立 `procd` 托管的轻量 `uhttpd` 服务，不修改主 LuCI 配置；独立页面仅允许「查看已配置主机 + 一键唤醒 + 手动查询设备在线状态」，增删改保留在 LuCI；支持手机端响应式布局、深色模式与中英文切换
- 🔐 **独立访问密码与安全防护**：
  - 密码使用 `/dev/urandom` 随机盐 + `openssl` SHA-512 慢哈希（`$6$`）存储于 `/etc/config/wolplus`（自动收紧为 `0600` 权限，绝不存储或回显明文），恒定时间比对防时序攻击
  - 登录后签发 256 位随机 Session Cookie（`HttpOnly; SameSite=Strict`）与会话级 CSRF Token；支持自定义会话有效期（1 / 5 / 15 / 30 分钟、1 / 6 小时，默认 5 分钟）与一键清除全部会话
  - 内置 IP 级防暴力破解限流（10 分钟内连续输错 5 次锁定 10 分钟）
  - 服务默认关闭、未设置密码拒绝启动，支持「仅局域网（推荐）」与「全部接口（0.0.0.0）」监听范围切换
- 📦 **同时支持 `.apk` 与 `.ipk`** —— 纯脚本 + JS（`LUCI_PKGARCH:=all`，全平台通用），内置 GitHub Actions 自动编译 OpenWrt 25.12 `.apk` 与 24.10 `.ipk`
- 🌏 **中英文界面** —— 自带完整中文翻译

## 📦 安装

### 方式一：通过 GitHub Actions 自动编译 `.apk` / `.ipk`（推荐）

仓库已内置 [build.yml](.github/workflows/build.yml)，推送代码到 GitHub 或在 **Actions** 页面手动点击 **Run workflow**，会自动使用官方 SDK 同时编译：
- **OpenWrt 25.12**：`luci-app-wolplus-*.apk` 与 `luci-i18n-wolplus-zh-cn-*.apk`
- **OpenWrt 24.10**：`luci-app-wolplus_*.ipk` 与 `luci-i18n-wolplus-zh-cn_*.ipk`

本插件为 `all` 架构，生成的包适用于 x86_64、ARM、MIPS 等所有架构的对应 OpenWrt 版本。

将编译产物上传到路由器 `/tmp/` 后安装：

```bash
# OpenWrt 25.12 (apk)
apk add --allow-untrusted /tmp/luci-app-wolplus-*.apk /tmp/luci-i18n-wolplus-zh-cn-*.apk

# OpenWrt 24.10 (opkg)
opkg install /tmp/luci-app-wolplus_*.ipk /tmp/luci-i18n-wolplus-zh-cn_*.ipk
```

### 方式二：在 OpenWrt 源码或 SDK 中本地编译

在 OpenWrt 源码或 SDK 根目录执行：

```bash
# 1. 进入 package 目录，克隆插件
cd package
git clone https://github.com/sakura-builder1/luci-app-wolplus.git

# 2. 回到根目录
cd ..

# 3. 更新并安装 feeds（首次编译需要）
./scripts/feeds update -a && ./scripts/feeds install luci-base

# 4. 仅编译本插件（会自动同时编译中文语言包）
make package/luci-app-wolplus/compile V=s
```

编译产物位于 `bin/packages/<架构>/base/`（25.12 为 `.apk`，24.10 为 `.ipk`）。

### 方式三：集成进固件

```bash
make menuconfig
```

进入：

```
LuCI
  └── Applications
        └── <M> luci-app-wolplus
```

> 💡 依赖会自动带上：`luci-base` `etherwake` `rpcd` `ucode` `ucode-mod-fs` `ucode-mod-uci` `uhttpd` `openssl-util`

## 🚀 使用说明

1. 安装后打开 OpenWrt 后台 **服务 → 网络唤醒++（Wake on LAN +）**（若菜单未立即出现，可刷新浏览器或 SSH 执行 `/etc/init.d/rpcd restart`）。
2. 在 **设备列表** 标签页中添加待唤醒的主机（名称、MAC 地址、网络接口）并点击 **保存并应用**。
3. 如需免登录 OpenWrt 使用独立端口：
   - 切换到 **独立端口访问** 标签页；
   - 设置至少 6 位的 **独立访问密码** 并确认，勾选 **启用独立端口**，按需调整监听端口（默认 `8099`）、监听范围（默认仅局域网）与会话有效期（默认 `5 分钟`）；
   - 点击 **保存并应用**，状态变为 **运行中** 后即可直接点击页面显示的局域网地址（如 `http://192.168.1.1:8099`）访问唤醒页。
   - > 💡 独立端口采用轻量 HTTP 服务，适合内网使用；如需从公网访问，建议配合 Nginx / Caddy / Lucky / Cloudflare Tunnel 等反向代理提供 HTTPS 加密，或通过 WireGuard / Tailscale 接入内网。

## 🔧 兼容性

| OpenWrt 版本 | 包格式 | 状态 |
|---|---|---|
| 25.12 | `.apk` | ✅ 已适配并支持自动构建 |
| 24.10 | `.ipk` | ✅ 已适配并测试 |
| 23.05 | `.ipk` | ⚠️ 需旧版 LuCI（Lua/CBI）|

## 📄 License

Apache-2.0

沿用原版协议。原作者 [@sundaqiang](https://github.com/sundaqiang/openwrt-packages)。
