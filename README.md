<div align="center">

<h1>最近会话 · dsh-recent-sessions</h1>

<p><strong>跨工作区直达最近活动的会话，不再逐个翻找折叠目录</strong></p>
<p>跨工作区聚合 · 活跃优先置顶 · 紧凑单行 · 原生右键菜单 · 纯前端零侵入</p>

<p>
  <a href="https://github.com/hys2015/dsh-recent-sessions/releases/tag/v0.1.1"><img alt="version" src="https://img.shields.io/badge/version-0.1.1-4D6BFE?style=flat-square"></a>
  <img alt="DSH compatibility" src="https://img.shields.io/badge/DSH-%3E%3D0.3.0--rc.2-4D6BFE?style=flat-square">
  <img alt="pure frontend zero disk" src="https://img.shields.io/badge/%E6%9E%B6%E6%9E%84-%E7%BA%AF%E5%89%8D%E7%AB%AF%E9%9B%B6%E8%90%BD%E7%9B%98-4D6BFE?style=flat-square">
  <img alt="zero token injection" src="https://img.shields.io/badge/Token%20%E6%B3%A8%E5%85%A5-0%20%E5%BC%80%E9%94%80-2ea043?style=flat-square">
  <a href="LICENSE"><img alt="license" src="https://img.shields.io/badge/license-MIT-green?style=flat-square"></a>
  <a href="https://github.com/hys2015/dsh-recent-sessions/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/hys2015/dsh-recent-sessions?style=flat-square&color=4D6BFE"></a>
</p>

<p>
  <a href="#快速安装">快速安装</a> ·
  <a href="#为什么选它">为什么选它</a> ·
  <a href="#排序规则与界面适配">排序规则与界面适配</a> ·
  <a href="#60-秒上手">60 秒上手</a> ·
  <a href="#功能详解">功能详解</a> ·
  <a href="#常见问题">常见问题</a>
</p>

</div>

在多个工作区之间并行切换时，待审批或仍在跑任务的会话很容易藏进折叠的工作区目录里。
**最近会话** 在 DeepSeek Harness 左侧边栏的「工作区」正上方新增一个跨工作区的置顶区域，自动把待交互、运行中和最近活动的会话聚合到一起，点一下就直达对应对话。

```text
① 跨工作区汇总           →   ② 活跃会话置顶           →   ③ 一键直达会话            →   ④ 无缝滚动交接
自动过滤草稿/归档/子代理      待交互 > 运行中 > 最近时间     复用原生右键菜单与键盘操作     滑走本区后工作区无缝贴顶
```

## 快速安装

要求：DSH `>=0.3.0-rc.2 <0.4.0-0 || >=0.4.0-rc.1 <0.5.0-0`（在 DSH `0.3.0-rc.4` / `0.4.0-rc.1` 桌面端实测验证）。纯 JS 零编译依赖，无需构建授权。

**方式一：图形化安装（桌面应用 / Web 设置页，推荐）**

打开 `设置 → 插件 → 添加插件`，填入固定版本（已验证 `0.1.1`）：

```text
github:hys2015/dsh-recent-sessions#v0.1.1
```

**方式二：命令行安装**

```sh
# 桌面端（DeepSeek Harness Desktop）
dsh plugin --profile desktop add github:hys2015/dsh-recent-sessions#v0.1.1

# Web 端（dsh web）
dsh plugin --profile web add github:hys2015/dsh-recent-sessions#v0.1.1
```

<details>
<summary>更多安装方式（跟随 main 最新版 / 本地源码开发安装）</summary>

跟随 `main` 最新提交：

```text
github:hys2015/dsh-recent-sessions
```

本地目录开发安装（推荐 `link:` 实时映射源码变更，也可使用 `file:` 快照安装）：

```sh
dsh plugin --profile desktop add "link:<本仓库路径>"
# 或
dsh plugin --profile desktop add "file:<本仓库路径>"
```

发行说明与历史版本见 [Releases](https://github.com/hys2015/dsh-recent-sessions/releases)。

</details>

> [!TIP]
> **安装后 2 步生效**
> 1. **重载插件**：重启 DeepSeek Harness，或在「设置 → 插件」确认启用后重载（让宿主加载 `dsh.client`）。
> 2. **展开左侧栏查看**：展开左侧工作区栏，即可在「工作区」标题栏正上方看到「最近会话」。**DS Bot** 界面没有原生工作区侧栏，插件会自动休眠，切回原生界面后自动恢复。

## 为什么选它

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>跨工作区一屏掌握</h3>
      <p>直接汇总所有工作区及未分组的顶层会话，不再需要逐个展开文件夹回忆刚才聊到哪个项目；自动过滤空白草稿、已归档、子代理与旁路会话。</p>
    </td>
    <td width="50%" valign="top">
      <h3>活跃优先，待交互绝不漏看</h3>
      <p>默认把等待审批、计划确认、提问的会话置顶，其次是正在运行或有运行中子代理的会话，同层按最近活动时间倒序；也可一键切回「仅按时间」。</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>默认紧凑单行，可按需切双行</h3>
      <p>默认 32px 单行高密度呈现状态点、标题、弱化工作区短标签与相对时间，窄栏自动隐去工作区标签保标题可读；可在设置里切换为「双行含工作区」。</p>
    </td>
    <td width="50%" valign="top">
      <h3>完整复用原生右键菜单</h3>
      <p>无缝接入 DSH 原生会话上下文菜单，重命名、置顶、归档、分支、标记已读/未读、复制 ID 等常用操作在「最近会话」里照样直接用。</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>贴合原生滚动与侧栏折叠动画</h3>
      <p>挂载在原生 <code>.regionArea</code> 顶部并保留 <code>.scrollArea</code> 滚轮交接：向下滚先滑走「最近会话」，「工作区」贴顶后无缝接管滚动；侧栏收起时自动卸载不干扰图标栏。</p>
    </td>
    <td width="50%" valign="top">
      <h3>纯前端零侵入，零 Token 注入</h3>
      <p>不注册后端路由、不读写磁盘文件、不调用 <code>sessions.retain()</code> 激活冷会话，平时 <strong>0 token 开销</strong>；仅在浏览器 <code>localStorage</code> 保存 UI 偏好。</p>
    </td>
  </tr>
</table>

**适合这样的你**：同时打开多个项目并行跑 agent 的开发者；经常错过某个后台会话审批提示的人；希望用最小垂直空间直达近期对话的 **DeepSeek Harness** 用户。

## 排序规则与界面适配

### 默认排序层级（活跃优先）

| 优先级 | 归入条件 | 展示提示 |
| --- | --- | --- |
| **第 1 层** | 等待交互（`approval` 审批 / `plan-review` 计划确认 / `question` 提问） | 高亮状态点与待处理短标签 |
| **第 2 层** | 会话运行中，或存在运行中的子代理 | 旋转指示器（子代理运行态归并到父会话） |
| **第 3 层** | 其余会话（含未读完成 / 失败提示） | 按最近活动时间（`updatedAt`）倒序 |

在「最近会话」标题栏右侧点击 `⚙` 可随时切换为 **仅按时间**（全部会话直接按 `updatedAt` 倒序）。

### 界面形态与兼容行为

| 界面状态 | 插件行为 |
| --- | --- |
| **标准展开侧边栏** | 挂载在 `[data-slot="sidebar.workspaces"]` 正上方，随滚动流平滑滑走后把滚动权交给「工作区」 |
| **较窄侧边栏** | 单行模式下自动隐藏弱化工作区短标签，优先保证会话标题完整可读 |
| **折叠为 56px 图标栏** | 未检测到 `[data-sidebar-scrollport]` 时自动卸载挂载节点，不影响图标栏与折叠动画 |
| **折叠「最近会话」区域** | 收起列表节省空间；若此时仍有待交互或运行中会话，标题旁自动显示数量徽标 |
| **处于插件 / 定时任务面板** | 点击任意最近会话（或按 `Enter` / `Space`）仍可跨工作区直接切回对应对话 |
| **DS Bot 界面** | 未检测到原生 `[data-sidebar-workspace-header]` 时自动休眠，切回标准工作区模式即刻恢复 |

## 60 秒上手

1. **安装并重载**：按上方 [快速安装](#快速安装) 装好插件并重启 DeepSeek Harness。
2. **一屏直达**：展开左侧栏，在「工作区」正上方即可看到「最近会话」；点击任意条目，或聚焦后按 `Enter` / `Space`，即可跨工作区跳转到该会话。
3. **展开与折叠**：默认展示前 5 条，点底部的 **展开更多 / 收起** 每次增减 5 条；点击「最近会话」标题栏可整块折叠/展开。
4. **自定义显示**：点击标题栏右侧 `⚙` 按钮，按习惯调整排序方式（活跃优先 / 仅按时间）、行密度（紧凑单行 / 双行含工作区）与默认条数（5 / 8 / 12）。

## 功能详解

- **跨工作区聚合与过滤**：直接读取宿主根标准 hooks（`useSessions`、`useWorkspaces`、`useSessionStatus`、`usePanelInfo`、`useContextMenu`），汇总全部工作区及未分组顶层会话，自动排除空白草稿、已归档会话、子代理与旁路会话，并将子代理运行态归并到对应父会话。
- **状态提示与时间刷新**：突出显示待审批 / 计划确认 / 提问与运行态，每 60 秒自动刷新相对时间文案。
- **两种行密度**：默认 **紧凑单行**（32px 高，状态指示 + 标题 + 工作区短标签 + 相对时间）；也可切换为 **双行含工作区**，在空间充裕时更完整地呈现来源工作区。
- **数量控制与折叠徽标**：默认展示 5 条（可设 5 / 8 / 12），支持每次步进 5 条展开/收起；折叠整块时若仍有待交互或运行中会话，标题旁实时显示数量徽标。
- **跳转与原生右键菜单**：调用 `ctx.uiWorkspace.openSession(sessionId)` 跨工作区打开会话（支持点击与键盘 `Enter` / `Space`）；右键复用原生菜单完成重命名、置顶、归档、分支、已读/未读与复制 ID。
- **零侵入挂载**：通过官方 `shell.overlay` 挂入无渲染桥接组件，将界面 Portal 到插入 `.regionArea` 顶部的 `<div data-dsh-recent-sessions="mount">`，与宿主样式和崩溃隔离机制原生融合。

## 数据隐私与兼容性

### 数据与隐私

- **纯前端零落盘**：不注册后端路由、不读写磁盘文件、不修改任何会话数据、不在列表渲染时调用 `sessions.retain()` 激活冷会话。
- **本地偏好**：仅在浏览器 `localStorage`（键名 `dsh-recent-sessions:prefs:v1`）记录排序方式、行密度、默认数量与折叠状态。
- **零后台开销**：不注册 agent 工具、不注入系统提示词、不发任何外网请求、无遥测，**0 token 开销**。

### 兼容矩阵

| 项目 | 支持范围 / 说明 |
| --- | --- |
| DSH 版本 | `>=0.3.0-rc.2 <0.4.0-0 || >=0.4.0-rc.1 <0.5.0-0`（在 `0.3.0-rc.4` / `0.4.0-rc.1` 实测验证） |
| 运行端 | DeepSeek Harness Desktop（桌面端）、`dsh web`（Web 端） |
| 界面模式 | DSH 原生工作区侧边栏（DS Bot 模式下自动休眠） |
| 安装形态 | 纯 JS Bundle，无 `postinstall` / 原生编译依赖 |

### 已知限制

- **DS Bot 界面不显示**：DS Bot 模式接管并替换了原生工作区侧边栏（无 `[data-sidebar-workspace-header]`），插件会自动休眠以保持零冲突。
- **图标栏收起态不显示**：左侧边栏折叠为 56px 图标栏时自动卸载挂载节点，展开侧栏后恢复。
- **不包含空白草稿与已归档会话**：为避免干扰视线，空白草稿、已归档、子代理与旁路会话不会出现在「最近会话」列表中。

## 常见问题

**安装后左侧「工作区」上方没有出现「最近会话」怎么办？**
请先在「设置 → 插件」确认已启用 `dsh-recent-sessions`，然后重启 DeepSeek Harness（宿主启动时读取 `dsh.client`），并确保左侧栏处于展开状态且当前为 DSH 原生工作区界面（而非 DS Bot 界面）。

**为什么切到 DS Bot 界面后看不到「最近会话」？**
DS Bot 界面不使用原生的 `[data-sidebar-workspace-header]` 工作区侧栏，插件侦测不到挂载点时会自动休眠，避免破坏界面布局；切回标准工作区模式会自动恢复。

**在「最近会话」里能直接归档、置顶或重命名会话吗？**
可以。直接右键点击任意会话条目，会弹出 DSH 原生会话上下文菜单，支持重命名、置顶、归档、分支、标记已读/未读和复制 ID。

**显示数量多的时候会卡顿或提前加载所有冷会话吗？**
不会。插件只读取宿主已在内存中的会话摘要与状态快照，不会在列表渲染时调用 `sessions.retain()` 激活冷会话，只有在你点击某条会话时才交给宿主打开。

**怎么改回纯按时间排序或切换双行布局？**
点击「最近会话」标题栏右侧的 `⚙` 按钮，即可切换「活跃优先 / 仅按时间」「紧凑单行 / 双行含工作区」以及默认展示条数（5 / 8 / 12），偏好会自动保存在本地 `localStorage`。

## 开发与测试

```sh
npm test
# 等价于 node --test test/client.test.js
```

| 路径 | 内容 |
| --- | --- |
| `index.js` | 宿主半区入口（纯前端插件，仅提供占位生命周期注册） |
| `client.js` | 客户端半区：桥接 `shell.overlay`、Portal 挂载、排序/筛选、偏好持久化、原生右键菜单与样式 |
| `cordis.patch.yml` | DSH Bundle 补丁配置 |
| `test/client.test.js` | 10 项测试：偏好归一化、工作区索引、子代理运行态归并、活跃优先排序、过滤与相对时间等纯逻辑与注册校验 |

## 版本记录

- **0.1.1** 适配 DSH 0.4.0-rc.1（兼容 0.4 工作区 `environments` 目录回退），并新增系列化插件图标 `icon.svg`。
- **0.1.0** 首个公开版本：跨工作区「最近会话」聚合区域、活跃优先/按时间排序、紧凑单行/双行密度、5/8/12 条数配置与展开收起、折叠角标、原生右键菜单、`shell.overlay` 零侵入挂载与自动休眠。

## 参与贡献

如果你用起来顺手，欢迎点个 ⭐ Star；遇到问题或有改进想法，欢迎提 Issue / PR。

## 许可

MIT

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
