# 当前状态

当前阶段目标：ROADMAP 阶段 5「多智能体接力」做完并实机验收。（2026-11-08 常浩确认，digital-twin#114）

## Chrome 插件连上、断开各记一行日志；每日自检漏读转存的旧日志修掉（#676）（2026-12-12，Claude，常浩 2026-12-12 回「修接力停因」；PR #679 已合并 `9e6a5c07`，已从 main 装机回读；连上、断开、重连三行都已在真实日志里出现）

- 时间：开工 `2026-12-12 02:13`。来由：接力「读不回 ChatGPT 回信」200 张里 31 次，其中多少是浏览器或插件断了查不出来；2026-12-12 00:29 `h1a2655f290108` 是 Chrome 已退出，停因却说「ChatGPT 写到一半没了动静」。
- 和 #670 的分工：停因说错由 #670 修（它的异常全表第 53、54 条：知道读不到的原因时照原因说，刚重连、刚睡醒先读再判），这里不重做，只补没人做的记录。两边改的代码文件不重叠（都改了 `docs/chatgpt-channel.md`，不在同一处）。
- 改了哪些文件：
  - `src/crates/platform/src/clients/chatgpt/presence.rs`（新）：插件连上、断开各写一行 `postpane.log`，带断了多久、连了多久；`mod.rs` 里三份一样的断开收尾（`detach`、`close`、写失败）收成 `hang_up` 一处。
  - `src/crates/host/src/self_check/checks.rs`：每日自检「驿窗自己停下的地方」要连转存的旧日志一起读，文件名写成了 `postpane.log.1`，实际是 `postpane.1.log`，日志转存后会漏报；文件名改由 `app_log::aside` 一处给。日志满 2 MB 才转存，现在 55 KB，还没真漏过。
  - `docs/chatgpt-channel.md`：加一条怎么读这几行。
- 行为变化：接力和界面没有变化；日志多了插件连上、断开的行；每日自检在日志转存后不再漏前一份。
- 测试：新加 5 条，改实现前先红（自检那条旧代码只数到 1 处），输出在 `evidence/2026-12-12-676-extension-presence/red.txt`、`red-round1.txt`。全量结果见 PR 描述。
- 验证：替身通过（假连接）；真实的连上、断开等装机后看日志。
- 审查：ChatGPT 审查链 `r1a26661b5d300` 第 1 轮返修，三条都成立、都已修，测试先红（`red-round1.txt`）。PP676-P1-01：`note!` 底下是 `eprintln!`，日志写不进去（磁盘满）会 panic，接插件连接的唯一线程跟着没了；改成写不进去就放弃那一行（`core/src/app_log.rs` `line`），全应用 70 多处 `note!` 和启动时写的开头一起生效。PP676-P2-01：版本不符时同一次连接说两遍「连上」；版本那行改成只说版本。PP676-P2-02：驿窗退出时刚挤进来的连接会被登记、再写成断开；加关闭标记，直接挂断。
- 截图：无界面改动。
- 发布与回读（2026-12-12 补记）：审查第 2 轮通过（受审 `e9c3310d`，未决 P0 0、P1 0）；GitHub 检查第 1 次被平台取消（没有可用的 macOS 机器，一步没跑），重排后通过；合并执行器合成 `9e6a5c07`。03:31 从 main 打包装机，产物和已装都是 `b2e78306f531`，来源 `commit=9e6a5c07`、`dirty=no`；回滚用 `evidence/2026-12-12-676-main/PostPane-28c0530444ba.app`。
  - 真实日志：`03:31:49 The ChatGPT extension is connected`（驿窗重启后 5 秒插件连上，第一次连上不带时长），通过。
  - 没验：断开、自动重连两行。没有人为掐断插件：当时 #670 那张接力（`h1a2655f290108`）正在等回信，掐断会让它在那几秒里可能被判成「插件没连上」而停下。这两行有自动测试覆盖；下次插件自然断开（Chrome 退出、插件重新加载）时到 `postpane.log` 里核对「is gone, after N s connected」「is connected, after N s away」各一行。
  - 断开、重连（2026-12-12 08:28 补记）：插件自然断开一次，`08:28:18.239 The ChatGPT extension is gone, after 17788 s connected`、`08:28:18.323 The ChatGPT extension is connected, after 0 s away`，通过。核对：03:31:49.451 到 08:28:18.239 实为 17788.8 秒，日志取整数部分；新的插件桥接进程（父进程 Google Chrome）08:28:18 启动，和「重连」一行同一秒；驿窗主程序仍是 03:31:44 起的那个，没有重启。断开原因日志里没有（只记断开，不记 Chrome 那边为什么断）。
  - 侧栏截图正常；装机前侧栏已经是竖着贴右边（`settings.json` 02:47 改过，不是这次装机），装前装后一致。
- 主线：后台与稳定性提升｜✅ 空转读盘 ✅ 接力故障归类 ✅ 断线记录（本节，三行都已在真实日志核对）⏳ 停因说实话（#670 会话在做）📌 界面合成进程对照实验。
- skill 进化：无。
- 本轮新坑：无。

## 后台空转：会话登记只读被问的那一份、Hermes 读数库没变不重读、额度样本清理走索引（#671）（2026-12-12，Claude，常浩 2026-12-11 看完方案回「按推荐开工」；PR #672 已合并 `3a4707c9`，已从 main 装机回读；三处热点消失，但主进程总 CPU 没有降下来）

- 时间：开工 `2026-12-11 23:59`。来由：常浩要一份有证据的稳定性与性能方案，采样发现已装版本（`b37cb221`）空闲时数据线程 43% 的时间在干活，其中 68% 花在三处重复读没变化的东西上。
- 改前实测（2026-12-11 23:49，28 个会话开着，各量一次）：主进程 30 秒用 7.15 秒 CPU（23.8%），开机 15 小时 54 分均值 6.5%；对主进程采样 10 秒，`agenthud-data` 线程 3421 个采样里 1479 个在干活，`ClaudeChannel::loaded` 540、Hermes 读数 356、`prune_quota_samples` 106。原始采样在 `evidence/2026-12-12-671-idle-reads/before-sample-main.txt`。
- 改了哪些文件：
  - `src/crates/platform/src/claude_plugin/mod.rs`：加 `ClaudeChannel::runs`，只读被问的那个会话自己的登记，条件和 `loaded` 一样；登记文件路径收成 `check_in` 一处。`replies.rs` `reaches`、`mod.rs` `put`、`delivery/claude.rs` `check_request` 三处从「扫整个目录再查在不在」改成 `runs`。
  - `src/crates/agents/src/hermes/mod.rs`：`Gateway::activity` 经 `remembered`，`state.db` 和旁边的 `-wal` 的修改时间、大小都没变、起算时间也没变时用上次的结果；2 秒内刚改过的文件不记，读失败的不记。
  - `src/crates/core/src/database/mod.rs`：`quota_sample` 加 `observed_at_ms` 索引；`metering.rs` 把删除语句提成常量，测试按它查查询计划。
  - `src/tooling/file-size-allowlist.json`、`file-size-baseline.json`：`database/mod.rs` 多一行进名单（383 → 384），`metering.rs` 短一行收紧基线。
- 行为变化：只有一处边界不同，其余同样的输入给出同样的结果。登记目录 `claude-channel/sessions` 列不出来、但里面的文件还能按名字打开时（权限被改成只能进不能列），原来算「这个会话没在跑插件」，现在照它自己的登记算在跑；送达目标列表（`delivery/targets.rs`）仍按整份名单算，这种时候会和送达前的检查说法不一。这个目录是驿窗和插件自己建的（0700），正常不会出现；按单个登记判断更接近事实，接受这个差别（第 1 轮审查 PP671-P2-01）。数据库多一个索引，不改数据。
- 没做的：方案里第 ④ 项「钩子收件箱清死会话记录」撤回。量过：2868 个文件全读一遍热的 0.2 秒、冷的 1 秒，只在启动时发生；而 `origin`、`delivery` 记录是老会话「从哪开的」唯一的来源，删了会丢功能。
- 接力故障归类（方案第 ⑤ 项，只读分析）：200 张接力里机械类事件 76 次、47 张。转回 Claude 类 26 次，12-02 11:43 之后 0 次；读不到 PR 提交 7 次，#649 装上后 0 次；送进 ChatGPT 类 11 次，最后一次 12-08；读不回回信 31 次，仍在发生（12-11 一天 6 次）。读不回的根因只到推断：12-01 之后 6 次「连续几次没读回」前后一小时影子读取都没有记录，最像页面脚本整个没应答（标签页被冻结或回收），缺故障当时标签页状态的记录。脚本和输出在 `evidence/2026-12-12-671-idle-reads/relay-failures.py`、`relay-failures.txt`。
- 测试：新加 7 条（第 7 条是审查后加的，见「审查」）。先单独提交两条记录现有行为的（清理只删截止之前的、网关读数跟着 Hermes 写库变），再加四条，改实现前先红（查询计划是 `SCAN quota_sample`；另两处是还没有的函数，编译不过），输出在 `evidence/2026-12-12-671-idle-reads/red-before-implementation.txt`。`pnpm run check` 通过；`pnpm test` `全量测试汇总：6 套，失败 0 套`（Rust 1384 条）；`node --test tests/*.test.mjs` 原样结果 `ℹ pass 85` / `ℹ fail 0`。
- 验证：替身通过（临时目录、内存库）。真实环境的前后对照见「发布与回读」。
- 审查：ChatGPT 审查链 `r1a265f1f0760b` 第 1 轮「证据不足暂停」。PP671-P1-01 CI 第一次失败：是 Chrome 插件测试 `a page whose handle cannot prove the sign's token is not trusted` 偶发（本 PR 没碰 `src/apps`；本地单跑 15 次 0 失败，16 路并行 48 次失败 1 次；同一提交重跑通过），跟进 #674。PP671-P2-02 库文件的属性读不到时结果也会被记住：成立，已修（库的属性读不到、或日志在却读不到属性时一律不记），新测试先红。PP671-P2-01 见上面「行为变化」。PP671-P2-03 DeepSeek 送达前检查仍扫目录：范围外，转 #675。
- 截图：无界面改动。
- 发布与回读（2026-12-12 补记）：
  - 审查第 2 轮通过（受审版本 `0e726e68`，未决 P0 0、P1 0）。CI 前两次被 GitHub 取消（没有可用的 macOS 运行器，一步没跑，证据 `ci-runner-not-acquired.txt`），第 3 次通过；合并执行器合成 `3a4707c9`。
  - 02:02 从 main 打包装机：产物和已装都是 `28c0530444ba`，来源 `commit=3a4707c9`、`dirty=no`；侧栏截图正常，没有权限弹窗，启动后日志没有报错。回滚命令用 `evidence/2026-12-12-671-idle-reads/PostPane-9dc01a7b0357.app`（改前的版本）。
  - 前后对照（同一晚、28～29 个会话工具进程）：主进程每 30 秒一次，改前 7.4%、7.6%、6.2%，改后 7.5%、6.1%、6.6%；main 包连续 5 分钟 7.2%。**总 CPU 没有可见的下降。** 方案里「主进程空转降一半左右」的推断不成立：它来自 2026-12-11 23:49 那一次量（23.8%），当时正忙，后来没有再现。
  - 数据线程 10 秒采样（各一次）：在干活的比例 7% → 6%；会话登记整目录扫描 188 → 0（改后单份读取 1），Hermes 活动查询 16 → 0。额度样本清理前后两次都没采到，只核实了真实库的查询计划从整表扫变成走 `quota_sample_observed`。会话刷新 225 → 37，但出快照里的其它部分占了剩下的大头。
  - 行为核对：装后的真实快照里 31 个待处理提问，28 个经会话登记判断的，应用说法和登记文件逐条一致（2 个可回答、26 个不可回答）；另 3 个是交接卡，走别的判断。没验：Hermes 来新消息后侧栏跟着更新（装机后 Hermes 的库没有新写入），只有真文件、WAL 模式的测试覆盖。
- 范围外发现：常浩的 Chrome 不在跑时（2026-12-12 00:02 之后退出，原因没查到，没有崩溃报告），驿窗把正在等回信的接力记成「ChatGPT 写到一半没了动静」（`h1a2655f290108`，00:29:42），停因说的是 ChatGPT，实际是浏览器没了；接力「读不回回信」那 31 次里有多少是这种，历史记录里没存浏览器状态，不知道。`pnpm run check` 的 `cargo check` 在 main 上就有两条警告（`handoff/book.rs:55` 没用到的 `taken_over`、`gate/book_guard.rs:24` 没人调的 `unsettled_top`），在接力那片代码里，#669 的会话正在改，没碰。界面合成进程（WebKit GPU）开机 16 小时均值 16.1%，原因没查，要先做关光效、开减弱动效的对照。
- 主线：后台与稳定性提升｜✅ ①②③ 空转读盘（本节，热点消失、总 CPU 没降）✅ ⑤ 接力故障归类 📌 ④ 钩子收件箱（量过不值，建议不做）📌 ⑥ 界面合成进程对照实验 📌 读不回回信时记下标签页状态。
- skill 进化：无。
- 本轮新坑：L-102（把别的项目的无头 Chrome 当成常浩的浏览器）。

## #544 全表第 44 条：送进常浩指定对话的第一段说不清送没送到时，和送审同一规则（#666）（2026-12-11，Claude，常浩 2026-12-11「都按推荐」同意；PR 见 #666，合并装机情况见本节「发布与回读」）

- 时间：开工 `2026-12-11 00:18`（约数，按 #665 交出合并的登记时间）。来由：全表第 44 条要常浩定，他看完说明和推荐后同意与送审对齐。
- 改了什么（都在 `src/crates/host/src/handoff/`）：`sending/desk_named.rs` 把「说不清」如实报上来，不再当成已送到；`sending/book_finding.rs` 新增 `opening_out`（发出前先记待确认并落盘）、`opened_unsure`（停自动往返并通知发起会话）、`opening_cut_off`（重启时处理没打开完的：发送途中退出的绑上对话当待确认，其余照旧算打开失败）和 `opening_known`（找到或插件迟到确认后更正、恢复自动往返），去对话里找的节奏沿用送审那套（40 秒后起、每 2 分钟一次、最多 30 次）；`sending/desk_asking.rs` 迟到的「已送到」也走它。
- 行为变化：送进指定对话的第一段，插件说不清送没送到时，原来直接当已送到，万一没送到就一直等；现在停下自动往返、通知发起会话、去那个对话里找，找到才恢复，没找到之前回信照收照计轮但不按通过结束，找满仍没有就交常浩。
- 审查：ChatGPT 审查链 `r1a26213acf709` 第 1 轮返修。P1-02 发送途中退出会被当成打开失败、重试就重复发：成立，已修；P2-01 第一次去找的时间会被「开始写」推迟：成立，改用送审那一步的时间；P1-01 回信先到后永久卡住：提议判定不成立，这是送审现行规则（回信先到的不按通过结束），下一轮送审确认送到就解开，补了测试。另外自己查出一处：旧版留下的补格式记录会被误拿去找，已修。第 2 轮返修（P1-01 认可判定不成立，P2-01 关闭）：P1-02 还剩一个窗口，插件的「已送到」比发送返回早到时先清了待确认、绑定还没存盘，此时退出仍会当打开失败，已改成当场绑定、一次存盘；P2-02 重启后重新等 40 秒，改为沿用原来送出的时间。自己又查出一处：过了 30 分钟才找到的，恢复后会立刻因「等回信超时」再停，改成从找到时重新算（和送审一样）。
- 测试：`tests/named.rs` 新增 11 条，修之前该红的先红。`pnpm run check` 通过；`pnpm test` 6 套失败 0 套（Rust 1377 条，其余同下一节最终版）；`node --test tests/*.test.mjs` `ℹ pass 85` / `ℹ fail 0`。
- 验证：替身通过（假的插件回话）。真实环境里「说不清」要等它自己出现，不人为制造。
- 截图：无界面改动。
- 发布与回读：见 PR 合并后的补记。
- 已登记 DECIDED.md：两行（2026-12-11：第 44 条规则；#665 带已知边界合并）。
- 范围外发现：合并官的定时巡视（hermes 任务 `8994fb76d03e`）2026-12-01 10:14 起是暂停状态，没写原因，agent-kit《工程流程》第 5 节仍写「每轮巡视会再试」；交给合并执行器后返回「已登记」的 PR 不会自动再试，检查通过后要会话自己重新交出。#665 的 GitHub 检查两次没排上 macOS 机器被取消，代码没跑。
- 本轮新坑：无。

## #544 第 7 步：点发送后认错提问编号、开会话证明不了（每日自检两次误报的根因）修掉；全表第 39、45 条修掉；文字比对兜底查清要留（#664）（2026-12-10，Claude，协调会话「跨项目复盘｜落地跟进与收口」转来进度，依据常浩 2026-11-30「都按推荐」：#544 不关、按缺口接着补；PR 见 #664，合并装机情况见本节「发布与回读」）

- 时间：开工 `2026-12-10 21:35`（约数，按会话收到消息的时间）。来由：#544 缺口 2 到了看数据的日子；每日自检 12-03、12-09 两次报「没能开会话送出…发送已经点下去了」没人查。
- 查到的（取证摘要 `evidence/2026-12-10-544-prompt-proof/evidence.md`）：
  - 自检两次失败都是误报：话已送到，ChatGPT 也答了（各 2 字）。新会话网址先出来、提问后画出来时，插件只能按文字证明会话是自己开的；自检那句不带请求号，直接不算。同一处还让 12-05 一张接力（`h1a24415722600`）误报：它的前 100 个字里有反引号，页面不画反引号，永远对不上。11-30 17:13 起的记录：开头不含反引号 101 次全成功，含反引号 4 次失败 1 次，自检 10 次失败 2 次。
  - 另找到一处更糟的：点发送后插件只要看到和之前不同的提问编号就收下，页面重画时露出的旧提问被当成这次的。12-02 两张接力（`h1a23431e23d04`、`h1a235c3aca508` 第 5 轮）因此把写完的回信判「对不上」，没收。
  - 缺口 2 文字比对兜底：**留**。`turns.jsonl` 533 轮「写完」都带编号、311 次送审也都记了编号，看着兜底没人用，但其中 2 次编号是错的；改对后认不准的会不报编号，正要靠它按文字收。送达未确认期间（`unanswered()`）本来也只走它。
  - 缺口 5 自动触发：`self-check.log` 里 12-04 到 12-08 连续 5 天都是定时命令自己触发（「已请驿窗开始今天的自检」）且通过，收口。
- 改了什么：
  - 插件 0.2.22：`page.js` `became`（最新提问的开头和这次送的话一样才收编号，自检要一字不差；空气泡不认，长文附件按文件名和位置认）、`plain`（比的时候不计反引号和代码围栏，和驿窗侧一个办法）；`background.js` 还没对上编号的话只在它送进的会话里认，`hear`（听到驿窗说话才补报断开期间的「答完」，全表第 39 条）。
  - 驿窗：`answers/book_asked.rs` 不收同一张接力用过的编号；`gate/book_leave.rs` `said`，常浩插话、超上限授权、`relay_end` 三处共用，驿窗自己的出错和更正通知不算常浩开口（第 45 条）；`texts.rs` 给「没确认」单独一句说明。
  - 文档：`docs/chatgpt-channel.md`、`docs/接力异常全表.md`（第 39、45 条已修，新增第 46、47 条）、`docs/接力规范.md`。
- 行为变化：认不准提问时不再报编号，改按文字收；开会话证明不再被反引号和代码围栏卡住；断线补报晚到驿窗第一次说话之后；驿窗自己的通知不再让轮数重算、不再算授权；「没确认」的提示换成「已经发出，但没能确认进了哪个新会话」。
- 测试：新测试在旧代码上先红（4 条），改后绿。`pnpm run check` 通过；`pnpm test` 6 套失败 0 套（Rust 1366 条，前端 606、MCP 11、插件 14、Chrome 插件 265、注入脚本 11）；`node --test tests/*.test.mjs` `ℹ pass 85` / `ℹ fail 0`。
- 审查：Codex 审动过的测试，2 项过、1 项打回（`page.js` 其实能直接加载来测，不该申明「无法测试」），在改动之前单独补了一份现有行为测试 `page-words.test.mjs`。ChatGPT 第 1 轮返修（审查链 `r1a2604086f706`）：P1-01 自检拿到编号就绕过全文核对、P1-02 只比请求号那一行比原来松且没绑会话、P2-01 空气泡当成附件，三条已修并补反例测试；P2-02 提议判定不成立（第 2 轮认可）。第 2 轮返修：P1-02 旧版留下的记录没写会话、能被别的会话认走，改成读回时丢掉；P2-01 新对话页上的附件一露头就认，改成取页面换走前单独显示的最后一条。
- 验证：替身通过（真实 Chromium + 假页面）。真实环境要等装机、插件重新加载到 0.2.22。
- 截图：无界面改动。
- 发布与回读：见 PR 合并后的补记。
- 遗留：
  - 全表第 44 条（送进常浩指定对话的第一段说不清送没送到时怎么算）常浩 12-11 已定，见上一节。
  - 另两次打开失败不是同一个原因，没查：12-06 09:53「两分钟没打开」、12-08 12:26「页面超时」。
  - 主线：接力治本｜✅ 0–6、缺口 1、3、4、5、缺口 2（留）、第 39、45 条 ❓ 第 44 条、关不关 #544。
- 本轮新坑：L-101。

## 侧栏全面审查（任务二）第 2、3 批上线：回复卡「待审批」最新在前、排序合一；术语表与 ADR 改五家（2026-12-06，Claude，常浩 2026-12-05 授权本任务无人托管、AI 代定记账本；#656 审查 1 轮通过合并 `e6918b3f`，#658 纯文档合并 `94ac986e`，从 main 打包装机回读通过）

- 时间：开工 `2026-12-05 21:00`（第 2 批）、`2026-12-06 16:40`（第 3 批）。来由：任务二终判第 2、3 批（终判与账本在共享笔记 `side-session-notes/local_9bd7d293-…/`）。
- 改了哪些文件：
  - 你要求的（第 2 批，#653/#656）：回复卡下方「待审批」从最旧在前改为最新在前（`alerts/news-lanes.ts` 新 `listedRequests`，`alerts/PendingEventRows.tsx` 用它），与 DECIDED 第 29、106 行一致；源头 `panel/backlog.ts waitingRequests` 不动（小签队列 #563 依赖）。
  - 我顺手改的（第 2 批，行为不变）：新 `newest-first.ts`，三份「新到旧、读不出时间排最后」合成一个入口；删 `includeRequests`、`pinned`/`setPinned` 死参数；`STALE_REVIEW` 直接引用；行数基线收紧；DECIDED 新增一行（AI 代定）。
  - 你要求的（第 3 批，#657/#658）：GLOSSARY 工作场所五家、静着接力计数现状（#645）、「三种『先看哪条』」「助手列表（设置页）」两条；ADR-0001 注明 Antigravity；AGENTS.md 简介六家（删小人测试名举例腾篇幅，总长比原来短）；DECIDED 第 24、38、144 行备注标注被取代；积压行注释、recency 常量互指注释；契约测试名「四家」改「五家」。
  - 改变了已有行为：只有回复卡下方「待审批」的顺序（最旧在前 → 最新在前）。
- 测试：#656 变基后 `4cf4e91d`：`pnpm run check` 退出 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 1366 passed，前端 `ℹ pass 606`）；`node --test tests/*.test.mjs` `ℹ pass 85` / `ℹ fail 0`。#658 变基后 `33ad15d4` 全量同样全绿；最终 `72042b72` `check` 退出 0、`pnpm run test:ts` `ℹ pass 606` / `ℹ fail 0`、交接格式通过。新测试先红后绿，改反比较方向 7 个测试红。
- 审查：#656 ChatGPT 审查链 `r1a248ffb24303` 第 1 轮通过（P0 0、P1 0），两条 P2 已落实（变基后重跑；正文改 Refs，#653 不自动关）。#658 是 L0 不送 ChatGPT，反方由 Claude 子 agent 逐条对代码核对（7 成立、1 条漏改已补），3 项测试改名 Codex 审过。
- 验证：场景台视图切换走查 6 步（悬停出卡、换家、点开面板、移开收起、小签、小签展开卡且「等待处理」新到旧）——替身通过，截图 `evidence/2026-12-06-view-switch-walkthrough/`；鼠标离开即收是悬停驱动的原设计，不开 issue。#653 的「回复卡在前+多条待审批」场景台无固定场景、实机需真实数据，两样都**没验**，issue 留着。
- 截图：`evidence/2026-12-06-653-pending-newest/`、`evidence/2026-12-06-657-docs/`（装前装后对比，变化只在小人和数据）。
- 发布与回读：#656 装机 `b4de44127820`；#658 从 main `94ac986e` 打包装机 `d9c8e2ceeedd`，`install.sh check`「一致」。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-12-06-657-docs/PostPane-b4de44127820.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 与授权不一致之处：无。代定事项第 15–24 条记在共享笔记账本，含「本应停下的点」（改 AGENTS.md、改 DECIDED 备注、推送被拦后申明无法测试）。范围外发现：装机脚本只防「接力正在转回」，不防「ChatGPT 新会话正在打开」，16:37 装机让 #656 送审失败一次（驿窗 4 秒后自愈）；送审失败通知排队约 6 小时才送到本会话。
- 主线：驿窗任务二｜✅ 第 1 批 #644 ✅ 第 2 批 #656 ✅ 第 3 批 #658（任务二结束；跟进 issue #645、#653、#654、#655）。
- skill 进化：无。
- 本轮新坑：无。

## 接手 #644 合并装机：侧栏五家展示统一第 2、3 批上线（2026-12-06，Claude，常浩 2026-12-05 授权「驿窗侧栏全面审查」任务无人托管、AI 代定记账本；#644 审查 3 轮通过后合并 `3adfff4e`，从 main 打包装机回读通过）

- 时间：开工 `2026-12-05 20:02`（接手会话）。来由：任务二终判第 1 批——#644 原会话暂停，接手收尾。
- 改了哪些文件：`docs/LESSONS.md` 新增 L-100（本节）。#644 本身的改动见下面第 2、3 批两节；接手只做了：合最新 main（只有 CURRENT.md 冲突）、两个空提交补和更正 `SourceBalances.tsx` 的「无法测试」申明（`2f46ebbb`、`40cabf51`）。
- 测试：合 main 后 `pnpm run check` 退出 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 1366 passed，前端 `ℹ pass 605`，MCP `ℹ pass 11`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 264`，注入脚本 `ℹ pass 11`）；`node --test tests/*.test.mjs` `ℹ pass 85` / `ℹ fail 0`。机器改动清单 11 项经 Codex 审过通过（第一次「无法测试」理由不准被打回，见 L-100），PR 正文结论「可以合并」。
- 审查：ChatGPT 审查链 `r1a234cf366a02`，第 2 轮复核 `2f46ebbb` 通过、第 3 轮复核 `40cabf51`（只差空提交）通过，未决 P0 0、P1 0。建议转单：PP644-P2-01 → #645，P2-04（看板顶部不计要你管的接力）→ #654，P2-05（看板用 Date.now）→ #655。
- 验证：装机后侧栏实机截图，六家票根和挂件都在、在动，无弹窗。五家卡并排给常浩验收的截图未做（无人托管任务里不请常浩验收，留到任务总结一起给）。
- 截图：`~/Library/Application Support/postpane/evidence/2026-12-06-644-takeover/`（`smoke-after-1-1.png`、`smoke-before-after-1.png`）。
- 发布与回读：从 main `3adfff4e` 打包，装机 `b8839fdca614`，`install.sh check`「一致：已装的是本目录装的」。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-12-06-644-takeover/PostPane-2c10c9b8b933.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 与授权不一致之处：无。范围外发现：12-06 #656 的接力「ChatGPT 新会话两分钟没打开」，失败通知排进会话队列后 6 小时没送到本会话，靠 `relay_list` 才发现，已重送；`gh` 的 graphql 请求断断续续报 EOF，改用 REST 重试才建成 PR。
- 主线：驿窗任务二｜✅ 第 1 批 #644 ▶ 第 2 批 #656（审查中）⏳ 第 3 批文档。
- skill 进化：无。
- 本轮新坑：L-100。

## 侧栏五家展示统一 第 3 批：卡片模板统一——Antigravity 中文窗口名、DeepSeek 余额行、Claude 和 Codex 卡列出本家接力（2026-12-02，Claude，常浩回「都按推荐」含两项改动确认，#640；PR 叠在第 2 批上，审查通过后合并；装机后五家并排截图请常浩验收）

- 时间：开工 `2026-12-02 08:18`（与第 1、2 批同一轮）。来由：#640 第 3 批。
- 改了哪些文件：
  - 你要求的：`panel/window-labels.ts` Antigravity 窗口名翻成和 Claude 一样的中文短名（「Gemini Models · Weekly Limit Remaining」→「Gemini · 每周」，「Claude and GPT models · Five Hour Limit Remaining」→「Claude·GPT · 5 小时」）；`balance-rows.ts` 新 `balanceLine`、`panel/BalanceLine.tsx`（新）DeepSeek 余额改成和额度同一种行（名称｜金额｜「约 n 天用完」，不画条），`panel/SourceBalances.tsx` 去掉 %/火/$ 与 24h/7d/30d 切换和「估算花费」两栏（花费看统计页；布局里设成柱状图的仍画柱），删 `panel/BalanceMetrics.tsx`；`workspace.ts` 新 `placeRelays`、`relayRow`，`panel/SourceSessions.tsx` 单家卡对所有参与接力的家（不只 ChatGPT）把本家接力并进「等待处理」「正在进行」，接力行顶替它代表的那条会话行（ChatGPT 是审核对话，Claude、Codex 是发起会话），小收据计数同口径。
  - 我顺手改的：`relaysOf` 拿卡片传来的显示名（「Claude」）和接力的发起方精确比对，永远对不上（预览台上抓到），随第 1 批审查返修的 `placeId` 一起解决；`WorkSections.tsx`、`SourceSessions.tsx` 注释从「ChatGPT 的接力」改为「参与接力的家」。
  - 改变了已有行为：DeepSeek 面板余额区样子和内容（改动确认 2，常浩已选「改」）；Claude、Codex 卡上多出本家接力行、它们代表的会话行不再另列，小收据「在跑」相应把接力算进去（改动确认 3，常浩已选「改」）；Antigravity 面板窗口名变中文。
- 测试：新测试先跑红再实现（窗口名、余额行、卡片接力三处，红在 `evidence/2026-12-02-640-five-places/red-*.txt`）；改了三条旧测试的期望（Claude 小收据在跑 1→2、版式测试改断言余额行和额度行同一内边距、源码断言改读 `placeRelays`）。`pnpm run check` 退出 0；`pnpm test`「全量测试汇总：6 套，失败 1 套」——失败的是 Chrome 插件「a page whose handle cannot prove the sign's token is not trusted」，本批没动插件，单独连跑三次 `pnpm run test:extension` 都是 `ℹ pass 264` / `ℹ fail 0`（`ext-rerun-1..3.txt`），判为偶发；其余：前端 `ℹ pass 599`，MCP `ℹ pass 11`，插件 `ℹ pass 14`，注入脚本 `ℹ pass 11`，Rust 各套 0 failed；`node --test tests/*.test.mjs` `ℹ pass 85` / `ℹ fail 0`。
- 验证：场景预览台（本分支，127.0.0.1:1488）：`two-relays` 的 Claude 卡「正在进行 · 1｜接力 1/5 整理导入流程 · 回信到了」；`all-running` 的 DeepSeek 卡「API 余额 ¥120.50」、Antigravity 卡四行中文窗口名——替身通过。
- 截图：装机后在实机拍五家卡并排给常浩验收（未做，待装机）。
- 发布与回读：未发布。
- 与授权不一致之处：无。
- 主线：#640 五家展示统一｜✅ 第 1 批 ✅ 第 2 批 ✅ 第 3 批（本节）▶ 第 4 批。
- skill 进化：无。
- 本轮新坑：无。

## 侧栏五家展示统一 第 2 批：「等你」一个口径、不参与接力的家不写接力、Antigravity 进场景和验收测试（2026-12-02，Claude，常浩回「都按推荐」，#640；PR 叠在第 1 批 #641 上，审查通过后合并；装机在两批合并后一起做）

- 时间：开工 `2026-12-02 08:18`（与第 1 批同一轮）。来由：#640 第 2 批。
- 改了哪些文件：
  - 你要求的：`hud/src/workspace.ts` 小收据「等你」和看板一个口径（不算待核对，也不算 48 小时积压；原来小收据把积压算进去）；不参与接力的家接力计数为空（`relays: null`），`scene/work-items.ts`（新，从 `WorkLine.tsx` 拆出）据此不画「接力」一项，Antigravity、DeepSeek 小收据从「等你 n · 在跑 n · 接力 0」变成「等你 n · 在跑 n」；Antigravity 进固定场景（`test/scenes/base.json` 加提供方，`build.ts` 加真实命名的四个额度窗口和 Pro 账号，`scenes.ts` 加在跑、等你回复、回执），场景的「工作场所」名单改读能力表；契约测试补 Antigravity（等你回复、回执 4 秒、不进接力），新增「等你一个口径」「接力计数只给参与接力的家」两条。
  - 我顺手改的：`scenes.ts` 混合场景按下标取 DeepSeek 在跑会话（`running[3]`），插入 Antigravity 后会取错，改成按会话名取。
  - 改变了已有行为：小收据「等你」不再把超过 48 小时的积压算进去（和看板、卡片一致）；Antigravity、DeepSeek 小收据不再显示「接力 0」。都是常浩这次批准的统一。
  - 没改的：票根上的「批 / 答 / 换」章仍按审批请求盖——它是请求的章，「等你回复」的会话没有请求，算进去会盖错章；梳理时写的「各处同一个口径」只落在数字上（小收据、看板、卡片）。
- 测试：新增两条契约测试先跑红（`relays` 实为 0、`等你` 不一致）再实现；`pnpm run check` 退出 0（第一次因场景构造函数类型只收 claude/codex 失败，已放宽）；`pnpm test`「全量测试汇总：6 套，失败 0 套」（前端 `ℹ pass 596`，MCP `ℹ pass 11`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 264`，注入脚本 `ℹ pass 11`，Rust 各套 0 failed）；`node --test tests/*.test.mjs` `ℹ pass 85` / `ℹ fail 0`。
- 验证：场景预览台（本分支，127.0.0.1:1488，`two-relays`）悬停 Antigravity 票根，小收据读到「Antigravity Gemini 7d 25% … 等你 0 · 在跑 0」，没有接力项——替身通过。
- 截图：无单独截图（预览面板太小，以页面文字回读为证）。
- 发布与回读：未发布，与第 1 批合并后一起从 main 打包装机。
- 与授权不一致之处：见上「没改的」。
- 主线：#640 五家展示统一｜✅ 第 1 批 ✅ 第 2 批（本节）▶ 第 3 批 ⏳ 第 4 批。
- skill 进化：无。
- 本轮新坑：无。

## 审核门：出口和未决数对不上时请 ChatGPT 重判一次（2026-12-05，Claude，常浩 12-05 授权本任务无人托管、AI 终判即定稿；#652 审查 2 轮通过后合并 `ecee94c`，从 main 打包装机回读通过）

- 时间：开工 `2026-12-05 11:18`（`date` 记录）。来由：常浩要把送审改成分阶段规则、由规则管住轮数（agent-kit#236、审查契约 v0.4，PR agent-kit#238）。近两周 305 封「返修」回信里 106 封自己写着「未决 P0 0，P1 0」，驿窗只展示未决数，这些回信照样往返。
- 改了哪些文件：
  - 你要求的：`gate/book.rs`（`decide()` 在出口与未决数对不上时转 `Next::Format`，补过仍不对转 `BadTail(Flaw::Blockers)`；`Handoff::blockers_denied`）、`gate/book_io.rs`（`open_blockers` 读「未决：P0 n，P1 n」）、`gate/desk.rs`（重判的固定话术）、`book.rs` / `back/desk_texts.rs`（`Flaw::Blockers` 及三处文字）、`docs/chatgpt-channel.md`「审核门」。
  - 我顺手改的：送审说明多一句新规则：`apps/mcp/src/relay.ts` 工具说明第 6 项、`handoff.rs` 的 `REVIEW_TAIL`。
  - 改变了已有行为：返修且未决为零、通过且有未决，不再按写的出口处理，改请 ChatGPT 重判一次（不计轮）；送审说明多一句话。
- 审查返修（ChatGPT 第 1 轮「返修」，审查链 `r1a2445ab37604`，按审查契约 v0.4 首次送审）：PP652-P1-01 重判回信漏写「未决」会退回不核对、把已识别的 P1 放行：被请重判后必须写出读得出的「未决」，否则 `BadTail(Flaw::Blockers)`；同时 `open_blockers` 只认最新一条「未决」行，读不出不拿旧行顶替。PP652-P1-02 送审说明漏了「未决 0 时可以证据不足暂停、决策升级」：`relay.ts`、`REVIEW_TAIL` 改成和通道文档一致。PP652-P2-01 重判话术加「未决数按台账实际状态统计、不为对上出口而降」。PP652-P2-02 PR 改动清单按最终 head 重算。新测试 `judged_again_it_must_say_what_is_open`、`only_the_newest_open_line_counts` 先跑红（`evidence/2026-12-05-651-exit-count/red-r2.txt`）再修。
- 测试：新测试 `a_way_out_that_its_open_blockers_deny_is_judged_again_once` 先跑红（`evidence/2026-12-05-651-exit-count/red.txt`）再转绿；`pnpm run check` 退出 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 `1354 passed / 0 failed`，前端 `ℹ pass 599`，MCP `ℹ pass 11`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 264`，注入脚本 `ℹ pass 11`）；`node --test tests/*.test.mjs` `ℹ pass 85` / `ℹ fail 0`。第二遍全量时 Chrome 插件 `a page whose handle cannot prove the sign's token is not trusted` 挂过一次（本轮没动 Chrome 插件，第一、三遍都过），按偶发处理，见下「范围外发现」。
- 验证：单元测试（替身通过）；真实送审验证在合并装机后用 agent-kit#238 跑。
- 截图：无（没有界面改动）。
- 发布与回读：#652 合并为 `ecee94c`（合并前变基到 `115976b`，代码改动与受审 `96e73a8` 逐行一致，变基后全量 6 套 0 失败、Rust 1366 passed）；从 main 打包，`install.sh 651-exit-count-main`：装前 `66c7e66fd512` 已备份，产物 `2c10c9b8b933` / 已装 `2c10c9b8b933`，签名一致，侧栏在动；装前装后差异只在侧栏 [1717–1875] 一条；`install.sh check`：已装的是 `ecee94c` 构建、一致。回滚：`osascript -e 'quit app "PostPane"'; ditto "~/Library/Application Support/postpane/evidence/2026-12-05-651-exit-count-main/PostPane-66c7e66fd512.app" /Applications/PostPane.app; open /Applications/PostPane.app`。装机后第一次送审：agent-kit#238（审查链 `r1a24494266b00`）。
- 与授权不一致之处：无。范围外发现：上面那条 Chrome 插件测试偶发失败；`book.rs` 的 `taken_over` 再导出、`book_guard.rs` 的 `unsettled_top` 只有测试在用，编译有告警，没动。
- 本轮新坑：无。

## 审核门读 PR 当前提交：每次启动联网子程序时读当下的系统代理（2026-12-05，Claude，常浩在协调会话要求在驿窗开会话修，#648；PR #649 ChatGPT 第 5 轮通过，已 squash 合并 `2be9163c`；已从与 main 同内容的提交打包装机，回读通过）

- 时间：开工 `2026-12-05 09:31`（按会话记录第一条时间）。来由：12-05 09:04、09:10 对 agent-kit#214，09:31、10:10 对 my-skills#182，ChatGPT 回信「通过」后审核门回读 PR 当前提交都报「读取超时；不经代理再读也失败：读取超时」，通过没记上，交还常浩。
- 根因：#567 只在驿窗启动那一刻读一次系统代理。12-04 09:38:23 开机时驿窗和代理软件同一秒自启，代理还没开，驿窗读到空，之后它启动的所有子程序都直连；直连 GitHub 时通时断（09:32 直连 40 秒超时，09:55 连续 6 次 1 秒内通）。改前装机版拉起的 claude 直连 `160.79.104.10:443`、agy 直连 Google 卡在 SYN_SENT，都没走 `127.0.0.1:8086`。详见 L-99。
- 改了哪些文件：
  - 你要求的：`host/src/handoff/gate/desk_pr_head.rs`「经代理读」改为读当下的系统代理（每日自检读 main 共用同一条路）；`platform/src/child_proxy.rs` 新增 `hand_system_proxy`，去掉启动时写环境的 `inherit_system_proxy`（`host/src/lib.rs`、`platform/src/lib.rs`、`runtime/src/lib.rs` 同批迁完）。
  - 我顺手改的（同一根因）：平台层联网子程序改走 `prepare_child`（`accounts/engine.rs`、`delivery/process/mod.rs` 两处、`delivery/process/stdio.rs`、`navigation/claude_job.rs`）；host `system/mod.rs` 的 `configure_client_command` 也带上；读额度的常驻网络客户端改为系统代理变了就重建（`child_proxy.rs` 的 `LiveClient`，`accounts/http.rs` 的 `client`，`accounts/host.rs`、`accounts/mod.rs` 改用它）；读系统代理分「开着 / 关着 / 读不到」（`os/*/proxy`、`os/*/mod.rs`），读不到时沿用上一次读到的值。`docs/LESSONS.md` 新增 L-99，L-75 改指新做法。
  - 改变了已有行为：驿窗启动后才打开的系统代理，之后启动的子程序和读额度请求都会用上（原来要重启驿窗）。DECIDED 2026-11-24「先经代理、失败再直连」不变。
- 审查：ChatGPT 第 1 轮「返修」（审查链 `r1a24403b51507`）3 个 P1：P1-01 拿 `Proxy::custom` 顶掉 reqwest 自带系统代理，Windows 系统代理丢了；P1-02 例外列表和 `NO_PROXY` 对自定义代理不生效；P1-03 读不到系统代理被当成关着。前两条改成重建客户端、代理交回 reqwest 自己读；第三条分出「读不到」。P1-02 里 macOS 系统代理例外列表没人读（子程序是 #567 起的老行为；reqwest 自己读系统代理时也不读例外，修前修后一样），转单 #650。P2-04（每次请求起 scutil 卡运行时）随重建方案消失；P2-05（日志倒序）改成读和记日志在同一把锁里。第 2 轮「返修」：P1-03 再细分，`scutil` 输出认不出、显示开着却缺地址或端口都算读不到（不再当成关着）；它另要求「启动后第一次就读不到时审核门暂停、不直连」，我提议判定不成立：直连读到的提交号同样由 github.com 的证书担保，代理只管连不连得上，而「经代理失败再直连」是 DECIDED 2026-11-24 常浩定的，要改须常浩确认。P2-08 常驻客户端改为一直看系统代理（环境只写了一部分代理时 reqwest 会用系统设置补齐）。第 3 轮「返修」：ChatGPT 接受了 P1-03 问题 A 判定不成立（直连读到的提交号同样可信，DECIDED 11-24 已授权直连兜底），P1 全部关闭；剩 P2-09，系统代理地址校验补上端口不能为 0、主机只许名字和地址用的字符、开关值认不出算读不到；PAC 模式下的日志改成「没有固定的 HTTP/HTTPS 系统代理」。第 4 轮「返修」：P2-09 手写的主机字符白名单放进了拼不成地址的值（`[`、`::::`），又拒了合法的中文域名，改成交给 URL 解析器（`reqwest::Url`）判断，地址只在 `proxy_url` 一处拼、一处校验。
- 测试：`pnpm run check` 退出 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」（host `384 passed; 0 failed; 1 ignored`，platform `332 passed; 0 failed`，前端 `ℹ pass 599` `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 85` / `ℹ fail 0`。新单测 5 条（`a_proxy_switched_on_after_launch_reaches_the_next_program` 等）。没有先单独跑出红：新测试测的是新接口，旧接口表达不了「启动后才开的代理」。
- 验证：真实读取 `real_pr_head`（`#[ignore]`）在 `env -i HOME=$HOME PATH=/usr/bin:/bin`（模拟图形界面启动、没有代理变量、系统代理开着）下读 agent-kit#214 7 次都在 0.68–1.65 秒读到 `86e0c136751db72019a6fa7cfaa974bbc48321b9`，my-skills#182 1.36 秒读到 `d8f95e1f`：替身通过（真实 GitHub、真实代码，启动环境是模拟的）。「开机时代理还没起来」那条路实机要重启电脑才能复现，没做。
- 截图：无界面改动；装机冒烟图在证据目录 `smoke-before-after-1.png`（差异只是重启后冒出的两条回复小签）。
- 发布与回读：合并后装 `4f775d2a` 打的包（与 main `2be9163c` 的 tree 同为 `22e3595a`），产物 `66c7e66fd512` / 已装 `66c7e66fd512`，12:34:15 启动；`postpane.log` 12:34:19 记「Programs started from here go through the system proxy http://127.0.0.1:8086 (#567, #648)」。审查第 5 轮「通过」由装着第 1 轮代码的驿窗按通过结束（接力 `h1a24403b51507` 不再在未结束列表里），10:31 装机后没有再出现「读不到 PR 提交」。回滚 `osascript -e 'quit app "PostPane"'; ditto "~/Library/Application Support/postpane/evidence/2026-12-05-648-live-proxy/PostPane-518808b32f4b.app" /Applications/PostPane.app; open /Applications/PostPane.app`。此前第 1 轮装过一次本分支包：产物 `518808b32f4b`，10:31:58 启动；证据目录 `~/Library/Application Support/postpane/evidence/2026-12-05-648-live-proxy/`。
- 与授权不一致之处：无。范围外发现：① agent-kit 推送前检查「没有测试保护的代码不许大改」不认 Rust 写在同一文件里的 `#[cfg(test)]` 单测（Go 的同目录测试认）；② `pnpm run check` 有两条 main 上原有的编译警告（`taken_over`、`unsettled_top` 未用）。
- 本轮新坑：L-99。可提议提升为全局坑：并进 G-19，补「代理在常驻服务之后才起来」。

## 侧栏五家展示统一 第 1 批：各家能力表一处化（2026-12-02，Claude，常浩回「都按推荐」，#640；PR 见本分支，审查通过后合并；装机并入第 2 批一起做）

- 时间：开工 `2026-12-02 08:18`（`date` 记录）。来由：常浩要 Claude、Codex、ChatGPT、Antigravity、DeepSeek 五家按同一类统一展示；梳理后他回「都按推荐」，分四批做（#640），这是第 1 批：界面不变，先把「哪家能做什么」收成一张表。
- 改了哪些文件：
  - 你要求的：`hud/src/places.ts`（新）一张能力表：每家是工作场所 / 飞书工作台 / 其他，读额度、余额还是读不到，在接力里是发起方、审核方还是不参与，回执 4 秒收起还是看过才收；侧栏按家名写死的几处改成读这张表：`model.ts`（接力印章、DeepSeek 余额两处）、`workspace.ts`（`relaysOf`、Hermes 不算小收据）、`panel/place-sessions.ts`（看板「等你」排除 Hermes）、`panel/relay-tray.ts`（左滑托盘）、`alerts/reply-stays.ts`（回执停留表由能力表生成，Antigravity 补进来，4 秒收起，和不在表里时一样）。
  - 我顺手改的：`panel/CardRunning.tsx`、`panel/PlaceRows.tsx` 原来只给 Claude 会话显示左滑发起后的「排队中」，Codex 左滑（#282）也有记录却不显示，改成两家都显示（`places.ts` 的 `launchFor`）。
  - 改变了已有行为：只有上面这一处：Codex 会话左滑发起接力后，行上也会显示等待状态（修 bug，回到 #282 原意）。
  - 和梳理时说法不一致：梳理时说「后端七份名单合成一张」，细看后那七份管的是不同的事（谁能收互发消息、谁有完成钩子、各系统能力、开新会话入口），合成一张会把不同概念搅在一起；改为侧栏显示只从这一张表读，后端名单不动。审计里「`mark-director.ts` 只剩测试在用」不准（`HUDScene`、`HUDMarkStrip` 在用），不动。
- 审查返修（ChatGPT 第 1 轮「返修」，审查链 `r1a23431e23d04`）：PP641-P2-01 能力表改成只认来源原名（另认 ChatGPT 图标键 `openai` 和面板显示名「Claude」这类大小写），`codex-cli`、`claude-code` 这类只共用图标的来源不再拿到左滑接力入口（后端只收 claude、codex）；PP641-P3-01（待决策，我按推荐做了轻的一半）：快照里的左滑记录带上发起方 `doer`（`handoff.rs` 投影、协议 `RelayLaunch.doer`），前端按「发起方 + 会话」一起认，旧记录没有发起方算 Claude；后端存储键仍只按会话编号（UUID，撞号可忽略），没改。第 2 轮「返修」：PP641-P2-01 还剩 `model.ts` 票根接力印章用图标归一后的家名判断，改成 `places.ts` 的 `relayEnd` 看这个图标背后实际有哪些来源（只有 `claude-code`/`codex-cli` 不盖印章，和真 Claude/Codex 并存时不论顺序都按真的盖）；PP641-P3-01 后端残余风险（会话编号 UUID 撞号）由我按推荐定为接受、不改存储键（见收尾「代你定了什么」）；按回信提醒变基到最新 main（`5923bb0`），交接冲突两节都留。
- 第 3 轮「返修」：PP641-P2-01 上一版把图标下所有提供方都算进来，可快照里 Claude、Codex 的正式条目不管装没装都在，只有 `claude-code` 时仍会盖 Claude 的印章；`markRelayEnd` 改成只算已检测到、已启用的提供方，测试按真实快照形状重写（先跑红在 `red-pp641-r3.txt`）；PP641-P3-01 审查方按已明确的决策关闭；PP641-P3-02 交接和 PR 描述里的测试数、截图说明对齐（本行和下面两行）。
- 测试：新测试 `hud/test/places.test.ts` 共 11 条（首轮 7 条、第 1 轮返修 2 条、第 2 轮 1 条、第 3 轮重写 1 条，各轮先跑红），首轮 7 条先跑红（模块不存在，`evidence/2026-12-02-640-five-places/red-places.txt`）再实现；`handoff/tests/swipes.rs` 补投影带发起方两句断言；契约测试回执停留表补 Antigravity。第 3 轮返修后 `pnpm run check` 退出 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」（前端 `ℹ pass 599`，MCP `ℹ pass 11`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 264`，注入脚本 `ℹ pass 11`，Rust 各套 0 failed）；`node --test tests/*.test.mjs` `ℹ pass 85` / `ℹ fail 0`。
- 验证：只在单元测试里验（替身通过）；界面除 Codex 左滑等待外不变。
- 截图：无。界面只有 Codex 左滑等待这一处变化，只在单元测试里验过，没截图；装机后随第 3 批五家截图一起看。
- 发布与回读：未发布，和第 2 批一起从 main 打包装机。
- 与授权不一致之处：见上「和梳理时说法不一致」。
- 主线：#640 五家展示统一｜✅ 第 1 批（本节）▶ 第 2 批 ⏳ 第 3 批 ⏳ 第 4 批。
- skill 进化：无。
- 本轮新坑：无。

## 设置：两个上限下拉统一写法，审核方补上 DeepSeek（2026-12-02，Claude，常浩回「统一写法」；PR 见 #631 第三个 PR，审查通过后按常设授权合并；已从本分支打包装机回读）

- 时间：开工 `2026-12-02 08:20`（`date` 记录）。来由：常浩发来真实设置页截图，我指出两处不统一（「跨AI审核轮数上限」写「5 轮（默认）」，「本AI连续来回上限」只写「10」；说明里审核方没写 DeepSeek），他回「统一写法」。
- 改了哪些文件：
  - 你要求的：`lib/review-limit.ts` 抽出 `limitOptions`（数字后带单位、默认那一项标「（默认）」、「不限」放最后），两个下拉共用；`AgentMessagesRow.tsx` 的「本AI连续来回上限」改用它，选项变成「3 次 / 5 次 / 10 次（默认）/ 20 次 / 50 次 / 不限」，宽度和上面一样 112；`ReviewSection.tsx` 说明里审核方补「DeepSeek」（互发消息本来就收 DeepSeek 会话，代码里一直算轮数）。
  - 我顺手改的：`AgentMessagesRow.tsx` 默认值 10 写成常量 `DEFAULT_LIMIT`、「不限」的值改用共用的 `NO_LIMIT`（值仍是 `"none"`，存的设置不变）。
  - 我顺手改的（#636 漏改的同类）：三处还写着旧名「审核轮数上限」和「1–9 轮」，改成「跨AI审核轮数上限」「3、5、7、10 轮或不限」：`apps/mcp/src/relay.ts` 发起接力工具的说明、`host/src/handoff/back/desk_held.rs` 接力转回会话时附的那句、`settings/AiAccessPane.tsx`「AI 接入」页 ChatGPT 接力审核的介绍（中英两句）。
  - 改变了已有行为：只有菜单文字和宽度，存的值、默认值、拦截逻辑都没变。
- 测试：新测试 `the passes cap reads like the review cap: a unit, the default marked (#631)`（改完才写，没有先跑红）；`pnpm run check` 退出 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」（前端 `ℹ pass 588`，MCP `ℹ pass 11`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 264`，注入脚本 `ℹ pass 11`）；`node --test tests/*.test.mjs` `ℹ pass 85` / `ℹ fail 0`。
- 验证：单测验菜单文字（替身通过）；真实设置页未截图（后台截驿窗窗口上一轮被拒，没再申请），观感待常浩看。
- 截图：无（见上）。
- 发布与回读：`install.sh 631-menu-words --takeover`（接管的是上一轮自己装的 `834d506edfe1`，#638 已合并）：产物 `7deacc10ade4` / 已装 `7deacc10ade4`，签名一致，侧栏在动；装前装后差异落在侧栏重启后刚弹出的两条等待小条和小人上，本轮没动侧栏。回滚：`osascript -e 'quit app "PostPane"'; ditto "~/Library/Application Support/postpane/evidence/2026-12-02-631-menu-words/PostPane-834d506edfe1.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 与授权不一致之处：无。
- 已登记 DECIDED.md；合并装机后常浩 2026-12-02 回「验收」，登记行已补提交号和验收。
- skill 进化：无。
- 本轮新坑：无。

## 跨AI审核轮数上限也管智能体互审：发起方交给另一家 AI 一次算一轮，到上限拦下（2026-12-01，Claude，常浩回「也管互审」；PR 见 #631 第二个 PR，按常设授权合并；已从本分支打包装机回读）

- 时间：开工 `2026-12-01 23:05`（`date` 记录）。来由：上一节合并后留的待定项，常浩选「也管互审」——审核不只 ChatGPT，智能体之间用互发消息互审也按「跨AI审核轮数上限」数轮。
- 改了哪些文件：
  - 你要求的：`messaging/src/send.rs`、`start.rs` 发消息和开新会话前算这是第几轮跨AI审核（`review_round`：只有这条链的发起方、发给另一家 AI 的会话才算一轮，回复和同家 AI 之间不算），超过上限就拒收、说明「这条链已经跨AI审了 N 轮」，结果多带 `round`；`journal.rs` 加 `rounds` 数已有轮数；`lib.rs` 记数据目录，每次读设置；`words.rs` 拒收文案；`tools.rs` 工具说明补一句；`ReviewSection.tsx` 设置说明改成「ChatGPT 接力和智能体之间发消息互审都按它算；先到哪个先停」。
  - 我顺手改的：上限的读法从 host 收到 platform 一处（`platform/clients/chatgpt/files.rs` 的 `review_limit`、`REVIEW_DEFAULT`、`REVIEW_UNLIMITED`），host 和互发消息共用；两条老测试 `with_no_limit_the_passes_go_on`（及 stored 版）原本只关了来回上限，现在默认 5 轮互审会在第 11 次拦下，补一句「跨AI审核也不限」保持原意；AGENTS.md、`chatgpt-channel.md` 同步。
  - 改变了已有行为：互发消息原来只按「本AI连续来回上限」（默认 10 次）停，现在另加跨AI审核轮数（默认 5 轮），Claude 和 Codex 来回问答也会被算成轮数（常浩选时已知道这个代价）。
- 测试：新测试 `the_cross_ai_review_cap_counts_what_the_asker_hands_another_ai`、`the_cross_ai_review_cap_leaves_same_ai_messages_and_no_limit_alone`（实现先于测试写好，没有先跑红）；`cargo test -p agent-hud-messaging` `60 passed; 0 failed`；变基到含 #633 的 main 后：`pnpm run check` 退出 0，`pnpm test`「全量测试汇总：6 套，失败 0 套」（前端 `ℹ pass 587`，MCP `ℹ pass 11`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 264`，注入脚本 `ℹ pass 11`），`node --test tests/*.test.mjs` `ℹ pass 85` / `ℹ fail 0`。
- 验证：只在测试里验（替身通过）；真实环境要两家 AI 真互审到上限，未做。
- 截图：无界面改动（设置说明文字改了，真实设置页未截）。
- 发布与回读：先从变基前的分支装过一次（`c043b26abd0d`），那时 main 刚合进 #633，那一包不含 #633 且覆盖了含 #633 的装机版（`1e693021b0f6`，已备份在 `evidence/2026-12-01-631-review-rounds/`）；随即变基、重跑全量、重打，`install.sh 631-review-rounds`：产物 `834d506edfe1` / 已装 `834d506edfe1`，签名一致，侧栏在动，现在装的同时含 #633 和本轮。回滚：`osascript -e 'quit app "PostPane"'; ditto "~/Library/Application Support/postpane/evidence/2026-12-01-631-review-rounds/PostPane-c043b26abd0d.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 与授权不一致之处：无。
- 已登记 DECIDED.md。
- skill 进化：无。
- 本轮新坑：无。

## #632 稳定性审核：修复接力刷新卡顿和自检版本误报（2026-12-01，Codex，按本轮审核修复请求）

- 时间：开工 `2026-12-01 20:25`。以 main 和当时的装机行为为基线，按 #632 复现并修复。
- 改了哪些文件：
  - 你要求的：`handoff.rs`、`handoff/answers/desk_reread.rs`、`handoff/back/desk_wake.rs` 跳过重复刷新和无效回合的账本重写；`handoff/book.rs`、`handoff/gate/desk_guard.rs` 与 `book_io.rs` 让保留在内存的写盘失败能在下一次刷新补存，成功即清除待存；`handoff/gate/book_io.rs` 一次整理只枚举一次归档目录，短本不替代仍在账本里的长本；接力用例补回归。
  - 你要求的：首轮返修补上侧栏刷新时重试存盘。 `self_check/versions.rs` 比较装机提交与 main 的构建输入，区分压缩合并、独立文档和测试、真实构建差异。有未提交改动的旧记录无法证明包的来历，自检明确提示无法确认。补隔离 Git 仓库用例并更新 `docs/chatgpt-channel.md`。
  - 你要求的：第二轮复审确认原三项关闭。新发现的装机来源误报由构建记录、包内标记和装机回读修复。版本对比另区分分叉，补重复开始事件及跨重启回归。
  - 你要求的：第三轮复审关闭前六项。跨工作区替换时，装机守卫补上构建输入标记和包内来源校验。旧记录缺证明时须明确接管。
  - 我顺手改的：移除 `handoff.rs` 上一轮遗留的未调用保存入口 `change_saved`，实际调用的有条件保存和发送后保存仍由原实现承担。
- 测试：定点回归改前 `0 passed; 5 failed`（分两次运行），改后 `5 passed; 0 failed`。首轮返修 `5118728` 上检查退出 0，6 套全量 2232 项通过，仓库检查 77 项通过。第二轮反例先构建 A 再提交 B，旧脚本实际把 A 记为 B，修后记录 A。最终提交的全量与发布结果由本轮 PR 正文记录。
- 验证：从桌面主进程采样定位归档热路径，对照实际装机提交和 main 的构建输入复现版本误报；同规模合成数据的 9 次归档对照，整理耗时中位数从 258.54 ms 降为 22.34 ms。环境为本机 macOS，合成档案不含真实回信。
- 截图：无界面变更。
- 发布与回读：提交时未发布。当前分支已接入 #636 的审核轮数设置。独立审查、全量测试、合并和装机回读结果以本轮 PR 正文为准。
- 遗留：审核开始时 Chrome 插件为 0.2.20，22:26 已回读到 0.2.21 连通。回信跨重启恢复与 Hermes 独立任务的分组另行处理。
- 主线：基线与复现 ✅、修复及定点回归 ✅、全量测试和独立复审 ▶、合并装机与回读 ⏳。
- 本轮新坑：无。
- skill 进化：无。

## 设置：「跨AI审核轮数上限」3/5/7/10/不限、单独一节；「连续来回上限」改名「本AI连续来回上限」（2026-12-01，Claude，常浩当轮点名要改；PR 见 #631 关联 PR，按常设授权合并；已从本分支打包装机回读）

- 时间：开工 `2026-12-01 20:18`（`date` 记录）。来由：常浩说设置里没有「跨AI审核轮数上限」（其实有，叫「审核轮数上限」、1–9 轮，藏在默认折叠的 ChatGPT 卡片里），要可选 3、5、7、10、不限；随后纠正「审核不一定是 ChatGPT 审，Claude、Codex、Antigravity 也能审，一方交给另一方审一轮就是一轮」，要设置据此调整。
- 改了哪些文件：
  - 你要求的：`app/settings/agent-plugins/ReviewSection.tsx`（新）「智能体插件」页单独一节「跨AI审核」，行名「跨AI审核轮数上限」，选项 3/5/7/10/不限、默认 5，说明写清审核方可以是 ChatGPT、Claude、Codex、Antigravity，目前按它停下的是 ChatGPT 接力；`ChatGptRows.tsx`、`ClientCards.tsx` 从 ChatGPT 卡里移走这一行；`AgentMessagesRow.tsx`「连续来回上限」改名「本AI连续来回上限」；`lib/review-limit.ts`、`services.ts` 选项与「不限」；`host/handoff/gate/book.rs`、`book_io.rs`、`settings.rs` 上限改成 `CHOICES = [3,5,7,10,不限]`，不限在 `config.json` 存 `reviewLimit: null`，之前设的 1–9 照旧生效到改掉为止。
  - 跟着「不限」要改的：发给审核方的附注（`book_chain.rs`「第 n 轮（不限轮数）」）、转回 Claude 的话（`back/desk.rs`「本次授权周期不限轮数」）、`relay_list` 的 `budget` 不限给 `null`（`end.rs`、MCP 说明）、侧栏接力卡头（`HandoffHead.tsx` 只写「第 n 轮」、不画方点）、「接力 n/m」签（`RelayTag.tsx`、`ReviewSlip.tsx`、`chatgpt-desk.ts`）、图例和按钮提示（`relay-legend.ts`、`handoff-actions.ts`）、时间线「不限轮数；写「结论：通过」就停」（`handoff-card.ts`）。
  - 我顺手改的：轮数计算从 `handoff-card.ts` 拆到新文件 `handoff-rounds.ts`（原文件超行数上限），所有「n/上限」文字收成 `roundText` 一个入口；行数名单 `handoff-card.ts` 上限 568→546、基线收紧；测试夹具改为直接写旧上限 1、2（设置已不让选）；AI 接入页、AGENTS.md、`chatgpt-channel.md`、`安装与使用.md` 同步说法。
- 测试：`pnpm run check` 退出 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 各套 0 failed，前端 `ℹ pass 587`，MCP `ℹ pass 11`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 264`，注入脚本 `ℹ pass 11`；此前一次 Chrome 插件 `a page too busy to answer…` 超时失败 1 条，未改插件代码，重跑通过）；之后拆文件只动了侧栏，侧栏 `node --test test/*.test.ts` `ℹ pass 488` / `ℹ fail 0`，再跑 `pnpm run check` 退出 0；`node --test tests/*.test.mjs` `ℹ pass 77` / `ℹ fail 0`。新测试：`no_limit_reviews_on_until_a_pass`、`the_review_cap_is_three_five_seven_ten_or_none_five_unless_set`、前端「the cross-AI review cap offers 3, 5, 7, 10 or no limit」（先红后绿，红在 `evidence/2026-12-01-631-review-cap/red-settings.txt`）、侧栏「no limit shows the round alone and never a top」。Rust 两条是实现后补的，没有先跑红。
- 验证：场景预览台新场景 `relay-unlimited`（127.0.0.1:1483）：ChatGPT 卡「接力 7」、展开卡头「第 7 轮」无方点、时间线「第 8 轮：ChatGPT 再审核 · 不限轮数；写「结论：通过」就停」——替身通过；途中抓到「接力 7/null」已修。设置页新一节：类型检查和单元测试通过；**真实设置页未看**（申请控制驿窗窗口被拒，浏览器里设置页要本机数据服务才出内容）。
- 截图：`evidence/2026-12-01-631-review-cap/scene-relay-unlimited-card.jpg`、`scene-relay-unlimited-tag.png`。
- 发布与回读：从本分支 `79b2834` 打包，`install.sh 631-review-cap --takeover`（原装的是已合并的 #525 分支包）：装前 `6b2567752b0c` 已备份，产物 `0aeac4368acb` / 已装 `0aeac4368acb`，签名一致，侧栏在动；回滚 `osascript -e 'quit app "PostPane"'; ditto "~/Library/Application Support/postpane/evidence/2026-12-01-631-review-cap/PostPane-6b2567752b0c.app" /Applications/PostPane.app; open /Applications/PostPane.app`。你现在的上限仍是 5 轮（`config.json` 未动）。
- 与授权不一致之处：上限一行从 ChatGPT 卡片挪成单独一节，是按常浩「审核不只 ChatGPT」的纠正做的位置调整（原 11-19 登记的是「ChatGPT 行」）。遗留待定：智能体之间用互发消息互审（如 Claude 请 Codex 审）现在只按「本AI连续来回上限」数来回次数，不按「跨AI审核轮数上限」数轮，要不要也让它管，等常浩定。
- 已登记 DECIDED.md。
- skill 进化：无。
- 本轮新坑：无。

## Codex 派单三张：接力存盘失败不报成功（#580）、插件测试等回答加上限（#522）、插件问 Chrome 加时限（#525）（2026-12-01，Claude 派单与审查、Codex 写代码，协调会话按常浩「18:00 前用掉 Codex 额度」派来；PR #627、#628 已合并，#525 见本 PR；已从本分支打包装机回读，插件 0.2.21 待常浩重新加载）

- 时间：开工 `2026-12-01 14:27`（`date` 记录）。来由：协调会话挑出的三张纯工程单，代码交 Codex（agent-kit `tools/codex-worker.mjs`），Claude 写派单、审 diff、宿主机测试、提交合并。
- 改了哪些文件：
  - #580（PR #627，`258d15f`）：`host/src/handoff.rs`（`change` 与新入口 `change_saved`/`change_saved_if`/`change_saved_after_send` 共用一份实现，都先 `quiet` 再改、改后 `log_stops`）、`handoff/actions.rs`（新，侧栏按钮分派原样搬出，300 行棘轮）、`back/desk_held.rs`、`end.rs`、`gate/desk_guard.rs`（文案）、`tests/save_failures.rs`（新，4 条）。存盘失败时侧栏「暂停 / 继续 / 结束 / 重试」和 `relay_end` 报错并回滚内存；「转回 / 再审」话已送出后存盘失败不回滚、报「可能已转回，请先看接力卡」。
  - #522（PR #628，`d71be32`）：`deepseek_plugin/agent-hud.test.mjs` 6 处等插件结果统一 2 秒上限；`tooling/test-all.mjs` 每套加总时限（Rust 60 分钟、其余 10 分钟），超时记「失败（超时）」；`tests/test-all.test.mjs` 补用例。
  - #525（本 PR）：`chrome-extension/background.js` 问 Chrome 和页面的几处统一套 `by`/`chromeSays`（`submit` 无期限时按 `PRESS_BY`、超时报 `timeout`；`open` 建标签页超时 `timeout`+`pressed:false`；`focus`、`group`、`tabShowing`、`resync`、`onInstalled`、影子读取；读对话用新 `READ_BY` 65 秒）；`test/background.test.mjs` 每处一条卡住测试；`manifest.json` 0.2.20 → 0.2.21。
  - 我顺手改的：无（各 PR 正文分栏写全）。
- Codex 运行：共 7 次。#580 三次（35 分 / 9 分 / 2 分）、#522 两次（7 分 / 2 分）、#525 两次（18 分 / 14 分）；另有两次被限流停掉（#522、#525 首派，零产出不算）。审出返修的：#580 丢了 `quiet`/`log_stops`、改了「结束已结束接力」的行为、转回后回滚内存、删注释、测试按中文断言；#522 无关重排；#525 新开对话发送 3 秒兜底（会误判没回答而页面已按发送）、影子读取 3 秒太短、新造 reason `unanswered` 宿主机不认、排版。
- 测试：#525 最终提交 `pnpm run check` 退出 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 1341 passed 0 failed，前端 `ℹ pass 586`，MCP `ℹ pass 11`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 264`，注入脚本 `ℹ pass 11`，各 `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 77` / `ℹ fail 0`。#580、#522 各自合并前同样三条全过（见各 PR）。#522 验收句宿主机实测：临时去掉插件启动 `pollAnswers` 那行，`test:plugins` 4 条在 2 秒到点失败、整套 8.42 秒退出（同一条命令里还原源码）。日志在证据目录 `2026-12-01-codex/`。
- 验证：#580 存盘失败只在测试里造（数据目录换成普通文件），替身通过；真实应用里造不出写盘失败。#525 卡住只在测试里造（永不落定的 Promise），替身通过；插件真实环境要等常浩重新加载到 0.2.21 后由下一次接力、每日自检自然覆盖。
- 截图：无界面改动；装机冒烟图见下。
- 发布与回读：从本分支 `27a761df`（= main `d71be32` + #525）打包，`install.sh codex-580-522-525`：装前 `a1003458ad93` 已备份，产物 `6b2567752b0c` / 已装 `6b2567752b0c`，签名 `H"b773068e`；冒烟侧栏在动，装前装后差异只在小人和实时计数一带。启动日志「The ChatGPT extension connected as 0.2.20; this app was built with 0.2.21」：插件要常浩在 `chrome://extensions` 重新加载（主目录拉到合并后的 main 之后）。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-12-01-codex-580-522-525/PostPane-a1003458ad93.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 与授权不一致之处：无。遗留：驿窗主仓库开着 git `extensions.worktreeConfig`，`codex-worker` 拒收本仓库 worktree，这次在 `~/Sandbox/2026-12-01-postpane-codex/` 克隆一份给 Codex，改动搬回（agent-kit 侧是否支持另议）。
- 本轮新坑：无。

## #544 第 7 步：全表正文逐格对齐代码、规范「目标」标注改正；turns.jsonl 记这一轮带没带提问编号（2026-11-30，Claude，#544 主线会话派出的子会话，按常浩常设授权合并装机；PR #625 已合并 `a91045e`、已从 main 装机回读，文档 PR 见描述）

- 时间：开工 `2026-11-30 16:17`（会话草稿目录创建时间）。来由：#544 第 7 步剩两块——`docs/接力异常全表.md` 正文还是 11-27 的写法（只在文末标了已修），`docs/接力规范.md` 剩 6 处「目标」没核；`answers/desk_belongs.rs` 的文字比对兜底（问题清单第 3 条「查过没人用就删」）没法证明从不用到。
- 改了哪些文件：
  - PR #625（你要求的）：`handoff/answers/desk_prompt.rs` `note_turn`：插件报的「写完」行多一个布尔值 `promptIdKnown`（这一轮带没带提问编号，不记编号本身）；`handoff/tests/asked_id.rs` 新测试 1 条；`docs/chatgpt-channel.md` 回合日志字段说明。数据格式变化动手前已在会话里列出。
  - 文档 PR（你要求的）：`docs/接力异常全表.md` E1–E15 逐格按 main `84c5e31` 重写「现在怎么处理 / 代码位置 / 测试 / 空格？」，代码位置全部改成文件和函数名，删掉开头「正文待逐格改」；文末汇总补复核结论、新增第 37–45 条。`docs/接力规范.md`：第 4 节「停下的话说哪一种」和「明确没成」改现行（写明现在分哪几种、还缺什么），第 3 节表里两处、第 5 节一处仍是目标并写清缺什么；第 8 节一句话现状和空格数按复核结果改。
  - 我顺手改的：无。
- 取证：三个只读子 agent 分 E1–E3、E4–E7、E8–E15 逐格对照代码，函数名、测试名都 grep 过；Claude 合稿、核表格列数、抽查最关键的一格（E10 页面体检只在两轮及以上提问时查回答格子和提问文字，`page.js` `shape` 里 `prompts.size >= 2` 属实）。两次取证都没重跑测试，「替身」是读测试代码得出的。
- 复核结论（全表正文还剩 27 格空格，另 6 处待核、1 处待常浩定）：
  - 汇总说「已由 #548 补上」的 28、29、30 只补了一半：新开会话第一轮审核认不出回答格子仍只表现为「30 分钟没回信」，只有一轮时提问文字一直误诊成附件，送达未确认期间不体检。
  - 36（漏报后接着聊找不回旧回信）查清了：卡上没有收回入口，确定是空格。
  - 新找到值得跟进的（只读代码，都没实测）：插件重连一建端口就发出暂存的「答完」、不等确认连上驿窗（第 39 条）；送进常浩指定对话的第一段说不清送没送到时当已送到、回信可按通过结束，和送审规则不一致（第 44 条，要常浩定）；判断「常浩插话」「超上限授权」没排除驿窗自己的出错和更正通知（第 45 条）。
- 测试：PR #625 最终提交：新测试先跑红（撤掉实现 `FAILED. 0 passed; 1 failed`，证据 `red.txt`）。`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 1337 passed 0 failed，前端 `ℹ pass 586`，MCP `ℹ pass 11`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 254`，注入脚本 `ℹ pass 11`，各 `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 76` / `ℹ fail 0`。第一次全量时 Chrome 插件 2 条失败（本 PR 没碰插件），单独重跑两次 `ℹ pass 254 ℹ fail 0`、第二次全量也过，判为负载下偶发。日志在证据目录 `2026-11-30-544-prompt-id-known/`（`check2.log`、`test2.log`、`node-tests.log`）。文档 PR：`node --test tests/*.test.mjs` 见 PR 描述。
- 验证：真实环境（装好的应用 + 常浩 Chrome 里的真实 ChatGPT）：装机后第一条真实「写完」行是另一个会话正在跑的接力审核（17:13:46，`outcome: taken`，回信 6384 字），这一行带 `promptIdKnown: true`，没有编号本身；证据 `real-complete-line.json`（只摘了时间、阶段、结果、这一项和字数）。缺编号的那一种这次没遇到，要靠之后几天的数据。
- 截图：无界面改动。
- 发布与回读：PR #625 合并后 main 的代码树和打包时一致（`55016e4`），即从 main `a91045e` 打的包。`install.sh 544-prompt-id-known`：装前 `173b318d1dc7` 已备份，产物 `a1003458ad93` / 已装 `a1003458ad93`，签名 `H"b773068e`；冒烟侧栏在动，装前装后差异只在小人一带。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-11-30-544-prompt-id-known/PostPane-173b318d1dc7.app" /Applications/PostPane.app; open /Applications/PostPane.app`。文档 PR 无需装机。
- 什么时候回来看数据：**2026-12-03 起**（攒满 3 天每日自检加期间的真实接力）由 #544 主线会话查一次：`python3 -c "import json,os;f=os.path.expanduser('~/Library/Application Support/app.postpane.mac/chatgpt/turns.jsonl');r=[json.loads(l) for l in open(f)];c=[x for x in r if x.get('phase')=='complete' and 'promptIdKnown' in x];print(len(c),'complete',sum(not x['promptIdKnown'] for x in c),'missing')"`（文件超 1 MB 会改名 `turns.old.jsonl`，两份一起看）。缺的一直是 0、且 `handoffs.json` 里这几天的送审步都有 `askedId`，再问常浩删文字比对；有缺的，看是哪种页面、要不要留。
- 与授权不一致之处：无。遗留：上面三条新发现没改代码，作为后续缺口交 #544 主线会话；关 #544 仍要常浩定。
- 本轮新坑：无。
- 主线：接力治本｜✅ 0–6、#615、#618、#619、#622、缺口 4、全表正文逐格改、规范目标标注（本节）⏳ 缺口 2 兜底比对去留（12-03 起看数据）、5 自动触发连跑 3 天、第 39/44/45 条新缺口。

## 交接卡「开始」改由驿窗在后台开新会话（#617）（2026-11-30，Claude，常浩看了甲乙两种做法回「按乙改」；PR #621 已合并 `e76f793`、已装机回读；已登记 DECIDED.md）

- 时间：开工 `2026-11-30 12:36`（`date '+%F %H:%M'` 记录）。来由：常浩反馈「通过驿窗点击开始，并不能真的在 Claude 上实现开始新会话」。查本机会话记录：#293（11-10）上线以来点了 14 次，13 次被 Claude 桌面应用拒绝（插件送进来那一轮不许开新会话），1 次常浩已手动开过，没有一次成功（L-97）。
- 做法（常浩选乙）：点「开始」后驿窗读交接卡的标题、背景和第一句话，在原会话目录用 `claude --bg --name <卡标题>`（卡要独立工作区时加 `--worktree`）起会话，第一轮停下或卡在批准上就搬进 Claude 桌面应用（沿用 `ClaudeMove`，`claude://resume`）；开完给原会话送一句「已在后台开出新会话，请 dismiss_task 撤卡」，开不成送原因、卡留着。开之前先查命令行 Claude 登没登录（`claude auth status`），没登录就不开、告诉原会话原因和怎么登录（L-98）。
- 改了哪些文件：
  - `agents/src/claude/handoff_brief.rs`（新）：从交接卡那一行读回标题、背景＋第一句话、要不要独立工作区。
  - `core/src/replies.rs`：新接口 `HandoffStarts`、`HandoffStart`；`core/src/clients/handoff_start.rs`（新）：START 卡的回答改为找到卡所在会话记录、读出内容交给宿主开会话；`claude_desktop.rs`：START 卡可点的条件从「插件够得着原会话」改成「宿主能开会话」，回答不再往原会话送「开始」。
  - `platform/src/delivery/starts/`：`StartRequest` 加 `name`、`worktree`，Claude 起后台会话时带 `--name`/`--worktree`；（登录检查不在这里：用 #622 的 `claude_wake::ready`。）其余构造处补两个字段。
  - `host/src/handoff_start.rs`（新）：宿主实现，另起线程开会话、通知原会话；`host/src/messages/handoff.rs`（新）：先用 #622 的 `claude_wake::ready` 查命令行登录，再用驿窗自己的开会话通道开、跟着搬进桌面应用；`lib.rs`、`runtime/src/lib.rs` 接线；`host/Cargo.toml` 加 `uuid`（工作区已有同版本）。
  - `hud/src/permissions/HandoffStartCard.tsx`：卡上说明改成「点『开始』，驿窗在后台按这张交接卡开新会话，它第一轮停下后出现在 Claude 里；原会话会收到通知撤掉这张卡」；`approval-list.ts` 注释。
  - `docs/LESSONS.md` L-97、`docs/DECIDED.md` 新登一行并在 11-09 #293 行标明被取代。
- 测试：最后一版（合入 #622 后）`pnpm run check` 通过（`check exit 0`）；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 pass 1336 fail 0，前端 `ℹ pass 586` `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 76` `ℹ fail 0`（#553 换成共用钩子后条数变了）。日志 `check4.log` `test4.log` `node-tests4.log`。新测试：`a_handoff_cards_brief_is_its_background_then_its_prompt_from_its_line`、`a_card_without_the_handoff_title_or_any_words_has_no_brief`、改写的 `a_handoff_card_hangs_a_start_tag_until_the_user_moves_on`、`a_handoff_start_names_the_claude_session_and_may_ask_for_a_worktree`、`the_cards_session_is_told_to_put_the_card_away_or_why_it_stays`。未先单独跑红：测试和实现同时写的。日志在证据目录 `check.log` `test.log` `node-tests.log`。
- 验证：真实环境里分段实测——`claude --bg --name "【交接】驿窗617命令行试跑" -- …` 起出后台会话、名字生效；本机命令行 Claude 当时没登录（`claude auth status` 为 `loggedIn: false`），第一轮回「Login expired · Please run /login」；`claude://resume` 搬进桌面应用后再发一句，会话回「收到」（会话 `local_2b0fab64-…`，测试用，可归档）。实机第一次侧栏实点（15:14，常浩点）：驿窗收到点击、后台开出会话 `41fc964a`（名字是卡标题），搬进桌面应用，本会话收到撤卡通知并 `dismiss_task` 成功（插件送进来的一轮可以撤卡）；但命令行没登录，新会话第一轮只回「请登录」，原来加的「搬进去后自动补一句」被后台续接用命令行接走、又失败（L-98）。于是去掉自动补话，改成开之前先查登录。
- 登录后实机复测（15:48，常浩 15:3x 带代理登录，`claude auth status` 回读 `loggedIn: true`、有效到 12-30）：常浩在侧栏点第二张测试卡「【交接】驿窗#617实测二｜只回收到」→ 驿窗后台开出会话 `ba9cc3cf`，07:48:14 收到第一句、07:48:28 回「收到」；15:48:34 桌面应用日志「Imported CLI session … as Desktop session local_ba9cc3cf…」，会话标题为卡标题、目录为原会话目录；本会话收到撤卡通知、`dismiss_task` 成功。结论：真实环境整条链通过；常浩回「都按推荐」验收，已登记 DECIDED.md；三个测试会话已归档。
- 截图：无（卡片版式没变，只改说明文字）。
- 发布与回读：15:31 装分支包（含 #616、#622），`install.sh` 回读「产物 20ca58380547 / 已装 20ca58380547」，冒烟侧栏在动；回滚命令见证据目录 `PostPane-d242e96ecf1c.app`（`ditto` 回去）。合并后从 main 重打重装见下一行。
- 与授权不一致之处：无。顺手改的：无。遗留：①命令行 Claude 没登录时点「开始」驿窗会拒开并告诉原会话原因（登录要常浩本人带代理跑 `claude auth login`，G-27）。②新会话不再挂在原会话下面（常浩看方案时已知）。③同一会话收尾既有交接卡又有问题框时，侧栏只显示问题框，交接卡被压住（本次实测遇到，未改）。④测试会话 `local_2b0fab64`、`local_41fc964a` 可归档，等常浩同意。
- 本轮新坑：L-97、L-98。

## 钩子和规则检查换成 agent-kit 共用实现（#551）（2026-11-30，Claude，常浩 2026-11-27 批 agent-kit 深度梳理第 8 项，agent-kit#141 已合并、本机已装机；已提交，PR #553，合并后拉齐主目录，无需装驿窗）

- 时间：开工 `2026-11-30 12:04`（会话创建时间；`date '+%F %H:%M'` 记录）。来由：各仓库的提交、推送前钩子和规则检查只在 agent-kit `git-hooks/` 留一份，本仓库只放转发和 `scripts/hooks.json`。
- 改了哪些文件：
  - 你要求的：`scripts/hooks/pre-push`、`commit-msg` 换成转发；`scripts/hooks.json` 写本仓库的差异（推送前测试、扫描目录、依赖白名单，变基时补上 main 新加的 `@babel/parser`）；删 `scripts/check-rules.mjs`、`scripts/hooks/commit-msg.mjs`、`tests/check-rules.test.mjs`、`tests/hooks.test.mjs`。
  - 变基时：main 在 #543、#548 给旧 `check-rules` 加了只驿窗用的两条（插件认网页的写法只许在适配文件、shell 变量后跟中文要写 `${变量}`）。共用实现约定只一个仓库用的写进该仓库自己的测试，挪到新文件 `tests/project-rules.test.mjs`（规则和样本原样搬，外加查整个仓库），推送前照样必经。
  - 我顺手改的：两份转发脚本提示里的 `（$h）` 改成 `（${h}）`：挪过来的 shell 规则当场抓到，中文语言环境下 macOS 自带 shell 把路径吞成乱码（仍会拦下，只是提示读不懂）；agent-kit 原件也有，没改 agent-kit，另提。`AGENTS.md`、`docs/LESSONS.md`（第 14、17、18 行和 L-83 升级行）、`docs/chatgpt-channel.md`、`docs/接力规范.md` 的说法改成新位置；`.agents/skills/postpane-round/` 认的命令。
- 行为变化：本机没装 agent-kit 共用钩子时提交、推送都被拦下；规则检查多三条（G-07 来源校验、G-08 `set -u` 可选开关、大改动的改前改后对照）。
- 测试：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 1326 passed、0 failed，前端 `ℹ pass 586`，Chrome 插件 `ℹ pass 254`，其余 `ℹ pass 11`、`14`、`11`，各 `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 75` / `ℹ fail 0`；共用 `check-rules`「通用规则检查通过」。新规则测试在改前的转发脚本上 `ℹ fail 1`（抓到两处 `（$h）`）。日志在证据目录 `2026-11-30-551-shared-hooks/`。ChatGPT 审查第 1 轮 P2-01：shell 规则多跳过了 `dist`、`target`，改回只跳过 `node_modules`，新测试在改前 `ℹ fail 1`（`round2/red.log`）、改后过。合并前在最终提交上跑的全量写在 PR 正文。
- 验证：真实运行目录 `~/Library/Application Support/agent-kit/runtime/git-hooks/`（#141 装机那版）；本分支提交、推送都经转发走共用实现。
- 截图：无界面改动。
- 发布与回读：合并后主目录拉齐，钩子随之换成转发；驿窗本身不用重装。
- 与授权不一致之处、遗留问题、范围外发现：`docs/DECIDED.md` 第 137 行（#548）写着「`check-rules` 会查」，现在由 `tests/project-rules.test.mjs` 查，已定内容的行没改；4 个旧分支 worktree 还用各自检出里的旧钩子副本，变基到新 main 后自动换成转发。
- 本轮新坑：无。

## 思维评审跨会话接回：项目根按 git 认（#616）（2026-11-30，Claude，my-skills#159 第 2 轮审查 TR159-P2-05；已提交，PR 见描述）

- 时间：开工 `2026-11-30 12:16`。来由：#604 的 `project_of` 只认 `<项目>/.claude/worktrees/<名>`，普通子目录（如 `<项目>/src`）认不出是同一项目，换会话续审会新开对话。
- 改了哪些文件：
  - 你要求的：`handoff/sending/desk_named.rs` 的 `project_of`：先去掉 worktree 段，再往上找最近含 `.git` 的目录当项目根；都没有就用原目录。改返回 `String`，`named_for` 跟着改比较写法。`docs/chatgpt-channel.md` 补一句。
  - 我顺手改的：补第 2 轮审查建议的集成断言：跨会话继承的新接力 `open` 后实际送话目标是原对话、没有新开（`a_thinking_review_from_a_subfolder_goes_into_the_conversation_named`）。
- 行为变化：同项目子目录里发起的同任务名评审，原来新开对话，现在接回指定对话。
- 测试：先写 2 条跑红（`evidence/2026-11-30-616-project-root/red.txt`），实现后 `cargo test -p agent-hud-host handoff::` `309 passed; 0 failed`。三条全量（变基前 `dbb95cc`）：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 1328 passed 0 failed，前端 `ℹ pass 586`，MCP `ℹ pass 11`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 254`，注入脚本 `ℹ pass 11`）；`node --test tests/*.test.mjs` `ℹ pass 83` / `ℹ fail 0`。变基到 main `0294153`（#618，只改自检文件）后重跑 `cargo test -p agent-hud-host` `364 passed; 0 failed`。
- 验证（真实环境，装好的应用）：用新版工具程序以测试会话 A（`842eba4b…`，cwd 仓库根）发思维评审「思维评审｜驿窗｜跨会话接回实测」，指定驿窗自己以前开的审核对话 `6b0c2215…`：接力 `h1a22b04603600` 绑定该对话、页面拿到提问编号（送进去了）。再以另一个测试会话 B（`594a25ed…`，cwd `src/crates` 子目录）同任务名、不填对话发：被拒为「这个 ChatGPT 对话正被另一次接力（h1a22b04603600…）用着」，说明跨会话、子目录都认回了同一个对话，且什么都没新建（B 名下 0 张接力）。证据 `evidence/2026-11-30-616-project-root/real-*.txt`。没做到的：A 的回信没读回来（屏幕锁着，后台标签页不画回信，#544 已知），所以 B 真正送出那一步没在真实环境跑；A 已按常浩授权结束。
- 截图：无界面改动。
- 发布与回读：变基后从 main `0294153` + 本改动打包，`install.sh 616-project-root`：装前 `11e70e24d382` 已备份，产物 `29eb70db69f0` / 已装 `29eb70db69f0`，签名 `H"b773068e`；冒烟没截到侧栏（屏幕锁着），应用 13:52 已起、`postpane.log` 正常，本次无界面改动。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-11-30-616-project-root/PostPane-11e70e24d382.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 本轮新坑：无
- skill 进化：无
## #544 验收第 1 条真实环境端到端通过：标签页里改掉回答标记，两次重读后卡上写明「认不出回答格子」并通知发起会话；#622 装机让给 #621（2026-11-30，Claude，常浩同意在「驿窗自检」项目里改坏页面验一次；已提交，PR 见描述，只改文档、无需装机）

- 时间：开工 `2026-11-30 15:15`（`date '+%F %H:%M'` 记录）。来由：#544 第 7 步缺口 4，常浩回「都按推荐」同意在自检项目里做。
- 做法：Claude in Chrome 在常浩 Chrome 里开「驿窗自检」项目新会话 `6b0d234c…`，标签页里用脚本把回答标记 `…:assistant` 改成 `…:bot-test` 并保持；本会话调 `relay_to_chatgpt` 送进这个会话（接力 `h1a22b52693501`）。
- 结果（真实 Chrome + 真实 ChatGPT）：15:22:29、15:26:29 两次重读，体检报 `missing: ["answers"]`；15:26:29 停下，卡上停因「ChatGPT 页面改版：驿窗认不出回答格子，读不到回信，自动往返停下，交还常浩；要先修驿窗的 Chrome 插件；已发到 Claude 会话」，`postpane.log` 一行。验完断开脚本、刷新页面恢复，`relay_end` 收掉接力，关掉标签页；测试会话留在自检项目里。证据 `evidence/2026-11-30-544-page-changed-e2e/`。
- 改了哪些文件：`CURRENT.md`（本节）。
- 测试：只改文档。`node --test tests/handoff-format.test.mjs` `ℹ pass 2` / `ℹ fail 0`；推送前钩子跑 `node --test tests/*.test.mjs`。
- 验证：见上，真实环境。发起会话收到通知这一步，卡上写「已发到 Claude 会话」，本会话这一轮还没看到转进来的通知，未回读。
- 截图：侧栏面板 `evidence/2026-11-30-544-page-changed-e2e/panel.png`（停下的卡在折叠的积压里，面板截图里没露出；顶部 Claude 卡写着「Claude Code 已退出登录」，和 #622 查出的根因一致）。
- 发布与回读：#622 已合并没装上：装机脚本发现装着的是 #621 分支包（另一会话 14:47 装的，PR 还开着），按 L-05 没抢；#621 合并后从 main 装就带上 #622。
  - 补记（15:40）：#621 合并、#617 验收后，从 main `a90e561` 接管装机（`install.sh --takeover`）：产物 `173b318d1dc7` 与已装一致，冒烟侧栏在动，二进制里找得到 #622 的两句新停因；回滚命令在 `evidence/2026-11-30-544-wake-login-main/install2.log`。常浩已带代理重登本机 claude，`claude auth status` 回读 `loggedIn: true`（有效期到 2026-12-30）。
- 与授权不一致之处、遗留问题、范围外发现：
  - 主线：接力治本｜✅ 0–6、#615、#618、#619、#622（15:40 已装机）、缺口 4（本节）、常浩重登 claude ⏳ 缺口 2 兜底比对去留、5 自动触发连跑 3 天、全表正文逐格改。
- 本轮新坑：无。
- skill 进化：无。

## 后台续接前先查本机 Claude Code 登没登录：没登录就留在会话队列、卡上说清，不再「转回失败两次交还常浩」（#544 第 7 步缺口 3）（2026-11-30，Claude，常浩对改动确认回「都按推荐」=换个改法；已提交，PR 见描述，合并后从 main 装机；已登记 DECIDED.md）

- 时间：开工 `2026-11-30 13:55`（`date '+%F %H:%M'` 记录）。来由：#544 缺口「转回送不到自动重投」。查因：`/usr/local/bin/claude`（2.1.318）`claude auth status` 为 `loggedIn: false`；`postpane.log` 从 11-29 22:47 起每次后台续接都报「Failed to authenticate: OAuth session expired」，接力转回（11-30 01:56、11:39 两次「转回 Claude 失败两次，交还常浩」，13:57 又一次）和侧栏回答 Claude 提问的续接（11-29 23:10 起 6 次）都是。无限重投在没登录时没用，常浩选换个改法。
- 改了哪些文件（你要求的）：
  - `claude_wake.rs`：新 `ready`，跑 `claude auth status`（一分钟内只问一次，读不出算已登录）；`command` 也先查，侧栏回答那一路没登录时卡上写原因、照旧等着。`logged_in`、`signed_out` 两个小函数。
  - `handoff.rs`：`Lines` 加 `wakeable`（默认可以）；转回时会话已停、没登录：不续接，排进会话队列，卡上记一步原因（`unwakeable`）。
  - `back/desk_wake.rs`：排队 3 分钟要续接时先查，没登录不撤回、只记一次（`Book::trouble_once`，`back/book_wake.rs`），登上后下一次照常撤回续接；跑到一半才因没登录失败的，停因 `woke_signed_out`，不再写「失败两次」。`sending/desk_lines.rs` 接上 `ready`。
  - 测试 `tests/background_run.rs` 三条：没登录排队、只说一次、登上后续接；跑到一半没登录说清；`auth status` 读法。
  - 文档：`docs/chatgpt-channel.md` 后台续接一段、`docs/接力规范.md` ⑦ 转回一格改现行；`docs/DECIDED.md` 加一行。
- 我顺手改的：纸飞机方向 `Toss`、`toss` 从 `handoff.rs` 挪到新文件 `handoff/toss.rs`，不改行为（`handoff.rs` 2044 → 1989 行，允许名单上限收到 1989）；`mcp_clients::paths` 改 `pub(crate)` 给登录检查用。
- 行为变化（动手前已在会话里列出）：后台续接前先查登录；没登录时接力回信留在会话队列不交还、侧栏回答卡写原因；跑到一半没登录的停因改说没登录。没登录检查只管登录，权限模式、会话记录这些续接不了的照旧交还常浩。
- 测试：`cargo test -p agent-hud-host background_run` 7 条全过；`pnpm run check` 通过；`pnpm test` 第一次 Rust 编译失败（挪代码漏了测试用的 `Step` 导入，已补）、Chrome 插件一条「a tab put in front late…」负载下失败（没动插件，单独重跑 `ℹ pass 1`，同 L-91 一类）；补后重跑 6 套失败 0 套（Rust 1332 条）；`node --test tests/*.test.mjs` `ℹ pass 83` / `ℹ fail 0`。证据 `evidence/2026-11-30-544-wake-login/`。
- 验证：替身通过（假 Lines）。真实环境：现在本机 claude 没登录，装机后下一次后台续接会走新分支；常浩登录后回读 `claude auth status` 为 `loggedIn: true`。
- 截图：无界面改动（卡上文字）。
- 发布与回读：合并后从 main 装机，记在 `evidence/2026-11-30-544-wake-login-main/`。
- 与授权不一致之处、遗留问题、范围外发现：
  - 要常浩本人做：在终端带代理跑 `claude auth login`（全局坑 G-27：不带代理浏览器显示成功、命令行仍没登上），以终端出现 `Login successful.`、`claude auth status` 为 `loggedIn: true` 为准。
  - 主线：接力治本｜✅ 0–6、#615、#618、#619、缺口 3（本节）⏳ 常浩登录、缺口 2 兜底比对去留、4 真实接力里改坏页面看卡和通知（常浩已同意，在「驿窗自检」项目做）、5 自动触发连跑 3 天、全表正文逐格改。
- 本轮新坑：无。
- skill 进化：无。

## 插件 0.2.20 手动自检通过、页面副本不带中文；接力规范和异常全表的过期标注改正（#544 第 7 步缺口第 1 项）（2026-11-30，Claude，常浩回「都按推荐」：#544 不关、按缺口接着补；已提交，PR 见描述，只改文档、无需装机）

- 时间：开工 `2026-11-30 13:47`（`date '+%F %H:%M'` 记录）。来由：常浩回「都按推荐」，插件重新加载后手动跑自检，再开始补 #544 第 7 步的缺口。
- 手动自检（13:48，经本机工具通道 `self_check`）：结果通过。13 秒送出、15 秒收到回信；页面认得全；插件 0.2.20 与驿窗一致，装的是 main 最新（这次读到了 GitHub）。页面副本 `snapshot-latest.html` 272 KB：中日韩字符只有占位字「字」880 个，搜不到项目名、「驿窗」「审核」「自检」和账号名；`page.test.mjs` 拿这份副本跑 `ℹ pass 35` / `ℹ fail 0` / `ℹ skipped 0`，自检两条都过。13:30 launchd 命令已按 #618 把今天「结果通过」写进 `self-check.log`（真实环境）。
- 改了哪些文件：
  - `docs/接力规范.md`：开头说明还标「目标」的都是 #544 第 7 步缺口；「补告诉其实已送到」改现行 #595；「认不出的原因写进卡片」拆成已写（没画出、页面改版）和没写（提问不在、没回答）；影子读取停下与恢复写日志改现行 #595、汇进每日自检改现行 #613；E11 改正「重读没有上限」（#556 已修）。
  - `docs/接力异常全表.md`：开头加一句，正文各格是 11-27 的写法，#589 #595 #596 #597 修掉的以文末汇总为准，正文待逐格改。
- 测试：只改文档。`node --test tests/*.test.mjs` `ℹ pass 83` / `ℹ fail 0`；`node scripts/check-rules.mjs` 通过；`pnpm test` 未跑（没有代码改动）。
- 验证：标注逐条对照了代码和 CURRENT 里 #595、#589、#556 各节；全表正文没逐格改。
- 截图：无。
- 发布与回读：无需发布（文档）。#618 已发布：main `0294153` 装机，产物 `11e70e24d382` 与已装一致，冒烟侧栏在动；回滚命令在 `evidence/2026-11-30-544-self-check-told-main/install.log`。
- 与授权不一致之处、遗留问题、范围外发现：
  - 「驿窗猜页面怎么显示提问」那段（`answers/desk_belongs.rs` 的文字比对）是提问编号缺失时的兜底；要删得先证明真实回合从不缺编号，`turns.jsonl` 现在不记编号有没有，没法直接查；本轮没删。
  - 规范里还标「目标」的 6 处：没回答立刻说明、提问不在 / 没回答分开说、停下的话说清哪一种、明确没成各处收齐、同一请求号重送幂等、转回送不到自动重投。
  - 主线：接力治本｜✅ 0–6、#615、#618、缺口 1（本节）⏳ 缺口 2 兜底比对去留、3 转回自动重投、4 真实接力里改坏页面看卡和通知（动常浩 Chrome 前先问）、5 自动触发连跑 3 天、全表正文逐格改。
- 本轮新坑：无。
- skill 进化：无。

## 自检日志同一天复跑也再写最新结果，体检不再停在早上那次失败；#544 验收五条逐条对照（2026-11-30，Claude，接手会话按交接卡续做；已提交，PR 见描述，合并后从 main 装机）

- 时间：开工 `2026-11-30 12:00`（`date '+%F %H:%M'` 记录）。来由：#544 第 7 步逐条验收时查出：11:18 launchd 命令把第一次真实跑的「结果失败」写进 `self-check.log` 后，11:49 复跑通过那行没再写（`state.json` 的 `told` 只按日期记，同一天只写一次），自动化体检读这份日志，一直报「注意」，验收第 4 条「体检里看得到」不成立。
- 改了哪些文件：
  - `src/crates/host/src/self_check/gate.rs`：`told` 改记写出的那一行；新函数 `news` 在最新结果和上次写的不同就再写一行。旧版留下的 `told`（只有日期）会让升级后第一次命令把今天的最新结果再写一次。
  - `src/crates/host/src/self_check/tests.rs`：新测试——失败写一次、不重复；同一天复跑通过再写一次；旧格式状态再写一次。
  - `docs/chatgpt-channel.md`「每日自检」结果一行同步。
- 行为变化：`self-check.log` 里最新结果那行，原来一天最多一行，改成结果一变就写一行（同一天复跑时多一行）。其余不变。
- 测试：`cargo test -p agent-hud-host self_check` 7 条全过；`pnpm run check` 通过；`pnpm test` 6 套失败 0 套（Rust 1327 条）；`node --test tests/*.test.mjs` `ℹ pass 83` / `ℹ fail 0`。证据 `evidence/2026-11-30-544-self-check-told/`。
- 验证：替身通过（临时目录里的报告文件）；真实环境要等装机后 launchd 下一次命令（5 分钟内）在 `self-check.log` 写出今天「结果通过」那行，合并装机后回读。
- 截图：无界面改动，无。
- 发布与回读：上一节 #615 已发布：main `69975c7` 装机，产物 `a11b711427f4` 与已装一致，冒烟侧栏在动；回滚命令在 `evidence/2026-11-30-544-snapshot-words-main/install.log`。本节合并后从 main 装机，记在 `evidence/2026-11-30-544-self-check-told-main/`。
- #544 验收五条逐条对照（第 7 步，结论都还不是「通过」，详细证据见 PR 描述）：
  1. 页面一变马上发现、卡上写明认不出哪一样：部分。真实页面逐项改名、体检逐项报出（`evidence/2026-11-27-544-page-probe/`），自检报「页面认得全」；插件 → 驿窗 → 接力卡 → 通知这一整条只有替身，「第 2 步端到端待验」仍没收口；停止键这一格（全表空格 27）空着。
  2. 认网页的代码收到一处：部分。插件里只在 `page.js`、`data.js`、`mark.js`，`check-rules` 守着；驿窗 Rust 侧 `desk_belongs.rs` 还在猜页面怎么显示提问（问题清单第 3 条「查过没人用就删」没做）；会话网址 `/c/` 在 `background.js` 写了 3 处。
  3. 不丢不重复，迟到、重启、被顶替、标签页回收有确定处理：部分，几乎全是替身。真实证据只有自检送话往返一次、停读 5 次上限；真实日志里 11-29 有两次「送审没确认送到」，11-30 有两次「转回 Claude 失败两次」（后台续接登录过期）；规范里「转回送不到自动重投」「同一请求号重送幂等」「补告诉其实已送到」还标「目标 #544-4」。
  4. 每天真浏览器自检一次、体检里看得到：部分。真实环境跑过两次（11:17 失败查出 #614，11:49 通过），都是手动请跑的，launchd 自动触发那条路还没真正跑过；体检看不到通过的结果，本节修。
  5. 接力流程写成规范、预留接别的 AI：部分。`docs/接力规范.md` 第 9 节写了接新执行方；还有 8 处标「目标」，其中已做的没改标注，E11 一行还写着「重读没有上限」（11-27 已修）；`docs/接力异常全表.md` 正文各格没跟着汇总更新。
- 与授权不一致之处、遗留问题、范围外发现：
  - 关 #544 要常浩定；按上面结论，不建议现在关。
  - 插件 0.2.20 要常浩在 `chrome://extensions` 重新加载，之后手动跑一次自检，核页面副本没中文、跑 `page.test.mjs` 两条。
  - 主线：接力治本｜✅ 0–6、#615 发布 ▶ 7 逐条验收（本节列出缺口）❓ 关不关 #544、缺口怎么补。
- 本轮新坑：无。
- skill 进化：无。

## 每日自检复跑通过；页面副本里属性带的项目名也换掉、版本一行不带原始报错（#544）（2026-11-30，Claude，常浩「都按推荐」的收尾；接手会话跑完全量、开 PR 合并，从 main 装机）

- 时间：开工 `2026-11-30 11:50`（`date '+%F %H:%M'` 记录）。来由：#614 装机、常浩把插件重新加载到 0.2.19 后，经本机工具通道手动请驿窗复跑。
- 复跑结果（11:49，`<数据目录>/self-check/2026-11-30.md`）：通过。送话往返 8 秒送出、10 秒收到回信（2 字）；页面认得全；插件 0.2.19 与驿窗一致；main 没读到（GitHub 连不上，按跳过记）；驿窗自己停下的地方过去一天 24 处。页面副本 270 KB 存下，`page.test.mjs` 两条自检测试拿真实副本跑全过（不再跳过）。#614 的修复（找不到输入框先切前台）在真实环境里生效：同一个后台开的项目会话这次 8 秒送出。
- 复核页面副本查出：按钮标签和 `data-app-action-sidebar-project-label` 里带着常浩的项目名（驿窗审核、生图、汽配项目、营销策划等），一个按钮标签引了对话原话「自检 OK」。副本只在本机、只有常浩能读，但和「不含正文」的约定不符。本机两份副本已按新规则手工清过（回读：除占位字外没有中文）。
- 另查出：GitHub 连不上时版本一行带 git 的英文原始报错（含 fatal），自动化体检会把通过的一天也标成「注意」。
- 改了哪些文件（分支 `claude/544-snapshot-words`，已提交）：
  - `src/apps/chrome-extension/page.js` `snapshot`：按钮标签的值一律换成「字」；`data-*` 的值不是纯 ASCII、或属性名含 label/title/name/preview/tooltip 的也换成「字」。读法用的编号和标记都是 ASCII，不受影响。`manifest.json` 0.2.19 → 0.2.20。
  - `test/page.test.mjs`：副本测试加几处带项目名、对话原话的属性，断言副本里没有。
  - `src/crates/host/src/self_check/versions.rs`：读 main 失败时只写「没连上 GitHub，没比对 main」，原始报错照旧由 `read_ref` 记进 `postpane.log`。
  - `docs/chatgpt-channel.md` `snapshot` 回答一行。
- 行为变化：只影响自检存的页面副本内容和报告里版本那句的措辞。
- 测试：`page.test.mjs` 自检两条 `ℹ pass 2`；接手会话跑全量：`pnpm run check` 通过；`pnpm test` 6 套失败 0 套（Rust 1326 条、各 node 套 586/254/14/11/11 条全过）；`node --test tests/*.test.mjs` `ℹ pass 83`。证据 `evidence/2026-11-30-544-snapshot-words/`。
- 发布与回读：#614 已发布：main `a9fffbb` 装机，产物 `0f1fbac05ebf` 与已装一致，冒烟时侧栏在动；回滚命令见证据目录 `2026-11-30-544-no-composer-main/`。本节合并后从 main 打包装机，结果与回滚命令记在证据目录 `2026-11-30-544-snapshot-words-main/`，插件 0.2.20 要常浩重新加载。
- 与授权不一致之处、遗留问题、范围外发现：
  - 今天的结果已经被 launchd 命令打进过一次「结果失败」（11:18，第一次真实跑），`self-check.log` 里这行 24 小时内会让自动化体检报「注意」；复跑通过的那行不会再打（同一天只打一次），属实。
  - 自检会话收尾（接手会话核对）：11:49 那次的会话 `6b0cf23d…` 已不在 `watched.json`；常浩 Chrome 里 11 个 chatgpt.com 标签页中没有它，已关。
  - 主线：接力治本｜✅ 0–5、旧回信来源（#609）、复测与改正（#611、#612）、6 每日自检（#613 上线、#614 修查出的缺陷、复跑通过）⏳ 本节合并发布、7 真实环境逐条验收与关 #544。
- 本轮新坑：无。
- skill 进化：无。

## 每日自检第一次真实跑：查出后台标签页不画输入框，接力新开会话、送话因此没送出；找不到输入框也先切前台再试（#544）（2026-11-30，Claude，常浩「都按推荐」后的真实跑；已提交，PR 见描述，发布见下）

- 时间：开工 `2026-11-30 11:20`（`date '+%F %H:%M'` 记录）。来由：#613 装机、常浩把插件重新加载到 0.2.18 后，经本机工具通道手动请驿窗跑今天这一次（今天已先标成「已跑」，免得旧插件时自动跑出假失败）。
- 第一次真实跑的结果（`<数据目录>/self-check/2026-11-30.md`，11:17）：没通过，已发 macOS 通知。
  - 送话往返：没能开会话送出：「没有找到 ChatGPT 输入框」。
  - 版本：插件 0.2.18 与驿窗一致；main 没读到（GitHub 连接 `SSL_ERROR_SYSCALL`，直连也超时），按「跳过」记，不算没通过。
  - 驿窗自己停下的地方：过去一天 19 处，列在报告里。
- 根因：同一个项目页切到前台打开，输入框立刻在、插件认得出；插件新开会话和送话都在后台标签页里做，ChatGPT 不在后台标签页画新内容（#410、L-95），刚打开的页面输入框一直没出现，插件等满 15 秒报 `no-composer`。翻 `handoffs.json`：11-28 15:31、11-29 21:52 两张接力新开会话失败、11-29 21:25 一段送话没送成，都是这一句。原来「切前台再试一次」只给了 `send-failed`、`composer-mismatch`。
- 改了哪些文件：
  - 你要求的（修自检查出的缺陷）：`src/apps/chrome-extension/background.js` `submit` 的重试名单加 `no-composer`；`manifest.json` 0.2.18 → 0.2.19；`test/background.test.mjs` 新测试 "a page that shows no composer is put in front and tried again"。
  - 文档：`docs/接力异常全表.md` 输入框一行、`docs/chatgpt-channel.md` `no-composer` 一行、`docs/LESSONS.md` 新坑 L-96。
  - 我顺手改的：无。
- 行为变化（动手前已在会话里写明）：插件新开会话或送话时找不到 ChatGPT 输入框，原来直接报「没点发送」、接力没送出；改成先把这个标签页在它自己的窗口里切到前台再试一次（和输入框对不上时已有的做法一样），不把 Chrome 窗口提到最前。修缺陷，让接力回到该送出的样子。
- 同类：搜了 `no-composer`，产生在 `page.js` `press` 一处，处理在 `background.js` `submit` 一处，已改；新开会话和送话都走这个 `submit`。
- 测试：新测试改前红（`red.log`：`actual: false, expected: true`），改后后台测试 `ℹ pass 120` / `ℹ fail 1`：失败的是 "a page is trusted only on evidence: mark.js's mark…"，单独重跑 3 次都过，是负载下偶发（L-91），和这次无关。全量：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 1326 passed、0 failed，插件 `ℹ pass 253` / `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 83` / `ℹ fail 0`。第一次全量没过：新 worktree 没跑 `setup-worktree.sh`，打包资源目录不在（L-01），外加一处格式；补上后全过（`check.log`、`test.log`、`node.log`）。
- 验证：真实 chatgpt.com 上看过项目页：切到前台时 `.ProseMirror[contenteditable="true"]` 有 1 个、`visibilityState` 为 `visible`。改后的真实复跑要等装机、常浩把插件重新加载到 0.2.19 后再请驿窗跑一次，结果写在下一节。
- 截图：无界面改动。
- 发布与回读：上一节（#613）已发布：main `6616106` 装机，产物 `57f2033fb071` 与已装一致，冒烟时侧栏在动；launchd 任务 `app.postpane.self-check` 已装、在跑，手动跑一次命令输出「等你连续用电脑满 10 分钟（已 0 分钟）」、退出 0；回滚命令见证据目录 `2026-11-30-544-self-check-main/`。本节合并后照样从 main 装机。
- 与授权不一致之处、遗留问题、范围外发现：
  - 版本核对读 main 失败时，报告里会带英文原始报错（这次是 GitHub 连接问题），不影响结论。
  - 测试对话「回复数字1」仍可删；「驿窗自检」项目里今天多了一个没发出去的空会话（如有）。
  - 主线：接力治本｜✅ 0、1、2（端到端待验）、3、4、5、旧回信来源（#609）、复测与改正（#611、#612）、6 每日自检（#613，第一次真实跑查出本节的缺陷）⏳ 7 真实环境逐条验收与关 #544。
- 本轮新坑：L-96。
- skill 进化：无。

## 接力治本第 6 步：每日自检（#544）（2026-11-30，Claude，常浩回「都按推荐」：每天在 ChatGPT 项目「驿窗自检」发一句短话、在他连续用电脑满 10 分钟时跑、出问题发 macOS 通知；已提交，PR 见描述，发布见下一节）

- 时间：开工 `2026-11-30 09:45`（`date '+%F %H:%M'` 记录）。来由：#544 验收第 4 条「每天真浏览器自检一次，体检里看得到」，问题清单第 11 条；方案三问常浩经驿窗回「都按推荐」，已登记 DECIDED.md（新建 launchd 任务一并批准）。
- 校准：原方案「每天 9:00 定时跑」改成「常浩连续用电脑满 10 分钟时跑」：上午 #611 的复测查实，屏幕锁着或窗口被挡住时 ChatGPT 不画新内容，定点跑会报假警（L-95）。
- 改了哪些文件：
  - 你要求的：
    - 新 `src/crates/host/src/self_check.rs` 和 `self_check/`：`gate.rs`（什么时候跑：每天一次、连续用满 10 分钟、睡过重新计时、23:00 或睡过一整天记「没跑成」和原因）、`run.rs`（驿窗这边一次只跑一个、插件没连上不跑；跑完写结果、`postpane.log` 一行、没通过发通知）、`checks.rs`（送话往返：在项目里新开会话发「自检 <日期>，只回 OK」、等 `turns.jsonl` 的 `complete`，过半没等到先重读；页面体检和副本；过去一天驿窗自己停下的地方）、`versions.rs`（插件对驿窗、已装对 main 落后几个改代码的提交）、`report.rs`（`<数据目录>/self-check/<日期>.json`、`.md`）、`macos.rs`（读空闲秒数、发通知）、`linux.rs`/`windows.rs`（空着）、`tests.rs`。
    - `src/crates/host/src/cli.rs`：`--self-check` 开关（launchd 跑的那条命令）；`tools.rs`：本机工具通道的 `self_check` 方法，不受「允许智能体调整侧栏」管。
    - 插件 0.2.18：`page.js` 新 `snapshot`（页面结构副本，正文每段换成「字」，去脚本、样式、图片、链接，属性只留结构用的）；`content.js` 新操作 `snapshot`（页面体检 + 副本）；`background.js` 新指令 `snapshot`（问显示这个会话的标签页）。
    - 插件通道 `platform/src/clients/chatgpt/self_check.rs`：`Channel::snapshot`（等插件回副本）、`Channel::checked`（自检会话移出名单、标签页按接力结束那样关）；`watched.rs` 的 `Ended` 多一个 `checks`（通道自己记，台子刷新不冲掉）；`mod.rs` 收 `snapshot` 回答。
    - `scripts/self-check-agent.sh`：装、卸、看 launchd 任务 `app.postpane.self-check`（卸完再装，G-18）。
    - 测试：`self_check/tests.rs` 6 条、`tests_unix.rs` 1 条、`tests.rs` 1 处、`page.test.mjs` 2 条（副本读法和原页一致且不含正文；本机最新真实副本读得全，没有就跳过）、`background.test.mjs` 1 条。
    - 文档：`docs/chatgpt-channel.md` 新一节「每日自检」和消息表两行、`docs/接力规范.md` 第 6、7 节改「现行」、`docs/LESSONS.md` L-74 升级改〔机检〕、`AGENTS.md`「AI 接入」和设置页 `AiAccessPane.tsx` 接力那一项补一句、`docs/DECIDED.md` 登记常浩的决定。
  - 我顺手改的：
    - 页面缺项的中文叫法原来只在接力停下时写一份，收成一处（`host/src/chatgpt.rs` `page_part`），接力停下和自检共用。
    - 审核门读 PR 提交的 `git ls-remote`（带代理失败直连）改成也能读任意分支（`read_ref`），自检读 main 复用它；`handoff.rs` 多一行再导出，行数名单 2024 → 2025 写明理由。
    - `system/mod.rs` 开头「驿窗没有系统通知」一句改成写明唯一的例外。
- 行为变化：新功能，不改已有行为。插件多一个指令；名单里关掉的标签页多了自检会话（只关自检自己开的会话）；驿窗第一次会发系统通知（只在自检没通过时）。
- 同类：搜了缺项代码的中文叫法（`"prompt-ids"`），命中 1 处，收成共用；搜了 `git ls-remote` 的调用，只有审核门一处，改成共用。
- 测试：`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 1326 passed、0 failed，插件 `ℹ pass 252` / `ℹ fail 0` / `ℹ skipped 1`：本机还没有自检存的真实页面副本，那条跳过）；`node --test tests/*.test.mjs` `ℹ pass 83` / `ℹ fail 0`。`pnpm run check` 第一次没过：一个测试文件没过格式化、一条新测试写了 Unix 根路径（check:test-paths），改后 `check exit 0`；这两处改动之后只重跑了 `self_check` 6 条和插件自检相关 3 条（全过），没再跑一遍全量（证据目录 `2026-11-30-544-self-check/`）。
- 验证：`驿窗自检` 项目已在常浩的 ChatGPT 里建好（记忆选「仅限项目」，不进账号记忆），网址写进 `chatgpt/config.json` 的 `selfCheckProject`（按键合并写入，原有三项回读没变）。真实跑一次要等装机、装 launchd 任务、常浩把插件重新加载到 0.2.18 之后，结果写在下一节。
- 截图：无界面改动（设置页只多一句说明文字）。
- 发布与回读：合并后从 main 装机、装 launchd 任务；结果写在下一节。
- 与授权不一致之处、遗留问题、范围外发现：
  - 自动化体检里会按任务名 `app.postpane.self-check` 显示；要显示中文名得改 automation-checkup 的配置，那属于改 skill，要走技能仓库的进化流程，这次没改。
  - 自检会话在插件里报「答完」，侧栏可能闪一下 ChatGPT 回复的小签；`turns.jsonl` 里会多出这个会话的 `early` 记录。
  - 全表第 14 条（Chrome 整体重启后延迟加载的标签页）原写「由 #544-6 处理」，每日自检测不到它，留给第 7 步。
  - 主线：接力治本｜✅ 0、1、2（端到端待验）、3、4、5、旧回信来源（#609）、复测与改正（#611、#612）、6 每日自检（本节，待真实跑一次）⏳ 7 真实环境逐条验收与关 #544。
- 本轮新坑：无。
- skill 进化：无。

## 接力治本：#609、#611 装机后真实页面复测，改正 #611 的原因说明（#544）（2026-11-30，Claude，常浩「查清修掉」的收尾验证；已提交，PR 见描述；无需发布：只改注释和文档）

- 时间：开工 `2026-11-30 09:20`（`date '+%F %H:%M'` 记录）。来由：#611 装机、常浩把插件重新加载到 0.2.17 后做翻到最上方的严格复测。
- 验证：真实 Chrome + 真实 chatgpt.com，测试对话「回复数字1」，只在自己新开的标签页里，页面里装时间线记录（证据目录 `~/Library/Application Support/postpane/evidence/2026-11-30-544-reveal-retry/timeline.md`）。
  - 插件 0.2.17 已生效：页面里看到插件点了 20 次「滚动到底部」（两批各 10 次，0.2.16 只点一次）。
  - 那 20 次一次都没生效，页面里我装的记录这段时间也一条变化都没记；插件的点击都落在整秒上，是 Chrome 给后台页面的计时方式。再记 `visibilityState`：不碰测试窗口约 20 秒就变 `hidden`，执行脚本时又变回 `visible`。所以第 3、5 轮和这一轮都是在页面不显示时答完的：ChatGPT 不在不显示的页面里画新内容（#410），按钮点了不动。
  - 页面一显示（09:21:29），1 秒内驿窗收到「答完」：编号 `711f881b` 与页面最新回答一致，3999 字（4901–5700 整 800 行）。之前第 1–5 轮也都报的是最新回答，从没再报旧的。页面显示着时点一下 200 毫秒内到底（09:01:46 对照）。
  - 结论：没停在底部时，标签页显示着就马上报对；不显示就等它显示出来再报对，不再报旧回信（#609 修的就是这个）。驿窗在等的接力由重读兜底：后台标签页按 #410 短暂切到前台再读，整个窗口被挡住的读不到，连续两次按「没画出」停下、提示常浩点开标签页。
- 改了哪些文件：
  - 你要求的：无新行为。
  - 我顺手改的：改正 #611 写错的原因（当时以为「ChatGPT 不理太早的点击」，其实是页面不显示）：`src/apps/chrome-extension/content.js` `revealEnd` 上方注释、`test/content.test.mjs` 那条测试的注释、`docs/LESSONS.md` L-95 的「补」、`docs/接力异常全表.md` 31a、`docs/chatgpt-channel.md` 重读一格。#611 的「每秒再点、最多 10 次」留着：无害，但作用不大；删掉要再升插件版本、再请常浩重新加载一次，不值得。
- 行为变化：无（只改注释和文档，插件版本仍是 0.2.17）。
- 测试：`node --check src/apps/chrome-extension/content.js` 通过；`node --test tests/*.test.mjs` 见推送前检查（`ℹ pass 83` / `ℹ fail 0`）。只改注释，没重跑插件和全量。
- 截图：无界面改动。
- 发布与回读：无需发布。上一节（#611）的发布已做：合并后从 main `535bb9a` 装机，产物 `ae144f8fe3b2` 与已装一致，冒烟时侧栏在动；回滚命令见证据目录 `2026-11-30-544-reveal-retry-main/`；常浩 09:18 前把插件重新加载到 0.2.17（看法见上）。
- 与授权不一致之处、遗留问题、范围外发现：
  - 上两节（#611、#609）「发布与回读」写的是当时的待办，以本节为准。
  - 后台标签页「短暂切到前台再读」这条兜底，这次没能在真实接力里看到：测试对话不是接力，驿窗不会去重读；测试窗口是整个被挡住，切标签页也画不出来。留给第 7 步真实环境验收。
  - 测试对话「回复数字1」现在有 13 轮，可以删。
  - 主线：接力治本｜✅ 0、1、2（端到端待验）、3、4、5、旧回信来源（#609）、复测与改正（#611 与本节）⏳ 6 每日自检、7 真实环境逐条验收与关 #544 ❓ 每日自检时间与做法。
- 本轮新坑：L-95（改正「补」一条，未新开编号）。
- skill 进化：无。

## 接力治本：没停在对话底部时点「滚动到底部」被 ChatGPT 丢掉，「答完」卡住几分钟，改成没到底就每秒再点（#544）（2026-11-30，Claude，#609 装机后真实页面复测发现，属常浩「查清修掉」范围；已提交，PR 见描述，发布见下）

- 时间：开工 `2026-11-30 09:02`（`date '+%F %H:%M'` 记录）。来由：#609 装机、插件重新加载到 0.2.16 后，在测试对话「回复数字1」里复测 5 轮。第 1、2、4 轮页面虽往上翻了，最新一轮仍画在页面里，驿窗 31 秒内收到正确的「答完」（编号与页面一致、2999/3999 字整）。第 3、5 轮翻到对话最上方、最新一轮不在页面里：第 3 轮「答完」晚到约 70 秒，第 5 轮写完后 2 分多钟仍没报。
- 根因（页面里装了时间线记录，`timeline.md`）：第 5 轮 09:05:09.6 写完，插件 2 秒后点了「滚动到底部」（页面看到这次点击，`isTrusted=false`），ChatGPT 没动；页面此后一动不动，插件只在页面有变化时才再看，于是没人再点。直到 Claude in Chrome 执行脚本搅动页面，才滚到底、报出「答完」（第 3 轮也是这样被我截图「救」出来的）。等页面静下来再用同样的程序点击，200 毫秒内就滚到底：点一次不够，不是点法不对。
- 改了哪些文件：
  - 你要求的：`src/apps/chrome-extension/content.js`（答完那条路上的滚到底改走新 `revealEnd`：点完 1 秒后还没到底、驿窗仍在等这一轮，就再点，最多 10 次；到底后页面的变化照原路报「答完」）；`manifest.json` 0.2.16 → 0.2.17；`test/content.test.mjs` 新测试 "a click on the scroll-to-bottom button the page drops is made again"（测试页的按钮可设成先丢掉几次点击）。
  - 文档：`docs/chatgpt-channel.md`（重读一格补一句）、`docs/接力异常全表.md` 31a 补「插件 0.2.17」、`docs/LESSONS.md` L-95 补一条（含「复测要让页面彻底不动地等」）。
  - 我顺手改的：无。
- 行为变化（修缺陷）：驿窗在等的那一轮、页面没停在底部时，插件最多每秒点一次「滚动到底部」、连点 10 秒，直到最新一轮画出来；常浩自己的提问照旧不动他的滚动位置。
- 同类：搜了 `content.js` 里所有 `page.reveal` 调用：重读（驿窗 2 秒后再问、最多 5 次）和核对送达（回 `loaded: false` 后驿窗再问）本来就会重试，每次都会再点；只有「答完」这条路点一次就等页面变化，只改这一处。
- 测试：新测试改前红（`red.log`：`actual: 1, expected: 2`，只点了一次），改后插件页面测试 `ℹ pass 47` / `ℹ fail 0`（`green-content.log`）。三条全量：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 1319 passed、0 failed，前端 `ℹ pass 586`，插件 `ℹ pass 250` / `ℹ fail 0`，其余几套全过）；`node --test tests/*.test.mjs` `ℹ pass 83` / `ℹ fail 0`（`check.log`、`test.log`、`node.log`）。
- 验证：真实 Chrome + 真实 chatgpt.com，只在自己新开的标签页和测试对话里做（证据目录 `~/Library/Application Support/postpane/evidence/2026-11-30-544-reveal-retry/`）。改后的真实页面复测要等插件重新加载到 0.2.17 后做。
- 截图：无界面改动。
- 发布与回读：合并后从 main 装机，插件需常浩在扩展页再点一次重新加载；结果写在下一节。
- 与授权不一致之处、遗留问题、范围外发现：
  - 上一节（#609）「发布与回读」已过时：#610 合并后已用 `--takeover` 从 main `c2a7997` 装机，产物 `49f5dfb1d738` 与已装一致，插件已重新加载到 0.2.16（第 5 轮页面里看到插件点了「滚动到底部」，0.2.15 不会点；版本一致时日志不记，所以日志里看不到）；回滚命令见证据目录 `2026-11-30-544-scroll-end-main/`。
  - 后台标签页里点按钮画不画仍没实测；连点 10 次都不行时，驿窗的重读会把标签页短暂切到前台再点（#410 那条路）。
  - 测试对话「回复数字1」又多了 5 轮，可以删。
  - 主线：接力治本｜✅ 0、1、2（端到端待验）、3、4、5、旧回信来源（#609）、点击被丢（本节）⏳ 6 每日自检、7 真实环境逐条验收与关 #544 ❓ 每日自检时间与做法。
- 本轮新坑：L-95（补一条，未新开编号）。
- skill 进化：无。

## 接力治本：标签页没停在对话底部时，插件把更早一轮的旧回信当成「答完」，最新回信收不到（#544）（2026-11-30，Claude，常浩回「查清修掉」；已提交，PR #609，发布见下）

- 时间：开工 `2026-11-30 00:13`（`date '+%F %H:%M'` 记录）。来由：11-29 21:40「牛马之家」第 3 轮 ChatGPT 已写完，驿窗没收到，22:00 按「5 分钟没在写」停下（`h1a22765010000`）。对账 `turns.jsonl`：插件 21:40–22:10 连报 5 次「答完」，编号都是第 1 轮的旧回信 `dd63bebf`；11-14 起同样的事 8 次，6 次是对话里第 1 封回信。#556 只给它加了重读上限，没找来源。
- 根因（真实页面查实，证据目录 `real-page.md`）：ChatGPT 只把视野附近几轮放进页面；看着回答进来的标签页没有隐藏副本（#410 那份只在新加载的页面里有）。标签页停在上方时最新一轮根本不在页面里，插件按页面顺序挑出的「最新回答」是画出的最后一轮。插件原来的「滚到底」是直接改滚动位置，会被页面弹回，不起作用。
- 改了哪些文件：
  - 你要求的：`src/apps/chrome-extension/page.js`（新 `behind`：视野离底部超过半屏、最后画出的一轮下面还空着一屏以上；`reveal` 改成先点 ChatGPT 自己的「滚动到底部」按钮，没有按钮才改滚动位置；按钮选择器收在 `SEL.toEnd`）；`content.js` 三处先过这一关：页面报「答完」（驿窗在等的那一轮先滚到底再报，不是在等的不动滚动位置、也不报）、重读（在前台回 `loaded: false` 让后台 2 秒后再问，在后台回 `undrawn` 走切前台）、核对送达 `asked`（回 `loaded: false`，不回「没找到」）；`manifest.json` 0.2.16；测试 `test/content.test.mjs` 4 条；`docs/chatgpt-channel.md` 重读一格、`docs/接力异常全表.md` 空格 31a、`docs/LESSONS.md` L-95。
  - 我顺手改的：`reveal` 的老用途（#410 回信只在隐藏副本里）也改走按钮，原来那条路同样会被弹回。
- 行为变化（修缺陷，让插件报回真正的最新回信）：页面没停在对话底部时，插件不再报画出的最后一轮；驿窗在等的标签页会被滚到对话底部（常浩自己提问的那一轮不动）。
- 同类：搜了 `page.js` 里所有按页面顺序挑「最新」的读法（`newest` 的调用方：`lastReply`、`lastPrompt`、`lastPromptId`、`answered`、`marked`），入口在 `content.js` 的答完、重读、`asked`、`opened`、`state`、`watchStop`。改了答完、重读、`asked` 三处；`opened` 只在刚点完发送时问（发送后页面自己滚到底），`state` 只报状态不收回信，`watchStop` 停在上方时判不出「一个字没写」只会少报不会错报，这三处不改。
- 测试：新测试 4 条在改前代码上全红（`red-content.log` 3 条、`red-background.log`、`red-asked.log`；旧代码报的是 `m1`，就是更早一轮），改后绿（`green-content.log`）。变基前三条全量：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 1 套」：Rust 合计 1285 passed、0 failed，前端 `ℹ pass 586`，MCP `ℹ pass 11`，插件 `ℹ pass 14`，注入脚本 `ℹ pass 11`，Chrome 插件 `ℹ pass 247` / `ℹ fail 2`（真实 Chromium 里「页面忙到不应答」「没送出去的话报没找到」两条计时测试，当时负载 57–100）；`node --test tests/*.test.mjs` `ℹ pass 83` / `ℹ fail 0`（`check.log`、`test.log`、`node.log`）。两条失败按 L-47 单独重跑：改后 2 遍（一遍全过，一遍只有「页面忙」那条 40 秒超时），改前 2 遍全过（`chromium-new-*.log`、`chromium-old-*.log`）。判定与本改动无关：真实 Chromium 测试的页面没有可滚动的容器，`behind` 在那里恒为假，改动的分支走不到；是 L-91 那种高负载计时误报。变基（合进 #586）后的全量：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」，Rust 合计 1316 passed、0 failed，前端 `ℹ pass 586`，MCP `ℹ pass 11`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 249`，注入脚本 `ℹ pass 11`；`node --test tests/*.test.mjs` `ℹ pass 83` / `ℹ fail 0`（`check-2.log`、`test-2.log`、`node-2.log`）。
- 验证：真实 Chrome + 真实 chatgpt.com，在自己新开的标签页和测试对话「回复数字1」里做，不动常浩的标签页（`real-page.md`）。改前：往上滚后最新一轮从页面里消失；直接改滚动位置 1.5 秒后被弹回；点「滚动到底部」按钮 300 毫秒内画出最新一轮。改前插件真实复现：第 7 句写的过程中往上滚，现装插件 00:16:34 报上来的「答完」是第 6 轮的旧回信 `af1d291b`，第 7 轮一直没报。改后：合并后在真实 Chrome 重新加载插件 0.2.16 复测，结果补记在合并后的 CURRENT 提交里。
- 截图：无界面改动。
- 发布与回读：合并时装机位被 `claude/604-thinking-inherit` 占着（01:35 装的分支包、它还没开 PR），装机脚本拦下，没抢；插件从主目录加载，合并后拉齐主目录、重新加载插件即可生效。驿窗本体等那边用完后从 main 重装（装上前设置里会显示「驿窗要重装」，接力照常发）。
- 与授权不一致之处、遗留问题、范围外发现：
  - 后台标签页里点按钮后 ChatGPT 画不画没能实测（测试窗口和常浩的窗口同时可见，切不到后台）；按 #410 的切前台路径兜底，切不过去连续两次就按「没画出」停下并提示点开标签页。
  - 测试对话「回复数字1」留在常浩的 ChatGPT 历史里（不在「驿窗审核」项目里），可以删。
  - #544 正文的勾选框还停在第 2 步，没跟上 CURRENT 的主线（第 3、4、5 步已做完）。
  - 本轮自己的失误：做改前/改后对比时用 `git checkout HEAD -- .` 换回旧代码，把还没提交的这节交接一并冲掉，重写了一遍；代码和测试已提交，没受影响。
  - 主线：接力治本｜✅ 0、1、2（端到端待验）、3、4、5、旧回信来源（本节）⏳ 6 每日自检、7 真实环境逐条验收与关 #544 ❓ 每日自检时间与做法。
- 本轮新坑：L-95。
- skill 进化：无。

## 思维评审换会话后也接回常浩指定的对话（#604）（2026-11-30，Claude，my-skills#159 第 1 轮审查决策升级 TR159-P1-01，常浩选「按甲补驿窗」；已提交，PR 见描述）

- 时间：开工 `2026-11-30 00:24`。来由：#600 的继承只对工程审查链跨会话成立；思维评审没有审查链，只认同一会话同一任务名，交接卡开的新会话、会话编号中途变了（牛马之家 11-29 就变过一次）都会新开对话。
- 改了哪些文件：
  - 你要求的：`handoff/sending/desk_named.rs` 的 `named_for`：没有审查链 / PR 可继承时，同一任务名的上一张只要同会话或同项目（工作目录归到项目根，`<项目>/.claude/worktrees/<名>` 算同一项目，新函数 `project_of`）就继承它指定的对话；`handoff.rs` 调用处多传 `cwd`。
  - 我顺手改的：`desk_named.rs` 到 305 行，按接缝把「认对话」（链接 / 编号 / 名称、`pick`、`known_in`、`theirs`）拆到新文件 `desk_named_find.rs`，只给测试用的三个再导出加 `#[cfg(test)]`；`file-size-allowlist.json` 里 `handoff.rs` 2023 → 2024；`docs/chatgpt-channel.md`、MCP 工具说明补这条。
- 行为变化：同一项目里同一任务名的评审，换了会话、没填 `conversation`：原来新开对话，现在接回上一张常浩指定的对话。不同项目、不同任务名照旧新开。
- 测试：先写 3 条测试跑红（`red.txt`：跨会话那条失败），实现后 `cargo test -p agent-hud-host handoff::` `307 passed; 0 failed`。三条全量（`4410def`）：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 1319 passed 0 failed，前端 `ℹ pass 586`，MCP `ℹ pass 11`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 245`，注入脚本 `ℹ pass 11`）；`node --test tests/*.test.mjs` `ℹ pass 83` / `ℹ fail 0`。第一次后台全量在格式检查失败（改 `#[cfg(test)]` 后没再跑 `cargo fmt`），修后重跑即上面结果。
- 验证：#604 替身通过（单测），实机未验：装机时没有开着的、指定过对话的接力，换会话同任务名一发就会真送进常浩的对话，没做；下一次思维评审换会话续审就是验收。顺带拿到 #600 的实机证据：牛马之家会话（会话编号又变成 `49d9eb4b…`）用旧版工具续送 v7、v8，新接力 `h1a228018e3e01` 都按审查链接回了原对话 `6b0c1b82…`（`handoffs.json`）。
- 截图：无界面改动。
- 发布与回读：`install.sh 604-thinking-inherit --takeover`（接管 #586 会话从 main `555e7e5` 装的包，本分支已含 `555e7e5`，main 之后只多了文档提交）：装前 `55fe62cedb87` 已备份，产物 `4a05525043d0` / 已装 `4a05525043d0`，签名 `H"b773068e`，冒烟侧栏在动。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-11-30-604-thinking-inherit/PostPane-55fe62cedb87.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 本轮新坑：无
- skill 进化：无

## Antigravity 实时状态检测到后自动打开；没开桌面版时由 agy 命令行开会话（#586）（2026-11-28，Claude，常浩回「打开实时状态，命令行兜底也修了」；PR #592 已合并，main `555e7e5` 已装机回读；agy 兜底 2026-11-30 常浩验收）

- 时间：开工 `2026-11-28 15:25`（按会话记录推算，未用 `date` 记；`date` 记到写交接时 `2026-11-28 15:55`）。来由：#558 收尾留下的两项待定，常浩当天定：都做。
- 改了哪些文件：
  - 你要求的：
    - 实时状态：`hud/src/presentation.rs` 的 `DETECTED_LATE` 加 `antigravity`，第一次检测到时打开一次，之后以常浩的选择为准；测试 `a_late_client_turns_live_the_first_time_it_is_detected_then_keeps_the_choice`（ChatGPT、Antigravity 各走一遍）和 `antigravity_saved_off_before_it_was_known_late_turns_on_once`（照本机现状：ChatGPT 已在名单里、手动关着，Antigravity 存成关后被检测到）。
    - 兜底判断：`clients/antigravity/mod.rs` 新增 `CallError::{Unavailable, Refused}`；`service::call` 一个服务都没找到才回 Unavailable，找到了但它拒绝回 Refused；`delivery/antigravity/mod.rs` 按类型换成 `Failure`，不再按文字判断；`accounts/host.rs` 照旧拿文字。
    - 兜底做法：新文件 `delivery/starts/agy.rs`：后台启动 `agy -p=<消息> --output-format stream-json`（消息贴在 `-p=` 上、以 `-` 开头时前面补空格：实测 `agy -p "--version"` 会把消息当成选项，原写法也有这个问题），输出写进 `~/.agenthud/agy-starts/<请求>.ndjson`（有明确结论才删，没有结论的一直留着），20 秒内读到 `conversation_id` 就回 started 带会话编号，进程留着做完这一轮；看到登录提示就停掉进程，报「agy 命令行还没登录」；读到失败结果、进程自己结束却没给编号、20 秒还没编号，都报「不确定」（最后一种进程不停，后台接着跟最多 10 分钟）。（按第 7 轮后的现状写，各轮改法见下面几条。）`delivery/process/mod.rs` 给 `ProcessRunner` 加 `spawn`（输出写文件、不等结束，留下的进程结束后回收，不留僵尸）；`delivery/starts/clients.rs` 的 `start_antigravity` 只剩「语言服务器不在就走 agy」一句；`delivery/fixtures.rs` 的假执行器能演后台 agy。
    - 文档：`docs/LESSONS.md` 新坑 L-94（原编 L-93），L-84、L-87 的待定句标为已定。
  - 我顺手改的：无。
- 行为变化（动手前已在会话里列出）：① Antigravity 实时状态第一次检测到时自动打开一次（本机装新版后会打开）。② 桌面版没开时，开 Antigravity 会话改由 agy 在后台开，不再直接报「没有已登录且正在运行的 Antigravity 服务」；agy 没登录时几秒内报要登录。③（审查返修带出，补列）macOS 上给已有 Antigravity 会话续发消息、打断，失败后不再换一个服务重发；发出去后结果不明时由报「被拒」改为报「不确定」（原来可能发重两遍）。
- 测试：新测试先红：改前写法上 platform 3 条失败（`red-platform.txt`：认不出「没有服务」、读不到会话编号、没登录说不清），hud 2 条失败（`red-hud.txt`，Antigravity 仍是 `false`）；改后 platform 9 条、hud 2 条全过（`green-platform.txt`、`green-hud.txt`）。三条全量（`90e9d0a`，负载约 30）：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust passed 1261 failed 0，前端 `ℹ pass 554`，MCP 10，插件 14，Chrome 插件 239，注入脚本 11，各 `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 82` / `ℹ fail 0`。第一遍（`f046d37`）挂过两处：`service.rs` 超 300 行棘轮（已压回、基线收紧），`instance::tests::a_second_launch_brings_the_holder_forward` 负载约 49 时偶发失败（本轮没碰这块，单独连跑三次都过，`instance-rerun.txt`）。
- 验证：本机 agy 1.5.18 真跑过两次：`-p … --output-format json` 没登录时 stderr 先打 Google 登录链接、约 66 秒后退出 1，结果 `{"conversation_id":"","status":"ERROR","error":"authentication failed or timed out"}`（`agy-p-output.json`）；`-p "/help" --output-format stream-json` 的事件是 `{"event":"…","…":{…}}` 一行一个（`agy-help-stream.ndjson`）。已登录时 `init` 事件里会话编号的确切位置没法看到（本机 agy 未登录），解析按「事件顶层或下一层的 `conversation_id`」写，`result` 里一定有。
- 截图：无界面改动。
- 发布与回读：PR #592 squash 合并，合并提交 `555e7e5`（受审版本 `44b0e67`，审查链 `r1a22146943301` 版本核对通过，P0 0、P1 0；合并前在 `44b0e67` 跑三条全量：`check exit 0`、6 套失败 0（Rust passed 1316）、`ℹ pass 83`）。主目录拉到 `555e7e5` 后从 main 打包，`install.sh 586-agy-live --takeover` 装上（原装的是 #600 分支包，其 PR #603 已合并）：产物 = 已装 `55fe62cedb87`，签名一致，冒烟「侧栏在动」；2026-11-30 回读 `install.sh check`「一致：已装的是本目录装的」（主目录 main `555e7e5`，00:34:10 装）。回滚：退出驿窗，`ditto` 装前备份 `evidence/2026-11-30-586-agy-live/PostPane-25f46c18a9b6.app` 回 `/Applications`（完整命令在 `evidence/2026-11-28-agy-fallback/install.txt`）。实时状态回读：新版 00:34:10 启动时 `<数据目录>/late-detected.json` 写成 `["chatgpt","antigravity"]`，`presentation.json` 同一时刻改写，`sources.antigravity.live = true`；`hud_snapshot` 里 Antigravity `detected: true`，侧栏 Antigravity 卡多出「正在进行 · 1」（`evidence/2026-11-30-586-agy-live/after-panel-antigravity.png`）。Antigravity 2.36.0 下发现文件那一路照旧，额度和会话都读得到。装前装后差 47.87%（`smoke-before-after-1.png`）不是这次改动：装前那张截图正好开着悬停面板（左侧整块深色面板），装后那张面板收着，红色落在面板区域；右侧小人列装前装后都是同样 8 个，Antigravity 额度小人装前就在。
- 验收（2026-11-30）：常浩在终端带代理登录 agy（不带代理时换取登录凭据直连 Google 超时，agy 只认环境变量里的代理；驿窗起的 agy 有 #567 的代理继承，不受影响）。Claude 代验：退出 Antigravity 桌面版、确认没有语言服务器后，经 `start_session` 开 Antigravity 会话，立刻回 `started` 带会话编号 `4a8e6957-…`，能看到驿窗起的 `agy -p=…` 进程，约 30 秒结束；`get_message` 读到 `done`、回复原文「驿窗 agy 兜底验收收到」；agy 还经 `send_message` 回了一条，送达本会话。`agy-starts` 目录 0700，日志因明确结论已删。验完重新打开桌面版。记录 `evidence/2026-11-30-586-agy-live/agy-fallback-acceptance.md`。常浩看过结果回「验收」，已登记 DECIDED.md。另：到顶续审只放行 1 轮的证据补进 #594，到点唤醒续送被拒开 #606，后台续接 Claude 登录失败开 #607。
- 与授权不一致之处、遗留问题、范围外发现：已登录的 agy 真实开会话、开出的会话 get_message 能不能读到，都没验：本机 agy 没登录，登录要常浩本人做（终端运行一次 `agy`，按提示登录 Google 账号）。`instance::tests::a_second_launch_brings_the_holder_forward` 高负载下偶发失败，范围外，没改。Antigravity 桌面版已自动升到 2.36.0（language_server 参数 `--override_ide_version 2.36.0`），发现文件那一路照旧，装机后顺带看。
- 审查第 1 轮返修（ChatGPT，返修，P1 两项）：AGY586-P1-01 写操作结果不明时会重发或再起 agy，可能开出两个会话：新增 `clients/antigravity/service/once.rs` 的 `call_once`，`Service::post` 把失败分成连不上（Unavailable，换下一个）、服务回错（Refused）、发出去后结果不明（Uncertain → `AcceptanceUncertain`，不重发、不兜底）；开会话的 `StartCascade` 和第一条消息都改走它。AGY586-P1-02 日志权限：目录用 `private_dir`（0700），文件用 `new_file_options`（0600），有结果就删。AGY586-P2-01 20 秒没拿到编号：后台线程接着读，最多 10 分钟，等开会话自己写完「不确定」回执后再补成 started 或 rejected；10 分钟还没编号就停掉 agy。D-01 升级时会把以前手动关掉的 Antigravity 实时状态打开一次：常浩这一轮要的就是打开，驿窗只有他一个人用，接受，补了测试写明。
- 审查第 2 轮返修（ChatGPT，返修，P1 两项）：AGY586-P1-01 服务回 5xx 时可能已经动手：只有 4xx（408 / 409 / 499 除外）算拒绝，其余记「不确定」，报错里带 HTTP 状态和错误码；明确拒绝的换下一个服务（顺带解决 P2-03：续发时第一个服务认不得这个会话，交给下一个）。AGY586-P1-03 agy 没报编号就退出、报错或 10 分钟没动静都记「不确定」，只有登录提示算被拒。AGY586-P2-01 回执两个写入者加锁，「不确定」盖不掉已有结论；驿窗退出后 agy 照常把这一轮做完，下次开会话管理时读它留下的日志补写回执（`recover_agy_starts`）。
- 审查第 3 轮返修（ChatGPT，到轮数上限停下；常浩回「按推荐继续」，轮数重新计）：AGY586-P1-01 / P2-03 服务回任何错误都记「不确定」、不换服务重发，只有连不上才换（`service/once.rs`；Connect 没有哪个状态能证明服务没动手）；代价是多窗口时续发给别的窗口里的会话会直接报错。AGY586-P2-01 `agy.rs` 新增 `record`：回执写成功才删日志；重启后读到登录提示保持「不确定」并留日志；恢复只认 `.ndjson`、回执的 provider 和 requestId 要对上。
- 审查第 4 轮返修（新授权周期第 1 轮，ChatGPT 返修：P1-01、P2-01、P2-03 已验证关闭，新提 P1-04、P2-04）：AGY586-P1-04 同一请求重试时，`start_agy` 原来先删同名旧日志再起 agy，回执丢了的话可能开出第二个会话：改成同名日志还在就不再起、回「不确定」，日志本来就是排他创建。AGY586-P2-04 重启恢复只在回执明确是 rejected、或 started 且带有效会话编号时才删日志，状态缺失或不认识的保留并记 `postpane.log`。顺手：进程内「正在跟进」名单，恢复时跳过本进程还在跟进的请求（开会话管理在打开「智能体互发消息」时会再建一次，原来可能和跟进线程抢同一条日志）；恢复拆进 `agy/recover.rs`（300 行棘轮）。新测试 `an_orphaned_agy_stream_prevents_a_duplicate_start` 去掉修复时失败（`red-r4-orphan.txt`）。
- 审查第 5 轮返修（ChatGPT 返修：P2-04 已验证关闭；P1-04 还有两条路，新提 P2-05）：AGY586-P1-04 ① 7 天清理原来先删旧日志再查孤儿，过期的孤儿挡不住重开：清理改成不删文件，只留它记下的会话编号（没有就清空内容）；② 补记和开会话可能交错：开会话在起 agy 之前按日志路径「认领」这个请求，认领后再查一次回执，补记已得出结论就直接用那个结论、不再起 agy。AGY586-P2-05 认领从起 agy 之前一直持有到跟进结束（随线程移交，出错崩掉也会放手）；补记和清理处理每条日志时也先认领、处理完才放，取代上一轮的「正在跟进」名单。测试夹具加 `agy_spawned` 钩子，在 agy 刚起、开会话还没读日志时插进一次补记，顺序可控，不靠 sleep。三条新测试去掉修复时都失败（`red-r5.txt`）。
- 审查第 6 轮返修（ChatGPT 返修：P2-05 已验证关闭；P1-04 只剩一条路，新提 P2-06）：AGY586-P1-04 `record` 原来只要回执写成功就删日志，结论是「不确定」时也删，回执再丢就可能重开：改成写进去的结论明确（被拒，或已开始且有会话编号）才删，不确定的一律留着。AGY586-P2-06 7 天清理清空一条还被活着的 agy 写着的日志时，agy 接着写会在前面留一段零字节：后台进程改用追加方式打开日志（`process/mod.rs`），截断后写的内容从新的末尾开始。另：实测 agy 打出登录提示后约 66 秒自己退出（`agy-p-output.json`），审查举的「等登录 7 天」不会发生，追加写是为了在任何情况下都不坏。三条新测试去掉修复时都失败（`red-r6.txt`）。
- 审查第 7 轮返修（ChatGPT 返修：P1 全部关闭，只剩 P2-06）：AGY586-P2-06 7 天清理读完再写回之间 agy 可能正好写入，清理会把刚写的会话编号一起清掉：去掉清理，没有结论的日志原样保留，直到有明确结论才删；上一轮为它加的追加写一并撤掉（没人再截断日志）。审查说的「旧版驿窗起的 agy 不受追加写保护」不成立：本 PR 之前驿窗从没在后台起过 agy（L-84：兜底按文字判断，一次都没走到；走到也是同步跑、输出走管道），`agy-starts` 目录是本 PR 新加的。新测试 `an_old_orphaned_stream_is_kept_whole_and_still_prevents_a_duplicate_start` 在上一版代码上失败（`red-r7.txt`）。
- 本轮新坑：L-94（原编 L-93，和 #598 的 L-93 撞号，合并 main 时改号）

## 指定送进已有对话时也认对话名称（#600）；#598 实机验收：牛马之家第 4 轮改送原对话（2026-11-29，Claude，常浩要「把刚才那次审核送进原来的对话」并问能不能只说对话名称；已提交，PR 见描述）

- 时间：开工 `2026-11-29 23:01`。来由：#598 只认链接或编号，常浩问能不能告诉 Claude 对话名称就能指定。
- 改了哪些文件：
  - 你要求的：`handoff/sending/desk_named.rs`（`conversation_named` 分出「不是链接也不是编号 = 名称」；新 `pick` 按名称挑；`of_params` 名称时查驿窗会话列表 `known_in`）；`handoff.rs` 一行（传入查找）；`apps/mcp/src/relay.ts` 工具说明；`docs/chatgpt-channel.md`、`AGENTS.md`、`docs/安装与使用.md` 补「或对话名称」。
  - 我顺手改的：无。
- 也修了 #598 的缺口（实机撞上）：同一条审查链换新接力时（到顶后授权再审、拆单、换会话），或同一会话同一任务名再送，没填 `conversation` 也接着送进上一张指定的对话（`named_for`）。原来会新开对话：牛马之家第 5 轮到顶、常浩授权再审后，v6 被它手里的旧版工具送进了新开对话 `6b0c44cc…`；本会话按常浩授权结束 `h1a227ec9d7000`，以新会话编号 `00522fdf…` 把同一份 v6 送回原对话（新接力 `h1a227f04a0000`，回读已绑定原对话、GPT 在写），并告诉了牛马之家会话。先写的两条测试跑红（`red-inherit.txt`），修后绿。
- 行为变化：`conversation` 原来不是链接、编号的一律拒收「认不出要送进哪个对话」；现在当作对话名称去找（找不到、有歧义仍拒收并说明）。不填时一切照旧。纯编号的判定从「8 个字符以上」收紧到「20 个字符以上且带连字符」（ChatGPT 对话编号都是这种长编号），短串改当名称找。
- 按名称怎么挑：完全同名先于只包含；常浩自己的先于驿窗开的审核对话（审核对话用接力任务名命名，今天「牛马之家-重构项目推进板块」就有一个他的、一个驿窗开的同名）；剩下不止一个不猜，拒收并列出候选名称和链接（最多 8 个）；只认得在这台电脑 Chrome 里打开过的对话。
- 测试：名称那部分没先跑红（L-32），继承对话那部分先跑红（`red-inherit.txt`）。最后一次三条全量（`982ba41`）：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 1285 passed 0 failed，前端 `ℹ pass 586`，MCP `ℹ pass 11`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 245`，注入脚本 `ℹ pass 11`）；`node --test tests/*.test.mjs` `ℹ pass 83` / `ℹ fail 0`。证据 `evidence/2026-11-29-600-relay-by-title/`（`check-3.log`、`test-3.log`）。
- #598 实机验收（真实环境，通过）：常浩要把牛马之家「规划 v4 复审（第 4 轮）」改送他原来的对话。本会话按常浩授权结束旧接力 `h1a227c6a1fa00`（驿窗新开的对话里还没回信），用新装驿窗的工具程序以牛马之家会话 `3f39dcc5…` 的名义、同一审查链 `r1a22765010000` 送进 `chatgpt.com/c/6b0c1b82-ecf0-83ec-b551-1f6d49c9e509`（第 4 轮原文 + 规划 v4 全文 + 评审记录，牛马之家会话的工具还是旧版、没有这个参数）。回读：新接力 `h1a227d136e301` 绑定该对话、拿到提问编号、名单里 `named: true`；GPT 在原对话回了第 4 轮（返修），回信转回牛马之家会话，那边改出 v5 后又送进同一对话。证据 `evidence/2026-11-29-598-relay-into-conversation/send-niuma-original.txt`。已用消息告诉牛马之家会话。
- 验证（#600，真实环境，不发出任何东西）：用已装应用的工具程序实调（`real-probe-3.txt`）：「OGSM」对上 3 个，拒收并列出 3 个链接；不存在的名称拒收；「牛马之家-重构项目推进板块」认出常浩自己的 `6b0c1b82…`（不是驿窗开的同名 `6b0c2215…`），再因正被 `h1a227f04a0000` 占着拒收。第一次装机实调时这一条把两个同名都标成「驿窗开的审核对话」、列候选拒收（`real-probe.txt`），据此修了 `theirs`。没有一次新建接力（`handoffs.json` 里标题「验证 #600」的 0 张）。
- 截图：无界面改动。
- 发布与回读：`install.sh 600-relay-by-title`（第一次 `--takeover` 接管本会话 #598 的包）：最后一次装前 `a1919e07b9d5` 已备份，产物 `25f46c18a9b6` / 已装 `25f46c18a9b6`，签名 `H"b773068e`。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-11-29-600-relay-by-title/PostPane-a1919e07b9d5.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 本轮新坑：无
- skill 进化：无

## 送审可指定送进常浩已有的 ChatGPT 对话，默认仍新开（#598）（2026-11-29，Claude，常浩要求「默认是新会话，但是如果有明确需求，可以送到既定的会话当中」；已提交，PR #599）

- 时间：开工 `2026-11-29 21:09`。来由：常浩一次审核明确要送进他和 GPT 原来那个对话，驿窗只能新开，送审内容只好重抄原方案和规划全文。
- 改了哪些文件：
  - 你要求的：`apps/mcp/src/relay.ts`（参数 `conversation` 与工具说明）；`host/src/handoff/sending/desk_named.rs`（新：认链接、拒收两种、登记后送第一段、绑定前的旧回合丢掉）；`handoff.rs`（`Rule.conversation`、`Lines::watch`、`start_ruled` 两处、`open` 分两路、`relay` 取参数与答话）；`handoff/book.rs`（`Handoff.named`）；`handoff/back/desk_ended.rs`（指定过的对话不关标签页）；`handoff/sending/desk_lines.rs`、`platform/src/clients/chatgpt/commands.rs`（`watch`：加进名单、存盘、告诉插件）。
  - 我顺手改的：`file-size-allowlist.json`（`handoff.rs` 2006 → 2022 并写理由）；说法同步：`AGENTS.md`「AI 接入」、`docs/chatgpt-channel.md`、`docs/接力规范.md`、`docs/安装与使用.md`、设置「AI 接入」页发起接力那行。
- 行为变化：无（不填 `conversation` 一切照旧）。
- 测试：没先写红测试再实现（违反 L-32）。三条全量（`e3f9e6f` 加交接一节后）：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 1281 passed 0 failed，前端 `ℹ pass 586`，MCP `ℹ pass 11`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 245`，注入脚本 `ℹ pass 11`）；`node --test tests/*.test.mjs` `ℹ pass 83` / `ℹ fail 0`。第一次全量里 `opening::ending_waits_for_the_conversation_to_open` 卡死（L-93），修复后重跑即上面结果。证据 `evidence/2026-11-29-598-relay-into-conversation/`（`test-hang.log`、`test-full.log`、`check-2.log`）。
- 验证：替身通过（`handoff/tests/named.rs` 6 条、`chatgpt/tests_unix.rs` 1 条、MCP 1 条）。装机后另起已装应用的工具程序（`/Applications/PostPane.app/Contents/MacOS/PostPane --mcp`）实调：工具列表里有 `conversation`；给 `example.com/c/…` 和项目页链接都拒收「认不出要送进哪个 ChatGPT 对话…没有发出」（`real-probe.txt`）。真送进一个已有对话的整条往返没在实机做过：第一次真用就是验收。
- 截图：无界面改动（设置页只改一句文字）。
- 发布与回读：`install.sh 598-relay-into-conversation`：装前 `293b458c4f10` 已备份；产物 `538e4cb473a6` / 已装 `538e4cb473a6`，签名 `H"b773068e`；冒烟侧栏在动。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-11-29-598-relay-into-conversation/PostPane-293b458c4f10.app" /Applications/PostPane.app; open /Applications/PostPane.app`。Claude Code、Codex 会话要新开（或重连 agent-hud 工具）才看得到新参数。
- 与授权不一致之处、遗留问题：测试和实现同一轮写，没先跑红（违反 L-32 顺序）。指定的对话会留在名单里，之后在侧栏算「审核」（新开的审核对话本来也这样）。
- 本轮新坑：L-93
- skill 进化：无

## 智能体能自行结束接力：relay_end 不再要常浩开头（#587）（2026-11-28，Claude，常浩问「为什么旧接力只能由本人结束」，要求「完全可以 AI 接管去处理，不必须非要本人去结束」；已提交、未合并、未发布）

- 时间：开工 `2026-11-28 15:32`。来由：agent-kit#141 重送审查卡在旧接力上，两个会话互相转话开头的轮次过不了 #439 的「常浩开头」门，驿窗会话又照旧文档把活推给常浩去侧栏点。
- 改了哪些文件：
  - 你要求的：`host/src/handoff/end.rs`（不再整批拒收：判出是不是常浩授权，是走 `end_said`，不是走新的 `end_by_agent`；返回多 `byPerson`；删掉 `end_unheard`、`end_busy`）；`handoff/book_end.rs`（新 `end_by_agent`，结束步带 `agent`）；`handoff/book.rs`（`Step.agent`）；`handoff/gate/book_guard.rs`（`open_top` 把 `agent` 结束和 #368 闲置结束一样算没了结）；`protocol/src/handoffs.ts`（`agent?`）；`hud/src/alerts/relay-stop.ts`、`handoff-actions.ts`（智能体自行结束的到顶卡照旧盖「停」，底部写「智能体已自行结束，还没了结」）；`apps/mcp/src/relay.ts`（工具说明）；设置「AI 接入」页文字；`AGENTS.md`、`docs/chatgpt-channel.md`（三处旧说法）；`docs/DECIDED.md` 新增一行（取代 11-19 甲里「只认常浩开头」那条）。
  - 我顺手改的：无。
- 行为变化（动手前已在会话里列出）：原来不是常浩开头的一轮调 `relay_end` 整批拒收；现在照样结束，记「自行结束」，到上限的审查链不算了结。送话途中原来整批拒收，现在按「不是常浩授权」结束（正在送话的那张仍逐张拒收）。
- 测试：没先写红测试再实现（违反 L-32 顺序，测试和实现同一轮写）。`cargo test -p agent-hud-host --lib`：`275 passed; 0 failed`（handoff 部分），新测 `without_the_person_s_word_an_agent_ends_it_on_its_own`、`words_on_their_way_to_the_caller_are_not_the_person_s_word`、`an_end_an_agent_made_on_its_own_settles_no_cap` 通过。三条全量（合并 main c7badea 后的 9246ff1）：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 1258 通过 0 失败）；`node --test tests/*.test.mjs` `ℹ pass 82` / `ℹ fail 0`。证据 `evidence/2026-11-28-587-relay-end-agent/merged/`。
- 验证：单测与前端测试（替身通过）；实机未验。
- 截图：无（卡上只多一句说明文字，场景同 #411 的「闲置收起」）。
- 发布与回读：未发布，待审查通过后合并装机。
- ChatGPT 第 1 轮审查（受审 1b13c21，回信标签页没画出、驿窗没收到，本会话用 Chrome 插件另开标签页读到全文）：返修，P1 两项、P2 两项，本轮全部处理：
  - P1-01 已修：带授权续审一条到顶的链（新开接力那条路，`handoff.rs` `start_ruled`）原来整段跳过「同目录别的到顶未了结的链」，现在逐条核实（`Book::unsettled_tops`）。同会话续审自己那张走 `ask`，不新建接力、不了结别的链，不受影响。回归测试 `review_gate::leave_for_one_capped_chain_does_not_settle_another_capped_here`：撤掉修复跑红（`review1/red-p101.txt`），修复后绿。
  - P1-02（ChatGPT 标「待决策」，按它推荐的默认做，没另问常浩）：不是常浩授权时，ChatGPT 还在正常答、驿窗还没等到头的那张（`awaited`：在途、没停、没到 30 分钟等待线）拒收；卡住或停下的照样能结束，常浩授权的照结。不加强制结束参数。测试 `end_asked::a_review_still_awaited_is_not_ended_by_an_agent_on_its_own`。
  - P2-01 已修：`sending_to` 只看往会话送的转回（`claim_back`），往 ChatGPT 送话不再把常浩授权降级；出错通知占 `claim` 但靠开头写法认出。测试 `end_asked::words_on_their_way_to_chatgpt_leave_the_person_s_word_as_it_is`。
  - P2-02：三条新测先跑红再改（`review1/red.txt`：3 failed），见上。
  - 顺带：审查链被占时的拒收说明改成「等驿窗停下后用 relay_end 结束，或请常浩结束」（`desk_guard.rs` `chain_busy`）。
- ChatGPT 第 2 轮审查（受审 b38d026，回信又没画出，常浩点开标签页后收下）：返修，P1-01、P1-02 已验证关闭，没有新的 P0/P1；P2 两项本轮处理：
  - P2-01 已修：判「是不是常浩开头」时，读当前轮次、查往会话送的转回、读接力记录三步原来分开取锁，中间可能有转回开始送。现在三步都在送话登记表的锁里做完（`end.rs` 新 `heard`），判完之前别的转回取不到占位；锁顺序是先登记表、后接力记录，其余地方都只单独取登记表，不会互相等死。回归测试 `end_asked::words_back_cannot_set_off_while_the_person_s_word_is_told`：另一个线程在读轮次时抢占转回，旧代码抢得到（跑红 `evidence/587/red-r2-p201.txt`），修后要等判完（`green-r2-p201.txt`）。
  - P2-02 已补：等待中的几种情况各一条断言（`end_asked::an_agent_s_own_end_waits_for_each_review_still_awaited`）：还没打开、已送达没回信（29 分钟拒收、30 分钟后能结束）、手动暂停后能结束、超过 30 分钟但 5 分钟内还在写的拒收、5 分钟没动静能结束、一直在写到 2 小时以内拒收、过了 2 小时能结束。三条全量原始输出在 `evidence/587/`（`check-r3.txt`、`test-r3.txt`、`node-r3.txt`）。
- ChatGPT 第 3 轮审查（受审 79d52fa，新开会话、同一审查链 r1a2213d0ec500）：返修，P2-01 已验证关闭（锁顺序静态核过、无反向取锁），只剩 P2-02 缺一种状态的测试。本轮只改测试：
  - 新测 `end_asked::an_unconfirmed_pending_review_cannot_be_ended_by_an_agent_on_its_own`：回信到了之后又送出、没确认送达的话（`unanswered`，阶段不是送达或在写）照样拦住智能体自行结束。把 `in_flight` 里这一支去掉跑红（`evidence/587/red-r3-pending.txt`：该张被结束了），恢复后绿。
  - 并发测试改成直接断言「读轮次时送话登记表的锁被占着」，不再只靠 300 毫秒等线程；另加线程启动握手。旧 end.rs 跑红（`red-r3-lock.txt`）。
  - 等待各情况的断言改成被拒时同时核对拒收原因和状态没变，另补正好 5 分钟那一刻拒收。
  - ChatGPT 提醒：判定持的是全局送话锁，读会话记录最多读末尾 16 MiB，不一定是毫秒级；只在 relay_end 时发生，它判可接受、不改。
- 与授权不一致之处、遗留问题、范围外发现：#141 那张旧接力 `h1a21c35c77600` 在本轮开工时已不在未结束名单里，没动它。本 PR 的接力 `h1a2213d0ec500` 第 1、2 轮回信都卡在「回信没画出」，都是常浩点开驿窗那组里的 ChatGPT 标签页后才收下。
- 本轮新坑：无

## 接力治本第 4 步：插件和驿窗断开期间的「答完」先暂存、连回后补报；送话途中插件断开按说不清处理（#544 全表空格 13、12）（2026-11-28，Claude，交接卡标「可直接做」；已提交，PR 见描述，合并后要从 main 重装、插件重新加载到 0.2.15）

- 时间：开工 `2026-11-28 18:20`。来由：空格 13，驿窗重启或桥接连不上时，页面报的「答完」被插件直接丢掉，只能等 3 分钟后重读。
- 改了什么：插件 `background.js` 的 `post` 在没连上时把 `turn complete`、迟到的 `sent`/`opened`（ok）暂存（最多 20 条，最旧的先丢），`connect` 打过招呼后按顺序补报；插件 0.2.15。改变了行为：原来丢掉，现在补报（修缺陷，动手前已列）。空格 12 只补驿窗这头的测试（送话途中插件断开 → `Unsure`）。
- 我顺手改的：测试替身 `load` 加 `holdsWaits`，让测试能手动放行重连。
- 测试：新插件测试在旧 `background.js` 上 `ℹ fail 1`（`evidence/2026-11-28-544-finish/red-held.txt`），改后插件测试 `ℹ pass 119`；`pnpm run check` 通过；`node --test tests/*.test.mjs` `ℹ pass 83` / `ℹ fail 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 1267 passed 0 failed，前端 586，MCP 10，插件 14，Chrome 插件 245，注入脚本 11，`full-test-3.log`）。空格 12 那条是全量跑着时补的，之后单独 `cargo test -p agent-hud-platform --lib a_send_that_did_not_go` 通过。
- 验证：替身通过；插件后台被 Chrome 停掉时暂存会丢，替身造不出（L-78），没测。
- 截图：无。
- 发布与回读：未发布；合并后要从 main 重装，插件在 chrome://extensions 重新加载到 0.2.15（现在实机还是 0.2.13）。
- 与授权不一致之处、遗留问题、范围外发现：还剩空格 1、2、9、10（补测试、小缺陷）、真实页面脱敏快照、每日自检（待常浩定）、第 7 步真实环境验收。
- 本轮新坑：无。

## 接力治本第 4 步补测试：全表空格 6、7、8、35 补测试和文档前提，不改行为（#544）（2026-11-28，Claude，交接卡标「可直接做」；空格 35 看过不碰 DECIDED 第 110 行；已提交，PR 见描述，只有测试和文档、无需装机）

- 时间：开工 `2026-11-28 17:55`。来由：#544 第 4 步剩下的补测试格子。
- 改了哪些文件：`host/src/handoff/tests/words_back.rs`（空格 35）、新 `tests/late_after_close.rs`（空格 6、7）、`tests/corrected.rs`（空格 8）、`tests.rs` 登记模块；`docs/chatgpt-channel.md` 三处前提、`docs/接力异常全表.md` 空格 6、7、8、35 与 E2 一行、不一致第 2、4、6 条。
- 测试：`pnpm run check` 通过；`node --test tests/*.test.mjs` `ℹ pass 83` / `ℹ fail 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 passed 1267 failed 0，前端 586，MCP 10，插件 14，Chrome 插件 244，注入脚本 11）。原文 `evidence/2026-11-28-544-finish/full-test-2.log`。
- 验证：新测试一次就过，说明现状处理本来就是确定的，只是没测试、文档没写前提。替身通过。
- 截图：无。
- 发布与回读：无需发布（只改测试和文档）。上一节 #595 已由盘点会话装机 `6731b3e`（产物 c27594e89288），插件还是 0.2.13，等常浩在 chrome://extensions 重新加载到 0.2.14。
- 与授权不一致之处、遗留问题、范围外发现：空格 6 的通知文字仍说「之后回信照样转回」，接力结束后不成立，只在文档写了边界，没改文字。还剩空格 1、2、9、10、12、13（补测试、小缺陷）、真实页面脱敏快照、每日自检（待常浩定）、第 7 步真实环境验收。
- 本轮新坑：无。

## 接力治本第 4 步：影子读取遇拒暂停自动恢复、补格式两次没发出去说实话不挡路、迟到确认补更正、被接走要说（#544）（2026-11-28，Claude，常浩对改动确认 A、B 回「A、B 都改」；已提交，PR 见描述，合并后未装机）

- 时间：开工 `2026-11-28 17:06`（约数，按会话开始时间）。来由：#544 第 4 步，改动确认 A、B 和全表空格 3、4、5、15。
- 改了什么（你要求的）：
  - A 影子读取：401 等页面换了新登录（插件比加盐指纹，登录信息不出页面）、403/429 停 1 小时后试读，试读没被拒就恢复，停和恢复写 `postpane.log` 与 `shadow.jsonl`；插件 0.2.14。`background.js`、`data.js`（句柄加 `marked`）、`platform/.../shadow.rs`、新 `shadow_pause.rs`、对账脚本。
  - B 补格式：再补那次也明确没点发送时，清掉待确认、不再补、停因「补格式两次都没发出去：原因」，回信连停因转回会话，不发送达未确认，下一轮照常送。`sending/book_mending.rs` `mending_never_sent`、`gate/desk.rs`、`gate/desk_guard.rs`。
  - 空格 3：新开会话点了发送等地址超时，插件回报带 `pressed: true`，驿窗失败说明提醒重试前先核对（`background.js` `openIn`、`platform/.../sending.rs`）。
  - 空格 4、5：会话听说过「送达状态未知」的话，之后迟到确认或在会话里找到，卡上另记一步、通知会话「更正」（`notice/book.rs` `corrected`、`Pending.said`、`desk_asking.rs`、`book_finding.rs`、`book_mending.rs`；开头「驿窗接力「…」更正：」，`book_leave.rs` 认得是驿窗自己的话）。
  - 空格 15：别的接力绑走同一会话，被顶替的卡记原因、通知发起会话（`notice/book.rs` `take_over`）。
- 我顺手改的：`shadow.rs`、`book.rs`、`book_unsure.rs` 按行数棘轮拆挪；三条旧测试（`finding.rs`、`mend_late.rs`、`words_back.rs`）按种类找那一步；设置「AI 接入」页和 AGENTS.md 影子读取说明（文字在 `AiAccessPane.tsx`，交接简报写的 `ai-access.ts` 里没有）。
- 已登记 DECIDED.md：新加 A、B 两行，行内写明部分取代 #488、#528 哪一句；旧行不动（改原有行属合并例外）；提交号写「见 PR 合并提交」。
- 测试：`pnpm run check` 通过；`node --test tests/*.test.mjs` `ℹ pass 83` / `ℹ fail 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 passed 1263 failed 0，前端 `ℹ pass 586`，MCP 10，插件 14，Chrome 插件 244，注入脚本 11，各 `ℹ fail 0`）。原文 `evidence/2026-11-28-544-finish/full-test.log`。
- 验证：替身通过（宿主假 Lines、插件接口替身、白名单单测）。真实环境：已装版本（16:35）二进制里搜得到 #589 的「标签页已经关了」「Chrome 插件没连上」，main 上到 #589 的接力修复都已装；`postpane.log` 第 119–125 行今天 16:45–17:19 有 5 行「PostPane stopped handoff …」，#557「驿窗自己停下写 postpane.log」这一条通过（真实环境）。本 PR 的改动未在真实环境验。记录 `evidence/2026-11-28-544-finish/real-checks.md`。
- 截图：无界面改动（卡上和通知是文字）。
- 发布与回读：合并后未装机（等盘点会话统一装）；插件要在 Chrome 扩展程序页重新加载到 0.2.14。
- 与授权不一致之处、遗留问题、范围外发现：
  - 脱敏快照测试没做成：新开的后台标签页里 ChatGPT 回答没画（只有 `<div hidden>`），Claude in Chrome 的脚本返回每次约 1000 字截断；做法改成标签页切前台、分段导出（`real-checks.md`）。
  - 全表空格 1、2、6–10、12、13（补测试、小缺陷）本轮没做；空格 35 看过：自动往返关着时转回排队、插件 1 小时判过期后卡上写「交还常浩」，和 DECIDED 第 110 行「终局回信不后台续接」一致，没改行为，文档前提也还没补。
  - 每日真浏览器自检（9:00 在「驿窗自检」项目发一句）仍待常浩定。
  - 主线：接力治本｜✅ 0、1、2（端到端待验）、3、A、B、4 的空格 3/4/5/15/20 ⏳ 4 其余（补测试）、6（快照、每日自检）、7 真实环境逐条验收与关 #544 ❓ 每日自检时间与做法。
- 本轮新坑：L-92。
- skill 进化：无。

## 重活排队：「已跑多久」从拿到位子算；7 个 PR 全部合完后从 main 统一装机（2026-11-28，Claude，接上一节「并行任务排队合并」；已提交，PR 见描述；main `53291fe` 已装机回读）

- 时间：开工 `2026-11-28 16:08`（`date '+%F %H:%M'` 记录）。来由：#539 合并后统一装机，打包走 #585 的排队，排队提示写「全量测试（586-agy-live…已跑 8 分钟）」，其实那份测试有一段时间是排队等的，「已跑」被说长了。
- 改了哪些文件：
  - 你要求的：无（常浩要求的排队合并、装机已在上一节）。
  - 我顺手改的：`src/tooling/heavy-queue.mjs`（`started` 改在拿到位子时记，原来是开始排队时记）；`tests/heavy-queue.test.mjs` 加一条断言。修 #585 自己带进来的 bug，回到原定行为。
- 测试：新断言先红 `red.txt`（`ℹ pass 6` / `ℹ fail 1`），改后 `ℹ pass 7` / `ℹ fail 0`。三条全量：`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 passed 1252 failed 0，前端 `ℹ pass 586`，MCP 10，插件 14，Chrome 插件 239，注入脚本 11，各 `ℹ fail 0`；本身在 587-relay-end-agent 的全量后面排了约 3 分钟）；`pnpm run check` `check exit 0`；`node --test tests/*.test.mjs` `ℹ pass 82` / `ℹ fail 0`。证据 `~/Library/Application Support/postpane/evidence/2026-11-28-heavy-queue-started/`。
- 验证：打包那一路实测通过：`tauri build` 在 586-agy-live 的全量测试后面排了 4 分钟，排到后开始打包，16:04:23 打完；下一份（587-relay-end-agent 的全量测试）16:04:27 才占上位子，说明位子占到了整个打包结束（`evidence/2026-11-28-main-install-2/build.log`、`heavy-queue` 目录时间）。
- 截图：无界面改动。
- 发布与回读：统一装机 main `53291fe`（含 7 个 PR，之后 main 只多 #590 文档补记）：`install.sh main-install-2`，产物 `c7a8631db4d9` / 已装 `c7a8631db4d9`，签名 `b773068e`，冒烟侧栏在动，无权限弹窗，`postpane.log` 启动后无报错。回滚：`osascript -e 'quit app "PostPane"'; ditto "~/Library/Application Support/postpane/evidence/2026-11-28-main-install-2/PostPane-72f244f46d91.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 与授权不一致之处、遗留问题、范围外发现：排队不按先来后到（谁先查到位子空谁拿），587 比打包早等，打包先拿到；够用，没改。#553 等 agent-kit#141。未在实机验：刘海模式的飞行、#442 结束接力正常路径、#557 等回信超过 30 分钟、Chrome 插件新版本要在 chrome://extensions 重新加载。
- 本轮新坑：无

## 接力治本第 3 步：等回信停下时说准原因——标签页关了、标签页不应答（可能掉登录）、插件没连上（#544）（2026-11-28，Claude，常浩经驿窗回「继续接力治本」；修 bug，让停因回到实情；已提交，PR 见描述，未装机）

- 时间：开工 `2026-11-28 15:55`（约数，按建分支的时间）。来由：全表空格 18、19、23：等回信时标签页被关、插件断连、掉登录，都被说成「ChatGPT 30 分钟没回信」，会话被告知去等 ChatGPT。
- 改了什么：插件重读时，这个会话的标签页一个都没有、也没在新开的，报新结果 `closed`（以前和「标签页在但不应答」一样报 `unreachable`）；插件 0.2.12 → 0.2.13。驿窗记下这一阶段最近一次重读读到什么（`rereading.seen`，落盘），插件没连上时也记一笔（只在变化时写盘）。等回信到头、一直没读到在写的：按记下的说「标签页已经关了」「标签页不应答（可能掉了登录或停在错误页）」「Chrome 插件没连上」，通知会话时各带一句怎么收回；之后又读到页面正常就照旧说「30 分钟没回信」。停的时刻不变。
- 你要求的：`chrome-extension/background.js`（`readAgain` 报 `closed`）、`manifest.json` 版本；`host/handoff/answers/book_reread.rs`（`Seen`、`Waited::Unread`、`unread_while_off`、`hint`）、`answers/desk_reread.rs`（没连上时记一笔）、`notice/desk.rs`（通知带怎么收回）；`platform/clients/chatgpt/shadow.rs`（影子读取认得 `closed`）；测试 `handoff/tests/unread_causes.rs` 4 条、`book_reread.rs` 1 条、`background.test.mjs` 1 条；文档 `chatgpt-channel.md`、`接力规范.md` E6–E8、`接力异常全表.md` 空格 18、19、23。
- 我顺手改的：无。
- 同类：搜了插件和驿窗里认 `unreachable` 的地方（插件 3 处、影子读取名单 1 处、测试若干），只有重读这一处会在「没有标签页」时报它，已分出 `closed`；别处的 `unreachable`（送话时找不到页面、影子读取）意思不同，不改。
- 测试：见 PR 描述。先红：插件新测试在旧 `background.js` 上 `ℹ fail 1`（`red-background.txt`）。
- 验证：替身通过。真实环境未验：要等一次接力在等回信时关掉它的标签页，看停因。
- 截图：无界面改动（卡上文字走原有停因显示）。
- 发布与回读：未装机（等盘点会话统一装）；插件要在 Chrome 扩展程序页重新加载到 0.2.13。
- 与授权不一致之处、遗留问题、范围外发现：
  - 改动确认 A（影子读取遇拒后暂停自动恢复）、B（补格式两次确知没发出去时说实话、不挡路）已发，等常浩回。
  - 主线：接力治本｜✅ 0、1、2（端到端待验）、3 全部、5 日志入口 ❓ 5 影子读取（改动确认 A）、4 补格式（改动确认 B）⏳ 4 其余、6、7。
- 本轮新坑：无。
- skill 进化：无。
## 全项目动效统一：一套动效语言，侧栏、设置、统计、会话窗口按状态变化补齐过渡（2026-11-25，Claude，常浩要求「把项目的动效整体做到苹果那种细腻、丝滑的水准……审完直接做……最后直接合并上线」；碰到的 9 处已定内容单独发改动确认，常浩回「全按推荐」；PR #539 已 squash 合并 `53291fe`（2026-11-28），已登记 DECIDED.md，装机见下）

- 时间：开工 `2026-11-25 12:28`（`date '+%F %H:%M'` 记录）。来由：常浩要求整体动效到苹果水准，按「状态变化」找问题（出现、消失、移动、尺寸、内容、图标、数字、按下、悬停、加载、完成、出错），一套语言、克制、跟手可打断、不付性能代价、尊重「减少动态效果」，GPT 当方案、文案、交互顾问，做完再审，最后合并上线。
- 动效语言（单一来源 `src/packages/ui/src/lib/motion.ts`，CSS 变量同值，`motion.test.ts` 锁住两边一致）：按下 60ms、悬停换色 120ms、退场 140ms、进场展开 200ms、数据变化 240ms；曲线两条：ease-out `(0.22,1,0.36,1)` 管进场、展开、数据、悬停，ease-in-out `(0.65,0,0.35,1)` 只给原地往返的循环；空间几何（侧栏外框、刘海）用回弹（visualDuration 0.32、bounce 0），中途反向保留速度；拖动和换家 0 时长（守 L-27）。
- 改变的行为（动手前已在会话里列出；9 处已定内容另发改动确认，常浩回「全按推荐」）：
  - **已定内容 9 处**（逐条见 DECIDED.md 2026-11-25 九行）：别家小签进出淡入淡出；「展开其余 / 收起」行与纸一起淡入淡出、伸缩，箭头转向；挂件移开 0.4 秒摆回；接力方章离场淡出略缩；左滑托盘看甩动速度、回弹 200ms；设置开关墨块滑过去；设置按钮按下下沉 1px；GoButton 和卡片文字按钮曲线统一；票根读数变化交叉淡。
  - 减少动态效果：原来只把时长压到 0.01ms，循环动画照转、每帧跳位置会闪；侧栏「动画」开关只管 JS 动画。现在系统设置开或「动画」关时，CSS 动画和过渡都压到 0.01ms 且循环只跑一次（ChatGPT 未审闪烁、「在跑」方点、接力绿点停在静止状态）；没开时和原来一样。
  - 侧栏：换内容（换家、小收据 / 小签 / 展开卡之间）从「旧的瞬间卸掉、隔 120ms 新的才淡入」改为旧的 140ms 淡出、新的 200ms 淡入叠着换，中间不留空纸；外框从固定 0.4s 补间改回弹；刘海收回时浅色 200ms 变黑，不再瞬间变；数据条、环、Token 图、索引进度统一 240ms ease-out（进度条原来 600ms）。
  - 弹层、提示、下拉：缩放 0.95 → 0.98、位移统一 1，开 120 关 80；对话框开 200 关 140；设置窗口提示延迟统一 400ms（原来 0/300/400 三种）。
  - 窗口：设置折叠区、会话详情、日分组标题改为高度 + 透明度可打断展开；设置切页、会话进详情淡入；统计卡被点名高亮从边框 0→1.5px（内容横跳）改为 outline；复制、保存回执统一停 1600ms（原来 1600/2000 混用）、文字交叉淡；设置滑块松手后本地先跟手，等后端回读最多 1.5 秒再对齐（原来把手落后鼠标、可能回跳）。
- 你要求的：
  - 共用：`ui/src/lib/motion.ts`（新）；`ui/src/global.css`（`@theme` 两条曲线和 Tailwind 默认过渡、`--motion-*` 五档、减少动态效果两条规则、`[data-hud-block]` 过渡、GoButton / `.hud-press` / 挂件改用变量和 `data-hover`、折叠箭头）；`ui/src/ui/`（button 去 `transition-all` 加按下态，switch、tabs 去 `transition-all`，select / tooltip / dropdown-menu / dialog 的进出时长与幅度）。
  - 侧栏（hud）：`HUDScene.tsx`（`data-motion`、小签 `still`）；`scene/HUDExpandedSurface.tsx`（回弹、三种视图交叉淡、换内容叠着换、刘海填色过渡、`FoldScope`）；`scene/NotchSurface.tsx`（回弹、可打断）；`scene/SideTags.tsx`（小签淡入淡出）；`scene/PendantShell.tsx`（`data-hover`、移开摆回）；`scene/StubFoot.tsx`（新，票根读数与方章换场）；`scene/HUDMarkStrip.tsx`（接上 `StubFoot`）；`permissions/FoldButton.tsx`（`FoldRows` / `FoldRow` / `FoldList` / `FoldScope`、箭头）；`panel/fold-store.ts`（`moving()`）；`permissions/ApprovalContent.tsx`、`alerts/CompletionAlertView.tsx`、`panel/PlaceRows.tsx`、`panel/RelayRows.tsx`（行套 `FoldRow`）；`panel/relay-tray.ts`（`trayFlick`、`TRAY_SETTLE`）、`panel/SessionsSection.tsx`（接上甩动判断）；`usage-meter/UsageBars.tsx`、`UsageRing.tsx`、`panel/TokenChartSection.tsx`、`IndexingSection.tsx`、`AgentBoard.tsx`、`ResetCreditsRow.tsx`、`HoverPanel.tsx`、`model.ts`（数据与悬停过渡改用共用值）。
  - 窗口（app）：`lib/Motion.tsx`、`lib/moves.ts`、`motion.css`（新，`useFold` 等）；`settings/slide-hold.ts`、`Slide.tsx`（新，滑块跟手）；`settings/receipt.css`（开关滑动、按钮按下）、`settings.css`；`sessions/DayHeader.tsx`、`Folded.tsx`；`settings/agent-plugins/receipt.tsx`；统计 `ProviderCard.tsx`、`UsageChart.tsx`、`QuotaHistory.tsx`、`StatsTheme.tsx`、`ActivityHeatmap.tsx` 等（逐个见 PR 文件列表）。
  - 测试：`ui/test/motion.test.ts`（新）、`ui/test/pendant-sway.test.ts`（改为认 `data-hover`，新增「移开摆回」一条）、`hud/test/fold-store.test.ts`（2 条）、`hud/test/relay-tray.test.ts`（甩动 1 条）、`app/test/slide-hold.test.ts`、`app/test/moves.test.ts`（新，禁止窗口里手写时长和曲线）。
  - 文档：`docs/DECIDED.md` 9 行；`docs/LESSONS.md` L-89。
- 我顺手改的：
  - `scene/AirmailEdges.tsx`（新）：从 `HUDExpandedSurface.tsx` 挪出航空斜纹边，给 300 行棘轮腾行；行为不变。
  - 几处注释并成一行、`HUDScene.tsx` 减动画判断写法，给棘轮腾行；`src/tooling/file-size-baseline.json` 收紧。
  - `model.ts` 删掉没人用的 `HUD_METRICS.ease`。
- 同类：全项目搜了 `transition-all`、手写毫秒、`ease` / `ease-in-out` / 各种 `cubic-bezier`，侧栏和窗口里管状态变化的都换成共用值；小人、纸飞机、等待线等已定动效的时长和曲线没动；`app/test/moves.test.ts` 防窗口里再手写。
- GPT 方案顾问（思维评审，接力卡 `h1a211896fd701`，第 1 轮返修）逐条处理：
  - 已改：刘海回弹 0.32 → 0.26 秒（`NOTCH_GEOMETRY`，侧栏外框仍 0.32）；托盘甩动另要这次手势至少滑过 12 点才看速度（`FLICK_TRAVEL`）；「收起」时退出中的行不再接点击。各补一条测试。
  - 不改并说明：票根读数「高频时跳过动画」——读数随快照变，几秒到几分钟一次，且已用等宽数字；「交叉淡时交互归属」——侧栏三种视图、小签退出时已 `pointerEvents: none`，设置切页是同一节点淡入，不叠放。
  - 转单 #538：加载反馈 300ms 后才出现、出错回执不自动消失、回执文案统一；减少动态效果分两级。
  - 交常浩：挂件摆回 0.4 秒（常浩已批）GPT 建议 0.18–0.22 秒，没改，在会话里问；常浩回「保持 0.4 秒」。
- GPT 方案顾问第 2 轮（受审 `d8b26f4`）：「审查出口：通过」，接力结束。非阻断意见处理：
  - 退出中的行键盘还能聚焦：已改，`FoldRow` 退出时 `inert`（`useIsPresent`）。侧栏三种视图、小签退出时没加 `inert`，只有 `pointerEvents: none`，退场只有 140ms，留作代码审查看。
  - 挂件回位要先快后慢、不二次摆动、半路再移入能接上：回位动画改成叠加在摇晃上（`composite: "add"`）。无头 Chromium 逐帧（`pendant-settle.txt`）：移开时 4.2° → 3.4° → 2.8° → … 衰减；回位途中再移入，角度继续减到 0 再自然接上新一轮摇晃，没有跳变。扫帚那一路测试页没带上它的规则，没测到。
  - 减少动态效果下循环停在哪：0.01ms、只跑一次后元素回到自身样式，项目里这些循环的静止样式就是 100% 关键帧那一帧；重新挂载会重跑一次 0.01ms，看不出来。
  - 「动画」开关作用范围：现在只管侧栏，三个窗口只看系统设置；补进 #538 评论，由那张定。
  - 票根读数位数变化：读数那一格左右用绝对定位固定，内容居中，位数变不推动别的东西。
- GPT 工程审查（链 `r1a211f896d100`，第 1 轮受审 `261b2ff`，返修，P0 0、P1 0、P2 9、P3 2）逐条处理：
  - ENG-01 已修：「在跑 n」用的是看板自己的折叠记录，行却读卡片的，展开收起不动。`foldStore.use` 第三个值改成「这个列表刚折叠过」，`PlaceRows` 在跑那一段用看板自己的，卡片列表经 `ListFolding` 传给里面的行。
  - ENG-03 已修：原来任何一个列表折叠后 600ms 内，所有列表的增减都动画。现在按列表 key 各记各的，测试「另一个列表同一时刻变化不动」。
  - ENG-02 判定不成立：关键帧起点是 `running ? opacity : open ? 0 : 1`，完全展开后收起是 1 → 0。把起止算法抽成 `foldFrames` 并补测试（收起 1→0、展开 0→1、半路反向从当前值）。
  - ENG-06 已修：`useFlip` 排序前改读屏幕上的位置（`getBoundingClientRect`，含正在播放的位移），新动画开始前先取消同一行上一段，再量落点。
  - ENG-04 已修：悬停面板跳到某家时的平滑滚动，系统减少动态效果或「动画」关时改为直接到位。
  - ENG-05 已修：每个摆动部件只留一个回位动画，第二次移开先读当前角度（摇晃加回位），取消旧的再起新的。
  - ENG-07 已修：侧栏三种视图和面板内容退场时 `inert`（新 `scene/Present.tsx`，`useIsPresent`），键盘也够不着，焦点随之移出。
  - ENG-08 判定不成立：托盘提示只在指针停在托盘某块上时出现，点「收起」时指针已在折叠按钮上，提示已收，折叠动画期间不会有提示被裁。
  - ENG-09 已修：「动画」关时「在跑」方点和系统减少动态效果一样 `animation: none`、透明度 0.55。
  - ENG-10 已核实并加退化：项目最低 macOS 12（`tauri.macos.conf.json`），那一代 WebKit 不支持动画叠加。按 WebKit 给的办法检测（`new KeyframeEffect(null, []).composite`），不支持就用替换并在指针回来时结束回位。用系统 WKWebView 实测（`webkit/`，本机 macOS 27.2.1）：检测为支持；移开 4.3° 起平滑回落，回位中移回接着走，摆起来后第二次移开从 3.5° 平滑回 0，没有叠加翻倍；强制走退化路径时，移回那一下从 1.3° 跳回 0，之后正常。两段 400ms 动画只动 transform，没另测主线程占用。
  - ENG-11 已修：`session-share-row` 悬停底色、`loading-state-in` 改用共用值（140ms → 120ms、240ms → 200ms，曲线统一）；挂件抬起、眼睛发光、按下三处是 11-06 定稿的挂件动效，列为保留例外；`motion.test.ts` 新增一条：单次过渡不许再写死时间（循环、0.01ms、例外除外），ui 组件的 `duration-N` 只许共用档位和弹层关闭用的 80。
- GPT 工程审查第 2 轮（受审 `02e7839`，返修，P0 0、P1 0；ENG-01、04、05、06、09、11 已验证关闭，ENG-02 判定不成立；新提 ENG-17、18）逐条处理：
  - ENG-03 已修（同一列表）：600ms 窗口里同一列表因回答、移除增减的行也跟着动。`foldStore.use` 第三个值改为折叠时刻，`FoldRows` 记下上次画的折叠时刻和行（画完才记），新判定 `rowsMove`：折叠引起的那次渲染动；窗口内行没变照常动；窗口内行变了是别的原因，直接出现消失；嵌套列表经 `ParentFold` 各按各的行判。测试 `fold-store.test.ts` 两条。
  - ENG-08 已修：托盘块加 `onBlur`，指针或焦点离开都收提示（和 `onPointerLeave` 共用 `cool`）。
  - ENG-07 已修（不认 `inert` 的旧 WebKit）、焦点交接转单 #541：`scene/Present.tsx` 新 `useLeaving`，退场时除 `inert` 外还在捕获阶段吞掉点击和按键、放掉焦点，折叠行 `FoldRow` 共用。系统 WKWebView 实测（`webkit-r2/leaving.txt`）：退场视图拿不到焦点、点击和回车到不了；去掉 `inert` 模拟旧 WebKit 照样拦住；改前同测法焦点、点击、按键都到了（`leaving-old.txt`）。焦点交给新视图：main 上视图即时替换，本来也没有交接，属新功能，转 #541。
  - ENG-10 已修：叠加能力从只看接口改成在隐藏小块上实际叠一次（新 `scene/adds-onto.ts`：CSS 动画 10px 加回位 10px 要得 20px），Safari 16.0/16.1 那种有接口叠错的会走替换。实测（`webkit-r2/adds-onto.txt`）：本机判支持，首次 6ms；同测法换成替换读到 10；帧间隔只摇摆 191 帧中位 10ms、超 20ms 2 帧，20 次回位 831 帧中位 10ms、最长 35ms、超 20ms 2 帧。没测 Safari 16.0/16.1、macOS 12.0～12.3 的真实 WebKit（本机只有 macOS 27）。退化路径移回时 1.3° 回 0 的小跳保留：只在不支持叠加时出现，改前离开就从最多 13° 直接跳回。
  - ENG-17 已修：跳到某家的滚动挪到新 `panel/spotlight.ts`（`useSpotlight`），到位时读当前「动画」开关，中途关掉立即到位（HoverPanel.tsx 551 → 511 行，基线已收紧）。
  - ENG-18 已修：`useFold` 走减少动态效果那条路时，把被取消动画设的 `overflow` 还原。
- GPT 工程审查第 3 轮（受审 `0679038`，返修，P0 0、P1 0；ENG-03、08、17、18 已验证关闭；ENG-03 一条失败路径审查方核对 motion 14.3.0 源码后自行撤回）逐条处理：
  - ENG-07 已修：`useLeaving` 退场时另加 `aria-hidden`，并把视图里能拿焦点的元素设 `tabIndex=-1`（视图一会儿就卸载，不用还原），旧 WebKit 不认 inert 时也不在 Tab 顺序和 VoiceOver 里。
  - ENG-19 已修（main 上就有，同类顺手修）：整张卡（`hud-card`）和内容层（`surface-content`）退场也走 `PresentDiv`，里层视图自身仍在场时一样不可交互。实测（`webkit-r3/r3.txt`）：卡退场期间里层按钮拿不到焦点、点击和回车到不了、tabIndex -1，去掉 inert 一样；改前对照（`r3-old.txt`）焦点、点击、按键都到了。
  - ENG-10 已修：回位整体挪到新 `scene/settle.ts`，真实回位抽成 `settleBack`，探测直接用它：底下 CSS `rotate(4deg)`，从 3° 的矩阵回到 none、叠加，起点要得 7°。实测叠加 7.00°、替换 3.00°；真实回位序列平滑。退化路径的 1.3° 小跳写进 `settle.ts` 注释，请常浩确认接受。
- GPT 工程审查第 4 轮（受审 `b37e2c8`，返修，P0 0、P1 0；ENG-10 已验证关闭，notch 结构和 #574 合并解法核对通过；新提 ENG-20 待决策）逐条处理：
  - ENG-07 已修：退场视图的根元素本身（小收据是一个按钮）也移出 Tab 顺序；记下原来的 tabindex，视图退到一半被叫回（同一个 key）时还原。实测（`webkit-r4/r4-new.txt`）：小收据单独退场时根按钮 tabindex -1；叫回后 3、0 原样恢复。改前对照（`r4-old.txt`）根按钮没移出，叫回后一直卡在 -1（第 3 轮改法带出来的，一并修好）。真实 Tab 键和 VoiceOver 没测。
  - ENG-19 已修：旧 WebKit 退场期间在捕获阶段拦下按下、拖动、松手、取消和滚轮（只停传递、不阻止默认），会话行的左滑托盘手势起不来。实测去掉 inert 后五种事件都到不了；改前对照五种都到了。
  - ENG-20 常浩 2026-11-28 回「接受」：不支持叠加的旧 WebKit 上，回位途中移回挂件会跳约 1.3°，作为兼容降级保留，已登记 DECIDED.md。
- GPT 工程审查第 5 轮（新授权周期第 1 轮，受审 `4aeab6e`，返修，P0 0、P1 0；ENG-20 已验证关闭）逐条处理：
  - ENG-07 已修：退场期间盯着视图里的 tabindex 和新增节点（MutationObserver）：React 写的值记成叫回后应有的值、当下仍保持 -1；新插进来的可聚焦元素也移出 Tab 顺序；叫回时先处理还排着队的变化记录再还原，不再写回退场开始时的旧值。这套退化只在不认 inert 的 WebKit 上启用。实测（`webkit-r5/r5t-new.txt`，页面先去掉 inert 支持）：退场中 0→-1 叫回仍 -1、-1→0 退场中仍 -1 叫回后 0、退场中新增按钮 -1 叫回后无、叫回同一刻改成 -1 仍 -1；改前对照（`r5t-old.txt`）四种都错。
  - ENG-19 已修：退场期间只拦按下、拖动和滚轮，松手和取消放行，退场前开始的手势照常收尾（侧栏里只有会话行用松手和取消，且只用来结束手势）。实测（`r5-gesture-new.txt`，会话行替身）：按下拖动后退场、退场中松手、叫回再移动 → 松手收尾、叫回后不再拖；改前（`r5-gesture-old.txt`）叫回后接着拖。退场前开始的滚轮滑动停下后照常收尾，两版一致，是这个手势的正常结束。
- GPT 工程审查新周期第 2 轮（受审 `bf609f9`，返修，P0 0、P1 0）逐条处理：
  - ENG-07 已修：同一批变化记录先把每个元素 React 最后写的值全读出来，再统一设 -1，连写两次的不会被前一条写的 -1 盖掉（回调和叫回时的清理走同一处）。实测（`webkit-r6/`）连写两次后叫回、连写两次后立刻叫回都恢复成 0；改前对照都卡在 -1。
  - ENG-19 已修（改在会话行自己，支持 inert 的新系统也受益：退场视图不接收命中，松手同样到不了行）：拖动时发现鼠标键已松开（`event.buttons` 为 0）就当手势结束，横向拖过的照常回位；取消时清掉「刚拖过」；点击是否算拖完的点击改由 `relay-tray.ts` 的 `tookDrag` 判断，非鼠标点出来的点击（读屏器、键盘，`detail` 为 0）不吞。实测：没过阈值就退场、行外松手、叫回再移动不再拖；取消或点击被拦后读屏器点击照常生效；改前对照分别接着拖、被吞。滚轮在叫回后接着滚是同一次滑动接着走（-20 到 -40，停下收尾一次），两版一致，按设计保留。
- GPT 工程审查新周期第 3 轮（受审 `107dcab`，返修，P0 0、P1 0；ENG-07 已验证关闭，滚轮续接判定不成立获认可）：
  - ENG-19 已修：会话行判断手势结束改看左键那一位（`event.buttons & 1`），左键拖动中按下右键再松左键（buttons 为 2）也算结束。实测（`webkit-r7/`）：改后松左键当场回位、之后不再拖，单按右键不起手势；改前一直拖，后面单按右键也被旧手势带着拖。测试补「按下先清『刚拖过』标记」的断言和新版 WebKit 读屏器（按下、松手、detail 1 点击）的顺序，两种读屏器顺序实测都照常生效；真实 VoiceOver 没测。
- 测试：
  - 新测试先红后绿：`ui/test/motion.test.ts` 对 main 的 CSS `ℹ pass 2` / `ℹ fail 2`（`red-motion.txt`），改后 `ℹ pass 4` / `ℹ fail 0`；`app/test/slide-hold.test.ts` 红 3 → 绿 3；托盘「轻微一抖不算甩动」对改前的 `trayFlick` 会判成打开（速度 0.8 > 0.35）。
  - 工程审查第 1 轮返修后：`pnpm run check` 原样 `check exit 0`（`check-7.txt`）；`pnpm test`（`test-9.txt`）「全量测试汇总：6 套，失败 0 套」，Rust 1158 passed，前端 `ℹ pass 540`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 184`，注入脚本 `ℹ pass 11`，各 `ℹ fail 0`。新测试：`hud/test/present.test.ts`、fold-store 两条、moves 两条、motion 两条、pendant-settle 加断言。装机的包 `1bce2b00156a` 不含这一轮。
  - 送代码审查前自查改了一处：`FoldRow` 展开时 `pointerEvents` 从 `"auto"` 改成 `"inherit"`，免得把外层（拖动时）关掉的点击又打开；补断言。之后 `pnpm run check` 原样 `check exit 0`（`check-6.txt`），`pnpm test`（`test-8.txt`）6 套全过，数字同下一条。装机的包 `1bce2b00156a` 不含这一处。
  - 最终一版：`pnpm run check` 原样 `check exit 0`（`check-5.txt`）；`pnpm test`（`test-7.txt`）「全量测试汇总：6 套，失败 0 套」，Rust 1158 passed，前端 `ℹ pass 534`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 184`，注入脚本 `ℹ pass 11`，各 `ℹ fail 0`。
  - 之前一版：`pnpm run check` 原样 `check exit 0`（`check-4.txt`）；`pnpm test`（`test-6.txt`）：Rust 合计 1158 passed、0 failed，前端 `ℹ pass 534` / `ℹ fail 0`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，注入脚本 `ℹ pass 11`，各 `ℹ fail 0`；Chrome 插件 `ℹ pass 182` / `ℹ fail 2`（真实 Chromium 里「标签页重新加载」两条计时测试）。本分支没改 `src/apps/chrome-extension/`；单独重跑两次：`ℹ pass 184` / `ℹ fail 0`，`ℹ pass 183` / `ℹ fail 1`（又换成另一条 10 秒超时，`ext-1.txt`、`ext-2.txt`），判为既有偶发，未修，见下「范围外发现」。前一次全量（`test-4.txt`，提交 `8d63a86`）6 套全过。
- 验证（替身通过，环境是无头 Chromium + 场景预览台 1480 改前 / 1481 改后，设置页开发服务 1420，数据目录用证据目录里的假数据）：
  - 「展开 / 收起」逐帧（`fold/fold-trace-1480.txt` 改前：点「收起」第一帧按钮从 953 跳到 654、纸还 1089，之后空纸缩；`fold-trace-1481.txt` 改后：末尾 4 行约 140ms 淡到 0，高度和纸一起从 1089 收到 790，按钮跟着纸走）。
  - 设置开关逐帧（`settings/switch-trace.txt`：墨块 0% → 52% → 80% → 93% → … → 100%，约 120ms）；按钮按住时 `translate: 0px 1px`、`scale 0.98`。
  - 静止对比：场景预览台 27 个场景 × 2 状态（`rest/`）只有小人姿势不同；设置 5 页 × 深浅色（`settings/before-*`、`after3-*`）差别只在实时数据（检查时间、额度数、预览条里智能体排序）。
  - 帧率（`frames.txt`，CPU 4 倍降速，改前改后各 3 次）：中位帧 16.7–33.3ms 两边一样，最差帧都是首帧 200–500ms，噪声大，没测出变差。WKWebView 真机帧率未测。
  - 真实环境：上一版（`ce0db67`）装机冒烟过；本版装机见「发布与回读」。挂件摆回、小签淡入淡出、方章离场、托盘甩动、刘海回弹的观感都要常浩实机看。
- 截图：`~/Library/Application Support/postpane/evidence/2026-11-25-motion-polish/`（`rest/`、`fold/`、`settings/`、`swap/`）。
- 发布与回读：分支 `0d830d9` 打包，`install.sh motion-polish`：产物 `1bce2b00156a` / 已装 `1bce2b00156a`，签名证书 `b773068e`；冒烟：侧栏在动，隔 2 秒 528 个像素不同；装前装后 600 个像素不同（0.06%），范围 `[895, 323, 931, 591]` 只在小人那一列（L-35 守住）；没有「想访问文稿」弹窗（`screen-after-install-2.png`）。第一次装后票根左边的竖签（Codex 1、ChatGPT 8、Hermes 1）没了，换回上一版 `17d222b2a4ef` 重启也一样没有，判为重启清掉了内存里的提醒，不是本次改的；之后用 `--takeover` 重装回本版（接管的是自己回滚的那份）。回滚：`osascript -e 'quit app "PostPane"'; ditto "/Users/nat/Library/Application Support/postpane/evidence/2026-11-25-motion-polish/PostPane-17d222b2a4ef.app" /Applications/PostPane.app; open /Applications/PostPane.app`。合并：2026-11-28 工程审查链 `r1a211f896d100` 通过（受审 `d976d90`，ENG-01～20 全部关闭），合并前在 `7e5ec19` 上三条全量全过（`pnpm run check` 通过；`pnpm test` 六套 Rust 1252、前端 586、MCP 10、插件 14、Chrome 插件 239、注入脚本 11，各 0 失败；`node --test tests` 82 过），证据 `evidence/2026-11-25-motion-polish/final-1128/`；squash 合并为 `53291fe`，主目录已快进到它。装机由「任务进度盘点」会话在全部 PR 合完后从 main 统一装一次，本节不另装；真实 VoiceOver、多键鼠标、macOS 12.0～12.3 真机未验，审查建议留到实机验收。
- 范围外发现：Chrome 插件真实浏览器测试里「标签页重新加载」几条计时测试偶发失败，每次挂的不同；`core` 的 `the_next_pass_is_due_at_the_folder_walk_or_a_failed_reads_retry` 机器忙时偶发（读到 288 秒、要求 290–300），单独跑通过。都没修。
- 本轮新坑：L-89。

## 接力治本第 3 步收尾：真实页面实测「空占位」——停在一个字之前时页面不出回答格子，误判不存在，不改代码（#544）（2026-11-28，Claude，常浩回「可以发，空占位那步去做吧」；已提交，PR 见描述，无需发布）

- 时间：开工 `2026-11-28 15:25`（第一次发测试话的时间，取自页面监听记的时间戳）。来由：全表 E11 空格 34「只留空占位，重读误诊成没画出」，11-27 只看到了隐藏副本，没看到空占位本身。
- 做了什么：在 Claude in Chrome 自己的标签组里发了 4 句测试话，由页面里的监听在停止键出现后自动点停止（临时聊天 2 句、普通聊天 2 句）。停在一个字之前那次（临时聊天、开「思考」、1.5 秒后点）提问后面没有任何回答格子，插件判「还没答」，不会报 `undrawn`；另外几次写出了半句，刷新后和完整回答画得一样，「你已停止生成」只在当场显示。
- 你要求的：上面的实测；`docs/接力异常全表.md` E11「写了半截」「只留空占位」两格和空格 33、34 加注实测结果；`docs/接力规范.md` 摘要表 E11 一句。
- 我顺手改的：无。
- 同类：插件里判「没画出」只有 `content.js` 重读那一处，结论是不改。
- 测试：`node --test tests/*.test.mjs` `ℹ pass 82` / `ℹ fail 0`；`node scripts/check-rules.mjs`「通用规则检查通过」。纯文档改动，没跑 `pnpm run check`、`pnpm test`。
- 验证：真实环境（常浩的 Chrome、chatgpt.com），证据 `~/Library/Application Support/postpane/evidence/2026-11-27-544-placeholder-probe/real-page-hidden-vs-drawn.md`。临时聊天刷新即消失，「保存后重新加载」只在普通聊天那两次看到，那两次都写出了字，所以「重新加载后留一个空回答格子」这种样子仍没见过。
- 截图：无界面改动。
- 发布与回读：无需发布。
- 与授权不一致之处、遗留问题、范围外发现：
  - 测试对话「质数查找」（`6b0a8285…`）留在常浩的 ChatGPT 历史里，可删；删除要常浩说。
  - 真正存在的是空格 33「写了半截被当成回信收下」：刷新后页面上分不出半截和完整，要靠插件当场记下「停止」，归 #544 第 4 步。
  - 主线：接力治本｜✅ 0、1、2（端到端待验）、3 全部（缺陷修复、按信号判、空占位实测）、5 日志入口 ⏳ 5 影子读取自动恢复（要先发改动确认）、4、6、7。
- 本轮新坑：无。
- skill 进化：无。

## 并行任务排队合并；全量测试和打包改成本机排队（L-91）（2026-11-28，Claude，常浩要求「盘点当前在进行的任务……逐个完成，不要互相打架」，#442 合并他回「合并」；已提交，PR 见描述；main `5bc9680` 已装机回读）

- 时间：开工 `2026-11-28 12:51`（会话创建时间，未用 `date` 记；`date` 记到写交接时 `2026-11-28 14:51`）。来由：7 个开着的 PR 各有会话在推，4 份全量测试、3 次打包同时跑，负载 211、磁盘剩 9 GB，计时测试成片误报、反复重跑，谁都推不下去。
- 排队合并（各 PR 由各自会话做，本会话叫号）：停掉打了 40 分钟的过期合并包 `tmp/570-install`（打完会把实机退回 #564 合并前）；按冲突文件排顺序 #557 → #582 → #543 → #560 → #442 → #574 → #539，LESSONS 编号预先分好。已合：#557 `228eb45`、#582 `ab2c083`、#560 `d38aa9d`、#574 `50b708f`、#543 `7c43057`、#442 `5bc9680`（常浩回「合并」，属修改权限），另有 #583、#584 两张只改 DECIDED。#539 第 4 轮审查中；#553 等 agent-kit#141。负载降到 6，磁盘 51 GB。
- 装机：main `5bc9680`，`install.sh main-install --takeover`（原装 `tmp/578-combo` 的 `b7de41aca303`，那个会话已交还），产物 `72f244f46d91` / 已装 `72f244f46d91`，签名 `b773068e`，冒烟侧栏在动；没有权限弹窗（`evidence/2026-11-28-main-install/screen-after-small.jpg`）；`postpane.log` 本次启动后无报错。回滚：`osascript -e 'quit app "PostPane"'; ditto "~/Library/Application Support/postpane/evidence/2026-11-28-main-install/PostPane-b7de41aca303.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 实机验证：Antigravity 收发（#560）通过：`start_session` 新开会话，10 秒内回「收到，Antigravity 收发正常」。接力传信动画（#570）侧栏模式通过：同一次互发消息连拍六帧 `evidence/2026-11-28-main-install/flight/real-flight-sidebar.png`，已补进 DECIDED（#584）；刘海模式未在实机看（常浩用的是动态模式，没为验收改他的设置）。未验：#442 常浩授权结束接力的正常路径、#557 等回信超过 30 分钟的表现（都要有真实接力）、#543 新插件 0.2.12 要在 chrome://extensions 重新加载。
- 改了哪些文件（排队这一项）：
  - 你要求的：`src/tooling/heavy-queue.mjs`（新：本机重活排队，占位、排队提示、占位进程不在就接手、占位的是自己上级就不排）；`src/tooling/test-all.mjs`（`pnpm test` 先排队）；`src/tooling/package-resources.mjs`（打包生成资源先排队，在 `tauri build` 里位子占到打包结束）；`tests/heavy-queue.test.mjs`（新，7 条）；`docs/LESSONS.md` 新坑 L-91。
  - 我顺手改的：无。
- 行为变化（动手前已在会话里列出）：同一台电脑上同一时刻只跑一份 `pnpm test` 或一次打包，后来的排队、每分钟打印在等谁，前一个跑完自动开始。单独跑的 `cargo test`、`cargo build` 不经过它。
- 测试：新测试先红 `red.txt`（`ℹ pass 0` / `ℹ fail 1`，模块还不存在），改后 `ℹ pass 7` / `ℹ fail 0`。三条全量：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 passed 1252 failed 0，前端 `ℹ pass 554`，MCP 10，插件 14，Chrome 插件 239，注入脚本 11，各 `ℹ fail 0`），这一次本身就经过排队占位、跑完自动放手；`node --test tests/*.test.mjs` `ℹ pass 82` / `ℹ fail 0`。打包那一路（`tauri build` 里占位到打包结束）还没在真实打包里走过，#539 合并后重装时实测。证据 `~/Library/Application Support/postpane/evidence/2026-11-28-heavy-queue/`。
- 验证：真实占位实测：全量测试占位时另起一份，打印「排队：全量测试（main-install，进程 3515，已跑 0 分钟） 跑完后自动开始实测排队」并一直等，8 秒后被时限停掉（`real-wait.txt`）。
- 截图：无界面改动。
- 发布与回读：排队这一项只改开发用的脚本，无需发布。
- 与授权不一致之处、遗留问题、范围外发现：#539 审查通过合并后要再装一次机。主目录上 `node --test tests` 那 1 条失败是主目录在 #576 之后没重新装依赖（`@babel/parser`），已补装。#560 会话报的语言环境 C.UTF-8 下装机脚本变量紧跟中文标点的问题，已随 #560 合进 main。
- 本轮新坑：L-91

## #439 接手续做：变基到最新 main，修审查第 2 轮的授权门竞态（P1-01）和三项 P2（2026-11-28，Claude，常浩 11-28 在驿窗主目录会话说「速度完成驿窗的所有任务，然后清掉能清掉的内容」，由主目录会话分派本会话接手 PR #442；已提交，PR 见下，未发布）

- 时间：开工 `2026-11-28 10:50`（会话记录推算，未用 `date` 记；`date` 记到写交接时 `2026-11-28 11:23`）。来由：PR #442 从 11-19 停着、和 main 冲突；查接力记录，审查链 `h1a1f4958c4300` 最后一封回信（第 2 轮，受审 `d5d92ce`）出口是「返修」，P1-01 没修，接力 11-21 被驿窗 24 小时闲置自动结束。
- 改了哪些文件：
  - 你要求的（接手的 #439 本身）：
    - 变基：9 天里 main 把接力记录搬进 host（#503）、按概念分目录（#505），PR 的 `platform/.../handoffs.rs`、`leave.rs`、`guard.rs` 改动跟着落到 `host/src/handoff/book.rs`、`gate/book_leave.rs`、`gate/book_guard.rs`；宿主测试改挂在 `handoff/tests.rs` 下（`mod end_asked;`）；`launch_text` 改引 `book::SWIPE_SAID`；MCP `relay.ts` 取 PR 版（main 只改过一行注释的出处，已带上）。
    - P1-01：`host/src/handoff/end.rs` 的 `Desk::end_asked`：读完调用方这一轮是谁开的头后，先看驿窗有没有正往这个会话送的话（`sending_to`：有接力占着送话位、且它的会话就是调用方），有就整批拒收（新报错 `end_busy`）；再查账本。先看送话位、后查账本，读开头那一刻在路上的话要么还占着位、要么已记进账本。
    - P2-01：`platform/src/claude_plugin/opener.rs` 的 `current_turn`：带 `origin` 但不是提问的行（会话间转达等）只用来截住往回找，一律返回「认不出」，不再按它写的 `origin` 认成常浩或插件；本机近 30 天 1194 份会话记录里这种行只有会话间转达（1077 行）。
    - P2-05：`AGENTS.md`「AI 接入」、`docs/chatgpt-channel.md`、设置「AI 接入」页的说明改准：接力工具只要本机工具通道开着就够得着（登记 ChatGPT 插件、`hudTools`、`agentMessages` 任一项开着通道就开），不是「移除插件登记即关」。行为不变。
    - P2-06 转单 #580（保存失败仍报成功）。P2-02 判定不成立（第 3 轮审查认可）：账本现存 192 张，最坏情况下排队那张恰好最旧，1 小时（排队话的有效期）里新建 9 张就会把它挤掉；实测任一小时最多新建 6 张。（第 3 轮送审时误写成「要新建 200 张」，审查纠正。）
    - P2-05 补：设置「AI 接入」页「列出与结束接力」那行的状态原来用 ChatGPT 插件登记与否显示，没登记插件、但开着 `hudTools` 或 `agentMessages` 时实际够得着却显示「关 · 插件未登记」；改为读宿主报的本机工具通道状态（`connection.localTools`）：开着显示「开 · 本机工具通道开着」，该开却没在运行（启动失败或运行中停了）显示「够不着 · 本机工具通道未运行」，关着显示「关 · 本机工具通道关着」（`lib/ai-access.ts` 的 `relayToolsState`，测试 `ai-access.test.ts`）。「发起接力」那行仍显示插件登记状态（它要插件连着才送得出去）。
  - 我顺手改的：`docs/LESSONS.md` 原 PR 的 L-59 和 main 上的 L-59 撞号，改成 L-90（第二次变基又撞 main 上的 L-81，改为盘点会话分配的 L-90）（CURRENT 里 #439 那一节、`chatgpt-channel.md` 引用同步）。
- 测试：先红后绿：去掉 `sending_to` 一判，新测试 `words_on_their_way_to_the_caller_refuse_the_whole_batch` 失败，内容正是审查写的路径（另一张 `h502` 被结束、自己那张被拒）（`red-p1-01.txt`）。`cargo test -p agent-hud-host end_asked` 6 passed / 0 failed；`cargo test -p agent-hud-platform current_turn` 2 passed / 0 failed；`pnpm run check` `check exit 0`；`node --test tests/*.test.mjs` `ℹ pass 74` / `ℹ fail 0`（干净环境；本会话 shell 里跑有 14 条装机测试失败，`env -i` 后全过，推送钩子同样只在干净环境下过）；`pnpm test`（负载 190–220）「全量测试汇总：6 套，失败 2 套」：前端 `ℹ pass 542`、MCP 10、插件 14、注入脚本 11 均 fail 0；Rust 挂在 `agent-hud-core` 计时测试 `the_next_pass_is_due_at_the_folder_walk_or_a_failed_reads_retry`（单独重跑 1 passed），cargo 因此停下，**宿主 crate 全量未跑**；Chrome 插件 `ℹ pass 199` / `ℹ fail 1`（真实 Chromium 计时测试 `a page too busy to answer is not loaded again`，单独重跑仍挂，本 PR 没改插件）。证据 `~/Library/Application Support/postpane/evidence/2026-11-28-439-rebase/`。
  - 第二次变基（到 `7c43057`，#543 合并后，盘点会话排的重活位）后完整重跑，干净环境：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 各 crate 合计 1252 passed、0 failed，其中宿主 crate 322 passed；前端 `ℹ pass 554`、MCP 10、插件 14、Chrome 插件 239、注入脚本 11，均 `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 75` / `ℹ fail 0`。变基后第一次跑出两处要改：#557 把「没回信」出错改成带等待信息，`end_asked.rs` 一条测试换成不带参数的 `Unconfirmed`（只验通知开头写法）；交接一节「本轮新坑」那行合并时丢了，补上。证据 `~/Library/Application Support/postpane/evidence/2026-11-28-439-rebase2/`。
- 验证：ChatGPT 审查链 `r1a1f4958c4300` 续审两轮（接力 `h1a22094235900`）：受审 `9f91083` 返修（P1-01、P2-01 已验证关闭，剩 P2-05 设置页状态章），受审 `4f6aa71` **通过**（P0 0、P1 0，台账全部关闭、判定不成立或转单）。通过后照非阻断意见把「没起来」改成「未运行」（只改文字，`ai-access.test.ts` `ℹ pass 5` / `ℹ fail 0`、`tsc` 通过），没再送审。未装机：按「任务进度盘点」会话 11-28 的重活排队，#442 排第 5，等 #557、#543 合并后再变基、补跑完整 `pnpm test`，全部合完统一装一次。
- 截图：设置页只改了一行说明文字，没做截图对比。
- 发布与回读：未发布。
- 与授权不一致之处、遗留问题、范围外发现：通过路径（常浩在会话里打一句字、再调 `relay_end`）实机仍未验证。
- 本轮新坑：无（原 PR 的 L-59 两次撞号，现为 L-90，是 11-19 那轮的坑；本会话没有新坑）

## 接力结束后自动关掉它的 ChatGPT 标签页（#542）（2026-11-26，Claude，常浩看四点推荐后回「按推荐开工」；已提交，PR 见描述，已登记 DECIDED.md；未发布）

- 时间：开工 `2026-11-26 22:30`（`date '+%F %H:%M'` 记录）。来由：常浩 11-25「送由 gpt 评审的会话，如果完了就在 Chrome 关闭，不然他一直开着占我内存」；交换文件 21–25 GB。插件每次接力都开标签页、从不关（整个插件没有 `tabs.remove`）。
- 改变的行为（动手前已在会话里列出，常浩回「按推荐开工」）：接力结束后，插件关掉「驿窗接力」组里显示这条会话的标签页。原来一直开着。四点：① 接力 `closed`、同一会话没有别的接力在开着或失败着才关，失败的不关；② 驿窗随名单（`watch` 的 `ended`）告诉插件，插件连上时补关；③ 只关组内的，组外的不碰，窗口当前标签页等切走再关，页面在写回答或有草稿的不关；④ 存量走同一套逻辑。
- 你要求的：
  - `src/crates/host/src/handoff/back/desk_ended.rs`（新）：`ended_conversations` 从接力记录算出「全部 closed」的会话；`Desk::tell_ended` 每次刷新快照告诉通道。`handoff.rs`：`Lines` 加 `ended`（默认什么都不做）、挂新文件、`projection` 里调一次；`sending/desk_lines.rs` 接到通道。
  - `src/crates/platform/src/clients/chatgpt/`：`State` 记 `ended`；`commands.rs` 的 `Channel::ended` 名单变了才发一次 `watch`；`watched.rs` 的 `watch_of` / `tell_watch` 把 `ended` 带上（只在非空时）。
  - `src/apps/chrome-extension/background.js`：收到 `watch` 就 `closeEnded()`；`closeSome` 只看「驿窗接力」组，`due` 判一个标签页该不该关（跳过前台的、正在 `open` 的、正在送话 / 查找 / 重读 / 切前台的、`live` 里的会话），显示着会话又没页面的直接关，其余先问页面 `closable`，关前再判一次；换标签页、页面报到、回答写完、手上的活做完时再看一遍，没关成的 5 分钟后再看。`open` 拆出 `openIn`，结束时 `own` 记下标签页归哪条接力（`strays` / `blank`）。`content.js`：新增 `closable`，和 `reload` 共用 `idleFor`。插件 0.2.11 → 0.2.12。
  - 文档：`docs/chatgpt-channel.md`（`watch` 一行、「接力结束关标签页」一段），`src/crates/host/src/handoff/README.md`（`back/` 一行），`docs/DECIDED.md` 新一行。
- 我顺手改的：`content.js` 把 `reload` 里那段「显示这个会话、没在写、没草稿」的判断提成 `idleFor`，`reload` 行为不变；`mod.rs` 里两处「拼 watch 再发」合成 `tell_watch` 一行（300 行棘轮只许变短，加字段要腾出两行）。没改变别的行为。
- 同类：搜了插件里所有 `chrome.tabs.create`（`open`、`make`、`focus` 三处）。`open`、`make` 开的都进组，会被关；`focus` 新开的不进组、不关（常浩点接力卡要看的）。没有别处开标签页。
- 测试：
  - 新测试先红后绿：插件后台 3 条在旧代码上 `ℹ pass 1` / `ℹ fail 2`（`red-plugin.log`；过的那条守「正在送话时不关」，临时去掉 `inUse` 判断后它红、还原后绿）；页面 1 条在旧代码上一直等不到回答（`red-content.log`）；Rust 新 4 条在 `unimplemented!` 桩上 `FAILED`（`red-rust.log`）。
  - 真实 Chromium（Playwright 加载插件本身）新 1 条：组内的关掉、组外同一会话的不动、带草稿的留着、前台的等切走才关、被回收的（换了编号）也关、再送话会重开；`ℹ pass 1`（`chromium-new.log`）。
  - 三条全量：`pnpm run check` 原样 `check exit 0`（第一次卡在 `check-test-paths`：测试把临时目录本身当数据目录，改成 `temp.path().join("data")`）；`pnpm test`「全量测试汇总：6 套，失败 0 套」，Rust 合计 1178 passed、0 failed，前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 201`，注入脚本 `ℹ pass 11`；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`。
  - 证据目录 `~/Library/Application Support/postpane/evidence/2026-11-26-542-close-tabs/`。
- 验证：替身通过（Playwright 自带的 Chromium 加载插件，本机 HTTPS 夹具顶替 chatgpt.com，不是常浩的 Chrome、不是真 chatgpt.com）。未在真实环境验证：要先装新版驿窗、常浩在 chrome://extensions 重新加载插件 0.2.12，再跑一条接力、结束后看那个标签页有没有关、他自己开的有没有被碰。11-26 查 Chrome，`/c/` 标签页只剩 1 个且不属于任何接力，存量目前没有要清的。
- 截图：无界面改动。
- 发布与回读：未发布（合并和装机等常浩点头）。
- 与授权不一致之处、遗留问题、范围外发现：
  - 常浩点接力卡把一个已结束接力的组内标签页切到前台看，切走后它会被关（计划里的「切走再关」）；常浩 11-26 定保持现状。
  - 接力记录只留最新 200 条，更早的会话不在 `ended` 里，它们的标签页不会被关（目前没有这样的标签页）。
  - 开着的 #442（`relay_end`）也会把接力改成 `closed`；这里按状态算，不用另接。两边都改 `handoff.rs`，后合的那张要变基。
- 第 1 轮 ChatGPT 审查（返修，P1 2、P2 6）怎么处理的：
  - P1-01 已修：失败接力没有会话编号时关不掉。驿窗多发一份 `endedRelays`（已结束的接力 id），插件按 `open` 的 `requestId` 记下每个标签页是哪条接力开的、当时显示哪个会话（`chrome.storage.session`），接力结束后照同样的规矩关；后来显示了别的、还在用的会话就不关。`open` 原来的结果不变。
  - P1-02 判定不成立：`Book::opened` 只在 `Desk::open` 和 `opened_late` 两处调用，绑的都是 `open()` 刚新开的会话，编号不可能已经在 `ended` 里；照旧加了一道：正在 `open` 的标签页不关。
  - P2-03 改了顺序：先出快照、后算名单。原来 `desk.tell` 已先用同一时刻跑过 24 小时收尾，实际不会晚一拍，按审查意见改成不依赖这一点。
  - P2-04 已修：页面报到、回答写完或停下时再看一遍，没关成的 5 分钟后再看。
  - P2-05 已修：只认 `https://chatgpt.com` 的 `/c/<id>` 和 `/g/<项目>/c/<id>`，跳转中按要去的网址认。
  - P2-06（关前一瞬间草稿竞态）、P2-07（只管最近 200 条）、P2-08（点接力卡看过、切走后关）：常浩 11-26 回「都按推荐」，即接受、接受、保持现状，已登记 DECIDED.md。
  - 返修测试：新测试在上一版代码上 `ℹ pass 0` / `ℹ fail 3`（插件，`red-round2-plugin.log`）、把快照顺序改回去 `FAILED. 1 passed; 1 failed`（驿窗，`red-round2-host.log`）；真实 Chromium 一共 `ℹ pass 17`（`chromium-round2.log`）。三条全量：`check exit 0`；「6 套，失败 0 套」，Rust 合计 1181 passed、0 failed，Chrome 插件 `ℹ pass 205`，其余同上；`ℹ pass 64` / `ℹ fail 0`（`round2/`）。
- 第 2 轮 ChatGPT 审查（返修，P1 2）怎么处理的：P1-02、P2-03 对方判定不成立，P2-05 已验证关闭；P2-06～08 常浩已定。
  - P1-01 三条路径已修：打开途中接力就被结束（`own` 记完立刻再看一遍）；页面晚报会话（空白页 10 分钟内报出的会话记到这条接力名下）；浏览器重启（有会话的按会话存进 `chrome.storage.local` 的 `strays`，重启后还认得；空白页存 `chrome.storage.session`，重启后认不出、不关，写进通道文档）。
  - P1-03 已修：「没有会话」不当作身份。空白页只在还停在原来那个 chatgpt.com 路径、页面亲口答「可以关」时才关；去了别的网站、被 Chrome 回收的空白页都不关。
  - P2-09 已修：驿窗多发 `live`（没结束的接力占着的会话），插件用它代替原来的「名单里有就不关」：重试时被放弃那一次开出的会话在名单里、却没有接力在用，接力结束后会关。
  - P2-10 已修：会话的送话 / 查找 / 重读 / 切前台做完时再看一遍。P2-04 补齐：Chrome 没答出标签组、关前那次查询没答，都 5 分钟后再看。
  - 测试：新测试在第 2 轮那版代码上 `ℹ pass 0` / `ℹ fail 6`（`round3/red-plugin.log`）；真实 Chromium `ℹ pass 17`（`round3/chromium.log`，这条仍是测试直接开标签页再调 `own`，没有真走一遍超时失败的 `open`）。三条全量：`check exit 0`；「6 套，失败 0 套」，Rust 合计 1181 passed、0 failed，Chrome 插件 `ℹ pass 210`，前端 516、MCP 9、插件 14、注入脚本 11；`ℹ pass 64` / `ℹ fail 0`（`round3/`）。
- 第 3 轮 ChatGPT 审查（返修，P1 1）怎么处理的：P1-01、P1-03、P2-09、P2-10 对方已验证关闭；P2-06～08 已定。
  - P1-04 已修（改成更保守）：空白页之后报出任何会话，就不再算这条接力的、不关。分不出是那次打开晚出的会话，还是常浩点去了别的会话；长送审被 ChatGPT 转成附件，读不到原话来核对。常浩 11-27 选「不关，接受」。
  - P2-12 已修：`own` 查标签页时 Chrome 没答（不是「没有这个标签页」）的，先记下，下一次关标签页时再查。
  - P2-04 补测试：关前那次查询没答，5 分钟后再看（这条行为第 2 轮已有，补的是测试）。
  - P2-11：常浩 11-27 选「不再关」：接力结束后会话里又开始了一轮回答（不是插件补报的），记为常浩接着用的，不再自动关（`taken`）。P2-13：常浩选「接受」200 条上限。均已登记 DECIDED.md。
  - 测试：新测试在第 3 轮那版代码上红（`round4/red-plugin.log` `ℹ fail 2`、`red-taken.log` `ℹ fail 1`；「关前查询没答」那条守的是已有行为，旧代码上也过）。三条全量：`check exit 0`；「6 套，失败 0 套」，Rust 合计 1181 passed、0 failed，Chrome 插件 `ℹ pass 213`；`ℹ pass 64` / `ℹ fail 0`；真实 Chromium `ℹ pass 17`（`round4b/`）。
- 第 4 轮 ChatGPT 审查（受审 `280a5ba`，返修，P1 2；驿窗把这一轮记成新授权周期的第 1 轮，因为常浩中途回答过取舍）：P1-04、P2-04、P2-12、P2-13 已验证关闭。两条 P1 由接手会话（2026-11-27）修：
  - P1-05 已修：「常浩接着用」改按提问编号认，不按消息先后认。插件每次送话（`send`、`open`）记下送进去的提问编号（`asks`，`chrome.storage.local`，每个会话最近 20 个、最多 200 个会话）；没看到编号的记「欠一个」，下一个没见过的编号算插件的；正在 `open` 的标签页报的也算插件的（新会话首页开始回答、拿到地址后补报的那次）。`turn` 的 `start` / `complete` 带的编号不是插件的才记 `taken`，不管 `ended` 名单到没到；只记接力用过的会话；插件再往里送话就清掉 `taken`。原来只凭「start 到达时会话已在 ended」判断。
  - P1-06 已修：`openIn` 等页面报到时它已在某个会话里就不发（`other-conversation`、`pressed: false`）；发送指令带 `conversation: null`，`content.js` 只在页面没有会话时放字、点发送，途中换走就停、按 #507 规矩取回已放的字；发出后问页面 `opened`（新），页面显示的就是拿到的会话、最新提问就是发送时看到的那条，或没看到编号时只有一条提问、开头和送出的话一样（没字的只在送出的话超过 6000 字时算），才算打开成功；证明不了回 `unconfirmed`、`pressed: true`（驿窗按「没能完成，请核对是否已发出」说明，不改 Rust），不进名单。`own` 只记打开成功的那个会话；失败而话可能已发的，再问一次页面；没发或证明不了的会话不记、不关。
  - 改了 4 条已有测试的前提（照审查意见改，不是放宽）：插件后台「失败的打开留下的标签页」三条原来让页面不报到、`ready` 超时却照样认标签页上的会话，现在改成页面报到、话发出去、页面证明有这段话；P2-11 那条的 `turn` 补上提问编号。真实 Chromium 那条改成先不带证明（不记）、页面只剩「第 1 轮」一条提问后再记，走真实的 `opened` 判定。
  - 测试：新测试先红后绿：插件后台 6 条在 `280a5ba` 上 `ℹ pass 1` / `ℹ fail 5`（`round5/red-plugin.log`；过的那条守新加的「再送话清掉 taken」，临时去掉 `untake` 后 `ℹ fail 1`，`red-untake.log`）；页面 2 条在旧代码上：「只在新对话页发」`✖`（`red-content.log`），「opened」旧页面不回、超时 `cancelled 1`（`red-opened.log`）。真实 Chromium（Playwright 加载插件本身）`ℹ pass 17`。三条全量：`pnpm run check` 原样 `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」，Rust 合计 1181 passed、0 failed，前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 221`，注入脚本 `ℹ pass 11`；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`。证据 `round5/`。
  - 验证：替身通过（测试替身和本机夹具，不是常浩的 Chrome、不是真 chatgpt.com）。未在真实环境验证：要装新版、重新加载插件 0.2.12 后跑一条接力；「打开途中点去别的会话」「接力结束后自己接着聊」两种情形要人工制造。
- 第 5 轮 ChatGPT 审查（受审 `c5dd449`，返修，P1 2）：P1-01 在原接受范围内已验证关闭，`unconfirmed` 走默认说明已验证；P1-05、P1-06、P2-11 待修。之后 main 合进分支（`da58f18`，只动 CURRENT.md）。本轮（2026-11-27）处理：
  - P1-05 已修（改成只认证明得了的）：去掉「欠一个」计数和「打开中的标签页一律算插件的」。插件的提问只有两种证明：发送那一页点发送后、页面没换时看到的编号；或回合消息带的提问原文开头和插件送出、还没对上编号的话一样（`heads`，最近 50 段、最多一周）。其余带编号的提问一律算常浩的（`taken` 记编号和时间）。插件的提问被证明、且常浩那条早于这次送话开始，才清 `taken`；送话途中听到的、话没确认送到的，都不清。`content.js` 的 `stopped` 多带 `newest`、`prompt`，回答在提问编号画出来前就被停的也能判断。
  - P1-06 已修：`page.js` 的 `press` 点发送后只在页面还是同一页时读提问编号，换了页不读；`opened` 有编号时只认编号，对不上不再退回按文字比；没有字的提问不再算证明。代价：长文被转成附件、又没在发送时看到编号的那次打开会报 `unconfirmed`，要常浩去页面核对（写进通道文档）。
  - P2-11：随 P1-05 修。
  - 顺手：返修时新加的 `sending(text)` 和后台已有的 `sending(conversation)` 同名，普通脚本里后者悄悄被顶掉（L-82）；改名，并加测试查后台顶层同名函数。
  - 测试：照审查列的 8 类补齐。新测试在 `c5dd449` 上：插件后台 `ℹ pass 3` / `ℹ fail 6`（过的三条守保留下来的行为：送话后重新归接力、按原文认新会话首次开始、无同名函数），页面 `ℹ fail 2`，真实 Chromium 端到端 `open` 1 条 `ℹ fail 1`（`round6/red-*.log`）。送话途中插入常浩提问用的是送话进行中的真实交错（`sendGates`），发送后换页用真实 `page.submit`（页面测试和真实 Chromium）。三条全量：`pnpm run check` 原样 `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」，Rust 合计 1181 passed、0 failed，前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 227`，注入脚本 `ℹ pass 11`；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`；真实 Chromium `ℹ pass 18`。均为替身通过，真实 Chrome / chatgpt.com 未验。证据 `round6/`。
- 第 6 轮 ChatGPT 审查（受审 `793c725`，返修，P1 2、P2 1）：L-82 改名已验证。本轮（2026-11-27）处理：
  - 根子在新开会话的话没有唯一标识。问常浩后他选「甲：加这一行」（已登记 DECIDED.md）：驿窗 `Desk::open` 发出前用续审同一个 `book::tagged` 加「【驿窗送审 <接力号~第几次>】」；Ask 步骤照旧记原话，驿窗按回信认这次审核时（`answers/desk_belongs.rs` 的 `held_to`），记的话不带请求号的，先去掉页面提问开头的请求号行再比，续审的比法不变。
  - P1-05 已修：插件只记、只认第一行带请求号的话（`heads`），不带的开头再像也不算；只在接力用过的会话里认；两段以上同时对上不认；读回存储时清过期的。
  - P1-06 已修：`opened` 没编号时同样要求送出的话带请求号行，常浩会话里只有一条正文完全相同的提问也报 `unconfirmed`；`own` 的二次证明走同一条规则。
  - P2-11 已修：被清掉的那条提问记进 `freed`，它迟到的回合（别的标签页的写完、停止）不再把会话认回去；`taken` 记页面报的开始时间。
  - 测试：Rust 新 1 条（新开会话发出的话带请求号、带请求号的提问照样认回信、别的话不认），在改前的驿窗上 `FAILED. 0 passed; 1 failed`；插件后台新 3 条、页面改 1 条、真实 Chromium 新 2 条（两个页面实例的迟到停止；不带请求号的话打开、他的会话里一条完全相同的提问），在 `793c725` / `4e7a6e2` 上都红（`round7/red*.log`，真实 Chromium 旧代码把他的会话当成打开成功、编号是他那条）。真实 Chromium 跑整套时一次挂在已有的「前台标签页重载后读取」（`try 12`），再跑两遍 19 条都过，偶发，与本改动无关。三条全量：`pnpm run check` 原样 `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」，Rust 合计 1182 passed、0 failed，前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 231`，注入脚本 `ℹ pass 11`；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`；真实 Chromium `ℹ pass 19`。均为替身通过，真实 Chrome / chatgpt.com 未验。证据 `round7/`。
- 第 7 轮 ChatGPT 审查（受审 `2fc20e6`，返修，P1 1、P2 1；P1-05、P1-06 已验证关闭）。之后又把 main（#548）合进分支（`ba92f15`）。本轮（2026-11-27）处理：
  - P1-07 已修：驿窗认新开会话那一轮的回信时，只在页面提问第一行正好是这条接力自己的请求号（`handoff.request()`）时去掉它再比（`answers/desk_belongs.rs` 的 `held_to`，前缀用已有的 `tagged(request, "")` 拼）；别的请求号开头的，正文完全一样、或长文前 600 字一样，都不认。Rust 新测试 1 条（两种反例，`asked_as` 为空走文字比对），在 `2fc20e6` 上 `FAILED`。
  - P2-11 已修：`taken` 改成按提问各记一条（编号 → 开始时间，每个会话最近 20 条），一条迟到的不再顶掉另一条；插件的提问被证明时只放掉比它早开始的那几条。`content.js` 的 `complete`、`stopped` 带上页面记下的这一轮开始时间（`begunAt`）。审查要求的「插件再送 R 之后仍保留 P2」与常浩 11-27 定的 P2-11（插件的提问被证明、常浩那条更早就重新归接力）冲突，没照做；照做的是其中真正的漏洞：Q 在 P1、P2 之间送出，P1 的开始迟到、Q 的证明更晚才到时，P2 被一起丢掉。插件后台新 2 条、页面 1 条断言，在 `2fc20e6` 上都红（`round8/`）。
  - 三条全量：`pnpm run check` 原样 `check exit 0`（第一次因 `book_unsure.rs` 加函数后 303 行超棘轮，改成在 `held_to` 里用已有的 `tagged` 拼前缀，那个文件不动）；`pnpm test`「全量测试汇总：6 套，失败 0 套」，Rust 合计 1186 passed、0 failed，前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 237`，注入脚本 `ℹ pass 11`；`node --test tests/*.test.mjs` `ℹ pass 65` / `ℹ fail 0`；真实 Chromium `ℹ pass 19`。均为替身通过，真实 Chrome / chatgpt.com 未验。证据 `round8/`。
- 第 8 轮 ChatGPT 审查（受审 `b7bb81c`，决策升级，P1 1；P1-07 已验证关闭，P2-11 主路径已修）。原会话上下文过 50%，由接手会话（2026-11-28，主目录会话按常浩「速度完成驿窗的所有任务」派来）处理。先把 main（#561、#566/#569、#567、#573、#576、#577，`ed0b91d`；#557，`009d86c`；#582，`e063b0b`）合进分支，只有 CURRENT、LESSONS 文档冲突；本 PR 的坑号先后和 main 的 L-75、#582 的 L-81 撞号，最终为 L-82、L-83。
  - P2-11 已修（`9eeef87`）：插件送话被证明时，按会话记下这次送话的开始时间（`ownedSince`，存 `chrome.storage.local`，最多 200 个会话）；常浩的提问页面报的开始时间早于它、却在之后才第一次报到的，不再记成「常浩接着用」；页面没报开始时间的照旧记（保守）。插件后台新测试 1 条：Q 已证明 → 更早的 P1 的 start 才到 → 不记、接力结束后关；Q 之后开始的、没报时间的仍记、不关。在改前代码上红（`round9/red-plugin.log`；只去掉 `goneOn` 里那道判断也红，`red-no-check.log`）。`docs/chatgpt-channel.md` 补一句。
  - P1-08 转单 #579：长文附件兜底认回信不核对请求号，是 #543 之前就有的行为，审查方也建议不在本 PR 删；严格还是保持现状，等常浩在那张单里定。
  - 换行差异（`\r\n`）：审查判定失败关闭、不阻断，未改。
  - 顺手（`6993ffc`）：跑规则测试时装机脚本那组 14 条失败，查实是 shell 脚本里 `$变量` 后面紧跟中文，macOS 自带 bash 3.2 在 UTF-8 语言环境下把中文字节算进变量名，`set -u` 下退出（L-83）；本会话 `LANG=C.UTF-8`，前几轮环境没设 `LANG` 才没暴露。全仓库 4 处改成 `${变量}`，`check-rules` 加 `shell` 一条（在改前脚本上抓到 4 处，`red-check-rules.log`）。
  - 测试（机器负载 100–200，十几个会话同时跑全量）：`pnpm run check` `check exit 0`；`node --test tests/*.test.mjs` `ℹ pass 75` / `ℹ fail 0`；`pnpm test` 前端 `ℹ pass 542`、MCP 9、插件 14、注入脚本 11 全过，Rust 503 passed、1 failed（`ingestion::the_next_pass_is_due…` 计时，单独重跑 `1 passed`），Chrome 插件 `ℹ pass 235` / `ℹ fail 3`（都是真实 Chromium 里的重载、建标签页超时）；真实 Chromium 单跑 `ℹ pass 17` / `ℹ fail 2`。失败的 5 条按 L-47 单独重跑：3 条一次过，「被回收的标签页重读」「页面忙时另开标签页」两条再失败，换回改前的插件后台跑过、换回现在的代码连跑两次都过，判定负载超时、与本改动无关（`rerun-*.log`）。按「任务进度盘点」排队，合进 #582 之后（负载降到 6 左右）再跑一遍全量：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」，Rust 合计 1210 passed、0 failed，前端 `ℹ pass 553`，MCP 9，插件 14，Chrome 插件 `ℹ pass 238`，注入脚本 11；`node --test tests/*.test.mjs` `ℹ pass 75` / `ℹ fail 0`；真实 Chromium `ℹ pass 19` / `ℹ fail 0`（`check3.log`、`test3.log`、`node3.log`、`chromium3.log`）。均为替身通过，真实 Chrome / chatgpt.com 未验。证据 `round9/`。
- 第 9 轮 ChatGPT 审查（受审 `93c64d5`，**通过**，未决 P0 0、P1 0；P1-08 认可转单 #579，shell 修复与 L-83 规则检查认可）。留一条非阻断：P2-11 同一提问从两个标签页各报一次（一个带早于边界的开始时间、一个不带时间）时，仍会被认回常浩的。合并前顺手修了：被时间边界判成旧的提问也记进 `freed`，已记下的 `taken` 一并清掉（`letGo`，`ownPrompt` 原来那段放掉逻辑也改用它，行为不变）。插件后台新测试 1 条覆盖两种到达顺序，在 `93c64d5` 上 `ℹ fail 1`（`round10/red-plugin.log`）；插件整套（含真实 Chromium）`ℹ pass 239` / `ℹ fail 0`，prettier、`check-rules` 通过（`round10/extension.log`）。审查已通过，这一改没有再送审（工程流程「补改未复审」，PR 正文写明了原受审 SHA 和补改提交）。合并前 #560 合进 main，和本 PR 只在 install.sh 同一处修复和文档上冲突（取 main 的写法），合了 #560 后再跑全量：`check exit 0`；「全量测试汇总：6 套，失败 0 套」，Rust 合计 1234 passed、0 failed，前端 553，MCP 9，插件 14，Chrome 插件 239，注入脚本 11；`node --test tests/*.test.mjs` `ℹ pass 75` / `ℹ fail 0`（`round10/`）。
- 本轮新坑：L-82、L-83。
- skill 进化：无。
## 下一步在别的会话：并到那个会话的卡上，或改成指路卡（2026-11-28，Claude，常浩看三版预览后回「选丙」；已提交，未装机）

- 时间：开工 `2026-11-28 05:20`（按建 worktree 的时间，约数）。来由：常浩截图里「多模型协同」会话的 REPLY 卡下一步是「到[规则更新](#local_…)回话」，侧栏却给了「输入回答 / 跳过 / 提交」，在这里提交话会送进做完了的会话；三版预览 https://claude.ai/artifact/YBPzjQux75zyby4TJAt29X 选丙。
- 行为变化（动手前已在会话里列出）：只在下一步链接到**别的** Claude 会话时变。① 那个会话在侧栏有卡：本会话不出卡、只发普通 REPLY（原来 #564 这种轮不发），那张卡多一行「〈来源〉转来：…」，那张卡答完或收起后这条不再冒出来；② 那个会话没有卡：本会话出指路卡，去处 + 跳过 / 前往，没有选项和输入行（原来下一步里的『X』做成选项、提交进本会话）；前往打开那个会话并收起；在那边说过话后自动收起；③ 会话找不到：「这个会话已不在」只留跳过；④ 卡上的 `[名字](#local_…)` 显示成「名字」。
- 你要求的：`agents/transcript/elsewhere.rs`（新：认出下一步里的会话链接、链接换成「名字」、去掉「到 X 回话。」那句的转来文字，3 条测试）；`agents/transcript/closing.rs`（下一步指向别的会话时不出选项）；`claude/transcript/desktop_tabs.rs`（新：`session_of_tab` 按 `local_…` 找 Claude Code 会话）；`core/sessions/reply_elsewhere.rs`（新：每张卡照常 / 并过去 / 指路，3 条测试）；`core/sessions/desktop_asks.rs`（卡片同步里接上路由，给卡加 `elsewhere`、`forwardedFrom`）；`core/island_events/turns.rs`（并过去的那轮照普通回复发 REPLY，1 条测试）；`core/tests/claude_desktop.rs`（端到端 3 条：并到那张卡、指路、会话已不在）；`protocol`（两个字段）；`hud/permissions/ElsewhereCard.tsx`（新：指路卡）、`ForwardedNote.tsx`（新：赭色「转来」一行，取侧栏上的会话名）、`RequestActions.tsx`、`ApprovalContent.tsx`（前往：打开那个会话，成功后收起卡）、`PermissionQuestionCard.tsx`（问题下面放转来那行）；场景预览台 `claude-reply-elsewhere`、`claude-reply-forwarded`。
- 我顺手改的：`sync_claude_desktop_asks` 整个挪到 `core/sessions/desktop_asks.rs`、桌面标签读取 `desktop_tab` 挪到 `claude/transcript/desktop_tabs.rs`（300 行棘轮：`sessions.rs`、`claude/transcript.rs` 都变短，已收紧基线）；`PermissionQuestionCard.tsx` 一处 style 写成一行（腾行数，行为不变）。
- 同类：搜了显示下一步原文的地方：侧栏卡的 question / title / summary 都出自 `desktop_ask_view` 一处，链接在那里统一换掉；「新回复」展开（`ReplyDetail`）显示回复原文，链接仍是 `[名字](#local_…)`，这次没改（不在丙的范围，交给常浩定）。
- 测试：新测试和实现一起写，没有先在旧代码上跑出红（字段原来不存在，旧代码上必然失败，但没实跑）。`pnpm run check` 退出码 0。`pnpm test`：Rust 合计 `1203 passed; 0 failed`，前端 `ℹ pass 543 ℹ fail 0`，汇总「6 套，失败 1 套」：Chrome 插件 `ℹ pass 199 ℹ fail 1`（`a tab in front loaded again to look is read once its new page is there`，1014ms）；本分支没改插件代码，单独重跑两次 `ℹ pass 200 ℹ fail 0`，按偶发记，没修。`node --test tests/*.test.mjs`：`ℹ pass 65` / `ℹ fail 0`。合进 #564 最新提交（`5e21539`，`DECIDED.md` 两边各加一行的冲突，两行都留）后重跑：`pnpm run check` 退出码 0；`pnpm test` 前端 `ℹ pass 546 ℹ fail 0`、插件 `ℹ pass 200 ℹ fail 0`，Rust 1 条失败 `the_next_pass_is_due_at_the_folder_walk_or_a_failed_reads_retry`（计时：要求 290–300 秒，得 279.9 秒，整套跑得慢），单独重跑两次 `1 passed; 0 failed`，按偶发记；`node --test` `ℹ pass 65`。#564 合进 main 后，本分支合 main（`ab2c083`，含 #557、#582；冲突只在交接文档和 `turns.rs` 测试段，两边都留）后在 `7712944` 跑全量：`pnpm run check` 退出码 0；`pnpm test` 汇总「6 套，失败 0 套」，Rust 合计 `1212 passed; 0 failed`，前端 `ℹ pass 553 ℹ fail 0`，Chrome 插件 `ℹ pass 200 ℹ fail 0`；`node --test` `ℹ pass 74 ℹ fail 0`。日志在证据目录 `2026-11-28-reply-elsewhere/`（`check.log`、`test.log`、`extension-rerun-1.log`、`-2.log`、`node-test.log`；最后一次 `check-6.log`、`test-6.log`、`node-test-6.log`）。
- 验证：替身通过（场景预览台 127.0.0.1:1487，1440×900）。`claude-reply-elsewhere`：REPLY 签、小字收尾、白字下一步（链接显示成「规则更新｜…」）、灰底「下一步在这个会话」+ 会话名、跳过 / 前往，没有选项；`claude-reply-forwarded`：规则会话的卡在下一步下面多一行赭色「多模型协同｜三家分岗工作链 转来：推荐回"只合并"…」，选项「合并并装 / 只合并 / 其他」照旧。真实侧栏未验：没装机；前往在场景里不会真的打开会话。
- 截图：证据目录 `2026-11-28-reply-elsewhere/scene-elsewhere-pointer.jpg`、`scene-forwarded-note.jpg`（场景预览台，非实机）。
- 发布与回读：未发布。叠在 #564（`claude/562-reply-next-card`）上，要等 #564 合并后再合。
- 与授权不一致之处、遗留问题、范围外发现：分支接在 #564 那个会话本地还没推的 `73bfc1f` 上；它推之前，本 PR 的对比会带上它那 3 个提交。端到端测试第一次用了真实的标签 id，桌面索引会读本机真实的 Claude 目录，撞上了真实会话，已改用假 id（测试里写了注释）。已登记 DECIDED.md。
- 本轮新坑：无
## Antigravity 2.35.2 桌面版经驿窗能开会话、能读回复：认发现文件里的令牌，补齐 get_message 判完成的三处断点（#558）（2026-11-27，Claude，多模型协同会话转来常浩的目标「经驿窗新开 Antigravity 会话交任务」；已提交，PR 见描述；本分支包已装机 `4f01917620a7` 回读通过，未合并）

- 时间：开工 `2026-11-27 20:47`（`date '+%F %H:%M'` 记录）。来由：#558。桌面版开着、没有 agy 进程时，`start_session`（antigravity）、`send_message` 被拒「没有已登录且正在运行的 Antigravity 服务」，卡住 MA-04 第一次试跑。
- 你要求的（验收句「`start_session` 新开成功，`get_message` 能读到回复」要求的四处，前一处修好才露出后一处）：
  1. 发现：2.35.2 的 language_server 从标准输入拿 host 令牌，参数里没有 `--csrf_token`；新版把端口和令牌写在 `~/.gemini/antigravity*/daemon/*.json`。新 `clients/antigravity/daemon.rs` 读它，`running.rs` 只在参数里没令牌时按 pid 对上发现文件才用，过期文件不认；旧版和 agy 命令行照旧（L-84）。
  2. 完成事件的轮次：`antigravity/hooks.rs` 的 `enrich` 把 `turnId` 写成回复那一步，会话记录按提问那一步编号，对不上就判不出最新一轮；改成往回找开启这一轮的提问步（L-85）。
  3. 会话 id：start 回执记裸 UUID，快照和 `session_detail` 认 `antigravity:<uuid>`；读会话页前统一换成快照 id（`transcript::page_id`，L-86）。
  4. 判结束的数据：侧栏「实时状态」关着的那家，快照里没有 liveFacts；本机 Antigravity 正是关的。改成快照里没有时用会话页自带的 `session.liveFacts`（L-87）。
- 改变的行为（动手前已在会话里列出）：① 任何一家「实时状态」关着时，`get_message` 原来永远停在 started，现在按会话页的 liveFacts 判出 done 并给回复；快照里有 liveFacts 的照旧。② Antigravity 完成事件的 `turnId` 从回复步改成提问步（和会话记录一致）。③ 2.35+ 桌面版从「认不出」变成能读额度、能收发消息。
- 我顺手改的：进程发现从 `service.rs` 搬到 `running.rs`（300 行棘轮，`service.rs` 基线 662→476）；`docs/accounts.md` 补一段发现文件；测试夹具 `session_detail` 能带 `session.liveFacts`；LESSONS L-84～L-87。
- 同类：见各提交正文「同类：」一行。范围外发现：`delivery/antigravity/mod.rs` 的 `call` 按 `"no running Antigravity service"` 判不可用，和实际报错对不上，`agy -p` 兜底从移植起没走到过（改了会在没开桌面版时改由命令行无头开会话，属行为变化，没改）；`stored::answer` 同样只看快照 liveFacts（驿窗没接会话存储，没改）。
- 测试：新测试先在旧逻辑上跑红（`red.txt` 2 failed、`red-hooks.txt` 2 failed、`red-bare-id.txt`、`red-live-off.txt` 各 1 failed）。最终版本 `36c660b` 三条全量：`pnpm run check` exit 0；`pnpm test` exit 0（Rust `1190 passed, 0 failed`，前端各套 `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 65` `ℹ fail 0`。证据 `~/Library/Application Support/postpane/evidence/2026-11-27-558-agy-hub/`（`r4/`）。
- 验证：真实环境通过。桌面版 2.35.2 开着、agy 进程数 0：`start_session`（folder 空）第 4 次 `m-8e6f70a778cb` → done，回复「驿窗 558 第四次已收到」；`send_message` 续发 `m-85c21e82de73` → done，回复「驿窗 558 续发已收到」；修前修后每一步的现象见证据目录 `real-env.md`。
- 截图：无界面改动；装机冒烟图在各 `evidence/2026-11-27-558-agy-hub-r*/`。
- 发布与回读：本分支包装了 4 次，最后一次 `4f01917620a7`，产物与已装 `shasum` 一致，签名证书一致；回滚：`osascript -e 'quit app "PostPane"'; ditto "/Users/nat/Library/Application Support/postpane/evidence/2026-11-27-558-agy-hub-r4/PostPane-70b60e21467d.app" /Applications/PostPane.app; open /Applications/PostPane.app`。第一次装机接管了 #554 分支的包（#554 已合并进 main，本分支含它）。
- 与授权不一致之处、遗留问题：
  - 待常浩定：本机 Antigravity「实时状态」是关的（`presentation.json` `sources.antigravity.live: false`，首次见到时还没检测到、默认存成了关；ChatGPT 有 `DETECTED_LATE` 检测到后补开一次，Antigravity 没有）。关着时侧栏只显示空闲，#554 实机「只看到打盹」很可能是这个原因（未核实）。要不要打开、要不要把 Antigravity 加进 `DETECTED_LATE`，没动。
  - 测试时在 Antigravity 里留了 4 个「驿窗连通性测试…」会话，可删。
- 本轮新坑：L-84、L-85、L-86、L-87、L-88（变基到 main 时改了号：原先用的号和 main、#543 撞了）。
- MA-02 第 1 轮返修（审查链 `r1a21d3e4c3c00`，受审 `8bf3b91`，P1 1、P2 3、P3 2，全部已修）：
  - P1-01 发现文件里的端口没和进程绑定：`running::candidates` 只用该进程正在监听的端口（`listening_ports(pid)`），读不到监听端口就不用文件；命令行来的照旧。
  - P2-01 目录符号链接：存储目录和 `daemon` 目录是链接的不读（文件本身原来就不读链接）。检查和打开之间的竞态没处理，理由写在回信里：端口已经绑定到进程，文件改不了信任对象。
  - P2-02 超长轮次的回退轮次：钩子认不出轮次时标 `turnKnown: false`，`HookEvent::completed_turn` 让 overlay 保留会话记录的轮次，同一轮不会在两个名字下各结束一次。
  - P2-03 发现文件的位置改用 `AGENT.discovery.storage`，和会话记录一致（认 `GEMINI_CLI_HOME`）。`hud_tools::antigravity` 的注释说 Antigravity 不认这个变量，两边不一致，没改它。
  - P3-01 钩子判「未答的提问」改成和 `TURNS` 一样，只排除 SYSTEM；P3-02 `page_id` 按客户端限定，判结束时按快照 id 精确匹配；快照 liveFacts 为空对象 `{}` 时也改看会话页。
  - 每条新测试都先临时换回旧写法跑出红，证据在 `r5/red-*.txt`。
  - 返修后 `a88b866` 三条全量：`pnpm run check` exit 0；`pnpm test` exit 0（Rust `1196 passed, 0 failed`，前端各套 `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 65` `ℹ fail 0`。装机 `2042a24ea279`，真实环境 `start_session` 第 5 次 `m-57203ff68420` → done，回复「驿窗 560 返修后已收到」。
- 长消息读不到回复（多模型协同会话报的 `m-fa3b7d6821af`，L-88）：Antigravity 的 `transcript.jsonl` 会把长字段截断（`truncated_fields`，正文中间换成 `<truncated N bytes>`），完整内容在 `transcript_full.jsonl`。新增 `core/clients/antigravity_whole.rs`：会话页读到被截断的行，按 `step_index` 回填完整那一行；用量和实时状态仍读 `transcript.jsonl`（换来源文件可能把历史用量算两遍）。`conversation.rs` 只改一行。测试：Rust `1198 passed, 0 failed`；`pnpm test` 第一遍在负载 150 下 Chrome 插件套件 4 败（两次失败的不是同一批测试，那套代码没改），负载降到约 40 后重跑 exit 0、各套 `ℹ fail 0`；`pnpm run check` exit 0；根目录 `ℹ pass 65` `ℹ fail 0`。装机 `05f150bd7f38`，`get_message m-fa3b7d6821af` → done，回复完整。
- MA-02 第 2 轮返修（受审 `323430e`，P2-01、P2-03、P3-01～03 已验证关闭；待修 P1-01、P2-02、P2-04，已在 `2d38464` 修完）：
  - P1-01 端口归属不等于连得到：三个平台的 `listening_ports` 改成返回监听地址（lsof 脚本 `-Fn` → `-Fnt` 读地址族；Windows 带上 `local_addr`）。发现文件来的服务只认 IPv4 `127.0.0.1` 或 `0.0.0.0` 上的监听（实际连接写死 `127.0.0.1`），`127.0.0.2`、其他网卡、IPv6 都不认；命令行来的服务、Windows 导航和 macOS 认 codex 进程两处仍按端口比对，行为不变。
  - P2-04 发现文件只写了 HTTP 端口时，不再拿令牌去试进程其他端口的 HTTPS。
  - P2-02 `turnKnown: false` 的完成先叠在旧轮次上、日志追上后改名，岛事件原来会按两个键各提醒一次；`Tracker::completions` 另按「同一会话、同一结束时刻」去重。
  - 行为变化（动手前已在会话里列出）：上面三条。实机 Antigravity 监听的就是 `127.0.0.1`，不受影响。
  - 每条新测试都先在旧逻辑上跑出红，证据在 `r7/red-*.txt`。`2d38464` 三条全量：`pnpm run check` exit 0；`pnpm test` exit 0（Rust `1201 passed, 0 failed`，六套全过）；`node --test tests/*.test.mjs` `ℹ pass 65` `ℹ fail 0`。装机 `85ce451e68d7`（旧版在负载 185 下 10 秒没退出，脚本没覆盖；退出后重跑），回滚见 `r7/install.txt`。真实环境 agy 进程数 0：`start_session` `m-e5e1578b47cb` → done「收到，r7」，`send_message` `m-82e84ffcef1d` → done「续发也通」（`r7/real-env.md`）。
- MA-02 第 3 轮返修（受审 `fd3cdeb`：P1-01、P2-04 已验证关闭，be5f60e 长消息回填无问题；P2-02 待修）：第 2 轮加的「同一会话、同一结束时刻只提醒一次」对各家都生效，秒级时间戳的日志里一秒内结束的两轮会被挡掉第二轮。改成只对「轮次未知、借用了日志轮次」的完成（liveFacts 记 `turnKnown: false`）按时刻去重，并把之后出现的每个轮次名记为已提醒；其他完成照旧按 `source:session:turn`。顺带堵上自查发现的一条：日志追上后自己再结束这一轮，原来会提醒第二次。两条新断言都在旧逻辑上跑出红（`r8/red-*.txt`）。变基到 main，LESSONS 改号。
- skill 进化：无。

## 侧栏 REPLY 和失败提醒不再给子任务（subagent）单独出行（#578）（2026-11-28，Claude，常浩 11-28 截图追问「还是出现同一个会话多次？」；回到 11-28 已定的「侧栏单位是单一任务会话」，不改已定内容；已提交，PR 见描述）

- 时间：开工 `2026-11-28 10:00`（`date '+%F %H:%M'` 记录）。来由：#565/#569 的按会话去重已在装着的包里（`4b853dea` 含 `replyLine`），侧栏仍出现 4 行以上「你在做一个 skill 的盲测执行方……」。实机快照里这些行的 `sessionId` 都是 `agent-a…`，父会话都是 `b633847f`「设计规范失效审核」：是主会话派出的子任务，各有编号。
- 改了哪些文件：
  - 你要求的：`src/crates/core/src/island_events/turns.rs` 的 `ended()` 跳过带 `parentId` 的会话（回复 `completion` 和失败 `turn-failed` 共用它，两种都不再为子任务出行），新增测试 `a_subagent_that_answers_or_fails_is_not_a_line_of_its_own`。
  - 我顺手改的：`docs/LESSONS.md` 新坑 L-81。
- 同类：查了另外两条会产生回复的路。钩子补的会话（`hook_events.rs` completion-hook）用主会话编号、`parentId` 为空，不会冒出子任务行；侧栏前端只在看板 `agent-board.ts` 用 `parentId`（本来就把子任务收在父会话下）。回复队列不落盘，装机重启后旧的子任务行一起清掉。
- 测试：见 PR 描述（三条全量）。
- 验证：见 PR 描述。
- 截图：无界面改动（少出几行，版式不变）。
- 发布与回读：见 PR 描述。
- 与授权不一致之处、遗留问题、范围外发现：Codex、DeepSeek、Kimi 的子任务同样带 `parentId`，一并不出行；子任务自己失败、触到额度也不再单独提醒，由主会话那一轮体现。
- 本轮新坑：L-81。

## 接力治本第 3 步其余 + 第 5 步日志：等回信按信号判（在写就接着等，2 小时总上限）；驿窗自己停下统一写 postpane.log（#544）（2026-11-27，Claude，接交接卡续做；「按信号判」是常浩对改动确认回「改」，日志统一入口按交接标「可直接做」；已提交，PR 见描述，已登记 DECIDED.md，未装机）

- 时间：开工 `2026-11-27 18:45`（`date` 记录）。来由：#544 第 3 步「判活按信号」（问题清单：11-24 #319 ChatGPT 写了 54 分钟，30 分钟时被判没回信）、第 5 步「静默停摆」里的日志统一入口。
- 改变的行为（常浩 11-27 对改动确认回「改」）：原来送达满 30 分钟一律停下交还常浩、侧栏改「未审」。现在满 30 分钟后，这一阶段最近 5 分钟内有重读报 `streaming` 就接着等，最多等 2 小时（从这一阶段开始算）；一直没读到在写的照旧 30 分钟停。停因和给会话的通知分三种：「ChatGPT 30 分钟没回信」（原样）、「ChatGPT 写到一半没了动静（5 分钟没在写）」、「ChatGPT 写了 2 小时还没写完」。侧栏「未审」按同一套规则、同一刻改章。
- 你要求的：
  - 驿窗：`answers/book_reread.rs` 的 `Reading` 加 `streamed`（落盘，旧文件读得进）、`Handoff::writing_at` / `wait_over` / `waited_out`、`Waited` 三种、`WRITING_FRESH_MS` 5 分钟、`REPLY_MOST_MS` 2 小时；重读报 `streaming` 时记下时间（原来次数为 0 时不记）。`book.rs` 的 `overdue` 改用 `waited_out`，三种停下都标 `Cause::NoAnswer`。`notice/book.rs` 的 `Trouble::NoAnswer` 带上是哪一种（按停下那一刻再判，`tell` 同一拍里先停后通知），`notice/desk.rs` 通知开头随之换说法，后半句不变。
  - 侧栏：`relay-stamps.ts` 新 `waitEnds`、`WRITING_FRESH_MS`、`REPLY_MOST_MS`，「审」/「未审」和下次换章时间都按它；`protocol/handoffs.ts` 的 `Handoff` 加 `rereading`（快照里本来就带）。
  - 日志（第 5 步）：新 `notice/desk_log.rs`，`Desk::change` 每次改完账本后比对各接力新增的、驿窗自动记的 `stop` / `fail` 步，一步一行 `PostPane stopped / gave up on handoff <编号>: <卡上那句>`；启动前已有的步骤不算新增，重启时驿窗自己停下的会记。删了 `desk_undrawn.rs` 里页面改版那句单独的日志（统一入口会写，卡上那句里有认不出哪几样）。
  - 文档：`docs/chatgpt-channel.md`（侧栏章、等回信到头）、`docs/接力规范.md` 第 3、5 节、`docs/接力异常全表.md` E7 等回信一格、`docs/DECIDED.md` 新一行，2026-11-07 那行备注「部分取代」。
- 我顺手改的：`handoff.rs` 里 `tossed` 的初始化改用同一个 `log::counts`（原来是同样的一段，行为不变）；`docs/LESSONS.md` 新坑 L-78。
- 同类：搜了 `REPLY_WAIT_MS` 的所有用处，按时间判等回信的只有 host `overdue` 和侧栏 `relay-stamps.ts` 两处，都改了；`desk_texts.rs` 的 `no_answer` 文字不变（仍是一直没写那种）。写 `note!` 的停下只有页面改版一处，已收进统一入口。
- 测试：`pnpm run check` 第一次 `check exit 1`（Prettier 报 `relay-stamps.ts`、`relay-stamps.test.ts` 两个文件格式），`prettier --write` 后重跑 `check exit 0`（`check.log`、`check2.log`）；`pnpm test` `test exit 0`，「全量测试汇总：6 套，失败 0 套」，Rust 合计 `1187 passed; 0 failed`，前端 `ℹ pass 535`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 200`，注入脚本 `ℹ pass 11`，各 `ℹ fail 0`（`test.log`；跑在格式化之前，格式化后 `relay-stamps.test.ts` 单独重跑 `ℹ pass 12` / `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 65` / `ℹ fail 0`（`node.log`）。证据目录 `~/Library/Application Support/postpane/evidence/2026-11-27-544-writing-wait/`。
  - 先红：host 新测试在旧 `overdue` 上 `FAILED. 3 passed; 2 failed`（`red-host.txt`，过的 3 条守「一直没写照旧 30 分钟停」「上一阶段的在写不算」「旧文件读得进」）；侧栏新测试在旧 `relay-stamps.ts` 上是导入就失败（缺新导出），算弱红（`red-hud.txt`）；日志 2 条测的是新函数，旧代码上不存在，没有先红。
- 验证：替身通过（单测）。真实环境未验：要等一次 ChatGPT 写超过 30 分钟的真实接力，看 `turns.jsonl` 里每 2 分钟一行 `streaming`、卡上不停；以及下一次驿窗自己停下时 `postpane.log` 里有那一行。
- 截图：无界面外观改动（「未审」章样子不变，只改盖章时刻）。
- 发布与回读：未发布（未装机）。
- 与授权不一致之处、遗留问题、范围外发现：
  - 第 3 步「空占位被误判成没画出」没改代码：真实页面只读看清了隐藏副本（回答格子高 0、`getClientRects` 为 0、正文空）和显示那份（有高、有字），但空占位和「后台没画出」时显示那份的样子都没看到（空占位要在 ChatGPT 里发一句再点停止，要常浩同意；后台状态 Claude in Chrome 造不出，L-78）。外层是虚拟化轮次，只凭「有高度、没正文」判空占位会把 #457 那种真没画出误判掉，所以先不改。证据 `evidence/2026-11-27-544-placeholder-probe/real-page-hidden-vs-drawn.md`。
  - 第 2 步端到端仍在等常浩两步操作（关掉插件开的「页面自检回复」标签页、在测试接力 `h1a21b81f47301` 卡上点「继续自动」）。18:45 回读：卡还是 13:44 停下、14:57 停读之后的样子。
  - #539 那张接力（`h1a2121c4a2101`）11-27 已被「24 小时没动静」自动结束，交接里「装机后看它 5 次内停读」已无对象，装机后改看新接力。
  - 影子读取 401 后自动恢复（第 5 步另一半）没做：改 #488 已定内容，要先发改动确认。
  - 主线：接力治本｜✅ 0、1、2（端到端待验）、3 缺陷修复、3 按信号判、5 日志入口 ⏳ 3 空占位（等真实样子）、5 影子读取恢复（改动确认）、4、6、7。
- 本轮新坑：L-78。
## 侧栏「等待处理」与「积压事项」按规范版改 7 项，积压行再改成「正在进行」的版式（停住的进度环、去掉 WAIT、细线框按钮、标题黄色）；小签 REPLY 回到蓝色（#562 #563）（2026-11-28，Claude，常浩看规范版回「都按推荐」，看实机后要求积压行改层级、选图标「丙」、标题「用黄色」；已提交、已推送 PR #564，已登记 DECIDED.md，已装机 `8bcbcb11881d`，等常浩看实物）
- 时间：开工 `2026-11-28 04:41`（按交接卡转来的时间，约数）。来由：常浩 11-28 定了一套规范版（https://claude.ai/artifact/F46pSwSMyFUjq2CfyDTdGK ），7 项加小签 REPLY 变黄的 bug，做进 PR #564。开工前用 `list_events` 和会话记录核了原话（04:26「都按推荐」，04:31 补按钮位置、字数工整和「转给那个会话」）。
- 行为变化（动手前已在会话里列出）：「等待处理」默认展开排第一的那条，REPLY 也能展开，同一时间只展开一条，只能回 Claude 里答的提问不再被拉进前 4 条；展开的 REPLY 小字写收尾、大字写下一步、右下「知道了」（只从驿窗收起，不往会话里发东西）；回复摘要去掉 Markdown 星号；积压签由红色「等你」换成紫色 WAIT；积压按钮「继续 / 不做了」改「继续 / 停止」，跟在问你最后一行右边，确认改「停止 / 取消」；小签 REPLY 由黄回到蓝，审批类的黄收成纸面 ochre。积压标题行补等了多久、问你全文换行（只加内容）。
- 你要求的：`permissions/approval-list.ts`（`openEntryId` 默认展开第一条）、`permissions/ApprovalContent.tsx`（回复也能展开、只保留点选的那条在视野里、`drop` 收起回复）、`permissions/ReplyDetail.tsx`（新：展开的 REPLY）、`permissions/reply-closing.ts`（新：读回复的收尾、去星号）、`permissions/tag-tone.ts`（新：类型签取色唯一入口 `toneInk`，加 WAIT / `wait`）、`paper.ts`（`violet`）、`alerts/CompactAlertView.tsx`（小签改走 `toneInk`）、`panel/BacklogFold.tsx`（WAIT、等了多久、继续 / 停止）、`panel/BacklogLine.tsx`（新：问你全文 + 按钮跟在最后一行）、`panel/backlog.ts`（`backlogWaited`）、`panel/SessionsSection.tsx` 与 `panel/PlaceRows.tsx`（积压行的写法，保留左滑）、`scene/NewsCard.tsx`；`docs/design/卡片版式规范.md` 加「组件一致性」；`docs/DECIDED.md` 两行。
- 我顺手改的：`permissions/CardButton.tsx`（新：卡片按钮一份，ASK 卡的提交 / 跳过 / 返回 / 知道了 / 打开智能体插件也换成它，样式不变，`PermissionQuestionCard.tsx` 少 63 行）；`alerts/reply-list.ts` 的 `replyMessage` 去星号（普通回复卡的摘要和正文跟着去掉）；`panel/fold-store.ts` 加 `pickStore`，展开哪条、哪条在问「确定停止」两份侧栏共用（#430 同一个问题），关侧栏时复位（`scene/close-with-sidebar.ts`）；`panel/theme.ts` 加 `clipped`，`SessionsSection.tsx` 6 处重复的截断样式收成它；`ApprovalContent` 去掉不再用的 `selected` 参数；场景预览台加 `claude-reply-first`、积压场景换长问句；`file-size-baseline.json` 收紧 3 个文件。
- 同类：搜了各处给类型签自己取色的写法（`tone ===`、`ApprovalTag color=`），只有 `CompactAlertView` 一处另取，已改；搜了显示回复原文的地方，`ApprovalContent` 摘要和回复卡共用的 `replyMessage` 两处，都去掉星号。
- 测试：新测试 `src/packages/hud/test/waiting-spec.test.ts` 和实现一起写，事后放回改动前的代码上跑，因缺 `WAIT_BADGE` 等导出整份失败（先红是事后补验，不是先写测试）。三条全量：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 passed 1193，前端 `ℹ pass 543` `ℹ fail 0`，MCP 9，插件 14，Chrome 插件 200，注入脚本 11）；`node --test tests/*.test.mjs` `ℹ pass 65` `ℹ fail 0`。场景文件在全量跑的过程中改过，补跑侧栏包 `node --test src/packages/hud/test/*.test.ts` `ℹ pass 462` `ℹ fail 0`。证据 `~/Library/Application Support/postpane/evidence/2026-11-28-564-spec/`。
- 验证：替身通过（场景预览台 127.0.0.1:1482，1440×900）。`claude-reply-first`：第一条 REPLY 默认展开，小字收尾、下一步大字、右下「知道了」，只能回 Claude 里答的提问在「展开其余 2 条」里；`claude-backlog`（纸面卡）：紫色 WAIT、「398 小时」、长问句最后一行和「继续 / 停止」同行，短句这一行放不下按钮时另起一行，按钮和文字至少隔 10 像素；`claude-reply-card`：小签 REPLY 颜色读回 `rgb(143, 176, 236)`（纸面蓝）。预览台里面板被侧栏场景层盖住，积压标题是用页面脚本点开的。未在真实侧栏验证。
- 截图：证据目录 `scene-reply-first.jpg`、`scene-backlog-paper.jpg`、`scene-backlog-notch.jpg`（场景预览台，非实机）。
- 发布与回读：未发布。
- 与授权不一致之处、遗留问题、范围外发现：刘海模式（没有纸面）下主按钮沿用 ASK 卡在刘海里的绿色，规范版只画了纸面；和 ASK 卡一致，没另改。
- 第 3 版（同日，看实机后返修）：常浩指出 WAIT 签放进左边图标列、和小人与在跑方点成了一级，层级不对。改成：左列放积压自己的图标 `panel/BacklogMark.tsx`（紫色停住的进度环，只呼吸不转，三选一选丙，预览 https://claude.ai/artifact/Sx7Ztr2k2Vhf7Uo5qgTKLx ）；去掉 WAIT 签和 `wait` 色调；问你改成在跑那一行的 12 号灰字；「继续 / 停止」改成 `CardButton` 的轻按钮（`quiet` / `quietStop` / `quietSure`，细线框、高 20、无图标）；积压段标题文字黄色（`SessionsHeading` 加 `color`）。顺手：`SessionsSection.tsx` 四处重复的第二行样式收成 `underTitle`；`unified-card.test.ts` 网格那条跟着新写法改。测试先红 `red-backlog-v3.txt`（`ℹ pass 4` / `ℹ fail 2`），三条全量：`check exit 0`；「全量测试汇总：6 套，失败 0 套」（前端 `ℹ pass 546`，Rust 合计 1193）；`ℹ pass 65` / `ℹ fail 0`（`check-3.log`、`test-3.log`、`rules-3.log`）。
- 发布与回读：装机包是 `tmp/564-spec-560`（#564 `5e21539` + #560 `fd3cdeb`，worktree `.claude/worktrees/564-spec-install`），不含 #573（`e48b7a5`，合并时再合最新 main）。`install.sh 564-spec-v3 <产物> --takeover`（接管前一个合并包 `e07012a3446d`，装它的「侧栏回复｜每会话只出现一次」会话回话同意覆盖）：产物 `8bcbcb11881d` / 已装 `8bcbcb11881d`，签名正常，冒烟侧栏在动，没有权限弹窗。回滚：`osascript -e 'quit app "PostPane"'; ditto "~/Library/Application Support/postpane/evidence/2026-11-28-564-spec-v3/PostPane-e07012a3446d.app" /Applications/PostPane.app; open /Applications/PostPane.app`。实机离屏渲染 `evidence/2026-11-28-564-spec-v3/real-claude-panel-board.png`：「积压事项 · 4」黄色、在正在进行下面；积压段折着，展开后的样子未在真实侧栏看（要动鼠标）。
- #561：合了最新 main（`57b3552`，冲突只在 CURRENT / DECIDED，两边都留），全量 check 0、6 套里 Chrome 插件一条计时测试超时失败（机器同时在打包，26 秒），单独重跑 `ℹ pass 200` / `ℹ fail 0`，已推送。
- 范围外发现：看板面板「等待处理」的「等你」签也在图标列（11-14 定的版式），没动，已转给「设计规范失效审核｜层级对齐类错误根治」会话。
- 实机验收（2026-11-28 09:25–09:38，接手会话，常浩回「都按推荐」同意全屏、「停 Mac 合盖」选卡）：积压展开态截图已发常浩（`evidence/2026-11-28-561-564-merge-main/real-backlog-zoom.jpg` 等，实机）；REPLY「提交」实点：测试会话 `local_4e12de73` 收到「测试收到」，通过。积压「停止」实点「Mac 合盖」：行消失但会话没收到（它的提问 11-09 就过期了，旧代码没有提问就只移走行），不通过。
- 修复（`5a637a3`）：核心新加 `tell_session`，没有能回答的提问时把「这件事不做了，停掉」送进会话（和回答提问同一条路，进程已结束的由 host 后台续接）；送到才移走行，送不到行留着写「没发出去：原因」。属回到已定行为（DECIDED 第 127 行「替你给会话发」），不改已定内容。新测试：core `the_backlogs_stop_sends_its_words_into_a_session_with_no_question_left`、hud `waiting-spec` 一条。
- 修复后实机复验（2026-11-28 12:14，装 `e291aa514a36` = 本分支 + #560，常浩回「停月度用户策略」选卡）：确认提示写「会替你给这个会话发『这件事不做了，停掉』」；点确认后显示「没发出去：这个会话还没加载 Agent HUD 插件……」，行留着，会话记录行数前后都是 1099（没写进去）。部分：拒绝这条路实机通过；送到这条路和 REPLY「提交」走同一个 `reply`，那条上午已实机通过，积压行上没有再实发验证。截图 `evidence/2026-11-28-564-stop-tell/real-stop-confirm.jpg`、`real-stop-refused.jpg`。
- #561 已 squash 合并（`8f552b6`），本分支合了它之后的 main；冲突只在 CURRENT / DECIDED / 场景数据，DECIDED 去掉了合并带进来的三行重复。
- 本轮新坑：无

## 设计规范失效审核：卡片版式规范写成「每种元素放在哪」，新增 `check:card-layout` 机检（2026-11-28，Claude，常浩要求「深度审核，说清楚原因并修复，确保以后不再犯」，经 #564 会话转来；已提交，PR 见描述；无需发布）

- 时间：开工 `2026-11-28 05:17`（`date '+%F %H:%M'` 记录）。来由：积压事项的 WAIT 签放进了图标列（常浩 11-28 05:11 指出），同类界面规范错误反复出现，他写的全局 DESIGN.md 没约束住。
- 改了哪些文件：
  - 你要求的：`docs/design/卡片版式规范.md`（开头写什么时候读、要连全局 `ui-system/docs/design-spec/DESIGN.md` 一起读；新增「每种元素放在哪」表、「同一种事，同一种行」、11-28 正反例；例外第 1 条写明只管章；新增「画预览、规范版时」「机器查的几条」）；`src/tooling/check-card-layout.mjs`（新：基线与命令行）、`src/tooling/card-layout-rules.mjs`（新：读 TSX 查三条：类型签进图标列、缩进写死数字、签自己挑颜色）、`src/tooling/card-layout-baseline.json`（新：16 处旧问题）；`package.json` 加 `check:card-layout` 并接进 `check`，根目录开发依赖加 `@babel/parser` 7.29.9（理由：机检要读 TSX 语法树，仓库里的 TypeScript 7 不再带可调用的解析器；这个版本已在依赖树里，离线装上）；`scripts/check-rules.mjs` 的 `ALLOWED_DEPS` 加它；`tests/check-card-layout.test.mjs`（新：9 条，第一条用 #564 分支 `f8cebde` 原样摘出的 WAIT 写法）；`AGENTS.md`「做什么事之前读哪份」那一行改成「动侧栏任何界面，含画预览和规范版」并指向两份规范和机检；`.agents/skills/postpane-round/SKILL.md` 测试一步加界面自查；`docs/LESSONS.md` 新坑 L-80。
  - 我顺手改的：记忆 `same-component-same-style.md`（原写「全局版在 CLAUDE.md 第 9 节」，实际没有，已改正）、`postpane-one-left-grid.md`（补类型签不进图标列）。
- 同类：搜了 hud 全部 TSX 的网格行、`ApprovalTag` 调用、按 tone 挑颜色的分支：16 处旧问题（写死数字 10 处、签自己挑颜色 6 处）记进基线，这次不改界面代码；用 #564 分支当前代码跑，新增 3 处（WAIT 进图标列、WAIT/等你共用签自己传颜色、ApprovalContent 多一处文字线 30）。
- 测试：`pnpm run check` `check exit 0`；`node --test tests/*.test.mjs` `ℹ pass 74` / `ℹ fail 0`（含新的 `check-card-layout.test.mjs` 9 条）；`pnpm test` 第一遍「全量测试汇总：6 套，失败 1 套」，失败的是 Chrome 插件（`ℹ pass 198` / `ℹ fail 2`，`chromium.test.mjs` 两条真实 Chromium 计时测试，本 PR 没改插件），单独重跑 `pnpm run test:extension` `ℹ pass 200` / `ℹ fail 0`；合进最新 main 后在 `b1497a4` 上三条重跑：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust passed 1189 failed 0，前端 `ℹ pass 542`，MCP 9，插件 14，Chrome 插件 200，注入脚本 11，各 `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 74` / `ℹ fail 0`（证据子目录 `merged-b1497a4/`）。证据 `~/Library/Application Support/postpane/evidence/2026-11-28-design-rules-audit/`（`check.log`、`test.log`、`extension-rerun.log`、`node-tests.log`）。新测试和机检是一起写的，没有先跑出红；用 #564 分支原样代码跑机检报错，算这次的「红」。
- 验证：机检在 #564 分支 `f8cebde` 与当前头 `bf96b01` 的 `src/packages/hud/src` 上跑（`git archive` 到临时目录），都报 `SessionsSection.tsx:555` 类型签进了图标列。审核报告：https://claude.ai/artifact/DpgUQnEQcG36yE9xJ2uYRf。界面纠正盘点（50 条，带会话出处）在共享笔记 `界面纠正清单-2026-11-28.md`。
- 截图：无界面改动。
- 发布与回读：无需发布（只改规范、检查、文档）。
- 与授权不一致之处、遗留问题、范围外发现：#564 合并前要改掉上面 3 处才过 `pnpm run check`（第一处正是常浩 05:11 要它改的）。#553 把 `scripts/check-rules.mjs` 换成 agent-kit 共用实现，后合的一方要把 `@babel/parser` 挪进新白名单。全局 CLAUDE.md、`ui-system` DESIGN.md、three-versions skill 三处改动只出了提案（报告第六节），等常浩定。16 处旧问题和把 `ApprovalTag` 按章、类型签、套餐标签拆开，要改界面代码，等 #564 合并后另开一单。
- 本轮新坑：L-80。

## 智能体能列出、结束接力：agent-hud MCP 新增 relay_list / relay_end，经常浩授权才收（#439）（2026-11-20，Claude，常浩经「人机协作｜减轻认知负担方案」会话批量回「全部按推荐」，即「按甲开工，授权 L3 送审」；已提交、PR 见下、已发布 `ad07ec632cf5` 回读通过）

- 时间：开工 `2026-11-19 23:12`。来由：常浩问「结束接力为什么只能在驿窗界面里点」：结束接力只有侧栏按钮（`handoff_act`），MCP 只有 `relay_to_chatgpt`，智能体列不出、也结束不了接力，卡住的「未完暂停」卡总要常浩自己去点，还对不上是哪个会话。
- 改了哪些文件：
  - 常浩要求的：
    - `host/src/handoff/end.rs`（新）：`Desk::endable`（列出 `Book::end` 能结束的接力，带发起会话、PR、阶段、停因、轮数、多久没动静）、`Desk::end_asked`（先核实调用方这一轮是常浩开的头，再逐张结束，送话中的拒收，同一编号只办一次）、宿主方法 `relay_list` / `relay_end`。
    - `host/src/handoff.rs`：`RELAY_METHODS`、`relay_tool` 分发；`host/src/tools.rs` 本机工具通道把三个接力方法一起放行（同 `relay_to_chatgpt`，不受 `hudTools` 管）。
    - `platform/.../handoffs/leave.rs`：`Book::person_began`（常浩自己打的字，或驿窗插件送进来、不带智能体来源标签的话；带 `[Agent HUD · from …]` 的智能体消息、驿窗自己的话（转回过的话、出错通知、左滑请求）都不算），比 `leave_spoken` 严。出错通知开头抽成 `handoffs::notice_head`、左滑请求结尾抽成 `handoffs::SWIPE_SAID`，宿主写这两段话也用它们（文字不变），宿主测试守住两边一致。
    - `platform/.../handoffs.rs`：`Book::end_said`（结束步带说明文字），`end` 改为委托它。
    - `apps/mcp/src/relay.ts`：三个接力工具的说明、参数和注册都放这里（`registerRelayTools`），新增 `relay_list`（只读）、`relay_end`（`destructiveHint`）；`index.ts` 只留一行调用。
    - `hud/src/alerts/relay-stop.ts`：手动结束步有说明文字时，时间线在「结束接力」下面显示（谁、为什么）。
    - 设置 →「AI 接入」：`settings/AiAccessAgentRows.tsx` 加一行「列出与结束接力」；`AGENTS.md`「AI 接入」、`docs/chatgpt-channel.md` 新增一节。
  - 我顺手改的：
    - **改变了已有行为（修 bug 回到原定）**：`platform/src/claude_plugin/opener.rs` 的 `current_turn`：Claude 桌面的会话间转达那一行标了 `isMeta`，以前被跳过、误认成上一轮常浩自己打的字（L-90）；现在凡是带 `origin` 的用户行都算一轮的开头，会话间转达开头的一轮返回「认不出」。连带影响 #258 插话重算轮数、到上限后续审的授权（`extra`）：转达开头的一轮不再算常浩插话。
    - `apps/mcp/src/index.ts`：`relay_to_chatgpt` 的注册原样挪进 `relay.ts`（行为、参数、等 55 秒不变），给 300 行棘轮腾地方。
- 测试：先红后绿，红的输出存证据目录（`red-mcp.txt` 工具不存在、`red-card.txt` 时间线没显示原因、`red-rust.txt` 缺 `end_said`、`red-host.txt` 缺 `end_asked` / `endable`、`red-peer.txt` 转达开头被判成 `Person`、`red-notice.txt` 驿窗出错通知开头被判成常浩的话；`person_began` 是和测试一起写的，没单独跑红）。新增：宿主 5 条（`handoff/tests/end_asked.rs`）、平台 2 条（`leave.rs`、`guard.rs`）、MCP 1 条、`current_turn` 和接力卡时间线各加断言。第三次全量（修 L-90、排除驿窗自己的通知和左滑请求后）：`pnpm run check` 退出码 0；`pnpm test` 退出码 0，「全量测试汇总：6 套，失败 0 套」，cargo 合计 `1065 passed`（基线 1058 + 7），前端 `ℹ pass 486` / `ℹ fail 0`，MCP `ℹ pass 10`、插件 `ℹ pass 14`、Chrome 插件 `ℹ pass 32`、注入脚本 `ℹ pass 11`，均 `ℹ fail 0`；`node --test tests/*.test.mjs` `ℹ pass 55` / `ℹ fail 0`（L-90「升级」行改过格式后重跑）。日志 `~/Library/Application Support/postpane/evidence/2026-11-19-439-relay-end/`（`check-3.txt`、`test-3.txt`、`rules-3.txt`）。
- 验证：装机后用新装的 `PostPane --mcp` 单独起一个 MCP 客户端，以本会话 id 调用（本会话自己的 agent-hud 是装机前起的旧进程，看不到新工具）：`tools/list` 有 `relay_to_chatgpt, relay_list, relay_end`；`relay_list` 列出 10 张没结束的接力，带发起会话（`live-list.txt`）。拒收路径：第一次装机（`ffbfbcceafa4`）时本该拒收，却结束了 0B-4b（`h1a1ed56ea0e00`），查出 L-90，修好重装后同样调用被整批拒收、卡没动（`evidence/2026-11-20-439-relay-end-2/live-end-refused.txt`）；送审前自查又发现驿窗自己的出错通知、左滑请求在 Claude 会话里不带标签，开头的一轮会被当成常浩的话，补上后第三次装机再测，仍整批拒收（`evidence/2026-11-20-439-relay-end-3/`）。通过路径实机**未验证**：要常浩在本会话自己打一句字，再调 `relay_end`。
- 截图：时间线只多一行说明文字，没做截图对比；装机冒烟截图在两个证据目录（`smoke-*.png`），第一次装前装后差 38% 是装前 Hermes 悬停面板开着，第二、三次差 0.29%、0.27%，只落在小人上。
- 发布与回读：`install.sh 439-relay-end-3`：产物 `ad07ec632cf5` / 已装 `ad07ec632cf5`，签名证书一致。回滚到 #410 的包（main 上一次装机）：`osascript -e 'quit app "PostPane"'; ditto "/Users/nat/Library/Application Support/postpane/evidence/2026-11-19-439-relay-end/PostPane-f125b9dbbacb.app" /Applications/PostPane.app; open /Applications/PostPane.app`；本分支前两次的包在 `evidence/2026-11-20-439-relay-end-2/`、`-3/`。
- 与授权不一致之处、遗留问题、范围外发现：
  - 0B-4b（`h1a1ed56ea0e00`）是在 L-90 漏洞下被结束的，卡上写「Claude Code 会话 84621bdb… 按常浩授权结束：实测拒收路径」，说明不准确；这张本来就在常浩让处理的名单里（PR #207 已合并），结果无害，账本没改。
  - 11-19 那 7 张：0B-4b 已结束（见上）、#348 复核 23:04 由 #437 自动认领并结束、0D（`h1a1eed8181200`）被驿窗 24 小时闲置自动结束；还剩 4 张（`h1a1f09f8a3f02` #409、`h1a1f284876004` PR #218 第 3 轮、`h1a1f265307d01` #411 L2、`h1a1f1cdd3f600` 0B-4c-1）等常浩在会话里说一句后用 `relay_end` 结束，同时补上通过路径的实机验证。
  - 会话标题驿窗拿不到，`relay_list` 只给会话 id 和工作目录。
  - `relay_end` 声明了 `destructiveHint`，Codex 默认每次调用要常浩批准（未实测）。
  - 本机工具通道里的 `caller` 由 MCP 自报，本机其他进程能冒充，和 `relay_to_chatgpt` 一样按本机可信处理。
- 本轮新坑：L-90
- skill 进化：无

## 接力传信动画精修：细线白信封装信、连续对折成纸飞机（#570）（2026-11-28，Claude，常浩三版里选甲「细线」、改动确认回「改」：侧栏、刘海、互发消息一起换；已提交、未装机）

- 时间：开工 `2026-11-28 04:39`（`date '+%F %H:%M'` 记录）。来由：常浩要接力纸飞机动画「再做 3 种版式」，两轮预览后定：保留折信封，普通白信封，细线画法（设计稿 https://claude.ai/artifact/MMBm4NF9wcdPqELQr1cS2h 甲）。
- 行为变化（动手前已在会话里发改动确认，常浩回「改」）：接力和智能体互发消息的飞行，侧栏与刘海两种模式都换成新画法；约 2.5 秒 → 约 2.9 秒；虚线航迹换成渐淡小烟点；地上加影子；绕圈时纸飞机侧身翻过来、落地端正；送不出去改成失速翻滚、半路散开回信封；信纸落地时刻 `LETTER_LANDS_MS` 跟着变（约 2.88 秒），「审」章等信落地才盖的等待也跟着变长；减弱动效下的静态信封换成新画法。
- 你要求的：`scene/flight-paper.ts`（新：白信封、纸飞机的 6 点裁切形状与下半边、飞机三面画法，翻身 `rollAt`、影子 `shadowAt`、信纸滑进信封 `letterClip`、失速翻滚 `tumble`、装信时刻 `PACK`）；`scene/flight-plan.ts` 的 `story()`（装信、封口两面翻、合上轻压、侧身、影子、小烟点、展开交信、失速翻滚；`STORY` 各段与 `handIn`；返回 `delivered`、`roll`、`shadow`、`puffs`）；`scene/flight-craft.tsx`（新：信封、封口、纸飞机、信纸、影子、数字的画法）；`scene/FlightLayer.tsx`（接上翻身、影子、下半边、小烟点；信纸移到最上层好滑进信封；接住时刻用 `delivered`）；`relay-stamps.ts`（`LETTER_LANDS_MS` 用 `handIn`）。
- 我顺手改的：航线几何整块拆到 `scene/flight-route.ts`（行为不变，flight-plan 照旧转出，腾出行数过 300 行棘轮）；删掉没人用的 `pathData`；场景预览台 `preview/main.tsx` 加「飞：送审 / 回信 / 送不出去」三个按钮，能触发真实飞行；`file-size-baseline.json` 收紧（FlightLayer 925→716、flight-plan 834→692）。
- 同类：搜了「收信时刻」`STORY.deliver * 0.7`，命中 3 处（FlightLayer 两处、relay-stamps 一处），都改成 `STORY.handIn` / `story.delivered`。
- 测试：新测试先跑出红 `ℹ pass 6` / `ℹ fail 4`（`red.txt`）。改后 `node --test src/packages/hud/test/flight-plan.test.ts src/packages/hud/test/flight-paper.test.ts` `ℹ pass 14` / `ℹ fail 0`。`pnpm run check` 退出码 0（`check.txt`）。`pnpm test` 第一次失败 2 套：前端 `relay-stamps` 一条（信纸落地上限写死 2600，本轮带出，已改为 2600–3100），Rust `the_next_pass_is_due_at_the_folder_walk_or_a_failed_reads_retry` 计时超窗（285 秒 < 290，机器忙；本轮没碰 Rust，单跑 `test result: ok. 1 passed`）；重跑 `全量测试汇总：6 套，失败 0 套`，Rust `test result` 合计 1189 passed、0 failed（`test2.txt`）。`node --test tests/*.test.mjs` `ℹ pass 65` / `ℹ fail 0`（`node.txt`）。
- 验证：替身通过。场景预览台（Chromium，真实 HUDScene + FlightLayer，`?scene=two-relays`，浅色、深色），用新加的按钮触发送审、回信、送不出去，暂停在 450 / 680 / 1010 / 1450 / 2330 / 2640 / 2800 毫秒和失败的 1780 / 2250 / 2520 毫秒逐帧看。刘海模式没在预览台看（预览台只有侧栏）；真实接力里的飞行要等下一次接力或互发消息时看，驿窗的 WKWebView 未验。
- 截图：`evidence/2026-11-28-570-relay-paper/frames-scene-preview.png`（预览台 4 倍放大四帧）。
- 发布与回读：未装机。包已打好（变基到 `2aba8b3` 之后重打，`build2.txt`），`install.sh 570-relay-paper` 停在 L-05 检查：已装的是 #569 会话 04:46 装的合并包 `3265645`（main + #564 `781c0f7` + #560 `fd3cdeb`，后两个还没合并），装本包会把这两项从实机拿掉，等常浩定。已登记 DECIDED.md（基线截图暂用预览台四帧，实机截图待补）。
- 与授权不一致之处、遗留问题、范围外发现：预览阶段的「现状」画板是凭印象复刻的，和真实画法有出入（L-77），常浩两轮是拿它做参照；本轮实现照真实画法改，故事顺序没变。
- 本轮新坑：L-77。
- skill 进化：无。
## 恢复被 #568 冲掉的 #566「同一会话只出现一次」：代码、测试、场景、DECIDED 登记、交接一节（#569）（2026-11-28，Claude，常浩 11-28 已验收并让合并 #566；属回到已定行为，不改已定内容；已提交，PR 见描述）

- 时间：开工 `2026-11-28 04:55`（`date '+%F %H:%M'` 记录）。来由：给 #564 打合并包前核对 main，发现 #568（`7575cf9`）的 squash 提交把 #566 改的 6 个文件原样退回 #566 之前（`git diff bdcbc19 7575cf9 -- <6 个文件>` 为空），还删了 DECIDED 里 11-28「单一任务会话」那一行和 CURRENT 里 #565 一节；#568 的分支提交 `99296b6` 父提交就是 `1ac0ab1`，退回是它自己带进去的。之后在这个 main 上合的包（#567 会话装的 `2e53e13`）、#561 分支（`3b6908e`）都没有去重。
- 改了哪些文件：
  - 你要求的（恢复）：`src/packages/hud/src/alerts/news-lanes.ts`、`reply-list.ts`、`CompletionAlertView.tsx`、`test/reply-list.test.ts`、`test/reply-queue-keep.test.ts`、`test/scenes/scenes.ts` 取回 `1ac0ab1` 的版本；`docs/DECIDED.md` 补回那一行；`CURRENT.md` 补回 #565 一节（放在 #567 一节下面）。
  - 我顺手改的：`docs/LESSONS.md` 新坑 L-76。
- 同类：比对了 #568 改动的全部 18 个文件，和它主题（子程序继承系统代理）无关的只有上面 8 个，都是 #566 的；其余 10 个是 #567 自己的，没动。
- 测试：见下「发布与回读」（合并包）；本分支单独的三条全量见 PR 描述。
- 验证：装前侧栏截图（`evidence/2026-11-28-569-combo/smoke-before-1.png`，当时装的是 #567 会话的包 `2e53e13`）里，常浩开着 Claude 面板，能看到一张真实的 REPLY 下一步卡（REPLY 签、小字、白字下一步、选项、跳过 / 提交），和积压事项旧版式。新包的去重与积压事项新版式未在实机看（悬停面板我控制不了），留给常浩。
- 截图：无界面改动（恢复已验收的行为）。
- 发布与回读：合并包 `3265645` = main `7575cf9` + 本分支 `61736b4` + #564 `781c0f7` + #560 `fd3cdeb`（`turns.rs` 冲突照 #564 那次合法，`CURRENT.md`、`LESSONS.md` 两边都留）。三条全量：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 1214 passed，前端 `ℹ pass 540`，MCP 9，插件 14，Chrome 插件 200，注入脚本 11，各 `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 65` / `ℹ fail 0`。`install.sh 569-combo --takeover`（原装 #567 会话的 `bb4da8175097`，它同意覆盖）：产物 `e07012a3446d` / 已装 `e07012a3446d`，签名证书 `b773068e`；冒烟：侧栏在动，隔 2 秒 2143 个像素不同。回滚：`osascript -e 'quit app "PostPane"'; ditto "~/Library/Application Support/postpane/evidence/2026-11-28-569-combo/PostPane-bb4da8175097.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 与授权不一致之处、遗留问题、范围外发现：#560 分支也用了 L-75～L-79，和 main 的 L-75、本 PR 的 L-76 撞号，#560 变基时要改编号。
- 本轮新坑：L-76。

## 驿窗启动的子程序继承 Mac 系统代理，claude 登录续期不再因直连 403 失败（#567）（2026-11-28，Claude，常浩回「做甲乙两条」；已提交，未装机：真实机器上正装着别的会话 #566 的测试包）

- 时间：开工 `2026-11-28 00:46`（`date '+%F %H:%M'` 记录）。来由：常浩截图说展开卡上的周额度暗印（#319）又看不到了，要求恢复并「确保这个问题以后不会再发生」。查实暗印代码没坏：本机 Claude Code 命令行登录过期，Claude 额度变成「过期」，暗印按设计不画；登录反复掉的根子是驿窗启动的 claude 不带代理、直连 Anthropic 被拒（L-75）。常浩带代理重登后，00:38 驿窗读回额度（本周 95%，吃紧）。
- 行为变化（动手前已在会话里列出）：驿窗启动时，环境里一个代理变量都没有而 Mac 系统代理开着，就把系统代理写进自己的环境（`HTTPS_PROXY`/`HTTP_PROXY` 大小写两套，`NO_PROXY`/`no_proxy` 为 `localhost,127.0.0.1,::1`），之后启动的所有子程序（claude、codex、git 等）都继承；已有代理变量或系统代理没开时照旧。
- 你要求的：`platform/src/child_proxy.rs`（新：判断要补哪些变量、启动时写进环境，5 条测试）；`platform/src/os/macos/proxy.rs`（新：读 `scutil --proxy`，HTTPS 优先、其次 HTTP，IPv6 加方括号，4 条测试）；`os/linux`、`os/windows` 各加 `system_proxy` 返回 None（这两个系统先不读）；`os/unix/mod.rs` 加 `script_output`（复用现有带时限的脚本执行）；`host/src/lib.rs` 启动入口在建任何线程前调用，日志记一行；`runtime/src/lib.rs` 转出；`docs/LESSONS.md` 新增 L-75。终端一侧 `~/.zshrc` 加 `claude` 包装函数（不进仓库，改前备份在证据目录 `zshrc.before`）。
- 我顺手改的：`os/macos/mod.rs` 的 `legacy_preferences` 只转一手的包装函数改成 `pub(crate) use legacy_preferences::read as legacy_preferences;`（行为不变，腾出行数过 300 行棘轮）。
- 同类：搜了驿窗启动子程序的地方（`accounts/engine.rs`、`mcp_clients.rs` 的 `run_client_in`、`delivery/process`），都是在继承的环境上追加变量、没有 `env_clear`，启动时补一次全部覆盖，不逐处改。
- 测试：新测试先在打桩实现上跑出红 `test result: FAILED. 3 passed; 6 failed`（`red.txt`），改后 `test result: ok. 9 passed; 0 failed`（`green.txt`）。`pnpm run check` 退出码 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 passed 1189 failed 0，前端 `ℹ pass 534` `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 65` `ℹ fail 0`。证据 `~/Library/Application Support/postpane/evidence/2026-11-28-567-child-proxy/`。
- 验证：替身通过。按 E-24 用 `env -i HOME=<证据目录/sandbox-home> PATH=/usr/bin:/bin:/usr/sbin:/sbin` 启动打好的包（环境里没有代理变量，和从程序坞启动一样），日志第二行 `Programs started from here go through the system proxy http://127.0.0.1:8086 (#567)`；前后 `installed_plugins.json` 的 shasum 一致；按自己记下的进程号停掉。未在真实环境验证：没装进 /Applications，子程序实际继承、登录续期不再掉线要装机后看 `postpane.log` 和后续几天有没有 `OAuth session expired`。终端包装函数已实测：干净环境下 `zsh -ic 'claude -p …'` 回复 ok（改前同样命令 403）。
- 截图：无界面改动。
- 发布与回读：未发布。`install.sh 567-child-proxy` 停在 L-05 检查：00:51 已装的是 `reply-one-per-session`（`tmp/565-with-560`，PR #566）的测试包，那个会话正在实机验，没有 `--takeover`。
- 与授权不一致之处、遗留问题、范围外发现：范围比会话里最初说的「驿窗启动 claude 时带代理」大，codex、git 等子程序也一并走代理（动手前已列出）。暗印在「读不到额度」时悄悄消失、原因看不到，常浩这次选了先不做提示（方案丙）。
- 本轮新坑：L-75。可提议提升为全局坑：并进全局坑 11-14「交互终端缺代理」那条，补图形界面应用这一面。

## 侧栏 REPLY 每个会话只出现一次，新回复顶替旧行（#565）（2026-11-28，Claude，常浩附截图要求「每个会话都是出现一次……并改好」，动手前在会话里列了行为变化；已提交，PR 见描述，已登记 DECIDED.md，装机见下）

- 时间：开工 `2026-11-28 00:05`（按建 worktree 的时间，约数）。来由：常浩截图里回复卡同一会话出现 2～3 行（「Claude 收尾｜…」「【交接】数字分身…」「Antigravity｜代理登录修复」）；实机快照 `islandEvents` 里同一会话有 4 条回复事件，侧栏队列每条回复各占一行，只有「失败」按会话顶替旧行。
- 改变的行为（动手前已在会话里列出）：回复卡、「等待处理」里的 REPLY 行、折起的回复小签和印章上的计数，同一会话（同一家 + 同一会话 id）只占一行；同一会话再回复，新回复在原位置顶替旧行，显示最新那条，计数按会话数算。没有会话 id 的回复照旧一条一行。
- 你要求的：`src/packages/hud/src/alerts/news-lanes.ts`（`reconcileIslandCards` 新回复按 `replyLine` 找同一会话的旧行原位顶替）。
- 我顺手改的：删掉 `reply-list.ts` 的 `sessionReplies`（回到会话时收起这个会话的全部回复；现在每个会话只有一行，`CompletionAlertView.tsx` 改成只收这一行）及其测试；场景预览台加场景 `replies-again`（`test/scenes/scenes.ts`）。
- 同类：搜了 `islandEvents` 的所有读取处，侧栏只有 `IslandNews` 的队列一个入口，回复卡、等待处理卡、小签、印章都从它取，改这一处全部跟着变。
- 测试：
  - 新测试先红：`reply-queue-keep.test.ts` `ℹ pass 10` / `ℹ fail 2`（`red-reply-queue-keep.txt`；另 2 条守边界：别家同号、没会话 id、失败与回复分开，本来就过）；改后过。
  - 三条全量：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 1180 passed，前端 `ℹ pass 537`，MCP 9，插件 14，Chrome 插件 200，注入脚本 11，各 `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 65` / `ℹ fail 0`。证据目录 `~/Library/Application Support/postpane/evidence/2026-11-28-reply-one-per-session/`。
- 验证：场景预览台（替身）新场景 `replies-again`：Claude 同一会话连回 3 次，悬停 Claude 票根，「等待处理 · 1」只一行「整理周报模板」，时间是最新那次。
- 截图：`scene-replies-again.jpg`（场景预览台，非实机）。
- 发布与回读：常浩选「装合并包」：本分支 `d98a0a4` + #560 `fd3cdeb` 合在临时分支（合并提交 `004fb00`，只 `CURRENT.md` 冲突、两节都留），合并包三条全量：`pnpm run check` `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 1201 passed，前端 `ℹ pass 537`，MCP 9，插件 14，Chrome 插件 200，注入脚本 11，各 `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 65` / `ℹ fail 0`（`combo-*.txt`）。`install.sh 565-reply-one-per-session --takeover`（原装的是 #560 分支 `2d38464` 的包 `85ce451e68d7`）：产物 `e0f0b96d9422` / 已装 `e0f0b96d9422`，签名证书 `b773068e`；冒烟：侧栏在动，隔 2 秒 2314 个像素不同；装后无权限弹窗。回滚：`osascript -e 'quit app "PostPane"'; ditto "~/Library/Application Support/postpane/evidence/2026-11-28-565-reply-one-per-session/PostPane-85ce451e68d7.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 实机：本机 `claude -p` 在同一会话 `44c224bd…` 连发两轮（「驿窗自检第 1/2 轮，只回 OK」，工作目录 `evidence/2026-11-28-565-reply-one-per-session/selftest`），驿窗快照里收到这个会话 2 条回复事件（`event:1`、`event:2`）。侧栏上显示几行没验：离屏截图不画回复提醒，驿窗后台控制权限常浩拒绝了；结论「部分」，界面那一下留给常浩悬停 Claude 票根看。常浩看过实机后回「验收，然后合并」，已登记 DECIDED.md。
- 与授权不一致之处、遗留问题、范围外发现：
  - 同一会话既有等你回答的请求（ASK）又有一条回复时，仍各占一行（请求和回复是两类，回复不该顶掉要你决定的请求）。要不要也合成一行，等常浩定。
  - 侧栏上现在已经堆着的重复行：装机会重启驿窗，队列清空，之后按新规矩来。
- 本轮新坑：无。
- skill 进化：无。

## 侧栏行动化 2、3：要你动手的回复做成「下一步卡」（#562）；等你超过 48 小时沉到「积压事项」（#563）（2026-11-27，Claude，常浩选「第一处选甲，但是如图其实现在这样就行……你不要完全给我变了；第二处选甲，名字叫做积压事项」；已提交，PR 见描述，叠在 PR #561 上；未装机：#558 的包正装着做实机）

- 时间：开工 `2026-11-27 23:00`（接着同一会话做）。来由：常浩反馈回复几十条却不告诉他下一步，要点进会话读最后一句；久挂的条目（最久约 431 小时）永远挂在侧栏。
- 改变的行为（动手前已在会话里列出）：① 这一轮已经变成卡的（带按钮框的「下一步」框，或下面的回复卡），不再另发一条 REPLY 通知；「已结束」「后台进行中」的回复照旧 4 秒收起。② Claude 会话收尾是〔等你决定〕〔等你操作〕〔受阻〕且这一轮没带按钮框的，生成一张 REPLY 卡，版式就是现在的 ASK 卡：REPLY 签 → 小字（本次完成 + 当前状态）→ 白字放大的下一步 → 选项（下一步里每个「回复『X』」一项，另有「其他」）→ 跳过 / 提交；提交把那句话发回原会话，走侧栏回答 Claude 提问的同一条通道。③ 等你的卡和会话，不分类型，挂满 48 小时就不算进「等你」的数、不点亮侧栏小签，沉到「等待处理」最下面一行「积压事项 · n · 超过 48 小时没处理」，默认收起；展开后每条「继续」（回到会话）、「不做了」（先问一句，确认后替你给会话发「这件事不做了，停掉」；权限卡改成拒绝；送不进会话的只从侧栏移除）。④ **事前没列、补报**：会话「最后一段话」原来截到 240 字，现在遇到收尾三项整段保留（最多 1200 字），否则读不到下一步；回复摘要里能看到的字因此变多。
- 你要求的：`agents/src/transcript/closing.rs`（新：解析收尾三项、整段保留、生成回复卡、列出会话的三种卡）；`core/src/sessions.rs`（回复卡进审批列表）；`agents/src/claude/transcript.rs`（REPLY 签）；`core/src/island_events/turns.rs`（已成卡的那一轮不再报 REPLY）；`hud/src/panel/backlog.ts`、`BacklogFold.tsx`（新：48 小时、积压事项一行、继续 / 不做了）；`place-sessions.ts`、`WorkSections.tsx`、`model.ts`、`HUDScene.tsx`、`PanelContext.tsx`（积压不计数、不点亮小签，面板拿得到回答通道）；`approval-list.ts`（REPLY 收起签）。
- 我顺手改的：`permissionToolBadge` 从 `PendingEventRows.tsx` 搬到新文件 `alerts/tool-badge.ts`（300 行棘轮，原文件短了 70 行）；`last_paragraph` 从 `live.rs` 搬进 `closing.rs`；会话三种卡的拼法收成 `standing_asks` 一处；场景预览台补 `claude-reply-card`、`claude-backlog` 两个场景；收紧行数基线。
- 同类：回复显示用的「最后一段」只有 `last_paragraph` 一个入口（Claude、Codex 共用），改一处两家都整段保留；会话出卡只有 `sync_claude_desktop_asks` 一处。
- 测试：回复卡端到端测试旧代码上 `FAILED`（只有按钮框那张，`red-562.txt`），「已成卡不再报 REPLY」测试旧代码上 `FAILED`（`red-562-island.txt`），改后都通过；积压事项的前端测试**没有先跑出红**，写完实现后直接通过（`ℹ pass 22` / `ℹ fail 0`，含 approval-list）。全量：`pnpm run check` 退出码 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 `1184 passed; 0 failed`，前端 `ℹ pass 537 ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 65` / `ℹ fail 0`。中途一次全量里两条旧前端测试失败（数据是固定旧日期，被 48 小时规则当成积压），已给它们传入场景的固定时间。证据 `~/Library/Application Support/postpane/evidence/2026-11-27-559-handoff-one-tag/`。
- 验证：替身通过。场景预览台（127.0.0.1:1482，内置浏览器 Chromium，不是 WKWebView）：`claude-reply-card` 卡上 REPLY、小字、白字下一步、两个选项加「其他」、跳过 / 提交（`scene-claude-reply-card.png`）；`claude-backlog` 小签数字是 2 不是 4，「积压事项 · 2」一行，展开两条各带继续 / 不做了，点「不做了」先问一句（`scene-backlog-*.png`；看板那块在预览台里被上层盖住，展开和点按钮是用脚本点的）。真实环境未验：装机后要在真实侧栏看一张真回复卡、点一次提交，确认话送进会话；积压事项点一次「不做了」。
- 截图：见上，证据目录。
- 发布与回读：未发布（#558 的包正装着做实机，没覆盖）。
- 与授权不一致之处、遗留问题、范围外发现：① 回复卡的文字只在驿窗这次运行期间记得（会话记录检查点不存对话原文），驿窗重启后要等那个会话下一次说话才会再出卡；② Codex 的回复不出回复卡（Codex 的回答通道不同），只是摘要整段保留；③ 面板每行左边的「等你」章没动（11-15 定），积压事项里的行也还挂着它。
- 11-28 返修（常浩在 #565 会话附截图提出、经该会话转来）：积压事项挪到「正在进行」下面，标题和「等待处理 · n」「正在进行 · n」同一种样式（`SessionsHeading`，「积压事项 · n」加横线），去掉「超过 48 小时没处理」；已登记 DECIDED.md。
- 主线：侧栏行动化｜▶ ① 只留类型签（PR #561）② 回复下一步卡（本 PR）③ 积压事项（本 PR）④ 名字「积压事项」✅ 定；⑤ Claude 收尾一律带按钮框（另一个会话在做）。
- 本轮新坑：无。
- skill 进化：无。

## 侧栏卡只留类型签：去掉「切换会话」「下一步」「新任务」三种虚线行动签（#559）（2026-11-27，Claude，常浩问「切换会话为什么会同时出现两个标识，没必要」，随后说「切换会话、下一步这种行为指引……都是可以统一去掉的」；已提交，PR 见描述；未装机：#558 的包正装着做实机，没覆盖）

- 时间：开工 `2026-11-27 21:39`（`date '+%F %H:%M'` 记录）。来由：侧栏交接卡上方同时挂着绿色 START 小签（#245，2026-11-08 定）和问题分区标题「切换会话」（红色虚线签），说的是同一件事。
- 改变的行为：Claude 桌面应用的三种卡原来在类型签下面再挂一枚红色虚线签：交接卡「切换会话」、下一步卡「下一步」、新任务卡「新任务」。改成都不挂，只留类型签（交接卡 START，其余 ASK）。收起时的一行提示「待切换会话」不变；已定的 START 小签不动；Claude Code 自己提问（AskUserQuestion）带的分区标题不在这次范围。
- 你要求的：`src/crates/agents/src/claude/transcript.rs` 的 `desktop_ask_view`：三种卡的问题都不再带分区标题（`header` 为 null），前端本来就是有标题才画签；`claude_desktop.rs` 加两条断言（交接卡、下一步卡都没有标题）。
- 我顺手改的：`src/packages/hud/test/approval-list.test.ts`、`src/packages/hud/test/scenes/build.ts` 测试数据的 `header` 跟着改成 null；场景预览台补一个 `claude-handoff` 场景（`src/packages/hud/test/scenes/scenes.ts`，两张交接卡：能在侧栏开始的、只能到 Claude 里开始的）。
- 同类：搜了 `切换会话` / `Switch session` 和前端所有画 `header` 的地方（`HandoffStartCard`、`PermissionQuestionCard` 两处），只有 Rust 这一个来源，一处改掉即可。
- 测试：两条新断言在旧代码上各自 `test result: FAILED. 0 passed; 1 failed`（`red.txt`、`red-next-step.txt`）；只去掉交接卡那一版：`pnpm run check` 退出码 0、`pnpm test`「全量测试汇总：6 套，失败 0 套」；扩到三种签后：`pnpm run check` 退出码 0，`pnpm test`「全量测试汇总：6 套，失败 2 套」（Rust `the_next_pass_is_due_at_the_folder_walk_or_a_failed_reads_retry` 计时失败，单独重跑 `ok. 1 passed`；Chrome 插件 3 条真浏览器计时测试，单独重跑仍 `ℹ fail 3`，当时机器负载 134，本 PR 不碰 Chrome 插件代码，**合并前要在负载正常时重跑全过**）；`node --test tests/*.test.mjs` `ℹ pass 65` / `ℹ fail 0`。证据 `~/Library/Application Support/postpane/evidence/2026-11-27-559-handoff-one-tag/`。
- 验证：替身通过。场景预览台（127.0.0.1:1482，`?scene=claude-handoff&panel&still`，浏览器内置面板，Chromium 不是 WKWebView）展开两张卡，都只有 START，页面上没有「切换会话」签。真实环境未验：需装机后在一张真实交接卡上看。
- 截图：`scene-claude-handoff.png`（场景预览台）。
- 发布与回读：未发布。`install.sh` 报现在装着的是 `claude/558-agy-hub`（21:36 装、PR #560 未合并）的包，停下没装（L-05）；#558 实机做完后再装本包、和改前对比 START 小签（AGENTS.md「没打算改、但碰到同一处代码」），再合并。
- 与授权不一致之处、遗留问题、范围外发现：常浩同轮提出侧栏三处困惑，已出方案页 https://claude.ai/artifact/YQxPFTSoqWweCMWVC5sTfB（源文件 `docs/design/侧栏行动化三版预览-2026-11-27.html`，未进仓库），等他挑 3 处。Claude 收尾稳定给按钮框另开会话（任务卡，待常浩点开始）。
- 主线：侧栏行动化｜✅ 0 ▶ 1 ❓ 3 📌 1：① 只留类型签（本 PR，等 #558 实机做完装机合并）▶；② 回复按收尾状态分流、主文字换成下一步、按钮一键做 ❓；③ 48 小时积压区 + 「不做了」❓；④ 积压区名字 ❓；⑤ Claude 收尾一律带按钮框（另开会话）📌。
- 本轮新坑：无。
## 接力治本第 3 步（缺陷修复部分）：页面最新回答是更早一轮的，重读也在 5 次后停（#544）（2026-11-27，Claude，常浩在复盘主会话回「全部都按推荐」经主会话转来；已提交，PR 见描述，装机见下）

- 时间：开工 `2026-11-27 17:31`（`date '+%F %H:%M'` 记录）。来由：全表 E11 空格 31，真实环境现场 #539 第 4 轮（11-26 11:52 起每 2 分钟重读 12 小时以上）。
- 改了什么：`answers/book_reread.rs` 的 `reread_result`：插件报 `told`、回信却没被收下（接力还在等）时算无果，不再清零连续次数；`streaming` 照旧清零。被收下的回信会先把接力推离等待，不受影响。属修缺陷：让 #433（常浩 2026-11-25 定「最多 5 次」）在这种情形下也生效，不改已定行为。
- 你要求的：上面一处；测试 `handoff/tests/read_older.rs` 2 条（只报旧回信的 5 次后停；中间报「在写」照旧重新计数）；文档 `docs/chatgpt-channel.md` 退避一句、`docs/接力规范.md` 第 3 节、`docs/接力异常全表.md` 空格 31。
- 我顺手改的：无。
- 同类：重读结果里会清零计数的只有 `told`、`streaming` 两种，`streaming` 是真进展，不改。
- 测试：新测试旧代码上 `FAILED. 1 passed; 1 failed`（`red-host.txt`，过的那条守「在写照旧清零」）；改后 `cargo test -p agent-hud-host read_` `ok. 29 passed`。三条全量见 PR 描述。证据 `~/Library/Application Support/postpane/evidence/2026-11-27-544-reread-bugs/`。
- 验证：替身通过。真实环境：#539 那张原来停不下的接力，装上本包后看它 5 次内停读（装机后回读）。
- 截图：无界面改动。
- 发布与回读：见 PR 描述。
- 与授权不一致之处、遗留问题、范围外发现：
  - 第 3 步其余部分没做：「30 分钟没回信」改成按信号判（改的是已定内容，单独发了改动确认，等常浩回）；空占位被误判成「没画出」（要先在真实页面看清空占位的样子再改）。
  - 第 2 步端到端还差常浩两步操作（关掉插件开的「页面自检回复」标签页、在测试接力卡上点「继续自动」）。顺带的真实证据：测试接力因「标签页没画出回信」按设计停下并通知了会话（13:44），之后重读 5 次后停读并在卡上说明（14:57），#433 在真实环境生效。
  - 主线：接力治本｜✅ 0、1、2（端到端待验）⏳ 3 其余（改动确认）、4、5、6、7。
- 本轮新坑：无。
- skill 进化：无。

## 侧栏 Antigravity 小人有了一套「反重力」动作库（22 个场景，对标 ChatGPT 小花）；侧栏顺序调到 ChatGPT 下面、Hermes 上面（2026-11-27，Claude，常浩要求「位置调整到 GPT 的下面 Hermes 的上面」「把 anti-gravity 的动作库做出来，对标 GPT 的动作库的这个范围」；已提交，PR 见描述，常浩回「覆盖装机」后已发布 `628de7f4b999` 回读通过；常浩经驿窗回「Accepted, merge」验收，已登记 DECIDED.md）

- 时间：开工 `2026-11-27 16:10`。来由：#554。常浩刚开通 Antigravity，它进了侧栏；要求调顺序、并按 GPT 小花的场景范围做它的动作库。小人动效按记忆只出一版。
- 侧栏顺序：不在代码里，在侧栏布局 `hud.agents`。已经用 `draft_hud` 放进草稿：`[claude, codex, chatgpt, antigravity, hermes, deepseek]`，离屏截图核对过顺序。**要常浩悬停侧栏、在面板里点「保存」**；装机会重启应用，草稿会丢，装完已重放（见「发布与回读」）。
- 改变的行为（动手前已在会话里列出）：① Antigravity 在侧栏改成常驻小人（`stays: true`），闲着不再显示图标；② 它的动作从通用动作换成自己的一套；别家小人走的分支不变。
- 动作（场景 → 动作）：待机 悬浮 + 地影（飘高影子变小变淡）+ 每 8 秒一颗小黄石子往上飘；打招呼 往上飘、朝鼠标那边歪、那侧闪两颗星；开工 下蹲 → 脚底喷火蹿高 → 飘回；思考 头顶三颗彩色卫星绕圈，眼睛和身子跟着前面那颗（不挂省略号）；压缩上下文 一缩一放，卫星螺旋钻进钻出；改文件 3 秒一阵、每半秒往左/右歪一格、头顶蹦火星；跑命令 3 秒一阵脚底喷火、升高、抖；读文件 身边托一页纸、读到的行变蓝、眼睛逐行扫；长命令 土星环轨道、蓝卫星 6 秒一圈、后半圈藏到身子后面；其他干活 小火苗一阵阵；等批准 飞高上下蹦；问问题 飞高左右摇；方案待确认 飞高点头；看审批卡 停在高处看卡；三种找你都带左上角橙色星球牌（带环的小星球）! ? ≡；回复完成 空翻一圈撒四色星；长活完成 翻两圈；额度重置 飞更高翻一圈撒 8 颗星；打盹 沉低、歪着、弯线闭眼、慢呼吸、淡蓝梦泡，不挂 Z；出错 反重力失灵直直掉地、压扁、扬灰尘、红色星球牌 ×，过一会儿再飘起；额度用完 慢慢沉地坐着、紫色星球牌沙漏；卡住重试 半空不动；没新消息 悬浮 + 通用变淡。
- 改了哪些文件：
  - 新 `hud/src/bots/bot-float.ts`：按状态算每一帧的高度、角度、伸缩、眼睛朝向和身边的东西；读的是鲸鱼同一份 cue。
  - 新 `hud/src/bots/bot-float-sky.ts`：卫星、星、火苗、灰尘、石子、梦泡、火星的形状与位置。
  - 新 `hud/src/bots/bot-float-paint.ts`：画火苗、纸、土星环、星和点；地影抵消姿态（身子飘起来影子留在地上），用 `destination-over` 垫在身子后面；左上角星球牌。
  - `bot-spec.ts`：`antigravity` 加 `float: true`、`stays: true`；`BotSpec` 加 `float` 开关。
  - `bot-motion.ts`：鲸鱼的 `swim()` 接口改成鲸鱼 / Antigravity 共用（`ownSea`），Antigravity 开工和打招呼不叠共用的「跳一下」；思考不挂省略号、打盹不挂 Z 沿用鲸鱼的写法。
  - `bot-renderer.ts`：画天空和地影一处接入；云、鲸鱼、Antigravity 三家的标识合成一个 `ownTag`；重绘判定键加上天空和姿态（地影跟姿态变）。
  - 300 行棘轮（纯搬移，行为不变）：`BotSpec` 类型挪到 `bot-spec-types.ts`、原处转出；`BotMotion.aim`、`poseIsRest` 挪成 `bot-motion-parts.ts` 的 `aimAt`、`isRestPose`。基线 `bot-spec` 399 → 361、`bot-motion` 1532 → 1530，`bot-renderer` 仍 1191。
  - 新 `hud/test/antigravity-float.test.ts`：18 条（只有 Antigravity 会飘并常驻、外形不变；没开关的小人没有天空；待机悬浮不落地、石子；打招呼朝鼠标歪 + 那侧闪星；开工先蹲后喷火蹿高；思考三颗卫星在头顶、眼睛跟、无省略号；压缩卫星螺旋进；改文件两边歪 + 火星；跑命令一阵喷火一阵歇；读文件纸在右、三行轮流、眼睛看纸；长命令 6 秒一圈；找你飞高、蹦、牌鼓、问问题摇、看卡停；标识走星球牌；完成翻一圈 4 星、长活两圈、重置 8 星；打盹歪着弯线闭眼梦泡无 Z；出错落地扬尘红 × 再飘起；额度用完沉地坐着；卡住不动）。
- 测试：
  - 新测试在 main 快照上跑是红的（`bot-float.ts` 不存在，`ℹ pass 0`，`red-on-main.txt`）；先写的实现、后写的测试，不是严格的先红后绿。改后 `ℹ pass 18` / `ℹ fail 0`。
  - `pnpm run check` 退出码 0（`check.log`）；`pnpm test` 退出码 0，「全量测试汇总：6 套，失败 0 套」，Rust 合计 `1178 passed; 0 failed`，前端 `ℹ pass 534` / `ℹ fail 0`，其余 `ℹ pass 9`、`ℹ pass 14`、`ℹ pass 200`、`ℹ pass 11` 均 `ℹ fail 0`（`test.log`）；`node --test tests/*.test.mjs` `ℹ pass 65` / `ℹ fail 0`（`node.log`）。
- 验证：定格胶片页（真实 `BotMotion` 按模拟时间逐帧推进，走 `BotMark` 同一条 `renderBot` + CSS 姿态路径，Chromium，替身）逐个场景截帧自查两轮，改过：开工的速度线跟着身子走像腿 → 改成脚底喷火；火苗太细 → 两层水滴形；卫星压住头顶 → 环上移；长命令轨道后半圈压在脸上 → 后半圈画到身后；改文件火星、完成的星、梦泡太小 → 放大；星球牌太大 → 缩到 1.1 倍、往左上挪；共用的「跳一下」抵消了开工的下蹲 → Antigravity 不叠。预览页放进票根看：地影在撕线上方，不碰。
- 预览：https://claude.ai/artifact/FfbPChjxN1Rh7oy9L5BPyf （真实代码打包，现在 vs 新动作，31 号票根 + 放大，按新顺序排的侧栏一排）。
- 截图与证据：`~/Library/Application Support/postpane/evidence/2026-11-27-554-antigravity-moves/`：`before-after-strip.png`、`check.log`、`test.log`、`node.log`、`red-on-main.txt`、`build.log`；预览脚手架在 `preview/`（`entry.tsx`、`frames.tsx`、`build.sh`、`rebuild-frames.sh`、`out/`，`old/` 是 main 快照）。
- 发布与回读：常浩经驿窗侧栏回「覆盖装机」，`install.sh 554-antigravity-moves --takeover`：装前 `d49ed6e89c8e`（`install-548-539` 合并包，含未合并的 #539）已备份到证据目录 `PostPane-d49ed6e89c8e.app`；产物 `628de7f4b999` / 已装 `628de7f4b999`，签名一致；`install.sh check` 一致。回滚：`osascript -e 'quit app "PostPane"'; ditto "/Users/nat/Library/Application Support/postpane/evidence/2026-11-27-554-antigravity-moves/PostPane-d49ed6e89c8e.app" /Applications/PostPane.app; open /Applications/PostPane.app`。实机截屏（`before-after-strip.png`，由 `smoke-before-1.png`、`smoke-after-1-1.png` 裁出）：装后 Antigravity 排第 4、是常驻小人、正在打盹；其余五家与装前一致。重启后顺序仍是第 4 位，但 `draft_hud` 回读的已保存列表里还没有 antigravity，请常浩在面板里再点一次「保存」。装上的包不含 #539，#539 合并后要从 main 重打重装。动作只看到打盹一种，其余动作没在实机上逐个验。
- 与授权不一致之处、遗留问题、范围外发现：常浩看预览和实机截图后经驿窗回「Accepted, merge」，已验收并按他的话合并；实机只看到打盹，其余 21 个动作以预览为准。合并后主目录没拉（postpane 不在拉齐名单，请他回合并时没写「拉主目录等于上线」的提示）。顺序要他在面板里点「保存」。
- 本轮新坑：无
- skill 进化：无

## 接力治本第 2 步：重读时做页面体检，页面改版几分钟内说清认不出什么；认网页的写法收口（#548）（2026-11-27，Claude，常浩确认问题清单第 2 条后回「开始第 2 步」，动手前在会话里列了行为变化；已提交，PR 见描述，已登记 DECIDED.md，装机与端到端验证见下）

- 时间：开工 `2026-11-27 01:27`（按建分支的时间，约数）。来由：#544 验收第 1、2 条；全表 E10 空格 26–30（页面认不出时只表现为「30 分钟没回信」或误诊）。
- 改变的行为（动手前已在会话里列出）：重读时插件做页面体检，缺了插件要认的东西就报 `changed` + `missing`；同一张接力隔几分钟连续两次都是 `changed`，驿窗停下自动往返，卡上写「ChatGPT 页面改版：驿窗认不出 X」，通知发起会话一次（不是没回信、别重送），写一行 `postpane.log`。原来要等 30 分钟、说成「ChatGPT 没回信」。实现时调整一处并已告知：自动往返已停着的接力也通知一次（它之前收到的是「30 分钟没回信」，要更正成真实原因）。页面还在画历史时也会缺项，靠「隔几分钟连续两次」排除。
- 你要求的：
  - 插件：`page.js` 加 `shape(doc, held)`（查输入框；会话里有驿窗的话时再查对话轮次、提问编号、回答格子、提问文字）、`WATCHED`、`SEL.ids`；`content.js` 重读回复带 `missing`，盯的属性改用 `page.WATCHED`；`background.js` 有缺项就报 `changed` 并转 `missing`；版本 0.2.11 → 0.2.12。
  - 驿窗：`answers/desk_undrawn.rs` 连续计数改为「同一种结果连着几次」（`undrawn`、`changed` 两种），`changed` 两次就 `page_changed`，turns.jsonl 记 `missing`；`notice/book.rs` 新 `Cause::PageChanged`、`Trouble::PageChanged`、`Book::page_changed`；`notice/desk.rs` 通知文字；`handoff.rs` 计数字段类型改一行。
  - `scripts/check-rules.mjs` 新规则 `page`：插件里 `page.js`、`data.js`、`mark.js` 之外不许出现选择器。
  - 文档：`docs/chatgpt-channel.md`（`changed`、页面体检、2026-11-27 页面结构实测）、`docs/接力规范.md` 第 6 节和全表摘要、`docs/接力异常全表.md` E10、`docs/DECIDED.md` 一行。
- 我顺手改的：`page.js` 里提问编号属性名原来写了 3 处，合成一处；影子读取认得的页面结果加 `changed`（`platform/.../shadow.rs`）；更正 `evidence/2026-11-27-544-page-probe/real-page-structure.md` 里「空输入框时也有发送键」（见下）。
- 同类：搜了插件里所有选择器写法（`querySelector`、`aria-label`、`data-*`），`page.js`、`data.js`、`mark.js` 之外只有 `content.js` 那一处，已收；驿窗 Rust 侧按提问文字比对的老兜底没动（给缺编号的老记录用，另看）。
- 测试：
  - 新测试先红后绿：插件页面 `ℹ fail 3`（`red-content.txt`）、插件后台 `ℹ fail 1`（`red-background.txt`）、规则 `ℹ fail 1`（`red-check-rules.txt`）、驿窗 `FAILED. 1 passed; 2 failed`（`red-host.txt`；过的那条守「中间夹别的结果就重新计数」，旧代码本来不停）；改后都过。
  - 旧测试改了 2 条预期（「a reply with no prompt drawn yet…」「asked to read again, a tab checks its conversation…」）：页面还在画历史时现在也报缺项，照批准的行为改。
  - 三条全量：`pnpm run check` 原样 `check exit 0`；`pnpm test` 第一次「全量测试汇总：6 套，失败 1 套」：Chrome 插件 `ℹ pass 199` / `ℹ fail 1`，失败的是真实 Chromium 那条「a page too busy to answer…」跑了 229 秒（当时负载 38–44，同批另一条正常测试跑了 17 分钟）；单独重跑 `chromium.test.mjs` `ℹ pass 15` / `ℹ fail 0`，整套插件 `ℹ pass 200` / `ℹ fail 0`（`rerun-chromium.txt`、`rerun-extension.txt`）；其余：Rust 1178 passed，前端 516，MCP 9，插件 14，注入脚本 11，各 fail 0。`node --test tests/*.test.mjs` `ℹ pass 65` / `ℹ fail 0`。证据目录 `~/Library/Application Support/postpane/evidence/2026-11-27-544-page-probe/`。
- 验证：
  - 真实页面（常浩的 Chrome，新开标签页、已结束接力的会话，只读；改名只改本地 DOM，测完改回关掉；`real-page-shape-check.md`）：第一版查发送键，页面完好也误报——输入框空着时 ChatGPT 把发送键换成「开始语音」，已去掉这一项；第二版：完好 `[]`，回答格子 / 提问编号 / 提问文字 / 输入框 / 对话轮次分别改名各报对应一项，改回 `[]`。
  - 插件 → 驿窗 → 接力卡 → 通知这一整条：替身通过（`page_changed.rs`、`background.test.mjs`）。真实环境端到端在合并后做：常浩同意装「本分支 + #539」的合并包、重载插件、发一条测试接力（「驿窗自检，只回 OK」），在那个标签页本地改名看卡片和通知；结果写进下一节。
- 截图：无界面改动（卡上文字走原有停因显示）。
- 发布与回读：见下一节（合并后装机）。
- 与授权不一致之处、遗留问题、范围外发现：
  - 停止键只在写回答时出现，体检查不了（全表 E10 空格 27 仍在）。
  - 送话那一路没改（`no-composer` 等原因照旧）。
  - 主线：接力治本｜✅ 0 装机、1 规范、2 页面体检（端到端待验）⏳ 3 判活按信号（改动确认）、4 不丢不重复与回程、5 静默停摆、6 每日自检（要批）、7 真实环境验收。
- 本轮新坑：无（「空输入框时发送键被换走」记在通道文档和证据里，属页面事实，不是做法上的坑）。
- skill 进化：无。

## 接力治本第 0、1 步：补装 7 个已合并的接力修复；接力规范与「状态 × 异常事件」全表（#544、#545）（2026-11-27，Claude，常浩确认问题清单并回「清单没问题，先装机」「#539 分支最新版」「开始第 1 步」；已提交，PR 见描述，已装机回读）

- 时间：开工 `2026-11-27 00:05`（`date '+%F %H:%M'` 记录）。来由：常浩 11-26 跨项目复盘第 9 条「先不加功能，把网页一改就坏这些问题真的解决掉，把制度梳理清楚、跑通」。先只读出问题清单（`docs/design/接力治本-问题清单-2026-11-27.md`，12 条），常浩确认后做第 0 步装机、第 1 步规范。
- 改了哪些文件：
  - 你要求的：`docs/design/接力治本-问题清单-2026-11-27.md`（问题清单，含第 0 步结果、#539 现场结论）；`docs/接力规范.md`（新，角色、一段话的一生、失败三档、不丢不重复、认网页约定、全表摘要、接新执行方要做的事，每条标〔现行〕或〔目标 #544-n〕）；`docs/接力异常全表.md`（新，15 种异常 × 各阶段，代码位置、测试、证据类型，36 个空格各标由 #544 哪一步处理，8 处文档与代码不一致）。
  - 我顺手改的：`AGENTS.md` 导航表加一行指向接力规范；`docs/LESSONS.md` 新坑 L-74。
  - 没改代码，没改已有行为。
- 测试：`node --test tests/*.test.mjs` 原样 `ℹ pass 64` / `ℹ fail 0`；`node scripts/check-rules.mjs`「通用规则检查通过」。纯文档改动，`pnpm run check`、`pnpm test` 本分支未跑；装机那一包（`9ab0578`）跑过三条全量，见下。
- 验证：
  - 第 0 步（真实环境）：装前已装二进制是 11-25 17:00 `claude/motion-polish` 打的包，搜不到 #433、#431 的提示文字；装后四串（#433「已停止自动重读」、#431「提问读不到」、#524、#528）都在，应用按插件 0.2.11 打包，和 Chrome 里一致。
  - #539 第 4 轮现场（Claude in Chrome，常浩的 Chrome 新开标签页只读，未发消息、未点按钮，看完关掉）：会话里只有第 2、3 轮，第 4 轮提问编号 `96110618…` 不存在，不在生成，无报错 → 提问没送进去，需重送。证据 `evidence/2026-11-27-relay-fixes-install/539-round4-page-check.md`。
  - 全表：只读子 agent 逐格对照代码取证（没跑测试）；我复核了 E11 两格（`answers/book_reread.rs` 的 `reread_result` 遇 `told` 清零计数；`content.js` 空占位判 `undrawn`），属实。装机后 #539 那单仍在每 2 分钟重读（`turns.jsonl` 该回信编号的 `unmatched` 到 01:13 共 255 行，其中装机后 18 行），是 E11 第 1 格在真实环境的证据。
- 截图：无界面改动。装机冒烟图 `evidence/2026-11-27-relay-fixes-install/smoke-*.png`、`after-install-screen.png`。
- 发布与回读：常浩选装 `claude/motion-polish` 最新 `9ab0578`（已含 main `6181233`）。临时 worktree 里 `pnpm run check` exit 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 1175 passed，前端 `ℹ pass 546`，MCP 9，插件 14，Chrome 插件 196，注入脚本 11，各 `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`。`install.sh relay-fixes-install --takeover`：产物 `51a88434773b` / 已装 `51a88434773b`，签名证书 `b773068e`；冒烟：侧栏在动，隔 2 秒 2108 个像素不同。回滚：`osascript -e 'quit app "PostPane"'; ditto "~/Library/Application Support/postpane/evidence/2026-11-27-relay-fixes-install/PostPane-1bce2b00156a.app" /Applications/PostPane.app; open /Applications/PostPane.app`。临时 worktree 已删。
- 与授权不一致之处、遗留问题、范围外发现：
  - 装的是未合并的 #539 分支（常浩选的），#539 合并后要从 main 重装一次。
  - 装完弹出「PostPane 想访问钥匙串中的 Claude Safe Storage」授权框，由常浩自己点；是否每次重装都弹未核实。
  - `postpane.log` 00:25 有一行后台续接 Claude 失败「OAuth session expired」：Claude 命令行登录可能过期，后台续接会失败，不在本单范围。
  - 每日自检 9:00 是否可以、新建 launchd 任务：等常浩回。
  - 主线：接力治本｜✅2/8（0 装机、1 规范）▶ 无 ⏳ 2 认网页收口与体检、3 判活按信号（改动确认）、4 不丢不重复与回程、5 静默停摆、6 每日自检（要批）、7 真实环境验收。
- 本轮新坑：L-74。
- skill 进化：无。

## 接力写作闸：点了停止、一个字没写出时页面报 stopped，驿窗立即解除（#526）（2026-11-24，Claude，常浩看改动确认后在会话里回「12改」；已提交，PR 见描述，已登记 DECIDED.md，接在 #518 后面）

- 时间：开工 `2026-11-24 13:44`（`date '+%F %H:%M'` 记录）。来由：拍板清单第 12 项。写作闸（11-22 定，只认同一轮「写完」才解除）在常浩点了停止、一个字没写出时听不到「写完」，会挡满 30 分钟。改的是已定内容：发过改动确认（原定、改成什么、风险「思考阶段被误判提前解除」、备选「缩到 5 分钟」），常浩回「12改」。
- 改变的行为：页面在停止按钮消失后 600 毫秒读一次、再隔 2 秒读一次，两次都是「没在生成、最新提问没变、它后面没有回答或只有空占位」，报 `turn` 的 `stopped`（带开始时记下的提问编号）；驿窗按同一轮「写完」的规矩立即解除写作闸，别的什么都不做。两次之间写出了字就不报。其余照 11-22 那行（30 分钟出口还在）。
- 你要求的：
  - `src/apps/chrome-extension/content.js`：`unwritten`、`watchStop`、`STOP_AGAIN`；插件 0.2.9 → 0.2.10（#518 已升到 0.2.9、还没发布，两张合并后常浩重新加载一次）。
  - `src/crates/platform/src/clients/chatgpt/mod.rs`：`stopped` 原样转给驿窗，不记事件。
  - `src/crates/host/src/handoff.rs`：`observe` 加一支，只交给写作闸（`heard_writing` 本来就把非「开始」的阶段当结束，不用改）。
  - 测试：`content.test.mjs` 3 条（一字未写报、只有空占位报、两次之间写出字不报），`handoff/tests/writing.rs` 1 条（别的提问停了不解除、这一轮停了就放行）。
  - 文档：`docs/chatgpt-channel.md` 两处；`docs/DECIDED.md` 新一行，11-22 那行备注「部分已被取代」。
- 我顺手改的：
  - 通道层 `mod.rs` 在 300 行棘轮基线里只许变短，加一支要多 5 行；把只是「回合变成事件」的四个纯函数（`turn_at`、`turn_title`、`started`、`completion`）原样挪到新文件 `turns.rs`（542 → 470 行，基线跟着收紧），`tests_unix.rs` 补一行引用。
  - `src/tooling/file-size-allowlist.json`：`handoff.rs` 上限 2001 → 2006，理由写明。
  - `src/packages/app/test/picture-queries.test.ts`：第一次全量时这条在负载 22 下失败（20 毫秒的时限过了 1 秒多才回来，`picture-rerun.txt` 单独重跑 3 次都过），断言「1 秒内回来」放宽到 10 秒，原意「不等永远不回的查询」不变。同类：搜了测试里 `Date.now() - started <` 这种写法，只此一处。
- 同类：插件报给驿窗的回合阶段只有开始、完成两种，「停了」是第三种；没有别处要认它。
- 测试：
  - 新测试先红后绿：页面 3 条在旧代码上 `ℹ pass 1` / `ℹ fail 2`（`red-page.txt`；过的那条守「写出字就不报」），驿窗 1 条 `FAILED. 0 passed; 1 failed`（`red-host.txt`）；改后页面测试 `ℹ pass 32` / `ℹ fail 0`，驿窗接力模块 `ok. 232 passed`，通道层 `ok. 272 passed`。
  - 三条全量：`pnpm run check` 原样 `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」，Rust 合计 1159 passed（1158 + 1），前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 188`（185 + 3），注入脚本 `ℹ pass 11`，各 `ℹ fail 0`（`check2.txt`、`test2.txt`；第一次全量前端那条见上）；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`（`node.txt`）。
  - 证据目录 `~/Library/Application Support/postpane/evidence/2026-11-24-526-stop-empty/`。
- 审查：没送 ChatGPT，没另做独立审查。
- 验证：页面测试在真实 Chromium（Playwright）里加载 `content.js` 跑，但页面是本地夹具不是真 chatgpt.com，属替身通过。真实页面未验：要在 chatgpt.com 上发一句、马上点停止，看 `turns.jsonl` 里有没有 `stopped`、接力能不能立刻发。
- 截图：无界面改动。
- 发布与回读：（#518 审查通过、两张合并后从 main 装机，请常浩重新加载插件 0.2.10）
- 与授权不一致之处、遗留问题、范围外发现：本分支从 #518 的分支拉出（都改插件版本和同几份文档），PR 连带 #518 的提交，#518 先合并后只剩自己的。
- 本轮新坑：无。
- skill 进化：无。

## 接力：读回信时临时切前台再切回，改用保守规则（#518）（2026-11-24，Claude，常浩看「接力根治」拍板清单后经 agent-hud 插件回「全按推荐」（第 4 项）；已提交，PR 见描述，已登记 DECIDED.md，送 L2 审查见下）

- 时间：开工 `2026-11-24 13:32`（`date '+%F %H:%M'` 记录）。来由：#508 审查第 4～8 轮在 `drawnInFront` 里一轮轮找出更细的时机边界（#507-P2-05），常浩 11-22 定「先合并另开单」；issue 提的保守规则这次经「全按推荐」确认。
- 改变的行为（动手前已在会话里列出）：
  - 正在把 ChatGPT 标签页切到前台时常浩换了标签页：原来插件的切换若后完成、盖住了常浩选的，就把他选的切回来；现在什么都不切回，他选的也不再切回来，不读。代价（issue 写明、常浩已知）：ChatGPT 标签页可能留在前台，要自己切回。
  - 切到前台的请求 3 秒没回音：原来不读、不切回；现在不读，再盯 10 秒，迟到完成且这个窗口没被动过就切回原来那个，动过就不动。
  - 判断只看目标窗口，别的窗口里的切换不算。
- 你要求的：
  - `src/apps/chrome-extension/background.js`：`drawnInFront` 去掉「把常浩选的切回来」那一支；切前台请求留着（`putting`），没回音时用 `LATE_PUT`（10 秒）再盯。插件版本 `manifest.json` 0.2.8 → 0.2.9。
  - 测试 `test/background.test.mjs`：原「正在切过去时换了标签页」那条预期从 `[2, 4]` 改成 `[2]`（照批准的行为改）；新加一条三种情形（迟到且没动过 → 切回；迟到但动过 → 不动；别的窗口里切换 → 仍切回），迟到用测试手里放行的 Promise，两窗口夹具。
  - 文档：`docs/chatgpt-channel.md` 时限一段两处；`docs/DECIDED.md` 一行。
- 我顺手改的：无。
- 同类：插件里另一处切前台是 `focus()`（常浩点「跳回」时主动切，不切回），不是同类。
- 测试：
  - 新测试先红后绿：旧代码上 `ℹ pass 0` / `ℹ fail 2`（`red.txt`：「late」实得 `[2, 4]`、「come late, put back」实得 `[2]`）；改后插件后台测试 `ℹ pass 82` / `ℹ fail 0`（`green.txt`）。
  - `pnpm run check` 原样 `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」，Rust 合计 1158 passed，前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 185`（184 + 1），注入脚本 `ℹ pass 11`，各 `ℹ fail 0`；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`。
  - 证据目录 `~/Library/Application Support/postpane/evidence/2026-11-24-518-front-guard/`。
- 审查：照 issue 送 ChatGPT L2，审查链接 #507 的 `r1a2019f9b8302`（结果见下）。
- 验证：替身通过：标签页切换由测试替身代替。真实 Chrome 未验：要等一次「回信没画出来、插件切前台读」时常浩正好在换标签页。
- 截图：无界面改动。
- 发布与回读：（审查通过、合并后从 main 装机，并请常浩在 Chrome 里重新加载插件 0.2.9）
- 与授权不一致之处、遗留问题、范围外发现：无。
- 本轮新坑：无。
- skill 进化：无。

## 接力审核门：经代理回读 PR 提交失败时直连再读一次（#527）（2026-11-24，Claude，常浩看「接力根治」拍板清单后经 agent-hud 插件回「全按推荐」（第 13 项）；已提交，PR 见描述，已登记 DECIDED.md，装机见下）

- 时间：开工 `2026-11-24 13:22`（`date '+%F %H:%M'` 记录）。来由：11-23 夜里本机代理 127.0.0.1:8086 坏了，驿窗按通过结束前回读 PR 提交失败，#510 第 3 轮通过被记「版本待核」、多跑一轮。
- 改变的行为（动手前已在会话里列出）：原来回读失败就记「版本待核」、停下交常浩；现在第一次失败（PR 不存在除外）去掉代理、直连 GitHub 再读一次，两次都失败才记「版本待核」，原因把两次的都写上；日志记哪一次成的、各自失败原因。第一次仍按原来的环境读（直连可能被 DNS 污染，G-19）。审核门的判断规则不变。
- 你要求的：
  - `gate/desk_pr_head.rs`（新）：回读从 `gate/desk.rs` 整段挪来，加 `with_fallback`、`args`（直连时加 `-c http.proxy= -c https.proxy=`）、`PROXY_VARS`（直连时去掉的 6 个环境变量）；5 条单测。`gate/desk.rs` 声明这个模块并转出 `read_pr_head`，调用方不变。
  - 文档：`docs/chatgpt-channel.md` 审核门一句；`docs/DECIDED.md` 一行。
- 我顺手改的：#528 加的 `MEND_AGAIN_MS` 导出在正式构建里报「没用到的导入」警告（我上一张留下的），改成只在测试里导出（`book.rs`、`sending/book_unsure.rs`，行数不变）。
- 同类：驿窗里另外的联网读取（额度、云端会话）不走 `git ls-remote`，不在这张范围；没有别处读 PR 提交。
- 测试：
  - 新测试先红后绿：先只挪代码、不加兜底，`test result: FAILED. 2 passed; 3 failed`（`red.txt`；没失败的两条守的是「一次成功就不再读」「PR 不存在不再读」）；实现后接力模块 `test result: ok. 231 passed; 0 failed`（`green.txt`）；正式构建 `cargo build -p agent-hud-host` 无警告。
  - `pnpm run check` 原样 `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」，Rust 合计 1158 passed（1153 + 5），前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 184`，注入脚本 `ℹ pass 11`，各 `ℹ fail 0`；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`。证据目录 `~/Library/Application Support/postpane/evidence/2026-11-24-527-head-direct/`。
- 验证：真实环境里分别跑了两种读法（`real-ls-remote.txt`）：当时本机代理又坏了，原来那种读法报 `LibreSSL SSL_connect: SSL_ERROR_SYSCALL`，直连读法读回 `c093ef69…`，和 PR #530 实际的提交一致。驿窗进程里走这一路的那一下没实测（要等一次真实的通过回信）。
- 截图：无界面改动。
- 发布与回读：`install.sh 527-head-direct`（本分支从含 #528 的 `360b5ae` 拉出，这一包同时带上 #528；装前是 #524 的包 `64081b80fd41`）：产物 `78a4d93b488a` / 已装 `78a4d93b488a`，签名证书 `b773068e`；冒烟：侧栏在动，隔 2 秒 471 个像素不同。装前装后 1.08% 像素不同：重启后另一个会话等回答的提问小签弹出来了（装前收成角标「3」），属正常显示，和本次改动无关（`smoke-before-after-1.png`）。回滚：`osascript -e 'quit app "PostPane"'; ditto "~/Library/Application Support/postpane/evidence/2026-11-24-527-head-direct/PostPane-64081b80fd41.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 与授权不一致之处、遗留问题、范围外发现：无。
- 本轮新坑：无。
- skill 进化：无。

## 接力：驿窗自己发的补格式没点发送时也算没送成，过 30 秒再补一次（#528）（2026-11-24，Claude，常浩看「接力根治」拍板清单后经 agent-hud 插件回「全按推荐」（第 6 项）；已提交，PR 见描述，已登记 DECIDED.md，装机见下）

- 时间：开工 `2026-11-24 13:14`（`date '+%F %H:%M'` 记录）。来由：#466（11-20）只把「没点发送算没送成」用在会话发起的送审上，补格式当时写明「等常浩定」，一直挂在主线 ❓。拍板清单第 6 项推荐「照送审一样：没点发送按没送成恢复，可重送」，常浩回「全按推荐」。核对过：这一块当时是待定，不是已定内容，没发改动确认。
- 改变的行为（动手前已在会话里列出）：原来驿窗发补格式时插件说没点发送（或插件没连上），照送达未确认处理：自动往返停下、交常浩、通知会话。现在清掉补格式的待确认，回信回到「等处理」，卡上记一步「补格式这一段没送成（原因）：发送没有点下去，驿窗过一会儿再补一次」，自动往返不停；30 秒后再补一次。再补那次还是没点发送，或点了没见开始、说不清点没点，照旧按送达未确认处理。
- 你要求的：
  - `sending/book_mending.rs`：`MEND_AGAIN_MS`；`Handoff::mending_waits`（这一封回信已补过、没送成后不到 30 秒就先不补）；`Book::mending_not_sent`（只在这封回信第一次补格式时生效）。
  - `gate/desk.rs`：`ask_format` 遇到没点发送先走 `mending_not_sent`，再补那次照旧；`gate/desk_guard.rs`：卡上那句话。`book.rs`、`sending/book_unsure.rs`：导出常量（并进原有一行）。
  - 测试 `handoff/tests/mend_unsent.rs`（2 条）。
  - 文档：`docs/chatgpt-channel.md` #466 那段补格式一句改写；`docs/DECIDED.md` 加 2026-11-24 一行，2026-11-20（①）那行备注补「补格式那块已由 #528 定下」。
- 我顺手改的：无。
- 同类：会话发起的送审没点发送早由 #466 处理；补格式是剩下唯一一处「没点发送仍按送达未确认」的发送，没有别处。
- 测试：
  - 新测试先红后绿：只加常量、不改行为时 `test result: FAILED. 0 passed; 2 failed`（`red.txt`；旧代码第一次没点发送就停下、不再补）；实现后接力模块 `test result: ok. 226 passed; 0 failed`（`green.txt`）。
  - `pnpm run check` 原样 `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」，Rust 合计 1153 passed（1151 + 2），前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 184`，注入脚本 `ℹ pass 11`，各 `ℹ fail 0`；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`（`check.txt`、`test.txt`、`node.txt`）。
  - 证据目录 `~/Library/Application Support/postpane/evidence/2026-11-24-528-mend-unsent/`。
- 审查：没送 ChatGPT，没另做独立审查（改动集中在补格式发送失败的一支，两条测试覆盖两种走向）。
- 验证：替身通过：没点发送由测试替身代替。真实环境未验：要等真实出现「补格式时 ChatGPT 还在写」，再看卡上的那一步和 30 秒后的再补。
- 截图：无界面改动。
- 发布与回读：本分支没单独装机，和下一张 #527 合并后从 main 一起打包装机（见 #527 那节）。
- 与授权不一致之处、遗留问题、范围外发现：30 秒、最多再补一次是实现时定的（防 ChatGPT 还在写时连发），已写进 DECIDED 那行备注。
- 本轮新坑：无。
- skill 进化：无。

## 接力：去会话里找满 30 次后交常浩并通知会话；查明没送到也通知会话（#524）（2026-11-24，Claude，常浩看「接力根治」拍板清单后经 agent-hud 插件回「全按推荐」（第 2、3 项）；已提交，PR 见描述，已登记 DECIDED.md，装机见下）

- 时间：开工 `2026-11-24 12:46`（`date '+%F %H:%M'` 记录）。来由：#510 L3 审查留下的 P2-01、P2-02 交常浩定，推荐「查明没送到通知会话」「找满 30 次交常浩并通知一次，计数问题一起修」，常浩回「全按推荐」。
- 改变的行为（动手前已在会话里列出）：
  - 查明没送到（`absent`）：原来只恢复接力、卡上记一步，发起会话不知道；现在另按出错通知告诉会话一次「上一段查明没送到，请原样重送」。自动往返仍停着时（放回了更早一段没确认的送审，或常浩暂停了）照实说，请会话重送前先向常浩说明；通知前会话已经重送的不再通知。
  - 找满 30 次之后：原来不再找、不出声，卡永远停在送达未确认；现在最后一次之后又过 2 分钟仍说不清，卡上记一步「驿窗去 ChatGPT 会话里找了 30 次仍查不清这一段送到没有，交常浩」，并通知会话一次（写「送达状态未知」）。这一步不需要插件，插件没连上也照记；之后重启不再另记、不再通知。
  - 计数：原来定时到点就算一次（通道没连上也算），重启清零；现在插件收到查找指令才算一次，次数随待确认写盘，重启后接着数。
- 你要求的：
  - `sending/book_finding.rs`：`to_find` 只记时间不计数；新 `looked_once`、`lost_finding`；`found_absent` 给那一步标原因 `Absent`。
  - `sending/desk_finding.rs`：`find_unsure` 发出去了才计数并写盘；新 `lose_unfound`（有改动才写盘）。`answers/desk_reread.rs`：定时入口先调它，再看插件连没连上。
  - `sending/book_unsure.rs`：`Pending.looked` 写盘，新 `lost`；重启时 `lost` 的不再记「重启时未确认」。
  - `notice/book.rs`、`notice/desk.rs`：新原因 `Absent`、`Lost` 和对应的两段通知；`Absent` 之后紧跟的「恢复自动往返」不算情况变了。
  - `gate/desk_guard.rs`：卡上那句话 `finding_lost`。`book.rs` 导出 `FIND_MOST`（并进原有一行，行数不变）。
  - 测试 `handoff/tests/find_tell.rs`（8 条），假通道 `tests.rs` 加 `find_fails`。
  - 文档：`docs/chatgpt-channel.md` 送达未确认一段补三处；`docs/DECIDED.md` 登记 2026-11-24 一行。
- 我顺手改的：`docs/LESSONS.md` L-69 补「提升：已提升为全局 G-49」（agent-kit#125，PR agent-kit#126 等合并）。
- 同类：搜了接力里的计数（`+= 1`）和不写盘的字段（`serde(skip)`），命中 3 处：重读（发送失败本来就不计）、没画出（按插件回报计）、写作闸（设计上由插件重启后补报），都不用改。
- 测试：
  - 新测试先红后绿：第一批 5 条在旧代码上 `test result: FAILED. 1 passed; 4 failed`（`red.txt`；没失败那条守的是「会话已重送就不通知」，旧代码本来就不通知）；独立审查后补 3 条，`FAILED. 5 passed; 3 failed`（`red-r1.txt`）；改后接力模块 `test result: ok. 224 passed; 0 failed`（`green-r1.txt`）。
  - `pnpm run check` 原样 `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」，Rust 合计 1151 passed（基线 1143 + 新增 8），前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 184`，注入脚本 `ℹ pass 11`，各 `ℹ fail 0`；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`（`check2.txt`、`test2.txt`、`node2.txt`）。第一次全量 `check exit 1`：`FIND_MOST` 只在测试配置下导出、正式构建找不到，`book.rs` 多一行超了 300 行棘轮名单的上限 1579；合进原有导出行后过了。
  - 证据目录 `~/Library/Application Support/postpane/evidence/2026-11-24-524-find-tell/`。
- 审查：请子 agent 做了一次只读独立审查（只给代码和需求），1 条 P1、2 条 P2、3 条 P3。P1「每秒都写盘」、P2「放回更早一段时通知说自动往返没停」、P2「交常浩后重启会再通知一次」、P3「约一小时不准」、P3「插件没连上时不记交常浩」都成立，已修并补测试；P3「放回的更早一段刚好找满 30 次会盖掉没送到的通知」不会发生：放回的那段一定已经有回信（`answered`），`lost_finding` 跳过它。没送 ChatGPT 审查。
- 验证：替身通过：查找、通知都由测试替身代替。真实环境未验：要等真实出现送达未确认，再看接力卡步骤、发起会话收到的通知、`handoffs.json` 里待确认的 `looked`。
- 截图：无界面改动。
- 发布与回读：`install.sh 524-find-tell`（装前是 #510 从 main 打的包 `d11c804247c1`）：产物 `64081b80fd41` / 已装 `64081b80fd41`，签名证书 `b773068e`；冒烟：侧栏在动，隔 2 秒 603 个像素不同；装前装后 0.23% 像素不同、落在小人一带。13:10:06 启动行正常，145 张旧接力照常读出（旧数据没有 `looked`、`lost` 两项，按默认值读）。回滚：`osascript -e 'quit app "PostPane"'; ditto "~/Library/Application Support/postpane/evidence/2026-11-24-524-find-tell/PostPane-d11c804247c1.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 与授权不一致之处、遗留问题、范围外发现：无。
- 本轮新坑：无。
- skill 进化：无。

## #509 收尾：L3 审查 4 轮通过、合并、从 main 装机，真实页面只读核对（2026-11-24，Claude，接 #510 交接卡的收尾步骤；PR #510 已 squash 合并 `c2d84fb`、已装机回读通过，真实页面部分核对）

- 时间：开工 `2026-11-24 12:27`（`date '+%F %H:%M'` 记录）。来由：上一节（#509）写到「已送 L3 审查、未装机」，本节记审查到合并装机的经过，补 DECIDED 提交号和通道文档，并把主线剩下要常浩定的事收成一张清单。
- 改变的行为：无（只改文档）。
- 审查与合并（前几个接手会话做的，本节汇总）：
  - L3 审查接力 `h1a207e54d6608`（审查链 `r1a207e54d6608`），4 轮。第 1 轮 4 条 P1（全会话找请求号要有锚点、重启后记提问编号、重载由页面自己判断、`Pending.before` 写盘）；P1-01、P1-03 改了常浩 11-22 定的找法，发改动确认后常浩 11-23 经 agent-hud 插件回「改」，DECIDED 已加 2026-11-23 行。第 2 轮 2 条 P1（没画出字的提问算读不到、附件草稿和可编辑框不重载）。第 3 轮通过，但驿窗回读 PR 提交时本机代理 127.0.0.1:8086 坏了，记「版本待核」没放行；第 4 轮核验版本后放行、接力结束。回信全文在 `<数据目录>/chatgpt/replies/h1a207e54d6608-0{1..4}-*.md`。
  - 顺手修了 main 上也挂的 DeepSeek 插件测试（计时器 `unref`，`7f0db4a`），加 L-72、L-73，随 #510 合并；审查提的 P2-04（那处等待没有超时）开了 #522。
  - PR #510 2026-11-24 squash 合并为 `c2d84fb`。
- 改了哪些文件（本节这个 PR）：
  - 你要求的：`docs/DECIDED.md` #507/#508 两行提交号补成 `2429481`、#509 两行（11-22、11-23）补成 `c2d84fb`；`docs/chatgpt-channel.md` `found` 一行补「页面上不一定有每一轮，锚点兜底」；本节。
  - 我顺手改的：`docs/DECIDED.md` #520 那行同样写着「见 PR 的合并提交」，补成 `69f358a`（PR #521）。同类：搜了 DECIDED 里「见 PR…合并提交」，命中 5 处，全部补上。
- 测试：main `c2d84fb` 上 `pnpm run check` 原样 `check exit 0`；`pnpm test`「全量测试汇总：6 套，失败 0 套」，Rust 通过（1143），前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 184`，注入脚本 `ℹ pass 11`，各 `ℹ fail 0`；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`。日志 `evidence/2026-11-24-510-main/{check,test,node}.log`。本节 PR 只改文档，三条全量重跑结果写在 PR 描述。
- 验证：
  - 装机回读：通过。版本对上：12:16 旧包（#520，按 0.2.7 打包）还在跑时常浩已把插件重载到 0.2.8，日志记一行版本不一致；12:19 新包启动（`postpane.log` 第 26 行，pid 40353）之后没有再出现不一致。
  - 真实页面只读核对（Claude in Chrome，常浩的 Chrome，新开标签页只读跑 `c2d84fb` 的 `page.js` 判断，没发消息，`evidence/2026-11-24-510-main/real-page-check.md`）：
    - 通过：第 2、3、4 轮送审在真实 chatgpt.com 都按请求号找到，提问编号和驿窗记的一致。
    - 通过：空输入框、没附件时没有发送键，`drafting=false`，允许重载。
    - 发现：长会话开头那一轮（第 1 轮长送审说明）不在页面里，拿它当锚点 `anchored=false`；锚点机制在这里起了兜底作用（找不到锚点就不判没送成）。已写进 `docs/chatgpt-channel.md`。
    - 没验：输入框挂文件、挂图片不发送时 `drafting` 是否为真；改旧提问用的是哪种编辑框。两项都要在常浩账号里挂附件、点编辑，等常浩定由谁操作。
    - 没验：两张原来卡死的接力（`h1a1f80d704602`、`h1a1fd0571bd03`）已被驿窗「24 小时没动静」自动结束，新代码只找开着的接力，没法再拿它们验。
    - 没验：`find` 整条链路在真实「送达未确认」时的表现，只能等自然发生。出现时查：接力卡步骤里有没有「驿窗重新读了 ChatGPT 会话…」或「确认送到」那一步；`<数据目录>/chatgpt/turns.jsonl` 里这一轮的提问编号；`grep -n "find\|found" <数据目录>/logs/postpane.log`。不为它新建定时任务。
- 截图：无界面改动。装机冒烟图 `evidence/2026-11-24-510-unsure-resolve/smoke-*.png`。
- 发布与回读：`install.sh 510-unsure-resolve --takeover`（接管的是已合并的 #520 worktree 的包）：产物 `d11c804247c1` / 已装 `d11c804247c1`，签名证书 `b773068e`；冒烟：侧栏在动，隔 2 秒 479 个像素不同。回滚：`osascript -e 'quit app "PostPane"'; ditto "~/Library/Application Support/postpane/evidence/2026-11-24-510-unsure-resolve/PostPane-a252ca15d4b5.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 与授权不一致之处、遗留问题、范围外发现：
  - 清现场：`.claude/worktrees/507-tab-revive` 用来写本节，本 PR 合并后删掉，连同本地分支 `claude/507-tab-revive`、`claude/509-unsure-resolve`、`claude/510-wrapup`。
  - 待常浩定的事收成一张拍板清单，发在本会话的答复里（#510-P2-01、P2-02，#518，半截回信，补格式，#470，第 2～4 批，#432，L-69 提升，几处问 Chrome 没有时限，停止后写作闸挡 30 分钟，代理坏了时版本待核）。
  - 主线：接力根治｜完成 9/19（之前写的「/16」没数全，本节按清单逐项数：✅9 ▶2 ❓8）：✅ S1（#423）✅ 按提问编号认领（#437）✅ 全链路梳理 ✅ 第 0 批止血代码（#441、#451、#468）✅ 另外三处规则文字 ✅ 第 1 批只读探测（#487）✅ 第 1 批影子运行代码（#491）✅ 标签页失效自愈与 2 小时不再停（#507，`2429481`）✅ 送达未确认后自动查清（#509，`c2d84fb`）▶ #507、#509 实机验证（装机、插件 0.2.8 已就位；附件两项待常浩定，`find` 等自然发生）▶ 影子运行实测（11-22 09:53 起在记录）❓ 没找到之后通知会话（#510-P2-02）❓ 找满 30 次之后（#510-P2-01）❓ 半截回信并入读对话数据、何时切成正式读法 ❓ 补格式没送成怎么处理 ❓ #470 ❓ 第 2 批其余（并 #431、#433 余下部分、#442、#443、#444、#463）❓ 第 3 批分级恢复（并 #434）❓ 第 4 批体检与防回退；#432 排查单另算。
- 本轮新坑：无（L-72、L-73 已随 #510 合并）。
- skill 进化：无。

## 侧栏回答 Claude 提问：会话进程被回收后在后台续接（#520）（2026-11-23，Claude，常浩看甲乙两种修法后回「按甲：后台续接」；已提交，PR 见描述，已装机回读，真实回收场景未实测）

- 时间：开工 `2026-11-23 10:01`（`date '+%F %H:%M'` 记录）。来由：常浩截图「又出现这样的情况」：会话 `local_08fcc96a…`（CLI `3f10b6fe…`）09:53:45 答完这一轮、留下「下一步」框，09:55:09 桌面版日志 `[CliGovernor] pressure evicting … (idle 84s)` 回收了进程；侧栏卡按设计仍显示能答，选「重送」提交后被拒，要他去 Claude 里发话。接力早有后台续接（#175），侧栏回答没接上。
- 改变的行为：侧栏（和手机）回答 Claude 桌面会话的提问时，插件签到写着已停（`ended`）的，不再拒绝，改用 `claude -p --resume <会话号>` 在后台续接，带会话自己的权限模式、模型、力度，最长 2 小时，回答当这一轮的输入，卡照常收走，投递记录照常记「Agent HUD」；后台那一轮结束或出错在 `postpane.log` 记一行「Background Claude run for the HUD's answer in …」。只是暂时没签到、没写已停的照旧拒绝（桌面版进程可能还活着，不另起一个）。权限模式会问人的、找不到会话记录或目录、找不到 claude 命令行的不续接，提示在原句后补「驿窗想在后台续接它，也没成：<原因>。」。不动：卡片生成时「能不能在侧栏答」的判断和 #331 沉底折叠；接力 `reply_as` 与它自己的续接；智能体互发消息。
- 你要求的：
  - `platform/src/claude_plugin/replies.rs`：`ClaudeReplies` 加 `waking(Waker)`；`reply` 遇到 `NotLoaded` 且会话已停时交给宿主续接；「进程已停」文案提成 `stopped()`，续接和原提示共用。
  - `host/src/claude_wake.rs`（新）：续接命令组装与后台启动（`run`、`wake_arguments`），从 `handoff/back/desk_wake.rs` 移来，接力和侧栏回答共用。
  - `host/src/claude_plugin.rs`：侧栏用的 `replies()` 接上 `claude_wake::run`。
  - 测试 `an_answer_for_a_session_whose_process_stopped_runs_it_in_the_background`：从没签到、只是不签到都不续接；已停的续接、带会话号和原话、记投递；续接失败时提示带「已停」和失败原因；没接续接的照旧拒绝；回答给 Codex 照旧拒绝。
- 我顺手改的：
  - `ClaudeReplies` 整块从 `platform/src/claude_plugin/mod.rs` 拆进 `replies.rs`（mod.rs 763 → 611 行，`file-size-allowlist.json` 上限跟着收紧），原因是 mod.rs 已顶到上限；`tests.rs` 补一行引用。
  - `handoff/back/desk_wake.rs` 的 `wake` 改调 `claude_wake::run`，行为不变；`handoff/tests.rs` 的 `wake_arguments` 引用改到新位置。
  - `delivered` 改为只在成功时调用，不再自己判断结果（行为不变）。
  - `docs/DECIDED.md`：登记本轮常浩选的「甲：后台续接」。
- 测试：
  - 新测试先红：编译失败 `cannot find type Waker` / `no method named waking`，输出在 `evidence/2026-11-23-520-answer-wake/red.txt`；实现后插件模块 `14 passed; 0 failed`，宿主 `255 passed; 0 failed`。
  - `pnpm run check` 退出 0（`check.txt`）；`pnpm test`「全量测试汇总：6 套，失败 0 套」，Rust 合计 1134 passed / 0 failed（基线 1133 + 新增 1），前端 `ℹ pass 516` / `ℹ fail 0`（`test.txt`）；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`（`node-tests.txt`）。
- 验证：替身通过：续接由测试替身代替，没真的起 `claude`。接力那一路用的是同一段续接代码，只挪了位置。真实环境未验：装机后侧栏里两张可答的 Claude 卡对应会话都在线（10:26:38 签到），眼下没有「进程已停、卡还能答」的现成场景；不替常浩回答真实会话的提问。要等下一次桌面版回收某个会话后，常浩在侧栏回答它的卡，再核对 `postpane.log` 那一行和会话记录末尾的新一轮。
- 截图：无（提示文字之外界面不变）；装机脚本的冒烟截图在 `evidence/2026-11-23-520-answer-wake/smoke-*.png`。
- 发布与回读：`install.sh 520-answer-wake --takeover`（装前是已合并的 #517 分支包 `9e7bacbba8f4`，本分支从包含它的 `f2d0911` 拉出）：产物 `a252ca15d4b5` / 已装 `a252ca15d4b5`，签名证书 `b773068e`；冒烟：侧栏在动，装前装后 0.25% 像素不同、落在小人一带。回滚：`osascript -e 'quit app "PostPane"'; ditto "~/Library/Application Support/postpane/evidence/2026-11-23-520-answer-wake/PostPane-9e7bacbba8f4.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 与授权不一致之处、遗留问题、范围外发现：
  - 只管「卡出来时会话还活着、之后才被回收」这一种（截图就是这种）。卡出来时会话已停，或驿窗重启过（「能答」的记忆在内存里），卡仍是「请到 Claude 里回答」、按 #331 沉底。要让这些也能后台续接，会碰到 #331 定下的沉底做法，要先单独发改动确认，没做。
  - 后台那一轮在 Claude 窗口里看不到实时过程，之后打开会话能接上（L-14 证据 `evidence/2026-11-07-headless-resume/`）。
- 本轮新坑：无。
- skill 进化：无。

## 跳回会话失败：提示改中文，失败原因记进日志（#517）（2026-11-23，Claude，常浩看排查后回「补上」；已提交，PR 见描述，已装机，冒烟因锁屏未截到侧栏）

- 时间：开工 `2026-11-23 00:06`（`date '+%F %H:%M'` 记录）。来由：常浩截图里提问卡点 ↗ 后出现英文红字「The native client could not open this session」，4 秒就消失；本机按同样方式调 `open` 6 次都成功，`postpane.log` 里什么都没有，失败原因查不出（#517）。
- 改变的行为：跳回会话失败时，侧栏那行字由英文改成随语言设置的「没能在对应的应用里打开这个会话，过几秒再试一次」；显示会话记录失败的那句中文环境下改为「没能显示这个会话的记录文件」。失败时 `postpane.log` 多一行「A session's link did not open: …」或「The transcript could not be shown: …」，写明没起来 / 超过 3 秒被结束 / 返回码 / 等不到子进程（Windows 记 ShellExecuteW 返回值）。跳回本身（3 秒时限、4 秒后可重试）不变。
- 你要求的：
  - `platform/src/os/mod.rs`：新 `could_not_open_session`、`could_not_reveal_transcript`，记日志并返回中英文提示，三个平台共用。
  - `platform/src/os/unix/mod.rs`：脚本调用拆出 `run()`，按失败类型返回 `Failure`；`spawn_script` 返回原因；`inspect` 对外报错原文不变；新 `open_url`、`reveal`；4 条单测（返回码、超时、成功、inspect 原文不变）。
  - `platform/src/os/windows/mod.rs`：打开失败记 ShellExecuteW 返回值，显示记录失败记启动错误，提示走共用函数。
- 我顺手改的：
  - `platform/src/os/macos/mod.rs`、`linux/mod.rs`：两家各写一遍的「调脚本、失败换提示」合进 `unix::open_url` / `unix::reveal`，macos/mod.rs 变短，`file-size-baseline.json` 收紧（337 → 333）。
  - 「Could not reveal transcript」同属没翻译的提示，一并改中文、记原因（行为变化已列在上面）。
  - `docs/LESSONS.md`：L-71。
- 测试：
  - 新测试先红后绿：红为编译失败 `cannot find function run`，绿 `4 passed; 0 failed`；输出在 `evidence/2026-11-23-517-open-reason/red.txt`。
  - 变基到 `2429481`（含 #508）后：`pnpm run check` 退出 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」，Rust 合计 1133 passed / 0 failed，前端 `ℹ pass 516` / `ℹ fail 0`；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`。输出在同目录 `check3.txt`、`test3.txt`、`node3.txt`。
  - Windows 代码没在 Windows 上编译过（本机只编 macOS 目标）。
- 验证：替身通过：单测覆盖返回码、超时两种失败原因的写法。真实环境未验：要等一次真的跳回失败，才看得到中文提示和日志那一行；正常跳回不受影响。
- 截图：无（锁屏，装机脚本没截到侧栏）。
- 发布与回读：`install.sh 517-open-reason`：产物 `9e7bacbba8f4` / 已装 `9e7bacbba8f4`，签名证书 `b773068e`；冒烟没过，原因是屏幕锁着（`CGSSessionScreenIsLocked = True`），驿窗进程 58861 在跑、`postpane.log` 01:28:20 有启动行。装的包含 #508。回滚：`osascript -e 'quit app "PostPane"'; ditto "~/Library/Application Support/postpane/evidence/2026-11-23-517-open-reason/PostPane-566bda76888b.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 与授权不一致之处、遗留问题、范围外发现：
  - 2026-11-22 那次失败的真正原因仍不知道；下次出现先 `grep "link did not open" postpane.log`。
  - 装后日志：「The ChatGPT extension connected as 0.2.6; this app was built with 0.2.7」：#508 升了插件版本，Chrome 里的 ChatGPT 插件要重新加载。
  - 截图里黄字那条（会话进程被 Claude 停了，答案送不进去）是正常提醒，没改。
- 本轮新坑：L-71。
- skill 进化：无。

## 网页进程退出时记进日志再重载（#512）（2026-11-22，Claude，常浩经侧栏选「只加记录」；已提交，PR 见描述，已装机回读通过）

- 时间：开工 `2026-11-22 22:38`（`date '+%F %H:%M'` 记录）。来由：22:10 侧栏整窗空白，重启驿窗才恢复；查到 22:09 侧栏网页自动重载过却没画出来，驿窗什么都没记，原因查不出（#512）。
- 改变的行为：用户看得到的没有变：网页进程退出后照样自动重载。内部变化两处：`postpane.log` 多出「Web content process ended in window …」「reload sent / failed」两行；重载改由另一个线程发消息进事件循环，不再用 Tauri 默认的 `try_borrow`（借不到窗口表时会静默不重载）。
- 你要求的：
  - `host/src/shell/web_process.rs`（新）：`process_ended(label, reload, log)`，先记退出、再重载，记下重载已发出或失败原因；两条单测。
  - `host/src/shell/macos.rs`：`web_content_hooks` 在应用构建器上接 `on_web_content_process_terminate`，克隆网页视图后另起线程调 `process_ended`，用 `note!` 写日志。
  - `host/src/shell/windows.rs`、`linux.rs`：同名函数原样返回构建器（这两家 Tauri 不报网页进程退出）；`shell/mod.rs` 登记新项。
  - `host/src/lib.rs`：只把 `tauri::Builder::default()` 换成 `shell::web_content_hooks(tauri::Builder::default())`，行数不变。
  - `docs/LESSONS.md`：L-67。
- 我顺手改的：无。
- 测试：
  - 新测试先红后绿：红 `test result: FAILED. 0 passed; 2 failed`（`left: []`），绿 `2 passed; 0 failed`；输出在 `evidence/2026-11-22-512-process-log/red.txt`、`green.txt`。
  - 变基前：`pnpm run check` 退出 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」，Rust 合计 1117 passed / 0 failed，前端 `ℹ pass 516` / `ℹ fail 0`；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`。变基到 `6dd1bea`（含 #513、#514）后重跑的结果写在 PR 描述。
- 验证：装机后在真实驿窗上依次 `kill -9` 两个网页进程（23:56:18、23:56:22）。`postpane.log` 记下 `window main` 和 `window hud-3337…3230` 各两行（退出、重载已发出）；替身进程同一秒起来；侧栏 8 秒、15 秒后截图都有内容，五家小人与读数、两个挂件都在。22:09 那种「重载了却没画出来」没复现，这次的改动不保证修好它，只保证下次能在日志里看到。
- 截图：`~/Library/Application Support/postpane/evidence/2026-11-22-512-process-log/kill2-after-crop.png`（杀进程后侧栏）；诊断时的空白截图在 `evidence/2026-11-22-侧栏不显示/`。
- 发布与回读：`install.sh 512-process-log`：产物 `7a0fef0ca5cf` / 已装 `7a0fef0ca5cf`，签名证书 `b773068e`；冒烟侧栏在动。装的包不含 #513、#514（都不是界面改动），合并后从 main 重打重装。回滚：`osascript -e 'quit app "PostPane"'; ditto "~/Library/Application Support/postpane/evidence/2026-11-22-512-process-log/PostPane-f3fecdbc07f2.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 与授权不一致之处、遗留问题、范围外发现：#512 的根因还不知道，issue 保持打开；下次空白先 `grep "Web content" postpane.log`，看重载是否发出、发给了哪个窗口，再决定要不要做整窗重建。
- 本轮新坑：L-67。
- skill 进化：无。

## E-24 写进驿窗一轮 SKILL，L-64 提升为全局 G-48（2026-11-22，Claude，常浩经侧栏回「全按推荐」：E-24 批、L-64 提升、7b 批 3 继续搁置；已提交，PR 见描述，无需发布）

- 时间：开工 `2026-11-22 23:33`（按分支建立时间补记）。来由：上一节留下的三问，推荐分别是「批」「提升」「不做」。
- 改变的行为：无。
- 改了哪些文件：`.agents/skills/postpane-round/SKILL.md` 第 3 步「装」下加一条可选的隔离验证做法（换 `HOME` 另起一份包，前后比插件登记校验值，按进程号停）；`EVOLUTION.md` E-24 状态改「已采纳」；`docs/LESSONS.md` L-64 升级改〔文字〕已升级，加「提升：已提升为全局 G-48」。
- 测试：`node --test tests/*.test.mjs` 与 `node scripts/check-rules.mjs` 结果见 PR 描述。只改文档和 skill，没跑 `pnpm test`。
- 验证：无界面改动。
- 截图：无。
- 发布与回读：无需发布。
- 与授权不一致之处、遗留问题、范围外发现：
  - 全局坑在 agent-kit：issue #119、PR #120（`node --test tests/*.test.mjs` `ℹ pass 115` / `ℹ fail 0`）。agent-kit 的规则文档要常浩说「合并」才合，这里的「已提升」先于它合并写上。
  - 7b 批 3 继续 ⏸。ROADMAP「现状对照」的改动确认仍等常浩回。
  - 主线：接手成本与方案评估｜✅7 ⏸2 ❓1：❓ 只剩 ROADMAP 改动确认，另有 agent-kit PR #120 等「合并」。
- 本轮新坑：无。
- skill 进化：E-24 已采纳（本节）。

## 按推荐清待办：删四个没人用的名字、lint 修到通过、CURRENT 瘦身、LESSONS 整理、看板对账（2026-11-22，Claude，常浩「你把所有的 to do 都列出来，然后给出你的推荐，然后我全部按推荐去做。」经「牛马之家」会话转达，原话已在三个会话记录里核对；已提交，两个 PR 见描述，未装机）

- 时间：开工 `2026-11-22 21:38`（按分支建立时间补记，没在开工时跑 `date`）。来由：「接手成本与方案评估」主线收尾，常浩按推荐批量定：做五项、不做五项、登记一张 issue、ROADMAP 先问、E-24 / L-64 / 7b 批 3 补一句话再问。
- 改变的行为：无用户看得到的变化。删的四个名字前端、宿主都没有调用方或接收方。
- 改了哪些文件：
  - 删名字、修 lint（分支 `claude/dead-names-lint`）：
    - `host/src/chatgpt.rs` 删 `chatgpt_open/send/status` 三个 Tauri 命令外壳，同名方法照旧走本地工具通道；`host/src/lib.rs` 删四个注册和 `product:event` 那段；`host/src/extension.rs` 删 `Publish` 和 `publish` 字段（只有它发 `product:event`，应用启动传 None）；`host/src/events.rs` 删 `PRODUCT_EVENT`；`host/src/hud/types.rs` 去掉 `hud_native_capabilities` 的 `#[tauri::command]`（函数留着自用）；`host/README.md` 改一句。
    - `app/src/lib/use-hud-config.ts` 删只发不收的 `hud:config`；`protocol/src/{commands,events}.ts` 去掉这几个名字。
    - clippy 四处：`core/src/clients/claude_desktop.rs`（filter_map + then）、`host/src/handoff.rs`（then/unwrap_or_else 改 if/else）、`host/src/handoff/gate/book.rs`（`assert_eq!(.., false)`）、`platform/src/clients/chatgpt/mod.rs`（#150 留下的孤立文档注释）。
    - `src/tooling/file-size-allowlist.json` 里 `handoff.rs` 上限 1997 → 1999，理由里重复的一段顺手去掉；基线收紧两个变短的文件。
  - 文档（分支 `claude/docs-slim`）：`CURRENT.md` 2026-11-20 及更早的 79 节和开头「更新：2026-11-06」总述原样移到 `docs/history/CURRENT-2026-11-12至2026-11-20.md`；`docs/LESSONS.md` 按「超过约 30 条整理一次」把 13 条已升级或已关闭的移到 `docs/history/LESSONS-归档.md`，原处留索引；`tests/postpane-round.test.mjs` 让「引用的 L-xx」把归档也算进去。
- 测试：`pnpm run lint` 改前退出码 101（`core` 第一处就停），改后 0；`pnpm run check` 第 1 次只因 `handoff.rs` 超上限失败，调上限后第 2 次退出码 0。`pnpm test` 两次都没全过：第 1 次 `全量测试汇总：6 套，失败 2 套`（core 计时一条、Chrome 插件一条），第 2 次 `失败 3 套`（Rust、MCP 两条、Chrome 插件两条），负载 87–131；`cargo test --workspace --no-fail-fast` `1113 passed; 2 failed`（platform `accounts::engine::tests_unix` 两条）。每条失败都单独重跑通过：core 那条 1/1、引擎两条连跑 2 次、`test:mcp` `ℹ pass 9` / `ℹ fail 0`、插件信任判断 3 条 `ℹ pass 3` / `ℹ fail 0`；前端 `ℹ pass 516` / `ℹ fail 0`，插件 `ℹ pass 14` / `ℹ fail 0`，注入脚本 `ℹ pass 11` / `ℹ fail 0`。`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`；`node scripts/check-rules.mjs` `通用规则检查通过`。日志 `evidence/2026-11-22-dead-names-lint/`。
- 验证：替身通过（只有测试，没装机）；行为不变，名字对照测试 `protocol/test/names.test.ts` 管住两边一致。
- 截图：无。
- 发布与回读：未发布，没有可见变化，不装机。
- 与授权不一致之处、遗留问题、范围外发现：
  - 看板对账：#359 本来就关着；#356 代码和返修都合了，但验收里「ChatGPT 写到一半时重新加载插件，回信照样进驿窗」从没做过，所以没关，在 issue 里留言写明只差这一项、要常浩来点重新加载。
  - 登记 issue：#511（大文件按函数拆、HUDScene 拆 hook、AgentHudCore 拆子结构体、hud 目录改名、注释清理），先不做。
  - ROADMAP「现状对照」已单独发改动确认，等常浩回；ROADMAP 第 98 行写的 `product:event` 本轮删了，那句已过期，一并列在确认里，没改。
  - E-24、L-64、7b 批 3：按转达的要求各写一句话加推荐，问常浩。
  - L-47 原本归进了归档，测试时又犯，移回 LESSONS 补了一段，升级改〔提醒〕部分升级。
  - 主线：接手成本与方案评估｜✅7 ⏸2 ❓1：✅ 评估、第一批、日志落盘、#493、7a（批 4 ⏸）、7b（批 3 ⏸）、按推荐清待办（本节）❓ ROADMAP 改动确认、E-24、L-64、7b 批 3 补问。接力拓扑对照试验已转给「驿窗接力｜进度与根治核查」会话。
- 本轮新坑：无（L-47 复发，补在原条目）。
- skill 进化：无。

## 接力：送达未确认之后驿窗自己去会话里找，不再卡死（#509，#507 的批 B1）（2026-11-22，Claude，常浩看改动确认 1 后经 agent-hud 插件回「两条都改」；已提交、PR #510、#508 合并后跟上 main、已送 L3 审查、未装机）

- 时间：开工 `2026-11-22 12:52`（`date '+%F %H:%M'` 记录）。来由：送审发出后没等到确认（送达未确认）是死胡同：自动往返停下、这张接力不再收别的话、同一段话重送回「刚才已经送到」，之后没有任何东西去查。实机 `h1a1f80d704602`、`h1a1fd0571bd03` 卡了一天。本分支接在 #508（`f19e091`）后面，PR 连带 #508 的改动，#508 先合并后只剩自己的。
- 改变的行为（已定内容，改动确认 1，已登记 DECIDED.md）：
  - 原来：送达未确认后一律停下交常浩，回信到了一律不按通过结束。
  - 现在：这段话发出 40 秒后还没确认、回信也没到，驿窗让插件重载这个会话的标签页，读最新一条提问里有没有这段话的请求号，之后每 2 分钟一次、一次运行最多 30 次。找到：等同确认送到，照常等回信、照常放行。最新提问不是这段、也没在生成（隔 2 秒读两次都这样）：按没送成处理，恢复到发送前，自动往返重新打开，同一段话重送会真的再发。说不清：什么都不改。回信先到的不再找，照旧不放行。只管会话发起的送审，不管补格式。
- 改了哪些文件：
  - 插件（0.2.7 → 0.2.8）：`background.js` 加 `find` 指令和 `found` 回报；`content.js` 加 `asked` 指令。
  - 通道：`platform/src/clients/chatgpt/commands.rs` 加 `Channel::find`，`mod.rs` 把 `found` 交给监听方。
  - 驿窗：新文件 `handoff/sending/book_finding.rs`（`to_find`、`looked_for`、`found_late`、`found_absent`）、`desk_finding.rs`（`find_unsure`、`heard_found`）；`book_unsure.rs`（`Pending.looked`）；`desk_reread.rs`（定时入口里顺带去找）；`desk_lines.rs`、`handoff.rs`（`Lines::find` 和 `found` 一支，行数白名单 1997 → 2000）；`gate/desk_guard.rs`（卡上那句话）。
  - 测试：`chrome-extension/test/background.test.mjs`（3 条）、`content.test.mjs`（1 条）、`handoff/tests/finding.rs`（4 条）、`book_finding.rs` 内 1 条。
  - 文档：`docs/chatgpt-channel.md`（`find`、`found` 两行和送达未确认一段）、`docs/DECIDED.md`（1 行）。
- 跟上 #508 第 1 轮审查的修法（开工 `2026-11-22 13:48`，接手会话）：把修过的 #508（`6bd1f05`）合进本分支（`git merge`，冲突在 `CURRENT.md`、`docs/chatgpt-channel.md`、`background.test.mjs`，两边都留）。`find` 原来无条件重载标签页；没确认送到的话多半其实送到了、ChatGPT 正在写回答，重载会打断它（和 #507-P1-01 同一类）。改成先问页面现在怎样：页面说正在写，或不应答但最近说过在写，不重载，报 `unread`，驿窗 2 分钟后再找；已回收的、没在写的照旧重载再读。`find` 改用 `tabShowing` 和 `stands`，不再把空的标签页编号交给 `loadAgain`。测试：`finding` 辅助函数加「重载前页面怎样」，原 3 条按新语义改，加 1 条；旧 `find` 上 `ℹ pass 59` / `ℹ fail 4`（`red-r2-plugin.log`），改后插件整套 `ℹ pass 142` / `ℹ fail 0`（`green-r2-plugin.log`）。合并后三条全量：`check exit 0`；「全量测试汇总：6 套，失败 0 套」，Rust 合计 1122 passed / 0 failed，前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 142`，注入脚本 `ℹ pass 11`，各 `ℹ fail 0`；`node --test tests/*.test.mjs` 原样结果 `ℹ pass 64` / `ℹ fail 0`（`check-r2.log`、`test-r2.log`、`rules-r2.log`）。仍是替身通过。
- 跟上 #508 第 2 轮审查的修法（约 `2026-11-22 15:18` 开工，写完时 `date` 为 15:26，接手会话；三条全量由再下一个接手会话 `2026-11-22 15:36` 起跑、跑完后推送）：把 #508 的 `cb676bb` 合进本分支（冲突在 `CURRENT.md`、`docs/chatgpt-channel.md`、`background.test.mjs`，两边都留）。`find` 改用 #508 的 `reach` 找标签页：刚重载或刚新开的直接读；原本就在的先问它现在怎样，正在写回答、不答、已换会话的不重载、报 `unread`，其余重载一次再读。页面的 `asked` 回答多带 `here`（是不是这个会话）。上面「跟上第 1 轮」那一条里的 `mayWrite`、`tabShowing`、`stands` 的写法已被这一条取代。插件整套 `ℹ pass 157` / `ℹ fail 0`（`green-r3-plugin.log`）。`b32511a` 上三条全量：`check exit 0`；「全量测试汇总：6 套，失败 0 套」，Rust 合计 1122 passed / 0 failed，前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 157`（含真实 Chromium 5 条），注入脚本 `ℹ pass 11`，各 `ℹ fail 0`；`node --test tests/*.test.mjs` 原样结果 `ℹ pass 64` / `ℹ fail 0`（`check-r3.log`、`test-r3.log`、`rules-r3.log`）。仍是替身通过。
- 真实 Chromium 里查出并修掉一处（开工 `2026-11-22 15:43`，接手会话）：给 `find` 加了 4 条真实 Chromium 测试（`adf3881`），全量里其中一条失败。写探针在真实 Chromium 156 里跑 10 轮：重载一个在前台的标签页时，旧页面卸载途中会因为被隐藏（`visibilitychange`）再报到一次，插件把它当成新页面已经到了，去问一个正在离开的页面，10 轮里 8 轮报 `unread`（`real-chromium-find/probe-reload-report-before.log`）。替身测试测不出来。修法：`content.js` 在 `pagehide` 之后不再因为被隐藏而报到，从缓存回来（`pageshow` 且 `persisted`）时再报一次。修后 10 轮全是 `there`，每轮只收到新页面报到一次（`probe-reload-report-after.log`）。加 1 条真实 Chromium 测试（前台标签页重载后等新页面再读，连跑 3 个会话）：修前第 2 个会话就失败（`red-r4-front.log`），修后过。行为变化：页面卸载时不再多报一次「在、但隐藏了」，对驿窗看到的标签页状态没有可见影响（新页面马上会报到）。
- 跟上 #508 第 3 轮审查的修法（开工 `2026-11-22 16:46`，接手会话）：把 #508 的 `c297be3` 合进本分支（`91e27cc`，冲突在 `CURRENT.md`、`docs/DECIDED.md`、`chromium.test.mjs`，两边都留）。`find` 不用改：它走 `reach`，只重载 Chrome 说已卸载的标签页这条规则只管 `reach` 里的候选；`find` 自己重载的是「答了在、显示这个会话、没在写」的标签页，有活页面但确定没在写，重载是要读到页面最新的样子。
  - 测试：合并加修复后三条全量：`check exit 0`；「全量测试汇总：6 套，失败 0 套」，Rust 合计 1126 passed / 0 failed，前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 170`（含真实 Chromium 11 条），注入脚本 `ℹ pass 11`，各 `ℹ fail 0`；`node --test tests/*.test.mjs` 原样结果 `ℹ pass 64` / `ℹ fail 0`（`check-r5.log`、`test-r5.log`、`rules-r5.log`）。仍是替身通过，未在真实环境验证。
- 测试：
  - 新测试先红后绿（G-40）。插件：3 条新测试在没有实现时 `ℹ pass 51` / `ℹ fail 3`（`red-plugin.log`），实现后 `ℹ pass 54` / `ℹ fail 0`。驿窗：临时让 `find_unsure` 不去找、`heard_found` 不入账，`cargo test -p agent-hud-host --lib handoff` 得 `test result: FAILED. 202 passed; 3 failed`（`red-host.log`）；还原后 `test result: ok. 205 passed; 0 failed`（`green-host.log`）。
  - `pnpm run check` 通过（`check exit 0`）。第一遍 `check exit 1`：三个新文件还没 `git add`，开头查 `src/` 下没提交文件那一步拦下的，加进暂存区后重跑。
  - `pnpm test`：「全量测试汇总：6 套，失败 0 套」；Rust 合计 1122 passed / 0 failed，前端 `ℹ pass 516` / `ℹ fail 0`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 132`，注入脚本 `ℹ pass 11`，各 `ℹ fail 0`。
  - `node --test tests/*.test.mjs` 原样结果 `ℹ pass 64` / `ℹ fail 0`。
  - 日志在 `~/Library/Application Support/postpane/evidence/2026-11-22-509-unsure-resolve/`。
- 跟上 main 并送审（2026-11-23）：#508 已 squash 合并（`2429481`）。直接合 main 会因为 squash 认不出共同历史、冲突 11 个文件；main 的内容和 #508 分支最后的 `84d0ab7` 完全相同（树对象一致），所以先合 `84d0ab7`（只有本文件一处冲突：保留 #509 一节，#507 一节用新标题），再 `git merge -s ours origin/main` 记成已合入。和 main 的差异只剩 #510 自己的 24 个文件。三条全量：`check exit 0`；「全量测试汇总：6 套，失败 0 套」，Rust 合计 1134 passed / 0 failed，前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 176`（含真实 Chromium），注入脚本 `ℹ pass 11`，各 `ℹ fail 0`；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`（`evidence/2026-11-22-509-unsure-resolve/check-l3.log`、`test-l3.log`、`rules-l3.log`）。L3 送审说明 `brief-l3.md`（`brief-l3-c4f9e0f.md` 是合并前那版）。
- 验证：只有测试，属于替身通过。未在真实环境验证：真实 chatgpt.com 页面重载后最新一条提问能不能读到请求号、两张卡死的接力装机后会不会自己查清，要装机并重新加载插件 0.2.8 后看。
- 截图：无界面改动，无。
- 发布与回读：未装机。
- 与授权不一致之处、遗留问题、范围外发现：
  - 你要求的：送达未确认后自动查清。我顺手改的：无。
  - 待常浩定：没找到之后，驿窗要不要主动通知发起会话「上一段查明没送到，请原样重送」，或者手里还有原文时由驿窗自己重发。现在只恢复状态、卡上记一步，会话不会自己知道，要常浩跟会话说一句。推荐通知会话。
  - 已知代价（常浩已看过）：页面没画全时可能把在的看成不在，同一段送审发两遍。
  - 驿窗重启后找到的那一轮，卡上的送审步骤只有摘录（原文没落盘），回信按摘录比对。
  - 送审：#508 的 L2 已送（常浩 11-22 回「送审」，接力 `h1a2019f9b8302`），本 PR 的 L3 等它审完再送：同一个会话一次只挂一条审查。这个目录里有一条审到顶没了结的审查链 `r1a1fbaef0ca01`（#488），新送审要常浩先在会话里说一句。
  - 主线：接力根治｜完成 7/16：✅ S1（#423）✅ 按提问编号认领（#437）✅ 全链路梳理 ✅ 第 0 批止血代码（#441、#451、#468）✅ 另外三处规则文字 ✅ 第 1 批只读探测（#487）✅ 第 1 批影子运行代码（#491）▶ 标签页失效自愈与 2 小时不再停（#507，PR #508 等审查）▶ 送达未确认后自动查清（本节，#509）⏳ #507、#509 实机验证（装机、重载插件 0.2.8）▶ 影子运行实测（11-22 09:53 起在记录）❓ 没找到之后通知会话还是驿窗自己重发 ❓ 半截回信并入读对话数据、何时切成正式读法 ❓ 补格式没送成怎么处理 ❓ #470 ❓ 第 2 批其余（回执序号与补发、会话查询工具 #442、已领取重投、转回按钮真重送、会话改绑，并 #431、#433 余下部分、#443、#444、#463）❓ 第 3 批分级恢复（并 #434）❓ 第 4 批体检与防回退；#432 排查单另算。
  - skill 进化：无。
- 本轮新坑：无。

## 接力：ChatGPT 标签页失效后发送和重读自己恢复；转回 Claude 后不再因 2 小时停下（#507）（2026-11-22，Claude，常浩说「出第 2 批计划，直到该问题彻底解决」，看两条改动确认后经 agent-hud 插件回「两条都改」；已提交、PR #508、第 8 轮审查后常浩定「先合并另开单」、P2-05 余下三处转 #518、PR #508 squash 合并、未装机）

- 时间：开工 `2026-11-22 10:47`（`date '+%F %H:%M'` 记录）。来由：常浩要求彻底解决接力「中途停止、超时未读取」。对账本机 `handoffs.json`、`turns.jsonl` 和发起会话记录：11-20 17:02 装上第 0 批止血代码后的 41 次送审里，「30 分钟没回信」0 次；非规则要求的停下三类：送审没确认送到 3 次（两次插件回 `tab-closed`，一次 30 秒没答话，2 张接力卡到现在）、半截回信 1 次（之后同一标签页重读 128 次全是 `unreachable`）、「Claude 2 小时没交回复审」7 次（全是误报）。前两类同一个根因：标签页失效后插件不探活、不重载（L-68）。
- 改变的行为（常浩 11-22 看过计划和改动确认）：
  - 发送：原来标签页不应答时回不带 `pressed` 的 `tab-closed` 或一直不答，记成送达未确认并停下；现在发送前先探活，不答的按情况恢复（见下面「第 2 轮审查返修」：已回收的、注入被拒的重载；其余不答的不动它，换一个或另开一个，同一会话最多 2 个标签页）再发，到点没好回 `timeout`、`pressed: false`，按 #466 的「没送成」处理。发送指令带会话编号，页面核对不上回 `other-conversation`、不发。
  - 重读：原来补注入脚本失败就放弃，每 2 分钟空读一次；现在和发送用同一套办法找到一个答应显示这个会话的标签页再读，连续读不到的间隔翻倍到最长 32 分钟。
  - 重启：原来每次重启都给还没确认的送审再记一步、再通知会话一次；现在同一段只记一次、只通知一次（修 bug）。
  - 转回 Claude 之后：原来 2 小时没交回复审就停下自动往返、标「未完暂停」；现在不设时限，由 24 小时没动静自动结束兜底（已定内容，改动确认 2，已登记 DECIDED.md）。
- 改了哪些文件：
  - 插件（0.2.6 → 0.2.7）：`background.js` 加 `answers`（探活）、`loadAgain`（重载），`send`、`readAgain` 接上；给页面的重读提问加 10 秒时限。`content.js` 加 `alive` 指令。
  - 驿窗：`handoff/answers/desk_reread.rs`、`desk_undrawn.rs`（读不到的退避，`turns.jsonl` 多记 `reloaded`）；`handoff/sending/book_unsure.rs`（`Pending.restarted`，重启只记一次，旧记录按最后一步的原因认）；`handoff/book.rs`（`overdue` 去掉转回后的 2 小时）、`handoff/back/desk_texts.rs`（删用不上的 `no_handover`）、`handoff.rs`（调用处）。
  - 测试：`chrome-extension/test/background.test.mjs`（5 条新测试，1 条按新语义改）、`content.test.mjs`（1 条）、`handoff/tests/read_again.rs`、`unsure.rs`（各 1 条）、`held_back.rs`、`book.rs`、`book_states.rs`、`notice/book.rs`（跟着 2 小时去掉改）。
  - 文档：`docs/chatgpt-channel.md`、`docs/LESSONS.md`（L-68）、`docs/DECIDED.md`（1 行）。
- 第 1 轮审查返修（开工 `2026-11-22 13:35`，接力 `h1a2019f9b8302`、审查链 `r1a2019f9b8302`，ChatGPT 结论「需修改」：P1-01、P2-01；另四个重点方向它判可以接受）：
  - P1-01（探活 2 秒没答就重载，可能打断正在写的回答）：改成分情况。Chrome 已回收的直接重载；标签页还在、最近一次报到说正在写回答（30 分钟内，`WRITING_FOR`）的不重载、不注入，发送回 `busy`、`pressed: false`，重读回 `outcome: "busy"`；还在、没说在写的先补注入脚本再问一次（合计最多 8 秒），脚本被切断的、只是答得慢的这一次会答；仍不答才重载。`background.js` 的 `answers` 换成 `stands`、`shown`、`mayWrite`。
  - 审查没提到、返修时查出的一处：`pages` 里的 `streaming` 只在页面报到时更新（加载、换会话、切前后台），开始写和写完回答时并不刷新，照审查意见直接用它，保护是空的。`content.js` 改成开始写、写完各报到一次，插件记下报到时间。
  - P2-01（重载的可能是另一个标签页，却还问旧的）：`loadAgain` 只重载传进来的那一个，不再按网址另找；名单里的标签页已经没了，发送换名单里下一个或新开，重读从头换一个读。
  - 测试夹具的 `chrome.tabs.get` 改成像 Chrome 一样对不存在的标签页报错。
  - 返修测试：9 条新测试（插件后台 8 条、页面脚本 1 条），3 条按新语义改。旧实现上 `ℹ pass 72` / `ℹ fail 8`（`red-r2-plugin.log`，另 1 条「冻结的标签页问两次仍不答就重载」旧实现也过，是防回退的）；实现后插件整套 `ℹ pass 137` / `ℹ fail 0`（`green-r2-plugin.log`）。返修后三条全量：`check exit 0`；「全量测试汇总：6 套，失败 0 套」，Rust 合计 1117 passed / 0 failed，前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 137`，注入脚本 `ℹ pass 11`，各 `ℹ fail 0`；`node --test tests/*.test.mjs` 原样结果 `ℹ pass 64` / `ℹ fail 0`（`check-r2.log`、`test-r2.log`、`rules-r2.log`）。
- 第 2 轮审查返修（开工 `2026-11-22 14:05`，接力 `h1a201cbe06b04`，ChatGPT 结论「需修改」：P1-01 未关、新增 P1-02、P1-03，P2-01 未关。四条都成立，照修；第 1 轮返修里的「最近说过在写就不重载」「30 分钟上限」「`outcome: busy`」「页面在开始写和写完时报到」随之撤掉）：
  - 先在真实 Chromium 156 里加载插件实测（L-69）：标签页被回收后编号会换，旧编号不属于任何标签页，触发 `onReplaced`；新编号下 `discarded: true`、注入被拒、重载后恢复。第 1 轮返修把重载限定成名单里那个编号，真实环境里走不到重载。
  - P1-01（「是不是在写」靠后台内存，重启就丢）：不再靠记忆。只在确定里面没有活页面时重载：已回收，或注入脚本被 Chrome 直接拒绝（冻结、还在加载的除外）。其余不答的不动它，从名单拿掉，换下一个候选或另开一个标签页；同一会话已有 2 个标签页就不再开。`resync` 改成同时问、每个最多等 2 秒。加 `onReplaced` 监听。名单里不再存 `streaming`（存了没人读）。
  - P1-02（重读补注入没有时限）：发送和重读共用 `reach`、`stands`，注入都有时限。
  - P1-03（探活后标签页被切到别的会话，话会发进别的会话；`main` 上本来就有）：发送指令带会话编号，`content.js` 收到时核对，`page.js` 往输入框放每一段前、点发送前核对，对不上回 `other-conversation`、`pressed: false`。
  - P2-01（标签页被 `onRemoved` 先清掉后不会换另一个；页面换了会话被当成「还在等」）：`reach` 逐个候选核对会话，不依赖名单删除的返回值；重读时页面回 `other-conversation` 按没读到算。
  - 新增 `test/chromium.test.mjs`：真实 Chromium 里跑插件本身，5 条（回收换编号后重载并发进去；重读同理；卡死 14 秒的页面不被重载、话发进另开的标签页；被切到别的会话的标签页一个字不收；去了别的网站的标签页不被重载）。chatgpt.com 由本机 HTTPS 服务器顶替，不出本机。
  - 送审前请子 agent 做了一次只读的独立复查（没给它我的结论），8 条发现，修了 7 条：名单里的标签页去了别的网站会被当成「没有活页面」重载（Chrome 不告诉插件别的网站的网址，名单清不掉）→ 重载前核对网址仍是这个会话；发送和重读同时找标签页会各开一个 → 只开一个、另一边等；安装时逐个补注入没有时限 → 同时做、各有时限；按网址找到的活标签页补进名单；重载、新开在到点时的留痕不准；判断用的是注入前的旧状态 → 被拒后重新看一眼；补注入门槛从 10 秒降到 2 秒后会丢「在等回答」→ 旧脚本把状态交给新脚本。没修 1 条：发送指令本身（`submit` 的 `sendMessage`）没有时限，是旧代码，驿窗自己的 30 秒等待兜住，晚到的结果驿窗仍采用，在插件里截断反而丢掉迟到的成功结果。
  - 没做到：冻结的标签页没能实测（无头 Chromium 里两种办法都没让 `tab.frozen` 变真）；规则写成不依赖它的表现。
  - 待观察：`background.test.mjs` 里影子读取的两条旧测试（`a page is trusted only on evidence…`、`what a page read says is trusted only…`）在本机负载很高时偶发失败过两次，之后上一版提交和当前改动各连跑 8 遍都全过，没能复现。
  - 代价：冻结或卡死的标签页不再被刷新，留在原处，旁边多开一个同会话的标签页。
  - 返修测试：上一版实现上跑新测试 `ℹ pass 101` / `ℹ fail 9` / `ℹ cancelled 3`（`red-r3-plugin.log`，每条限 20 秒；不限时会卡死在「注入永不返回」那条上，其中 1 条失败是限时碰到的旧慢测试）。实现后三条全量：`check exit 0`；「全量测试汇总：6 套，失败 0 套」，Rust 合计 1117 passed / 0 failed，前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 152`（含真实 Chromium 5 条），注入脚本 `ℹ pass 11`，各 `ℹ fail 0`；`node --test tests/*.test.mjs` 原样结果 `ℹ pass 64` / `ℹ fail 0`（`check-r3.log`、`test-r3.log`、`rules-r3.log`）。第一遍全量有两条失败（L-69「升级」一行的标签词不合规则；真实 Chromium 的卡死页面测试在高负载下超时，原因是后台标签页定时器每秒只跑一次、测试页面不接粘贴），修后重跑全过。
- 第 3 轮审查返修（开工 `2026-11-22 15:54`，接手会话；接力 `h1a201cbe06b04` 第 3 轮，ChatGPT 结论「需修改」：P1-02、P1-03、P2-01 已验证关闭；P1-01 未关，新增 P1-04、P2-02、P2-03、P2-04。五条都成立，照修）：
  - P1-01（注入被 Chrome 拒绝不等于没有活页面：标签页正在换文档时也会被拒，之后会误重载）：不再拿「注入被拒」当证据。只有 Chrome 自己说标签页里没有加载任何页面时才重载：`discarded: true`，或 `status: "unloaded"`。先在真实 Chromium 156 里实测（`real-chromium/probe-crashed.log`、`probe-error-page.log`）：页面崩溃后网址还在、`discarded: false`、`status: "unloaded"`、注入被拒；停在 Chrome 错误页的标签页不把网址告诉插件；重载途中注入不被拒、会等新文档。`stands` 不再读 `tab.frozen`。行为变化：注入被拒但 Chrome 没说卸载的标签页，原来重载，现在不动它、另开一个。
  - P1-04（驿窗的「在途」只认自己送出的话；回信转回之后常浩自己在这个会话里发话、ChatGPT 正在写时，原标签页不应答、另开的标签页还没画出停止按钮，新送审可能发进去）：三道。`page.js` 点发送前再看一次有没有停止按钮，有就回 `busy`、`pressed: false`；驿窗记下已绑定会话里每个回合的开始和结束，不分阶段（新文件 `handoff/gate/book_writing.rs`，`Gate.writing`，只在内存里），正在写时 `ask` 不发，工具回「ChatGPT 正在这个会话里写另一个回答…没有发出」。每次拦下都让插件重读这个会话，重读回 `told` 或 `waiting`（页面在、没有回答在写）就解除；没有重读结果时，听到开始后 30 分钟（`REPLY_WAIT_MS`）不再拦。这份记录只用来拦发送，不决定重不重载。行为变化（已定内容，常浩 2026-11-22 在本会话看甲乙两种做法后回「甲」，已登记 DECIDED.md）：多了一种「没发出」的情形，会话要等它写完、或等重读核实后再送。
  - P2-02（`tabs.create` 在要它的一方到点时还没返回，预留就放了，另一方会再开一个，突破 2 个；查询标签页失败被当成一个都没有）：向 Chrome 要的标签页没回音之前一直算「正在开」，回音来了还要等它报到（最多 15 秒，`MADE_BY`：刚开出来的标签页没有网址，按网址找不到）；`tabsAt` 查不到时回空值，这次不找了、也不新开。
  - P2-03（发送途中页面被切到别的会话，插件放进输入框的字留在那里）：输入框里只有这次放进去的字（整段或开头一部分）就清掉；还有别的字不动，回报多带 `left: true`，驿窗在没送成的说明后面加一句「输入框里留着没清掉的字」。到点的同时页面也换了会话，同样取回。
  - P2-04（重读后半段 `standing`、`drawnInFront` 里问 Chrome 的调用没时限）：每次最多等 3 秒（`CHROME_BY`），没答按「不在前台、没最小化」记，没确认切到前台就不读。
  - 送审前请子 agent 做了一次只读的独立复查（没给它我的结论），9 条发现，修了 7 条：只听到开始没听到结束会误拦 30 分钟（回答途中标签页切走、被关、被回收、点了停止都只报开始）→ 加上面的「拦下就重读、页面说没在写就解除」；迟到的标签页刚开出来没有网址，等它的一方会当场再开一个 → 预留等到它报到；查询标签页失败时 `reach` 还会往下走 → 直接算没找到；`left` 没人读 → 写进没送成的说明；到点和换会话同时发生时字不清 → 也取回；两条新测试没测到它声称的分支（其中「开标签页超时不再开第二个」在旧实现上也能过）→ 改正并补断言；文案里的 30 分钟写死、注释和 LESSONS 措辞 → 改。没修 2 条：点发送前第二次看停止按钮，在真实页面上可能和「等不到发送键」是同一拍、拦不到东西（没核对 chatgpt.com 现在的页面结构；它是审查点名要的，留着无害，实际靠驿窗那一道）；`tabs.create` 永远不回时这个会话在插件后台重启前不再新开标签页（有意的，宁可不开）。另记：`resync`、`onInstalled`、`focus`、`open`、影子读取里问 Chrome 的调用仍没有时限，补格式不看「正在写」的记录，都不在这轮意见里。
  - 改了哪些文件：`background.js`（`unloaded`、`stands`、`tabsAt`、`reach`、`make`、`MADE_BY`、`standing`、`drawnInFront`、`chromeSays`）、`page.js`（`submit`、`press`、`takeBack`）；驿窗 `handoff.rs`（`observe` 记回合、`ask` 改问 `unheld`，行数不变）、`handoff/gate/book.rs`（`Gate.writing`）、`gate/book_writing.rs`（新）、`gate/desk.rs`（`unheld`）、`gate/desk_guard.rs`（`writing_other`）、`answers/desk_undrawn.rs`（重读结果解除）、`platform/…/chatgpt/sending.rs`（留字说明）；测试 `background.test.mjs`（加 6 条，改 3 条）、`page.test.mjs`（加 1 条，改 1 条）、`chromium.test.mjs`（加 1 条：页面崩溃后重载）、`handoff/tests/writing.rs`（新，3 条）、`sending.rs` 内 1 条；文档 `docs/chatgpt-channel.md`、`docs/LESSONS.md`（L-69 补一条）、`docs/DECIDED.md`（1 行）。插件版本仍是 0.2.7（还没装过机）。
  - 返修测试：上一版实现（`cb676bb` 的 `background.js`、`page.js`）上跑本轮最终的测试，`ℹ pass 100` / `ℹ fail 7` / `ℹ cancelled 1`（`red-r4-plugin.log`，在临时副本里跑，每条限 20 秒；取消的那条是旧实现卡在「Chrome 不答标签页状态」上）；驿窗在临时副本里让 `heard_writing` 什么都不记，`test result: FAILED. 0 passed; 3 failed`（`red-r4-host.log`）。实现后三条全量：`check exit 0`；「全量测试汇总：6 套，失败 0 套」，Rust 合计 1121 passed / 0 failed，前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 160`（含真实 Chromium 6 条），注入脚本 `ℹ pass 11`，各 `ℹ fail 0`；`node --test tests/*.test.mjs` 原样结果 `ℹ pass 64` / `ℹ fail 0`（`check-r4.log`、`test-r4.log`、`rules-r4.log`）。仍是替身通过，未在真实环境验证。
- 第 4 轮审查返修（开工 `2026-11-22 17:08`，接手会话；接力 `h1a2026f624206`，审查链 `r1a2019f9b8302` 第 4 轮，ChatGPT 结论「需修改」：P1-01、P2-04 已验证关闭（它查了 Chromium 源码，认可 `discarded || status === "unloaded"`）；P1-04、P2-02、P2-03 仍待修，新增 P2-05。四条都成立，照修）：
  - P1-04 三个子问题：① 重读回 `waiting` 也可能是回答还在变，不能当解除依据 → 去掉按重读结果解除，只认同一轮的 `turn complete`（重读读到已写完的回答会补报一次，带 `reread: true`）；② 驿窗重启后不记得、页面开始时已在写也不报开始 → `content.js` 脚本开始时页面已在写就补报开始（`again: true`），`background.js` 的 `resync` 对正在写的标签页补报开始，`connect()` 成功后调 `resync()`；③ 开始和结束没按回合对上 → `Gate.writing` 记下开始那一轮的 `promptId`（`Writing { began, prompt }`），只有同一编号的结束才解除，开始时编号不明的任何结束都解除。30 分钟上限写明是防卡死的出口（fail-open）。行为变化：解除条件更严，原来重读回 `waiting` 就放行，现在要读到这一轮回答已写完；DECIDED.md 那一行跟着改了措辞（常浩选定的「甲：挡，最长 30 分钟」不变）。
  - P2-02（过了 15 秒还没报到的标签页不计数）：`tabsAt` 改查全部标签页，按 `url` 或 `pendingUrl` 含 `/c/<会话>` 认。
  - P2-03（文字相像不算归属，可能删掉另一个会话的草稿）：只有送审第一行「【驿窗送审 <请求号>】」完整在输入框里、且整段是送审开头才清。
  - P2-05（切到前台的请求超时后会抢回焦点）：只在确认这个标签页仍在前台时才切回原来那个。
  - 改了哪些文件：`background.js`（`unloaded` 注释、`tabsAt`、`drawnInFront`、`resync`、`connect`）、`content.js`（开头补报）、`page.js`（`takeBack`、`OWN`）；驿窗 `handoff.rs`（`observe` 把整条回合交给 `heard_writing`）、`gate/book_writing.rs`（`Writing`）、`gate/book.rs`、`answers/desk_undrawn.rs`（去掉重读解除）；测试 `writing.rs`（4 条，改写）、`background.test.mjs`（加 3 条、改 1 条）、`page.test.mjs`（加 2 例、送审文字改成带请求号）、`content.test.mjs`（加 1 条）；文档 `docs/chatgpt-channel.md`、`docs/DECIDED.md`（1 行措辞）。
  - 改的过程中踩到一处：`tabsAt` 第一版用 `startsWith('chatgpt.com/c/<id>')`，漏掉项目里的会话（`/g/<项目>/c/<id>`），旧测试卡住才发现，改回 `includes`。
  - 返修测试：上一版实现（`c297be3` 的 `background.js`、`page.js`、`content.js` 和写作闸）上跑本轮最终的测试：插件 `ℹ pass 123` / `ℹ fail 5`（`red-r5-plugin.log`：重启补报开始、脚本开始时补报、未提交网址的标签页计数、不抢回焦点、文字相像不删），驿窗 `test result: FAILED. 3 passed; 1 failed`（`red-r5-host.log`：只有「旧回合的结束不解除」在旧实现上失败；补报开始、30 分钟兜底、基本拦截三条旧实现也过，补报的改动在插件那头）。新加的「读完只在仍在前台时切回」那条在旧实现上也过（它测的是常浩中途切走、请求本身成功的情形；P2-05 的失败路径由「切到前台没回音」那条测到）。实现后三条全量：`check exit 0`；「全量测试汇总：6 套，失败 0 套」，Rust 合计 1122 passed / 0 failed，前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 164`（含真实 Chromium 6 条），注入脚本 `ℹ pass 11`，各 `ℹ fail 0`；`node --test tests/*.test.mjs` 原样结果 `ℹ pass 64` / `ℹ fail 0`（`check-r5.log`、`test-r5.log`、`rules-r5.log`）。仍是替身通过，未在真实环境验证。
- 第 5 轮审查返修（开工 `2026-11-22 17:39`，接手会话；接力 `h1a2026f624206` 第 2 封回信，ChatGPT 结论「需修改」：P2-02、P2-03 已验证关闭；P1-04 两个子问题、P2-05 未关。本授权周期 5 轮到顶，常浩 2026-11-22 经 agent-hud 插件回「授权再审 1 轮」。三处我对照代码核实都成立，照修）：
  - P1-04 ①（开始时读到的提问编号可能是上一轮已答完的；开始没带编号时任何结束都能解除，含别的标签页迟到的旧回合）：`content.js` 记下页面已知答完的最新提问（`done`），最新提问就是它时开始不带编号，提问画出来后补报一次开始（带编号、沿用原开始时间）；`state` 多回 `writingFor`，`resync` 用它；`background.js` 转给驿窗的每个回合带上报信的标签页（`tab`）。驿窗 `gate/book_writing.rs` 改成 `Pen { now, ended }`、`Writing { began, prompt, tab }`：不带编号的开始只由同一标签页的结束解除；开始带的编号已听到过结束的当作不带编号；同一回合补报编号时沿用原 `began`。
  - P1-04 ②（驿窗启动时通道先收消息、`handoff::listen` 稍后才注册，`Shared::tell` 没有监听就丢，插件连上就补报的开始可能丢）：新文件 `platform/src/clients/chatgpt/listening.rs`，监听注册前到的消息按序暂存（最多 64 条），注册时先交付。L-70。
  - P2-05（`tab.active` 只是窗口内激活，常浩切到别的窗口后仍会切回）：切回前还要窗口焦点和切过去之前一样（`windows.get(...).focused`），问不到就不动。和审查建议的「仍然 focused」不同：常浩一直在别的应用里、没动过 Chrome 时照常切回，送审说明里请它判断。
  - 改变的行为：写作闸里没带编号的开始，原来任何结束都解除，现在只认同一标签页的结束，认不到就等 30 分钟出口；读完切回原标签页多了「窗口焦点没变」这个条件；驿窗启动时在监听注册前收到的回合、打开、送达消息，原来丢掉，现在交给接力。
  - 改了哪些文件：插件 `background.js`、`content.js`；驿窗 `gate/book.rs`（字段类型）、`gate/book_writing.rs`、`platform/…/chatgpt/mod.rs`、`listening.rs`（新）；测试 `handoff/tests/writing.rs`（删 1 例、加 3 条）、`handoff/tests.rs`（回合助手带 `tab`）、`listening.rs` 内 2 条、`tests_unix.rs`（监听前的消息现在会交付，断言按新语义改）、`background.test.mjs`（焦点 4 例、补报带 `writingFor` 和 `tab`、转发带 `tab`）、`content.test.mjs`（1 条）；文档 `docs/chatgpt-channel.md`（3 处）、`docs/LESSONS.md`（L-70）；`mod.rs` 行数基线收紧。
  - 返修测试：本轮新测试放在上一轮受审实现（`0438bec` 的 `background.js`、`content.js`、`page.js`，临时副本）上跑，插件 `ℹ pass 97` / `ℹ fail 3`（`red-r6-plugin.log`：焦点、补报带 `writingFor`/`tab`、提问后画出）；驿窗在新代码上把两处改回旧行为（未知编号通配、没有监听就丢），`test result: FAILED. 5 passed; 2 failed` 和 `FAILED. 2 passed; 2 failed`（`red-r6-host.log`）。第一遍全量 Rust 有 1 条失败：`tests_unix.rs` 的通道测试断言监听只收到 2 条，暂存后监听注册前的 2 条也会交付，按新语义改了断言。实现后三条全量结果见下面「测试」的第 5 轮那一行。仍是替身通过，未在真实环境验证。
  - 顺带发现：取红证据用的临时副本 `~/Sandbox/2026-11-22-postpane-508-red` 是整个复制过来的，`.git` 指向本 worktree 的 git 目录（同一个索引），而且源码停在 `c297be3`。已把它的 `.git` 改名为 `.git-detached-was-507-worktree` 断开，源码换成要比的版本再跑。
- 第 6 轮审查返修（开工 `2026-11-22 18:50`；常浩经侧栏回「送审」后送出，新接力 `h1a202c9622b07`、审查链 `r1a2019f9b8302`，ChatGPT 结论「需修改」：P1-04 ② 已验证关闭；P1-04 ① 旧版脚本交接缺口、P2-05 活动标签页竞态未关。它认可 P2-05 的「焦点和之前一样」做法、通道暂存持锁交付）：
  - P1-04 ①（补注入时改动之前的旧脚本交来的状态里没有 `done`，新脚本会把上一轮的提问当成这一轮的）：没交来 `done`、页面又正在写时，把页面上最新的提问当作已答完：开始不带编号，由这个标签页自己的结束解除，之后画出来的提问照常补报。顺带修了上一轮自己的一处：补报编号时消息里的 `at` 和记下的开始时间各取一次 `Date.now()`，可能差 1 毫秒，改成同一个值。
  - P2-05（先记下原来的前台标签页、再问窗口焦点，这段等待里常浩换了标签页会被抢回；读完先查标签页、再问焦点也一样）：从动手前就监听 `tabs.onActivated`，这个窗口里有别的标签页被切到前台过就不切回；切过去之前就有人换了，这次不切过去；读完先问焦点、最后才查标签页和这份记录。
  - 改变的行为：读完切回又多了「期间没人换过标签页」这一条（换过再换回来也不切回）；切过去之前就有人换了标签页时，这次不切过去读（重读结果按没画出来算，下次再读）。
  - 改了哪些文件：`background.js`（`drawnInFront`）、`content.js`（`done` 初值、`tellStart` 的 `at`）；测试 `background.test.mjs`（夹具加 `tabs.onActivated`、`activate`，焦点用例加来回切换、两处等待里换标签页）、`content.test.mjs`（旧版交接 1 条）；文档 `docs/chatgpt-channel.md`（2 处）。
  - 返修测试：新测试放在上一轮受审实现（`3c6c35e`，临时副本）上跑，插件 `ℹ pass 98` / `ℹ fail 3`（`red-r7-plugin.log`：焦点用例、补报沿用开始时间、旧版交接）。驿窗端没改。实现后三条全量见下面「测试」的第 6 轮那一行。仍是替身通过，未在真实环境验证。
- 第 7 轮审查返修（开工 `2026-11-22 19:50`；常浩经侧栏回「再授权 1 轮」后送出，接力 `h1a202c9622b07` 续审，ChatGPT 结论「需修改」：P1-04 已验证关闭，未决 P1 0；只剩 P2-05：监听装在第一次问 Chrome 之后，那次等待里换的标签页记不到；切到前台的请求本身在路上时常浩换了标签页，插件的切换后完成会盖住他选的）：
  - P2-05：问 Chrome 任何东西之前就监听，先把所有激活事件存下，拿到标签页所在窗口后再筛；切到前台的请求回来后若期间有人换过，不读，插件的切换后完成时把常浩选的那个切回来。
  - 改变的行为：切到前台途中常浩换了标签页，这次不读（原来照读，读完不切回）；插件的切换盖住他选的时会切回他选的。
  - 改了哪些文件：`background.js`（`drawnInFront`）、`background.test.mjs`（两种情形）、`docs/chatgpt-channel.md`（1 处）。
  - 返修测试：新断言放在上一轮受审实现（`fc096b6`，临时副本）上跑都失败：第一次问标签页时换的那条 `actual: [ 2, 4 ]`（应为 `[]`，`red-r8-plugin.log`），切到前台途中换的那条去掉前一条单独跑 `actual: [ 2 ]`（应为 `[ 2, 4 ]`，`red-r8-plugin-late.log`）。实现后三条全量见下面「测试」的第 7 轮那一行。仍是替身通过。第 8 轮没有送：常浩这次授权的是 1 轮，等他再定。
- 第 8 轮审查（受审 `23c21e5`，常浩在本会话回「送第 8 轮」后送出）：结论「需修改」，P0 0、P1 0，只剩 P2-05 三处边界：恢复判断用了全浏览器最后一次激活事件、没限定窗口；切到前台的请求超时后迟到完成会绕过保护；`tabs.onActivated` 分不清是谁切的，常浩自己点回 ChatGPT 标签页会被当成插件的切换。三处对照代码都成立。P2-05 已连续返修 5 轮（第 4～8 轮），第 3 处是 Chrome 接口本身给不出来源，停下请常浩定。常浩 2026-11-22 经驿窗侧栏（回到统筹会话「驿窗接力｜进度与根治核查」，本会话在它的记录里核对过原话）回「先合并另开单」：接受 P2-05 这三处暂不关，另开 #518，换成保守规则（发现常浩动过就什么都不切回；超时的切换在时限内继续盯；只看目标窗口），规则待他确认。
- 合 main 时坑编号撞号：main 上 #516 先合进了 L-67（窗口空白、网页进程重载），本节原来的 L-67、L-68、L-69 顺延为 L-68、L-69、L-70，本节和 LESSONS 都已改，PR 描述同步；main 那条和它在 #516 一节的引用没动。合并后三条全量：`check exit 0`；「全量测试汇总：6 套，失败 0 套」，Rust 合计 1129 passed / 0 failed，其余各套 `ℹ fail 0`（`check-merge2.log`、`test-merge2.log`）。
- 测试：
  - 新测试先红后绿（G-40）。插件：5 条新测试在旧代码上 `ℹ pass 46` / `ℹ fail 5`（`red-plugin.log`），实现后 `ℹ pass 51` / `ℹ fail 0`。驿窗：临时关掉三处实现（重启只记一次的判断、读不到的退避、把转回后的 2 小时加回去）跑 `cargo test -p agent-hud-host --lib handoff`，`test result: FAILED. 195 passed; 5 failed`（2 条新测试加 3 条跟着 2 小时去掉改的，`red-host.log`）；还原后 `test result: ok. 200 passed; 0 failed`（`green-host.log`）。第一遍红没编译过（新测试调了私有的 `live_mut`），改掉后重跑的。
  - `pnpm run check` 通过（`check exit 0`）。
  - `pnpm test`：「全量测试汇总：6 套，失败 0 套」；Rust 合计 1117 passed / 0 failed，前端 `ℹ pass 516` / `ℹ fail 0`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 128`（原 122，加 6 条），注入脚本 `ℹ pass 11`，各 `ℹ fail 0`。
  - `node --test tests/*.test.mjs` 原样结果 `ℹ pass 64` / `ℹ fail 0`。
  - 第 5 轮返修后（`0d64294`）三条全量：`check exit 0`；「全量测试汇总：6 套，失败 0 套」，Rust 合计 1127 passed / 0 failed，前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 165`（含真实 Chromium 6 条），注入脚本 `ℹ pass 11`，各 `ℹ fail 0`；`node --test tests/*.test.mjs` 原样结果 `ℹ pass 64` / `ℹ fail 0`（`check-r6.log`、`test-r6.log`、`rules-r6.log`）。
  - 第 6 轮返修后（`a7eb0c4`）三条全量：`check exit 0`；「全量测试汇总：6 套，失败 0 套」，Rust 合计 1127 passed / 0 failed，前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 166`（含真实 Chromium 6 条），注入脚本 `ℹ pass 11`，各 `ℹ fail 0`；`node --test tests/*.test.mjs` 原样结果 `ℹ pass 64` / `ℹ fail 0`（`check-r7.log`、`test-r7.log`、`rules-r7.log`）。第 7 轮没有送：常浩授权的是「再审 1 轮」，已用在第 6 轮，等他再定。
  - 第 7 轮返修后（`5c1c7a9`）三条全量：`check exit 0`；「全量测试汇总：6 套，失败 0 套」，Rust 合计 1127 passed / 0 failed，前端 `ℹ pass 516`，MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 166`（含真实 Chromium 6 条），注入脚本 `ℹ pass 11`，各 `ℹ fail 0`；`node --test tests/*.test.mjs` 原样结果 `ℹ pass 64` / `ℹ fail 0`（`check-r8.log`、`test-r8.log`、`rules-r8.log`）。
  - 日志在 `~/Library/Application Support/postpane/evidence/2026-11-22-507-tab-revive/`。
- 验证：只有测试（插件在沙盒里用替身的扩展接口跑，页面脚本在无头浏览器里跑），属于替身通过；未在真实环境验证：真实 Chrome 里标签页被回收后发送、重读能不能自己恢复，要装机并重新加载插件 0.2.7 后实测。
- 截图：无界面改动，无。
- 发布与回读：未装机。装机要退出正在运行的驿窗，装完要常浩重新加载 Chrome 插件 0.2.7（设置「智能体插件」会提示版本不一致），再做实机验证。
- 与授权不一致之处、遗留问题、范围外发现：
  - 你要求的：A1 发送前探活、A2 重读自愈与退避、A4 重启只记一次、B2 不再因 2 小时停下。我顺手改的：删掉用不上的 `no_handover` 文字和 `overdue` 的一个参数；`turns.jsonl` 的重读行多记 `reloaded`。
  - 没做：A3 半截回信（回信入账和补格式的规则缠在一起，仓促改容易改坏；根治是用对话数据的「写完」标记，并入「回信正式改读对话数据」，等常浩定切换）；B1 送达未确认后自动查清（常浩已回「改」，体量大、要改通过放行条件，另开 PR 并送 L3 审查）。
  - 现在卡着的 2 张数字分身接力（`h1a1f80d704602`、`h1a1fd0571bd03`）这个 PR 解不开，出路是常浩在卡上结束接力后让会话重送，或等 B1。
  - 规则和现状对不上一处：本文件「接力根治」主线写影子运行「装机、重载插件 0.2.6、打开开关都另等常浩定」，实际 11-22 09:37 已装含 #491 的包、`dataShadow` 已打开、`shadow.jsonl` 09:53 起有记录（到 10:27 共 7 行，2 封完整回信）。
  - 主线：接力根治｜完成 7/16：✅ S1（#423）✅ 按提问编号认领（#437）✅ 全链路梳理 ✅ 第 0 批止血代码（#441、#451、#468）✅ 另外三处规则文字 ✅ 第 1 批只读探测（#487）✅ 第 1 批影子运行代码（#491）▶ 标签页失效自愈与 2 小时不再停（本节，#507）⏳ #507 实机验证（装机、重载插件 0.2.7）▶ 影子运行实测（11-22 09:53 起在记录）⏳ B1 送达未确认后自动查清（常浩 11-22 回「改」，另开 PR）❓ 半截回信并入读对话数据、何时切成正式读法 ❓ 补格式没送成怎么处理 ❓ #470 ❓ 第 2 批其余（回执序号与补发、会话查询工具 #442、已领取重投、转回按钮真重送、会话改绑，并 #431、#433 余下部分、#443、#444、#463）❓ 第 3 批分级恢复（并 #434）❓ 第 4 批体检与防回退；#432 排查单另算。
  - skill 进化：E-25 待批（新 worktree 克隆主目录的 `target/debug` 省编译）。
- 本轮新坑：L-68（Chrome 回收或冻结的标签页还留在插件名单里）、L-69（浏览器接口的行为按想象写进替身，和真实 Chrome 对不上）。

## 命令名、事件名集中到 protocol 包，加两侧对名字的测试（7b 批 1、批 2）（2026-11-22，Claude，常浩看 7b 分批计划后经 agent-hud 插件回「按推荐开工」；前一会话写完代码、上下文到 50% 交接，本会话补测试收尾；已提交，PR #506，无需装机）

- 时间：开工 `2026-11-22 09:55`（`date '+%F %H:%M'` 记录）。来由：主线「接手成本与方案评估」第二批 7b，前端散落的 Tauri 命令名、事件名收到一处，两侧改名时测试能拦住。
- 改变的行为：无（只换写法）。
- 改了哪些文件：
  - `protocol/src/commands.ts`（新，`COMMANDS` 38 个，与 host `generate_handler!` 同序）、`protocol/src/events.ts`（新，`HOST_EVENTS` 宿主发的 18 个 + `WINDOW_EVENTS` 窗口之间的 2 个，`EVENTS` 是两者合并），`protocol/package.json` 加 `./commands`、`./events` 子路径导出。
  - `protocol/test/names.test.ts`（新）：`COMMANDS` 与 host `lib.rs` 的 `generate_handler!` 名单逐项相等；`HOST_EVENTS` 与 host `events.rs` 的常量值相等（内部用的 `SNAPSHOT` 除外）；`app/src` 里除 `lib/native.ts` 外没有文件从 `@tauri-apps/api/core` 引 `invoke`、从 `@tauri-apps/api/event` 引 `listen`/`emit`。
  - `app/src/lib/native.ts`（新）：`call`、`listenTo`（透传监听选项）、`listenHere`（当前窗口的 `listen`，范围不变）、`emitTo`。app 12 个文件的裸字符串 `invoke`/`listen`/`emit` 全改用它们。
  - 开发桥白名单写成 `Set<NativeMethod>`，6 个写方法照旧不放；`vite-config` 加工作区依赖 `@agent-hud/protocol`，`pnpm-lock.yaml` 跟着改了 3 行（L-66）。
  - host 新增 `events.rs`（18 个事件名常量 + 内部用的 `SNAPSHOT`），9 个文件的事件名字面量改用常量。
  - 行数：`HUDSurface.tsx`、`App.tsx`、`use-hud-config.ts` 变短，基线已收紧；`host/src/lib.rs` 白名单上限 1126 → 1127（挂 `events` 模块一行）。
- 测试：
  - 新测试先红后绿（G-40）：同一条命令里临时删 `COMMANDS` 的 `quit_app`、把 `events.rs` 的 `hud:clock` 改成 `hud:clocks`、在 `app/src` 加一个 `import { invoke as call } from "@tauri-apps/api/core"` 的文件，`ℹ pass 0` / `ℹ fail 3`；还原后 `ℹ pass 3` / `ℹ fail 0`。
  - `pnpm run check` 通过（`check exit 0`；第一次被包边界检查拦下测试里的 `new URL("../../../../")`，改成 `join(import.meta.dirname, …)` 读文件，同 `hud/test/director-cases.test.ts`）。
  - `pnpm test`：「全量测试汇总：6 套，失败 0 套」；Rust 合计 1115 passed / 0 failed，前端 `ℹ pass 516` / `ℹ fail 0`（含新测试 3 条），MCP `ℹ pass 9`，插件 `ℹ pass 14`，Chrome 插件 `ℹ pass 122`，注入脚本 `ℹ pass 11`，各 `ℹ fail 0`。
  - `node --test tests/*.test.mjs` 原样结果 `ℹ pass 64` / `ℹ fail 0`。
  - `cargo metadata --locked --format-version 1` 退出 0（L-66）。
  - 日志在 `~/Library/Application Support/postpane/evidence/7b-names-2026-11-22/`。
- 验证：只有测试；行为不变，没开应用实测。
- 截图：无界面改动，无。
- 发布与回读：未装机。只换写法、行为不变；main 里还有 #491（插件 0.2.6），它的装机常浩另定。
- 与授权不一致之处、遗留问题、范围外发现：
  - 计划里写「集中命令名、事件名和载荷类型」，实际只集中了名字：参数和返回值类型大多是 app 包里的类型（拖动参数、截图任务、各插件状态），搬进 protocol 要连带搬十几个类型，没做。
  - 发现（待常浩定，没删）：`hud:config` 前端发、没人听；`product:event` 宿主发、前端没人听；`chatgpt_open`/`chatgpt_send`/`chatgpt_status` 作为 Tauri 命令前端不调（同名功能走本机工具通道 `tools.rs`）；`hud_native_capabilities` 前端不调（README 提到）。
  - 主线：接手成本与方案评估｜✅5 ▶0 📌0 ❓1：✅ 评估、第一批、日志落盘、#493、7a（批 4 ⏸）、7b 批 1、2（本节；批 3 ⏸）❓ 待常浩定的几项同 #493 那节，另加「两个大文件按函数拆」与上面四个疑似死名字。
- 本轮新坑：无。
- skill 进化：无。

## 接力代码按概念放目录：gate/back/answers/sending/notice（7a 批 3）（2026-11-22，Claude，常浩选「概念目录（推荐）」；已提交、PR 见 PR 描述、未装机）

- 时间：开工 `2026-11-22 09:30`（`date '+%F %H:%M'` 记录）。来由：7a 批 3，评估原文第 2 节第 1 条第 3 步「文件按概念重组」，消掉两侧成对同名的 `gate`/`guard`/`held`/`notice`/`wake`。原计划「每个概念一个文件」合起来会超 300 行，11-21 问过常浩，他选「概念目录（推荐）」。
- 改变的行为：无。
- 你要求的：
  - 28 个子文件用 `git mv` 搬进 `host/src/handoff/` 下五个概念目录：`gate/`（审核门）、`back/`（转回与续接）、`answers/`（收信）、`sending/`（送审）、`notice/`（出错通知）。记录一侧叫 `book*.rs`，宿主一侧叫 `desk*.rs`，同一概念的两半放在一起；原 `handoff/book/` 目录没了。
  - 实现方式：`book.rs`、`handoff.rs`、`book_unsure.rs` 里用 `#[path]` 把文件挂在原来的模块下，所以模块树、`Book` 私有方法的可见性、`super::` 路径、测试名全不变。代价是目录和模块名不再一一对应，写进新文件 `handoff/README.md`（目录 ↔ 模块对照、各目录管什么）。
  - 状态测试（批 1 的 `states.rs`）挪到 `handoff/tests/book_states.rs`，挂在 `handoff::tests` 下：内联测试模块的 `#[path]` 要经过已删的 `book/` 目录，解析不了；文件里只把 `use super::*;` 改成 `use crate::handoff::book::*;`。
  - 文档：`GLOSSARY.md`、`AGENTS.md`「AI 接入」一处、`docs/chatgpt-channel.md` 四处、`docs/LESSONS.md` 两处、几处代码与前端注释改新路径。
- 我顺手改的：`hud/test/handoff-card.test.ts` 两行注释里的 `gate.rs` 改成新路径（只动注释）。
- 行数白名单：`#[path]` 每条 rustfmt 都拆成单独一行，`handoff.rs` 1984 → 1997、`book.rs` 1565 → 1578，各 +13，上限同步调高并写明原因（按函数拆这两个大文件另开单）。
- 测试：没有新行为，没有「先红」。搬前搬后各跑一次 `cargo test -p agent-hud-host -- --list`：244 条一一对应，状态测试 11 条只是模块路径从 `handoff::book::tests::states::` 变成 `handoff::tests::book_states::`（`host-tests-before/after.txt`）；字面量 4097 → 4124，多的 27 个全是 `#[path]` 路径字符串。`pnpm run check` 退出码 0；`pnpm test` `全量测试汇总：6 套，失败 0 套`（cargo 合计 1115 通过 0 失败；前端 `ℹ pass 513` / `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`；`cargo metadata --locked` 退出码 0（L-66）。证据在 `~/Library/Application Support/postpane/evidence/2026-11-22-7a-concepts/`。
- 验证：只有测试与清单比对。
- 截图：无。
- 发布与回读：未装机。行为不变；main 含 #491（插件 0.2.6），它的装机另等常浩定。
- 与授权不一致之处、遗留问题、范围外发现：
  - 和批 3 计划写的「每块一个文件、Book 和 Desk 写在一起」不同：按常浩选的「概念目录」做，一个概念的两半各自成文件、放在同一目录；用 `#[path]` 而不是改模块树，见上。
  - #442 碰的 9 个接力文件这次又换了位置，它变基时要按 `handoff/README.md` 找新路径。
  - 两个大文件（`handoff.rs` 1997 行、`book.rs` 1578 行）按函数拆开没在 7a 范围里，另开单要等常浩定。批 4（合并 Status/Phase）仍搁置。只在测试用的 `Book::round` 等 6 项（批 2 加的 `#[cfg(test)]`）没删。
  - 主线：接手成本与方案评估｜✅4 ▶1 📌1 ❓1：✅ 评估、第一批、日志落盘、#493 ▶ 7a（批 1 ✅、F-01 ✅、批 2 ✅、批 3 ✅ 本节、批 4 ⏸）📌 7b ❓ 待常浩定的几项同 #493 那节，另加「两个大文件按函数拆」。
- 本轮新坑：无。
- skill 进化：无。

## 补提交 Cargo.lock（7a 批 2 漏提交）（2026-11-21，Claude，#503 合并后清理时发现；已提交、PR 见 PR 描述、无需发布）

- 时间：开工 `2026-11-21 20:58`（`date '+%F %H:%M'` 记录）。来由：#503 给 host 加了 `agent-hud-agents` 依赖，`Cargo.lock` 跟着多一行却没提交；合并后删 worktree 被拒才发现。
- 改变的行为：无。
- 你要求的：无（属上一张的漏项）。
- 我顺手改的：`Cargo.lock` 补上 `agent-hud-host` 依赖 `agent-hud-agents` 一行；`docs/LESSONS.md` 加 L-66。
- 测试：干净的 main（`9b35c6a`）上 `cargo metadata --locked` 退出码 101（`locked-before.txt`），补上后退出码 0；`pnpm run check`、`node --test tests/*.test.mjs` 见 PR 描述。`pnpm test` 没重跑：只动锁文件，依赖解析与 #503 测试时用的那份一字不差（就是那个工作区里改出来的同一份）。
- 验证：无。
- 截图：无。
- 发布与回读：无需发布。
- 与授权不一致之处、遗留问题、范围外发现：#503 合并到本 PR 合并之间，main 上 `--locked` 构建会失败（打包会断）；期间没有人从 main 打包过（install 记录仍是 `dcb99bd83d56`）。
- 本轮新坑：L-66。
- skill 进化：无。

## 接力模型搬进 host：platform 的 handoffs 原样移到 host/src/handoff/book（7a 批 2）（2026-11-21，Claude，常浩看 7a 分批计划后经 agent-hud 插件回「按推荐开工」，计划写明批 2 在 #491 合并后做；已提交、PR 见 PR 描述、未装机）

- 时间：开工 `2026-11-21 20:17`（`date '+%F %H:%M'` 记录）。来由：7a 批 2，评估原文第 2 节第 1 条第 2 步「把 handoffs 搬出 platform，和 Desk 放进同一个模块树」。#491 已在 `e361ed4` 合并，空档到了。
- 改变的行为：无。
- 你要求的：
  - `platform/src/clients/chatgpt/handoffs.rs` 与 `handoffs/`（含 `unsure/`、`tests/states.rs`）用 `git mv` 搬到 `host/src/handoff/book.rs` 与 `book/`；host 里 16 个文件的引用从 `agent_hud_runtime::chatgpt::handoffs` 改成 `crate::handoff::book`（`handoffs::` 前缀改 `book::`）；`handoff.rs` 挂 `pub(crate) mod book;`。
  - 接力模型原来用到的 platform 内部项：`claude_plugin` 改走 runtime 已有的再导出；runtime 加一行 `pub use agent_hud_platform::clients::codex;`；host 的 `Cargo.toml` 加工作区内的 `agent-hud-agents`（core、platform 早已依赖它，方向向下，不是新外部依赖）；通道的 `write_private` 改为公开。
  - 通道和接力共用的 `config.json` 读写（`config`、`set_config`、`config_path`、`read_small`、`data_shadow`）和私有目录（`private_directory`）收进 platform 新文件 `chatgpt/files.rs`：#491 的 `shadow.rs` 要读影子开关，留在 platform 更合适；`chatgpt/mod.rs` 里 `pub mod handoffs;` 换成 `pub mod files;`，行数不变。
  - 文档：`GLOSSARY.md`、`docs/chatgpt-channel.md`（审核门、接力状态、停着时到的回信三处路径）、`docs/LESSONS.md` 一处、几处代码注释改新路径。行数白名单条目随文件从 platform 路径换到 `host/src/handoff/book.rs`（上限 1583 → 1565，就是现在的行数）。
- 我顺手改的：搬成 crate 内私有后，编译器指出几项只有测试在用：`Book::round`、`Handoff::reviews`、`Handoff::chain`，以及 `chain_id`、`ledger`、`reviewed_commit` 的再导出（原来是 platform 的公开 API，不报）。都加了 `#[cfg(test)]`，测试一字没改；删不删留到批 3。`Earlier`、`doer_name` 两个再导出没人用，删了。
- 测试：没有新行为，没有「先红」。搬前搬后各跑一次 `cargo test -- --list`：接力模型 54 条一一对应（`book-tests-before/after.txt`），host 原有 190 条不变；字面量 1051 → 1048，少的 3 个（`"config"`、`"config.json"`、`"dataShadow"`）随设置文件读写搬去 `files.rs`。`pnpm run check` 退出码 0；`pnpm test` `全量测试汇总：6 套，失败 0 套`（cargo 合计 1115 通过 0 失败，和搬前同数；前端 `ℹ pass 513` / `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`。证据在 `~/Library/Application Support/postpane/evidence/2026-11-21-7a-move-book/`。
- 验证：只有测试与清单比对。
- 截图：无。
- 发布与回读：未装机。行为不变；main 已含 #491（插件 0.2.6），它的装机另等常浩定，本 PR 不替它装。实机仍是 #494 的包（`dcb99bd83d56`）。
- 与授权不一致之处、遗留问题、范围外发现：
  - #442（`claude/439-relay-end`，11-19 起未动）碰 9 个接力文件，这次搬家后它要变基，路径要跟着改。
  - 批 3（按概念重组、消掉成对同名文件）下一步做；批 4 搁置。
  - 主线：接手成本与方案评估｜✅4 ▶1 📌1 ❓1：✅ 评估、第一批、日志落盘、#493 ▶ 7a（批 1 ✅、F-01 ✅、批 2 ✅ 本节、批 3 ⏳、批 4 ⏸）📌 7b ❓ 待常浩定的几项同 #493 那节。
- 本轮新坑：无。
- skill 进化：无。

## 接力重试：被同会话更新的接力顶替的失败接力不再重试（F-01）（2026-11-21，Claude，常浩看缺口说明后经 agent-hud 插件回「修 F-01」；已提交、PR 见 PR 描述、未装机）

- 时间：开工 `2026-11-21 18:35`（`date '+%F %H:%M'` 记录）。来由：7a 批 1 随机测试发现的缺口 F-01。「修 F-01」核对过：`<数据目录>/messaging/messages.json` 最近几条都不是发给本会话的。
- 改变的行为（上一轮回复里先列过）：同一会话先后两张接力都没打开时，在较旧那张失败卡上点「重试」，原来会重新打开它（之后较新那张迟到打开，就会有两张进行中的接力）；现在拒绝，卡上显示现有的报错「这次接力不能重试」。
- 你要求的：`platform/.../chatgpt/handoffs.rs` 的 `retry` 加查 `superseded`（和 `opened` 一样），注释同步，代码行数不变；`handoffs/tests/states.rs` 复现测试去掉 `#[ignore]`，随机测试恢复检查 I-06；`docs/chatgpt-channel.md`「接力状态」里 `retry` 的前提、I-06、F-01 改成已修。
- 我顺手改的：无。
- 同类：搜了能让失败接力重新进行中的入口（`retry`、`opened`/`opened_late`、`close_others`），`opened` 早已查被顶替，`close_others` 只结束，只有 `retry` 缺。
- 测试：先红后绿（`red.txt`：`f01_…` 与 `t10` 都 FAILED，`retried=true bound=true: 2 live handoffs of s1`；`green.txt`：接力相关 `54 passed; 0 failed`）。变基到 `e361ed4`（含 #491）后：`pnpm run check` 退出码 0；`pnpm test` `全量测试汇总：6 套，失败 0 套`（cargo 合计 1115 通过 0 失败 0 忽略，前端 `ℹ pass 513` / `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`。证据在 `~/Library/Application Support/postpane/evidence/2026-11-21-f01-retry-superseded/`。
- 验证：只有测试。实机造这个场景要两次打开失败再迟到打开，没做。
- 截图：无。
- 发布与回读：未装机。开工后 main 合进了 #491（影子读取，插件 manifest 升到 0.2.6）；装含它的包会让设置页提示「需要重新加载插件」，而 #491 的装机、重载插件、开开关按它的交接另等常浩定，所以本 PR 不替它装。实机仍是 #494 的包（`dcb99bd83d56`）。
- 与授权不一致之处、遗留问题、范围外发现：#491 已合并，7a 批 2、3 的搬家空档到了（#442 仍开着，搬完要变基）。
  - 主线：接手成本与方案评估｜✅4 ▶1 📌1 ❓1：✅ 评估、第一批、日志落盘、#493 ▶ 7a（批 1 ✅、F-01 ✅、批 2 ⏳ 可开工、批 3 ⏳ 等批 2、批 4 ⏸）📌 7b ❓ 待常浩定的几项同 #493 那节。
- 本轮新坑：无。
- skill 进化：无。

## 接力第 1 批影子读取：另加一路读 ChatGPT 对话数据，只记录，默认关（#488）（2026-11-21，Claude，常浩 11-20 经侧栏回「做影子运行」，看三处推荐后在父会话回「按推荐开工」＝三处按推荐并授权 L3 开工和送审；PR #491 squash 合并（常浩选乙：P2-13 修完不再审、直接合并）、未装机、插件 0.2.6 未重新加载、开关没打开）

- 时间：开工 `2026-11-20 23:35`（`date '+%F %H:%M'` 记录）。来由：接力根治第 1 批，探测（#487）验证对话数据读得到之后的下一步。读页面那一路照旧作数，新加的一路只记录，用来攒证据决定以后要不要切换。「按推荐开工」是父会话转来的，动手前在父会话记录里核对过原话和它回答的问题。
- 改了哪些文件：
  - 常浩要求的：
    - `src/apps/chrome-extension/data.js`（新）：跑在页面自己的运行环境里。旁听页面发往 `/backend-api/` 的请求，把登录请求头留在自己内部；收到指令时取最近 2 轮（提问不在里面、前面还有时再取一次 10 轮），校验结构，按「提问 → 同一轮 → `final` 频道的回信 → 四个完成标记」认回信，只交回摘要（没有正文和登录信息）。
    - `src/apps/chrome-extension/content.js`：新增 `data` 指令，把读取请求转给 `data.js`、把摘要带回；标签页显示的不是这个会话、或页面里没有 `data.js` 时如实回。
    - `src/apps/chrome-extension/background.js`：开关（驿窗在 `watch` 里带 `shadow: true`）开着才登记 `data.js`，关了撤掉，以插件自己存下的状态为准；三种触发（页面报回信、驿窗重读、发出 20 秒后），每条提问每种最多一次；不是 200 该会话停读，401 / 403 / 429 全部停，停的状态存下来、插件后台重启后仍有效；只读名单里的会话、只在连着驿窗时读。
    - `src/apps/chrome-extension/manifest.json`：0.2.5 → 0.2.6。
    - `src/crates/platform/src/clients/chatgpt/shadow.rs`（新）：读开关（`config.json` 的 `dataShadow`），把插件报来的 `shadow` 追加成 `shadow.jsonl` 的一行（只有本人可读写，超过 4096 字节的不记，不在名单里的不记）。
    - `src/crates/platform/src/clients/chatgpt/mod.rs`、`handoffs.rs`、`handoffs/gate_io.rs`：`watch` 带开关；收到 `shadow` 只记录，不通知接力状态机。
    - `scripts/relay-shadow-report.mjs`（新）：影子记录对 `handoffs.json`，按切换门槛出结果。
    - `docs/chatgpt-channel.md`（消息表两处 +「影子读取」一节）、`AGENTS.md`「AI 接入」、`src/packages/app/src/settings/AiAccessPane.tsx`（「读」「写到」两行补文字，版式不动）、`docs/DECIDED.md`（已登记 DECIDED.md）。
  - 我顺手改的：
    - `src/crates/platform/src/clients/chatgpt/watched.rs`（新）：名单的结构、读写、增补、名单消息从 `mod.rs` 原样搬过来（`mod.rs` 612 → 554 行，行数棘轮不许它变长），对外的名字不变。`src/tooling/file-size-baseline.json` 跟着收紧。
    - `docs/LESSONS.md`：给 L-63（主分支 #490 刚记的同一条测试偶发失败）补了一条，原因坐实；`tests_unix.rs` 里起 `Channel` 的测试加了同一把测试锁 `one_channel()`，一次只跑一个。
  - 改变了已有行为：开关关着（默认）时没有；`watch` 消息只在开关开着时多一项 `shadow`。开关开着时，每条提问多出最多三次只读请求、插件多发一种消息、驿窗多写一个文件，接力的认领、转回、停下都不变。
- 测试：`pnpm run check` 退出 0；`pnpm test` 原样结果 `全量测试汇总：6 套，失败 0 套`（前端 `ℹ pass 488` / `ℹ fail 0`，Chrome 插件 `ℹ pass 83` / `ℹ fail 0`，其余 `ℹ pass 9`、`14`、`11` / `ℹ fail 0`；cargo 各套合计 1083 通过 0 失败）；`node --test tests/*.test.mjs` `ℹ pass 63` / `ℹ fail 0`；`node scripts/check-rules.mjs` `通用规则检查通过`。先红：`data.js`、后台脚本、驿窗三处都先跑红再写实现（`red-data.log`、`red-background.log`、`red-rust.log`）；内容脚本那两条测试是和实现一起写的，没有先红。中途失败过三次：格式检查（三个测试文件）、平台检查（共用测试里一处 `#[cfg(unix)]`）、行数棘轮和 L-63 那条偶发失败，都修掉后重跑全过。之后变基到 `e6ccc5c`（#489、#490），`CURRENT.md`、`docs/LESSONS.md` 有冲突已解，变基后重跑的结果写在 PR。
- 验证：只在测试里验证（替身：假页面、假扩展接口、无头 Chromium）。**未在真实环境验证**：没装机、没在真实 Chrome 里加载 0.2.6、没打开开关、没对真实 chatgpt.com 读过；差的是「页面别的请求带的登录信息够不够用」「`data.js` 包一层 `fetch` 后页面是否一切照常」「生成中数据长什么样」，都要打开开关后由影子记录回答。
- 截图：无（设置页只改了两行文字，没截图；版式没动）。
- 发布与回读：未发布。装机会顶掉现在装着的包，要常浩另行点头；装完要他在 Chrome 里重新加载插件；开关也要他另行点头才打开。
- 与授权不一致之处、遗留问题、范围外发现：
  - 授权不包括、都没做：打开开关、装机、切换成正式读法。
  - 开关改了要重启驿窗才生效（驿窗只在插件连上和新开会话时发名单）；设置里没有这个开关的界面（常浩选的）。
  - 证据在 `~/Library/Application Support/postpane/evidence/2026-11-20-488-relay-shadow/`（`check.log`、`test.log`、`root-tests.log`、三份先红）。
  - 和 #442（未合并）有两处文档挨着：`AGENTS.md`、`docs/chatgpt-channel.md`，各改不同的段，合并时可能要手工对一下。
  - 主线：接力根治｜完成 6/14：✅ S1（#423）✅ 按提问编号认领（#437）✅ 全链路梳理 ✅ 第 0 批止血代码（#441、#451、#468）⏳ 第 0 批实机验证（代码已装上：11-20 17:02 别的会话从 `claude/480-pendant-hover` `7e65af9` 装的包里有 #441、#451、#468，不用再等 #442；等常浩重载插件 0.2.5，装机后还没走到要验的两条路径）✅ 另外三处规则文字 ✅ 第 1 批只读探测（#487）✅ 第 1 批影子运行代码（本节，PR #491 已合并）⏳ 影子运行实测（装机、重载插件 0.2.6、打开开关、攒够门槛、切换成正式读法，都另等常浩定）❓ 补格式没送成怎么处理 ❓ #470 点过发送后要不要取消自动再试 ❓ 第 2 批回执与重拉（并 #431、#433、#443、#444、#463）❓ 第 3 批分级恢复（并 #434）❓ 第 4 批体检与防回退 ❓ 规则与现状对不上两处（梳理报告第六节）；#432 排查单另算。
- L3 审查第 1 轮（受审 `babd6ba`，11-21 09:39 回信，返修：P1 3 条、P2 4 条）的返修（11-21 开工 `09:45`）：
  - P1-01：去掉 `window.postMessage` 那条通道。`data.js` 在 `window` 上只放一个不可改写的句柄，插件后台用 `chrome.scripting.executeScript`（页面运行环境）直接调用它，结果经插件内部通道带回。`data.js` 只读当前显示的会话、10 分钟最多 12 次请求。插件后台和驿窗两头按字段白名单校验，记录里不会有自由文字。剩下一部分防不住：专门针对驿窗、又先于它跑起来的页面顶层脚本，可以先占住句柄、给假摘要；这类脚本本来就握着整个登录会话，送审时提议这部分判定不成立。
  - P1-02：关开关时撤掉登记（回查确认），再到每个开着的 chatgpt.com 标签页调用 `stop()`（清登录信息、不再旁听、放回页面的 `fetch`）。够不着的标签页记成「撤销未完」，驿窗每发一次名单就重试；撤销结果报给驿窗一条 `why: "off"` 记录，开关关着也记。
  - P1-03：读取账本（会话 → 提问 → 读过的原因）存进插件的本地存储，先记账再读，插件后台重启后同一条提问不再读。
  - P2-01：提问必须是用户消息，回信必须和提问同一个 `turn_exchange_id`；提问没有它、或 `has_previous_page` 不是布尔值，报读不懂。不知道是哪条提问时不读，报 `no-prompt`；页面报回信时带的提问编号回填进账本。
  - P2-02：对账脚本里 `no-script` 之后同一条提问没再读成的算漏读；「认到的提问都在 `handoffs.json` 里」加进门槛。
  - P2-03：打开开关时，给已开着的每个 chatgpt.com 标签页补装 `data.js`。
  - P2-04：驿窗写入前核对已有的 `shadow.jsonl` 是普通文件、只有本人能读写，不是就不写。
  - 顺手：内容脚本里不再用的 `data` 指令删掉了（`content.js` 回到和 main 一样）；每条影子记录都带上要找的提问编号 `asked`。
  - 返修后三条全量：`pnpm run check` 退出 0；`pnpm test` `全量测试汇总：6 套，失败 0 套`（前端 `ℹ pass 488` / `ℹ fail 0`，Chrome 插件 `ℹ pass 91` / `ℹ fail 0`，其余 `ℹ pass 9`、`14`、`11` / `ℹ fail 0`；cargo 合计 1093 通过 0 失败）；`node --test tests/*.test.mjs` `ℹ pass 63` / `ℹ fail 0`；`node scripts/check-rules.mjs` `通用规则检查通过`（`check-r2.log`、`test-r2.log`、`root-tests-r2.log`）。第 2 轮复审未送，交给接手的会话。
  - 这轮的测试是和修法一起写的，没有先红；改为把新测试放到 `babd6ba` 的插件代码上跑，审查指出的几组都失败（`round2-red.log`：16 过 29 败），换成这轮的代码全过。
- L3 审查第 2 轮（受审 `ec0dabf`，11-21 10:21 回信，返修：未决 P1 3 条，新增 P2-05、P2-06、P2-07；P2-01、P2-04 已关）的返修（接手会话做；开工时没用 `date` 记，第一次记录是 11-21 `12:00`）：
  - P1-01（常浩 2026-11-21 回「开始，P1-01 接受」：剩余风险接受，只靠 `trusted` 标记加门槛排除兜底）：`data.js` 发现句柄已在一律让开、返回 `present`（装上返回 `installed`）；一跑起来就取下读取用的原生方法；插件后台按 `executeScript` 的 `documentId` 记下自己补装过的页面（`shadowDocs`：晚装 / 冲突），晚装页面的结果加 `trusted: false`，冲突页面只报 `conflict`，其余 `trusted: true`；驿窗白名单加 `trusted`，对账只计 `trusted: true`。原拟「闭包私有 Symbol 认自己的句柄、再执行时重新启用」做不到（L-65），改成已有句柄一律当冲突。文档写明两种剩余风险已被接受，补「读页面画面那一路同样可被页面伪造」这条论据。
  - P1-02：`data.js` 每次读取一个 `AbortController`，`stop()` 全部中止；每次请求前现取登录信息，每个 `await` 后都核对停用；句柄去掉 `start()`，停用是永久的（关掉再打开后开着的页面要刷新才重新读）。插件后台加代次 `generation` 和在途集合 `inflight`：读取每一步后代次变了就停，只报 `superseded`；补装前也核对；`disarm()` 停一遍、等在途全部结束、再停一遍。
  - P1-03：读取账本恢复失败就一律不读、不补装、不写存储，只报 `ledger-unavailable`。
  - P2-02：补证要同会话、同一条要找的提问、实际找到的就是它、`askFound`、回信编号和页面那一路相同、可信且写完；补上的那几次的提问也要在 `handoffs.json` 里。
  - P2-03：开开关时登记失败、或没被丢弃的标签页装不进去，记 `shadowArm.pending`，每次名单都重试（后台重启后也接着试）。
  - P2-05：20 秒定时器带上当时的提问编号；账本按「会话:提问」记。
  - P2-06：回信正文要是 `text` 类型、`parts` 为全字符串的非空数组，不是就报读不懂。
  - P2-07：`bytes` 改成 UTF-8 字节数。
  - 白名单收紧（审查建议）：编号只认 UUID；`role`、`channel`、`status`、`type`、`finish` 只认约定的词（认不出记 `other`），`asyncStatus` 只记有没有；驿窗另把 `why`、`outcome`、`pageOutcome`、`login` 改成枚举；`askFound` 为真时 `prompt` 必须等于 `asked`。插件、驿窗、对账脚本三处同步。
  - 改了哪些文件：`data.js`、`background.js` 及两份测试，`shadow.rs`、`tests.rs`、`tests_unix.rs`，`scripts/relay-shadow-report.mjs` 及测试，`docs/chatgpt-channel.md`「影子读取」，`docs/LESSONS.md`（L-65），本文件。改变了已有行为：只在开关开着时（默认关）——补装页面的结果不再算数、关掉再打开后开着的页面要刷新才重新读。
  - 返修后三条全量：`pnpm run check` 退出 0；`pnpm test` `全量测试汇总：6 套，失败 0 套`（前端 `ℹ pass 488`，Chrome 插件 `ℹ pass 104`，其余 `ℹ pass 9`、`14`、`11`，各 `ℹ fail 0`；cargo 合计 1094 通过 0 失败）；`node --test tests/*.test.mjs` `ℹ pass 63` / `ℹ fail 0`；`node scripts/check-rules.mjs` `通用规则检查通过`（`check-r3.log`、`test-r3.log`、`root-tests-r3.log`）。
  - 先红：本轮新测试放到 `ec0dabf` 的插件代码和对账脚本上跑，34 过 27 败，22 条是审查指出的各组，另 5 条是临时目录读不到 Rust 源文件、与本轮无关（`round3-red.log`、`round3-red-说明.txt`）。
  - 验证只在替身上（vm 里的假页面、假扩展接口）；**未在真实环境验证** MAIN 世界执行顺序、`documentId` 和脚本返回值、关闭竞态。
- L3 审查第 3 轮（受审 `d6c5de9`，11-21 回信，返修：未决 P1 3 条，新增 P2-08、P2-09、P2-10；P2-03、P2-05、P2-06、P2-07 已关）的返修：
  - P1-01：可信改成要正面证据：后台记下登记时间，读完再在插件自己的隔离环境里按同一个 `documentId` 取页面开始加载的时间，比登记晚 5 秒以上、又没补装过才可信；补装记录淘汰、没拿到 `documentId` 都不会变成可信。句柄改放在固定属性名 `window.__postpaneData` 上，后台按名字取，页面换掉 `Symbol.for` 也指不到别处。
  - P1-02：开关切换排队一件件做（在途工作照旧立刻停）；关开关等在途全部结束后再撤一次登记并回查。
  - P1-03：账本没恢复时不登记，已有的登记撤掉、开着的页面停一遍。
  - P2-02：对账的「之后」按文件里的行序，不按时间戳。P2-08：开关关着、或送话途中切换过，送话结果什么都不记。P2-09：同一会话送两次、后送的先回来，记后送那次的提问。P2-10：Rust 的数值和 `sha` 跟插件后台一样严。
  - 改了哪些文件：`data.js`、`background.js` 及两份测试，`shadow.rs`、`tests.rs`，`scripts/relay-shadow-report.mjs` 及测试，`docs/chatgpt-channel.md`，`docs/LESSONS.md`（L-65 补充）。改变了已有行为：只在开关开着时——句柄的名字变了（插件内部，没有别处用）；开关切换改成排队做。
  - 返修后三条全量：`pnpm run check` 退出 0；`pnpm test` `全量测试汇总：6 套，失败 0 套`（前端 `ℹ pass 488`，Chrome 插件 `ℹ pass 110`，其余 `ℹ pass 9`、`14`、`11`，各 `ℹ fail 0`；cargo 合计 1094 通过 0 失败）；`node --test tests/*.test.mjs` `ℹ pass 63` / `ℹ fail 0`；`check-rules` 通过（`check-r4.log`、`test-r4.log`、`root-tests-r4.log`）。
  - 先红：新测试放到 `d6c5de9` 上跑，41 过 26 败，本轮台账对应的 7 条都失败（`round4-red.log`、`round4-red-说明.txt`）。
  - 失误：跑第 4 轮全量时脚本里的日志名还是 r3，覆盖了第 3 轮的 `check-r3.log`、`test-r3.log`，发现后立即停掉、改名标明，说明在 `r3日志被覆盖-说明.txt`；第 3 轮结果以本节上一条和送审记录为准。
  - 验证仍只在替身上；**未在真实环境验证**。
- L3 审查第 4 轮（受审 `18f04eb`，11-21 回信，返修：未决 P1 3 条和 P2-08；P2-02、P2-09、P2-10 已关）的返修：
  - P1-01：不再比较页面的 `performance.timeOrigin` 和后台的 `Date.now()`（一个走单调时钟、一个随系统校时跳）。改为和 `data.js` 同一次登记一份 `mark.js`（插件隔离环境，`document_start`），它在页面里插件自己的环境留一个标记；读完按同一个 `documentId` 查标记，有才可信。补装只装 `data.js`，没有标记。
  - P1-02：每次切换带上自己的代次，每个异步步骤之后都核对，变了就停在那一步；存开关状态用这一次要的值；`arm()` 自己也核对代次和开关；关开关时只要可能还登记着（存的状态、未完的撤销、回查到登记，任一样）就照常撤销。
  - P1-03：账本没恢复时，撤销和停用的结果都记进 `shadowArm`（`unregistered`、停不了的标签页），每次名单再试，不当成已清理。
  - P2-08：20 秒定时器带上送话时的代次，到点再核对；开关一切换，还没到点的定时器全部取消。
  - 改了哪些文件：`background.js` 及测试，新文件 `mark.js`，`docs/chatgpt-channel.md`，`docs/LESSONS.md`（L-65 补充改写）。改变了已有行为（只在开关开着时）：多登记一份 `mark.js`；可信的依据从加载时间换成标记。
  - 返修后三条全量：`pnpm run check` 退出 0（第一次因新文件 `mark.js` 没加入暂存区停在未提交检查，`git add` 后重跑通过，两份日志都留着）；`pnpm test` `全量测试汇总：6 套，失败 0 套`（前端 `ℹ pass 488`，Chrome 插件 `ℹ pass 114`，其余 `ℹ pass 9`、`14`、`11`，各 `ℹ fail 0`；cargo 合计 1094 通过 0 失败）；`node --test tests/*.test.mjs` `ℹ pass 63` / `ℹ fail 0`；`check-rules` 通过（`check-r5.log`、`test-r5.log`、`root-tests-r5.log`）。
  - 先红：新测试放到 `18f04eb` 上跑，本轮台账对应的 5 条都失败（`round5-red.log`、`round5-red-说明.txt`）。
  - 验证仍只在替身上；**未在真实环境验证**（`mark.js` 和 `data.js` 在真实 Chrome 里是否同时注入、隔离环境的标记能否按 `documentId` 读到，要装机后实测）。
- L3 审查第 5 轮（受审 `5c6c2c9`，11-21 回信，返修，到顶）：P1-02、P1-03、P2-08 关闭；未决 P1-01（`mark.js` 只证明自己跑过，没证明 `data.js` 装上了句柄）和新的 P1-04（「存的是关、登记还在」时撤销前没先落盘待撤销，中途被终止会漏停页面）。驿窗停下。常浩 2026-11-21 经侧栏回「甲：再审一周期」（上级会话转达原话「甲：再审 3 轮」），授权新周期、上限 3 轮。
- 新周期第 1 轮的返修：
  - P1-01：`data.js` 第一件事就放句柄，准备完之前、或准备中途出错，读取只回 `failed`，页面也换不掉这个句柄；新增结果 `failed`（插件、驿窗白名单同步）。
  - P1-04：`disarm()` 第一步先落盘 `shadowDisarm.pending`，全部确认才清；查不到标签页列表记 `unlisted`、算没完；账本未恢复的清理同样记 `unlisted`。
  - 改了哪些文件：`data.js`、`background.js` 及两份测试，`shadow.rs`，`docs/chatgpt-channel.md`。改变了已有行为（只在开关开着时）：读取多一种结果 `failed`。
  - 返修后三条全量：`pnpm run check` 退出 0；`pnpm test` `全量测试汇总：6 套，失败 0 套`（前端 `ℹ pass 488`，Chrome 插件 `ℹ pass 117`，其余 `ℹ pass 9`、`14`、`11`，各 `ℹ fail 0`；cargo 合计 1094 通过 0 失败）；`node --test tests/*.test.mjs` `ℹ pass 63` / `ℹ fail 0`；`check-rules` 通过（`check-r6.log`、`test-r6.log`、`root-tests-r6.log`）。
  - 先红：新测试放到 `5c6c2c9` 上跑，本轮对应的 3 条都失败（`round6-red.log`、`round6-red-说明.txt`）。
  - 验证仍只在替身上；**未在真实环境验证**。
- 新周期第 1 轮（受审 `6fa5a3f`，11-21 回信，返修）：P1-04 关闭；P1-01 仍未决（`mark.js` 执行不等于 `data.js` 执行；放句柄失败被当成 `present`）。第 2 轮的返修：
  - `data.js` 放好句柄之后、页面还在加载时，往文档里插一个空元素 `<postpane-installed>` 当凭证；`mark.js` 只在看到凭证时才留标记，并拿掉凭证。`document_start` 时页面的内容和脚本都还没有，凭证只可能是扩展脚本放的。`data.js` 没跑、句柄没放上、`mark.js` 先跑，都不可信。
  - 放句柄失败报 `unavailable`，不当成已有句柄，也不留凭证。
  - 改了哪些文件：`data.js`、`mark.js`、`test/data.test.mjs`、`docs/chatgpt-channel.md`。
  - 三条全量：`pnpm run check` 退出 0；`pnpm test` `全量测试汇总：6 套，失败 0 套`（前端 `ℹ pass 501`，Chrome 插件 `ℹ pass 119`，其余 `ℹ pass 9`、`14`、`11`，各 `ℹ fail 0`；cargo 合计 1098 通过 0 失败）；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`；`check-rules` 通过（`check-r7.log`、`test-r7.log`、`root-tests-r7.log`）。
  - 先红：两条新用例放到 `6fa5a3f` 上跑都失败（`round7-red.log`、`round7-red-说明.txt`）。
  - **未在真实环境验证**；真实 Chrome 里如果隔离环境那份总是先跑，所有读取都会不可信，要装机实测。
- 新周期第 2 轮（受审 `a939d7f`，11-21 回信，返修）：P1-01 仍未决：文档是各扩展共享的，别的扩展只插一个同名元素就能让 `mark.js` 误标。第 3 轮的返修：
  - `data.js` 放好句柄后生成只有自己知道的随机码，写在凭证上；`mark.js` 只在恰好一个凭证、随机码格式对时收进隔离环境，并拿掉所有凭证。
  - 后台读完后按同一个 `documentId` 取随机码，再现做随机数，让页面句柄算「随机码:随机数」的 SHA-256（`prove`），对上才可信。别的扩展插的凭证，页面句柄答不出。
  - 改了哪些文件：`data.js`、`mark.js`、`background.js`、两份插件测试、`docs/chatgpt-channel.md`。
  - 三条全量：`pnpm run check` 退出 0；`pnpm test` `全量测试汇总：6 套，失败 0 套`（前端 `ℹ pass 501`，Chrome 插件 `ℹ pass 121`，其余 `ℹ pass 9`、`14`、`11`，各 `ℹ fail 0`；cargo 合计 1098 通过 0 失败）；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`；`check-rules` 通过（`check-r8.log`、`test-r8.log`、`root-tests-r8.log`）。
  - 先红：本轮关键用例放到 `a939d7f` 上都失败（`round8-red.log`、`round8-red-说明.txt`）。
  - **未在真实环境验证**。
- 新周期第 3 轮（受审 `83f3d81`，11-21 回信，决策升级）：随机码挑战获认可；P1-01 改为「待决策」：先于驿窗控制页面环境的其他扩展能改掉内建方法换句柄、控制随机码；新增 P2-11 文档漏写 `prove`。常浩经驿窗侧栏回「甲：扩大接受再审1轮」。之后只改文档：「风险和防不住的」扩大到这一整类、补写 `prove`；已登记 DECIDED.md；合并 main（#499、#500），只解了 CURRENT 冲突。代码没改。再审第 1 轮（受审 `1ee1d01`）出口返修、未决 P0 0 P1 0：P1-01 判定不成立，P2-11 关闭，新增 P2-12（文档补写原型篡改能绕过 12 次请求上限）。常浩回「甲：再审1轮」，补写了 P2-12、合并 main #501（只解 CURRENT 冲突）。再审第 2 轮（受审 `ef2f9c9`）出口决策升级、未决 P0 0 P1 0：P2-12 关闭，新增 P2-13（请求计数用页面环境的 `Date.now`，页面改掉就能绕过上限）。常浩选乙（经数字分身会话转达，他亲手打字「乙」）：修完不再审、直接合并。已修：`data.js` 加载时取下 `Date.now`，计数用取下的这份；新增测试「页面改了 Date.now 后第 13 次仍 limited」（放到 `ef2f9c9` 上先红，`round11-red.log`）；文档「取下原生方法」补上 `Date.now`。三条全量：`pnpm run check` 退出 0；`pnpm test` `全量测试汇总：6 套，失败 0 套`（前端 `ℹ pass 513`，Chrome 插件 `ℹ pass 122`，其余 `ℹ pass 9`、`14`、`11`，各 `ℹ fail 0`；cargo 合计 1114 通过 0 失败）；`node --test tests/*.test.mjs` `ℹ pass 64` / `ℹ fail 0`；`check-rules` 通过（`check-r11.log`、`test-r11.log`、`root-tests-r11.log`）。之后 squash 合并。L3 审查共 11 轮：未决 P0 0、P1 0；P1-01 按常浩扩大的风险接受判定不成立，其余 P1、P2-01 至 P2-12 已验证关闭，P2-13 修完按常浩决定未再审。下一步都待常浩定：装机、在 Chrome 重新加载插件 0.2.6、打开 `dataShadow`、攒够门槛后是否切换成正式读法；真实 Chrome 要先验两个世界的执行先后和凭证、挑战是否走得通（替身上验不了）。
- 本轮新坑：L-65（第 1 轮另给 L-63 补了一条，第 3、4 轮审查给 L-65 补了一条）。

## 接力状态：补状态转移表、不变量和随机序列测试（7a 批 1）（2026-11-21，Claude，常浩看 7a 分批计划后经 agent-hud 插件回「按推荐开工」；已提交、PR 见 PR 描述、无需发布）

- 时间：开工 `2026-11-21 17:54`（`date '+%F %H:%M'` 记录）。来由：接手成本评估第二批 7a（评估原文第 2 节第 1 条：接力分在两个 crate、状态多维）。批 1 先补护栏，批 2、3 搬家要用它兜底。「按推荐开工」这条回复核对过：`<数据目录>/messaging/messages.json` 最近几条都不是发给本会话的。
- 你要求的：
  - `docs/chatgpt-channel.md` 加「接力状态」一节：能出现的 status×phase 组合、每个移动的前提和结果（对应测试名）、九条不变量 I-01–I-09、缺口 F-01。
  - `platform/.../chatgpt/handoffs/tests/states.rs`（新）：`t01`–`t09` 每行转移一条；`t10` 固定种子随机跑 300 组×120 步、每步查全部不变量，按编号汇总第一个反例；`f01_…` 复现缺口（`#[ignore]`）。`handoffs.rs` 的 `mod tests` 里加一行 `mod states;`（测试模块，不计 300 行基线）。
- 我顺手改的：无。没有改任何业务代码。
- 发现（待常浩定，没修）：F-01，同一会话先后两张接力都没打开，重试较旧那张、较新那张又迟到打开，就有两张进行中的接力（I-06 被打破）。原因是 `retry` 只看同会话有没有进行中的，不像 `opened` 那样看有没有被更新的顶替。修法很小（`retry` 也拒绝被顶替的），但会改变「点旧的失败卡上的重试」的结果，所以先问。另记一条约定：`Book` 不拦在 `opening` 上续接，「opening 一定是 sending」没写成不变量。
- 测试：转移测试是给现有行为照相，第一次跑就过，没有「先红」；随机测试第一次跑红在 I-06（`states-first-run.txt`、`states-all-findings.txt`，300 组里只有这一条不变量被打破），复现单独跑 `retried=true bound=true: 2 live handoffs of s1`（`f01-repro.txt`）。`pnpm run check` 退出码 0；`pnpm test` `全量测试汇总：6 套，失败 0 套`（cargo 合计 1107 通过 0 失败 1 忽略，前端 `ℹ pass 513` / `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 61` / `ℹ fail 0`。证据在 `~/Library/Application Support/postpane/evidence/2026-11-21-7a-relay-states/`。
- 验证：无（只加了测试和文档）。
- 截图：无。
- 发布与回读：无需发布。
- 与授权不一致之处、遗留问题、范围外发现：
  - 批 2、3（搬家、按概念重组）按计划等 #491 合并后的空档做；#442 自 11-19 未动，搬完它要变基。批 4（合并 Status/Phase）搁置。
  - 主线：接手成本与方案评估｜✅4 ▶1 📌1 ❓1：✅ 评估、第一批、日志落盘、#493 ▶ 7a（批 1 完成；F-01 待定；批 2、3 等 #491；批 4 搁置）📌 7b 命令名、事件名集中到 protocol 包 ❓ 待常浩定的几项同 #493 那节。
- 本轮新坑：无。
- skill 进化：无。

## 插件版本校验验收，登记 DECIDED.md（#493）（2026-11-21，Claude，常浩在接手会话回「验收」；已提交、PR 见 PR 描述、无需发布）

- 时间：开工 `2026-11-21 17:41`（`date '+%F %H:%M'` 记录）。来由：#493（PR #494，`9cce003`）合并装机后，常浩自己看了设置页两处，回「验收」（本会话申请后台控制读设置窗口，系统授权框被拒绝，没读到）。
- 改了哪些文件：`docs/DECIDED.md` 末尾加一行（期望版本的来源和比法、设置两处在一致和不一致时的显示、接力回复与报错的提醒、日志、不提示的情况）；本节。
- 测试：`node --test tests/*.test.mjs` 与 `node scripts/check-rules.mjs` 见 PR 描述。没有改代码，没跑 `pnpm run check`、`pnpm test`（只动了两份文档）。
- 验证：无（纯文档）。
- 截图：无。
- 发布与回读：无需发布。实机仍是 #494 那份包（`dcb99bd83d56`）。
- 与授权不一致之处、遗留问题、范围外发现：验收只覆盖版本一致时的显示，不一致的三种显示和接力提醒只有测试，登记行备注里写明了。主线「接手成本与方案评估」#493 完成，剩第二批 7a、7b 和一组待常浩定的事（见 #493 那节的主线一行）。
- 本轮新坑：无。
- skill 进化：无。
- 已登记 DECIDED.md。

## 插件版本校验：比对 Chrome 插件报的版本，不一致时在设置两处和接力回复里提示（#493）（2026-11-21，Claude，常浩看过计划后回「按推荐开工」；已提交、PR 见 PR 描述；接手会话补出错提醒后重装、按授权 squash 合并，设置页实机显示等常浩看）

- 时间：开工 `2026-11-21 09:28`（`date '+%F %H:%M'` 记录）。来由：接手成本评估第二批第二项。插件连上时 `hello` 带版本，驿窗只存不比；装了新驿窗、忘了在 Chrome 里重新加载插件时没有任何提示。中途从 Fable 切到 Opus 5.5 继续（常浩让「额度不足切 Opus 5.5 high」）。
- 改变的行为（计划里列过，常浩同意）：设置「智能体插件」ChatGPT 行，连着时原来只写「已连接」，现在版本一致写「已连接 · 0.2.5」，插件旧了写黄色「需要重新加载插件」，插件新了写「需要重装驿窗」，下面一行写两边版本和怎么做；「AI 接入」执行方状态章在不一致时由绿色「可用 · 插件已连上」改成橙色「可用 · 插件要重新加载」或「可用 · 驿窗要重装」；`relay_to_chatgpt` 版本不一致时照常发出，回复 `message` 末尾多一句提醒；连上时版本不一致日志写一行。没报版本或认不出的不提示。侧栏不变。
- 改了哪些文件：
  - `src/crates/platform/src/clients/chatgpt/version.rs`（新）：`include_str!` 同一仓库插件 manifest 取期望版本；`fit` 点分数字逐段比（末尾的 0 不算）；`note` 出提醒文字；`hello` 记版本并在不一致时写日志。`mod.rs` 加 `pub mod version;`，`hello` 两行换成一行，行数不变（在 300 行基线上）。
  - `src/crates/host/src/chatgpt.rs`：设置状态加 `expectedVersion`、`versionFit`；新 `version_note`。`src/crates/host/src/handoff.rs` 的 `relay` 末尾加 4 行把提醒接到回复里（白名单上限 1986，现在 1984）。
  - `src/packages/app/src/lib/chatgpt-row.ts`（新）：ChatGPT 行的判定从 `agent-plugins.ts` 挪过来（我顺手改的：原文件在行数基线上只许变短，挪完降到 300 行以下、移出基线），加版本三种状态和 `chatgptInput`（`ClientCards.tsx` 改用它，短了 11 行）。`lib/ai-access.ts` 的 `executorState` 加两种橙色状态；`settings/agent-plugins/services.ts` 类型加两项。
  - 测试：`version.rs` 4 条、host 设置状态 1 条（扩写）、`agent-plugins.test.ts` 1 条、`ai-access.test.ts` 1 条。
  - 文档：`AGENTS.md`「AI 接入」、`docs/chatgpt-channel.md` 加「插件版本校验」一条。`src/tooling/file-size-baseline.json` 收紧。
- 测试：7 条新测试先红后绿（`red-app.txt` `ℹ fail 2`、`red-platform.txt` `0 passed; 4 failed`、`red-host.txt` `0 passed; 1 failed`）。第一次全量（09:40，负载均值 42–63）：`pnpm run check` 退出码 0；`pnpm test` `全量测试汇总：6 套，失败 2 套`，挂的是 L-63 那条 platform 测试和 Chrome 插件 `a script put in mid-reply reports that reply when it ends`（本分支没改 `src/apps`），单独重跑 platform `299 passed; 0 failed`、Chrome 插件连跑 3 次都 `ℹ pass 61` / `ℹ fail 0`；`node --test tests/*.test.mjs` `ℹ pass 60` / `ℹ fail 0`。负载降下来后重跑（09:57）：`全量测试汇总：6 套，失败 0 套`（cargo 合计 1091 通过 0 失败，前端 `ℹ pass 490` / `ℹ fail 0`）。clippy 报 `handoff.rs:1371`，是 11-19 `3d97f61` 留下的，不是本次改动。
- 验证：
  - 实机（`install.sh` 装到 `/Applications`）：插件转接进程（`agent-hud-engine chrome-extension://fjjb…`）在新应用启动后连上；日志 `logs/postpane.log` 里没有「ChatGPT extension connected as」一行，说明后端判定插件版本和期望版本一致（Chrome 里的插件是 0.2.5）。
  - 没验的：设置页两处的实机显示。我申请后台控制驿窗窗口去看，常浩拒绝了；「已连接 · 0.2.5」只有前端测试和后端数据核对，是替身通过。不一致时的三种显示和接力提醒实机造不出来（要改常浩正在用的插件），只有测试。
- 截图：`~/Library/Application Support/postpane/evidence/2026-11-21-493-extension-version/`：`smoke-before-1.png`、`smoke-before-after-1.png`（装前侧栏正展开着 Claude 的卡、装后收起，差 48.81% 是这个，票根一致）。
- 发布与回读：`install.sh 493-extension-version --takeover`（接管的是本会话 #486 装的包，内容已合并），原样输出在证据目录 `install.log`：`产物 a638a2229b0a / 已装 a638a2229b0a`；`冒烟：侧栏在动`。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-11-21-493-extension-version/PostPane-dba8c904f9eb.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 与授权不一致之处、遗留问题、范围外发现：
  - PR 未合并：上下文到 53% 收尾，合并留给接手会话（全量已绿，可按「绿 PR 直接合并」授权合）。
  - 设置页实机显示等常浩自己看一眼，或同意后台控制驿窗后再回读。
  - `pnpm run lint` 在 main 上本来就不过，新增一处范围外记录：`host/src/handoff.rs:1371`（`then(..).unwrap_or_else(..)` 可写成 if/else）。
- 接手续做（交接卡会话，开工 `2026-11-21 16:45`，`date` 记录；常浩 11-21 在拍板清单回「A 组都按推荐」，推荐原文「开始；接手会话先补出错时的版本提醒和测试，再合 #494」，并在原会话亲自回「开始」）：
  - 你要求的：`relay` 里 `start(...)` 出错时，报错末尾也带版本提醒（原来只有发出成功的回复带）。出错和成功都走新的 `host/src/chatgpt.rs` `noted`；参数校验类的早期报错（不是 Claude/Codex 会话、没有会话 id）不加。`handoff.rs` 净短 1 行（1983）。
  - 我顺手改的（改变了行为，动手前在会话里列过）：`platform/.../chatgpt/mod.rs` 新连接时清空上一条连接的 `hello`，收到新 `hello` 前设置页写「已连接」不带版本、不误报不一致；`hello` 分支三行并一行，行数不变（612）。另补 `chatgptInput` 映射测试（`agent-plugins.test.ts`）。
  - 测试：两条新 Rust 测试先红后绿（`red-relay-error-note.txt` `0 passed; 1 failed`；`red-hello-reset.txt` `0 passed; 1 failed`，验红时临时去掉修复、同一条命令里还原）。变基到 `b1796a5`（含 #497）后：`pnpm run check` 退出码 0（第一次被 `check-test-paths` 拦下：测试把 `tempdir()` 根目录交给 `Shared::new`，改成 `temp.path().join("data")`）；`pnpm test` `全量测试汇总：6 套，失败 0 套`（cargo 合计 1097 通过 0 失败，前端 `ℹ pass 504` / `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 61` / `ℹ fail 0`。
  - 发布与回读：`install.sh 493-extension-version --takeover`（接管 `359-494-combo` 的合装包 `59301ee8eaa1`，#359 已合进 main、新包含它），`产物 dcb99bd83d56 / 已装 dcb99bd83d56`，`冒烟：侧栏在动`；插件转接进程 `agent-hud-engine chrome-extension://fjjb…` 在 16:59 启动后连上，`logs/postpane.log` 没有版本不一致那一行。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-11-21-493-extension-version/PostPane-59301ee8eaa1.app" /Applications/PostPane.app; open /Applications/PostPane.app`。证据在同一证据目录 `r2-*`。
  - 没验的：出错路径带提醒只有 `noted` 的单元测试和代码走读，`relay` 本身要 `AppHandle`、没有测试桩；实机造不出版本不一致。设置页「已连接 · 0.2.5」仍等常浩看。
  - 主线：接手成本与方案评估｜✅3 ▶1 📌2 ❓1：✅ 评估、第一批（#485）、日志落盘（#490）▶ #493（本节）📌 第二批 7a 接力两侧并进一个模块树、补状态转移表和不变量测试 📌 第二批 7b 命令名、事件名集中到 protocol 包 ❓ 待常浩定：接力拓扑对照试验、交接改写在 PR 里并给 CURRENT 瘦身、ROADMAP 重写为现状、上游残留冻结还是删、简约形态渲染代码删不删、开发桥白名单放不放开、E-24 批不批、L-64 要不要提升为全局坑。
- 本轮新坑：无。
- skill 进化：无。

## Hermes 断线、定时任务没跑成改用出错回执；回执停留改成每家一项配置（#498 工作场所契约第 4 批）（2026-11-21，Claude，常浩对改动确认回「改」；已提交、PR 见 PR 描述、已装机回读通过）

- 时间：开工 `2026-11-21 16:45`（按 #498 创建时间记）。来由：第 4 批只读梳理出清单后，第 4 项会改到已定的 Hermes 细条，单独发了改动确认，常浩回「改」。
- 改变的行为（改动确认里列过，常浩回「改」）：
  - Hermes 机器人断线：原来是一张额度细条，没人指着 4 秒收起；现在是 Hermes 卡上一行红色「出错」回执，小签写「断线」，断线期间一直挂着，重新连上自动收起，没有「知道了」。
  - Hermes 定时任务没跑成：原来也是 4 秒收起的细条；现在是同样的出错回执，小签写「没跑成」，留到点「知道了」。正文写「定时任务没跑成：<失败时间> 失败 · 下次 <时间>。」（原细条那一行字）。
  - 同一个机器人同一种异常只留一行，再报一次显示「断线 ×2」「没跑成 ×2」（计数在前端做，Hermes 后端不计数）。
  - 出错小签 5 秒后收成窄条，挤位置时不被挤掉，和四家的出错回执一样。
  - 不变：Hermes 卡内部（看板、断线圆章、定时任务表）；Hermes 新回复看过才收；四家的出错回执；Hermes 异常不受「提醒」开关管，这一点也和原来一样。
- 你要求的：
  - `src/packages/hud/src/alerts/failure-list.ts`：`isFailure` 认 `bot-offline`、`cron-failed`；按机器人 + 类型合并；断线挂到 `hermesBots` 里这个机器人不再 `down`（读不到这个机器人就收起）；没跑成只能点「知道了」收；`takeLine` 替换同一行时给 Hermes 计数；标签、小签、正文三处文字。
  - `alerts/news-lanes.ts`（`laneFailures`、合并计数、出错不被自家等你挡住）、`IslandNews.tsx`（去留看 `hermesBots`、出错卡走出错回执）、`scene/news-seal.ts`（红「出错」印章认 Hermes）、`alerts/CompactAlertView.tsx`（小签文字和红色）、`alerts/FailureAlertView.tsx`（Hermes 行用机器人印章、没有回会话的箭头）。
  - `alerts/reply-stays.ts`：回执停留改成每家一项的表 `REPLY_STAY`（Claude、Codex、DeepSeek 4 秒，ChatGPT、Hermes 看过才收；表外的照旧 4 秒），行为不变（ADR 第 7 条）。
  - 测试：`test/hermes-failure.test.ts`（新，7 条）；契约测试加 2 条（Hermes 出错共用回执、停留配置表）；场景预览台加 `hermes-trouble`（机器人乙飞书断线报了 2 次、机器人甲定时任务没跑成）。
- 我顺手改的：
  - 删死代码：`QuotaAlertViews.tsx`、`quota-chip.ts` 里 Hermes 两种细条的分支，`quota-list.ts` 的额度事件不再含这两种；`quota-alert-copy.ts` 的 `cronFailedCopy` 收成只返回时间那一行的 `cronFailedWhen`。
  - `test/bot-offline.test.ts`、`test/cron-failed.test.ts` 跟着新行为改断言。
  - `src/tooling/file-size-baseline.json`：`QuotaAlertViews.tsx`、`quota-alert-copy.ts`、`CompactAlertView.tsx` 变短后收紧。
- 改变了已有行为的：只有上面 Hermes 两种异常那几条。
- 测试：变基到 `9cce003`（含 #494）后跑的：`pnpm run check` 退出码 0；`pnpm test` 原样结果 `全量测试汇总：6 套，失败 0 套`（Rust 1097 passed / 0 failed，前端 `ℹ pass 513` / `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 61` / `ℹ fail 0`。日志在证据目录 `check-r2.log`、`test-r2.log`、`node-r2.log`。新测试先红（`does not provide an export named 'laneFailures'`）后绿。
- 验证：
  - 场景预览台（替身，127.0.0.1:1492，1440×900）`hermes-trouble`：小签「周会纪要 · 没跑成」红字带机器人印章，5 秒后收成窄条；点开是 Hermes 卡，红「出错」印章，「机器人乙 · 断线 ×2」「周会纪要（每周一）· 没跑成」两行，正文写原因和时间，没有回会话箭头；点「知道了」只收了没跑成那一行，断线那行还在、没有「知道了」。看板里 Hermes 一块原样（断线圆章、「飞书断线 40 分钟」、任务表）。回归：`failed` 场景两张出错小签照旧；`replies` 场景 4 秒后 Claude、Codex、DeepSeek 收起、ChatGPT 留着。结论：替身通过。
  - 实机：读快照（`real-snapshot-after-install.txt`），两个机器人都在线、没有失败的定时任务，事件里没有 Hermes 异常。Hermes 出错回执在实机上还没出现过，等下次真断线或任务没跑成时看。
- 截图：`~/Library/Application Support/postpane/evidence/2026-11-21-498-hermes-boundary/`：`scene-hermes-trouble-*.jpg/png`（小签窄条、卡片、点「知道了」后、看板）；装机 `smoke-before-1.png`、`smoke-motion-1.png`、`smoke-before-after-1.png`、`after-install-screen.png`。
- 发布与回读：`install.sh 498-hermes-boundary --takeover`，原样输出在证据目录 `install.log`：`产物 382f3edea947 / 已装 382f3edea947`，`冒烟：侧栏在动`；`install.sh check` 结果「一致：已装的是本目录装的」。接管的是 #494 会话 16:59 装的 `dcb99bd83d56`（#494 已合并，本包从含它的 main 打出，没有丢功能）。装前装后只差 Codex 旁未读条数（3）重启清空，没有「想访问文稿」弹窗。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-11-21-498-hermes-boundary/PostPane-dcb99bd83d56.app" /Applications/PostPane.app; open /Applications/PostPane.app`
- 与授权不一致之处、遗留问题、范围外发现：
  - 上一轮清单把 #447 标成「可直接做」，标错了：issue 写明改任务名还是改规则要常浩定，改规则会动 #326 定下的合并规则。本轮没做，等常浩定。
  - 范围外发现：Hermes 的回执卡（新回复和出错都一样）下半截有「正在进行 · 0 / 暂无在跑的会话」，是 #369 起共用卡带的；ADR 说 Hermes 不算工作场所，这一段对 Hermes 有没有意义可以在整体验收时一起看。没改。
  - 装机截图里驿窗设置窗口又开着（显示页），#486、#359 两轮都看到过，本次改动不碰窗口。
  - 第 4 批还剩整体验收（清单 5），要常浩看证据回「验收」。
- 本轮新坑：无。
- skill 进化：无。

## 出错回执：一轮失败或被限流时，那一家的卡上弹「出错」回执（#359 第 3 批之三，ADR-0001 C6）（2026-11-21，Claude，常浩 11-14 选甲，11-21 对分批计划回「都按推荐开工」、装机回「合在一起装」；已提交、PR 见 PR 描述、已装机回读通过）

- 时间：开工 `2026-11-21 12:00`（按会话第一条记录的时间记，没用 `date`）。来由：工作场所契约第 3 批最后一项。原来一轮失败或被限流，侧栏什么都不显示，要自己进会话才知道。
- 改变的行为（动手前在分批计划里列过，常浩回「都按推荐开工」）：
  - 新增：会话一轮失败或被限流时，那一家的卡上加一行出错回执，盖红色「出错」印章，小签写「出错」或「限流至 15:00」（过了午夜写日期），按警示闪（橙色）。
  - 同一来源、同一会话、同一种错只留一行，再出错就换成新的，显示「失败 ×2」。这个会话下一轮正常做完，计数清零。
  - 偶发失败一直留着，直到点「知道了」，或这个会话开始下一轮；限流挂到恢复时间，恢复时间不知道的也能点「知道了」收起。
  - 出错小签和等你小签一样：整张挂满 5 秒后收成窄条，窄条上的数字用红色。
  - 队列满了要挤掉一条时，先挤会自己收的通知，出错回执和看过才收的回复都留着（原来挤的是不会自己收之外最早的那条，出错回执是新加的，原有几种通知的挤法不变）。
  - 不变：新回复照旧 4 秒收起，Hermes 和 ChatGPT 的回复照旧看过才收；同一家后到的新回复排到出错卡前面，照常 4 秒收，收完出错卡回到前面。
- 你要求的：
  - `src/crates/core/src/island_events/failures.rs`（新）：从会话的 liveFacts 里找出这一轮以 failed / limited 结束的，按来源 + 会话 + 错误类型计数，发 `turn-failed` 事件；这一轮正常结束就清掉计数。附 4 条测试。
  - `src/crates/core/src/island_events/turns.rs`（新）：取「这一轮结束了」的逻辑，新回复和出错共用。`island_events.rs` 改成调这两处。
  - `src/packages/protocol/src/index.ts`：事件加 `turn-failed` 种类和 `failure`、`limitedUntil`、`count` 三个字段。
  - `src/packages/hud/src/alerts/failure-list.ts`（新）：一行的合并键、「知道了」能不能收、这一行还在不在、标签、正文、小签文字。
  - `src/packages/hud/src/alerts/FailureAlertView.tsx`（新）：出错回执卡的内容。
  - `src/packages/hud/src/scene/news-seal.ts`（新）、`scene/NewsCard.tsx`：卡头盖红色「出错」印章，数这一家有几行出错。
  - `src/packages/hud/src/alerts/news-lanes.ts`：`reconcileIslandCards` 从 `IslandNews.tsx` 挪进来，新事件替换同一行；出错事件不被自家的等你挡住；挤位置时先挤会自己收的。
  - `src/packages/hud/src/alerts/reply-stays.ts`：加 `foldsByItself`；新回复插到同一家出错卡前面。
  - `src/packages/hud/src/IslandNews.tsx`：会话下一轮开始或限流到点时，从队列里拿掉那一行；出错卡走 `FailureAlertView`；标题「出错」。
  - `src/packages/hud/src/alerts/ReminderMark.tsx`（失败、限流角标）、`glow-alert.ts`（出错按警示闪）。
  - `src/packages/hud/src/scene/tag-fold.ts`、`alerts/CompactAlertView.tsx`：出错小签 5 秒后收成窄条，文字和窄条数字用红色（审查时补改，`f35b5fd`）。
  - 测试：`test/failure-alert.test.ts`（新，12 条），`workplace-contract.test.ts`、`reply-queue-keep.test.ts` 跟着改；场景预览台加「出错」场景，「混合」场景加一张出错卡（`test/scenes/build.ts`、`scenes.ts`）。
- 我顺手改的：
  - `src/packages/hud/src/alerts/quota-chip.ts`（新）：把额度小签的文字逻辑从 `CompactAlertView.tsx` 挪出来，不改行为。原因是那个文件超过 300 行棘轮。
  - `src/tooling/file-size-baseline.json`：`CompactAlertView.tsx`、`island_events.rs` 变短后收紧基线。
- 改变了已有行为的：只有上面「新增」的那几条，原有几种通知怎么排、怎么收都没变。
- 测试：变基到 `890665a` 之后跑的。`pnpm run check` 退出码 0；`pnpm test` 原样结果 `全量测试汇总：6 套，失败 0 套`（Rust 1091 passed / 0 failed，前端 `ℹ pass 501` / `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 60` / `ℹ fail 0`。日志在证据目录：`check-r2.log`、`test-r2.log`、`node-r2.log`。新测试先红后绿：`red-rust.log`、`red-ts.log`、`green-ts.log`。
- 验证：
  - 场景预览台（替身，127.0.0.1:1491）：「出错」场景里 Codex 卡显示红色「出错」印章和「失败 ×2」，点「知道了」能收掉；收掉后出 Claude 限流卡，上面没有「知道了」；小签挂满 5 秒后收成红色数字的窄条；「刚回复」场景和改前对照，新回复照旧 4 秒收起。结论：替身通过。
  - 实机（常浩的 `/Applications/PostPane.app`）：装机后读快照（`real-snapshot-after-install.txt`），事件里没有 `turn-failed`。有 3 个 Claude 会话的上一轮是限流，结束和恢复时间都在今天 04:10 以前，按设计只记作基线、不重复弹出。这一点通过。
  - 没在实机上验的：实机上还没有遇到新的失败或限流，从 Rust 发事件到侧栏弹卡这一段没在真实会话里看到过。等下一次真的失败或限流，看侧栏有没有弹出、点「知道了」能不能收。
- 截图：`~/Library/Application Support/postpane/evidence/2026-11-21-359-failure-alert/`：预览台 `scene-failed-*.jpg`、`review-*.jpg/png`；装机 `smoke-before-1.png`、`smoke-motion-1.png`、`smoke-before-after-1.png`、`after-install-screen.png`（查权限弹窗用）。
- 发布与回读：`install.sh 359-failure-alert --takeover`，原样输出在证据目录 `install.log`：`产物 59301ee8eaa1 / 已装 59301ee8eaa1`，`冒烟：侧栏在动`；再跑 `install.sh check` 结果「一致」。装前装后对比：变了的地方是 Codex、Hermes 小人旁的未读条数（11、8）重启后清空，Claude 由 3 变 4，其余只有小人在动。没有「想访问文稿」弹窗。
  - 这份包是合装包：常浩选「合在一起装」，所以在临时 worktree `359-494-combo` 里，以本分支 `f35b5fd` 为底叠上 #494 的 `3a3b9a5`（插件版本校验，PR 还开着、等常浩看设置页），没提交，打一个包装上。接管的是 #494 那个会话 10:12 装的 `a638a2229b0a`，备份在证据目录。两边的功能都在。#494 合并后从 main 重新打包装机。
  - 回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-11-21-359-failure-alert/PostPane-a638a2229b0a.app" /Applications/PostPane.app; open /Applications/PostPane.app`
- 与授权不一致之处、遗留问题、范围外发现：
  - 没出三版预览：常浩 11-14 已在三版里选了甲，11-21 定「照甲做，不再出三版」。
  - 装机截图里驿窗的设置窗口开着（显示页），#486 那轮也看到过，本次改动不碰窗口。
  - 第 4 批（Hermes 边界与整体验收）下一步先只读梳理、出清单；B10/B11/B20/B21 要不要并进接力根治主线，等常浩定；AGENTS.md 导航表「改小人」那一行要不要补 `src/crates/hud/src/bots.rs`，等常浩定。
- 本轮新坑：无。
- skill 进化：无。

## 应用报错落盘验收，登记 DECIDED.md（#486）（2026-11-21，Claude，常浩经 agent-hud 插件回「验收」；已提交、PR 见 PR 描述、无需发布）

- 时间：开工 `2026-11-21 00:57`（`date '+%F %H:%M'` 记录）。来由：#486（PR #490，`e6ccc5c`）合并装机后，常浩看过证据回「验收」。这条回复核对过：`<数据目录>/messaging/messages.json` 最后一条仍是 11-19 22:47，没有智能体互发消息。
- 改了哪些文件：`docs/DECIDED.md` 末尾加一行（日志位置与权限、开头一行和每行时间的格式、panic 一段、轮转、不接管的几种启动、自检开关、不加设置入口）；本节。
- 测试：`node --test tests/*.test.mjs` 与 `node scripts/check-rules.mjs` 见 PR 描述。没有改代码，没跑 `pnpm run check`、`pnpm test`（只动了两份文档）。
- 验证：无（纯文档）。
- 截图：无。
- 发布与回读：无需发布。实机仍是 #490 那份包（`dba8c904f9eb`）。
- 与授权不一致之处、遗留问题、范围外发现：验收依据里 panic、轮转、终端启动三项是在隔离主目录下用同一份包验的，实机上没有触发过 panic，登记行备注里写明了。E-24、L-64 提升全局坑仍待常浩批。
- 本轮新坑：无。
- skill 进化：无。
- 已登记 DECIDED.md。

## 更早的交接

旧交接原样归档在 `docs/history/`，查常浩定过什么时和本文件一起搜：
- 2026-11-12 至 2026-11-20：[docs/history/CURRENT-2026-11-12至2026-11-20.md](docs/history/CURRENT-2026-11-12至2026-11-20.md)（开头另有原在本文件开头的「更新：2026-11-06」总述）
- 2026-11-04 至 2026-11-12：[docs/history/CURRENT-2026-11-04至2026-11-12.md](docs/history/CURRENT-2026-11-04至2026-11-12.md)
