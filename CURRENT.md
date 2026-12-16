# 当前状态

当前阶段目标：ROADMAP 阶段 5「多智能体接力」做完并实机验收。（2026-11-08 常浩确认，digital-twin#114）

## 重载文档、网页补收和原轮收信（#748，2026-12-16，Codex，常浩分两次确认原轮追加与本机领取，已提交，未发布）

- 时间：开工 `2026-12-16 08:44`。复查插件工作线程重启、完成后网页迟迟未显示、忙轮结束后才出现早已入队的回信。
- 主线：✅ 复现与修复，✅ 专项验证，▶ 固定版本审查和 CI，⏳ 合并、保留随手记拖动的本地组合包、真实收发。
- 改了哪些文件：Chrome 插件 0.2.34 的 `background.js` 在重载前核实主文档，`content.js` 允许虚拟滚动中的可见编号触发复核。宿主 `handoff`、平台 `delivery` 和 MCP 工具核对送审轮与实际领取，旧信逐笔核对。无插件授权、持久化或审核门变更。
- 测试：`node --test src/apps/chrome-extension/test/background.test.mjs` 原样结果 `ℹ pass 181` / `ℹ fail 0`。隔离 Chromium 的重载 3 项、网页复核 21 项通过。单独验证认领后丢确认、重启、换轮及未领走退队列。全套结果和远端检查按 PR 最终提交回读。
- 验证：隔离 Chromium、临时收件记录和本机套接字替身。早期记录只证明已获完成信号且两次网页未加载，不能区分两种视口。队列接受与发起会话开轮分别核对。测试材料均为构造数据。
- 首轮返修：过期正文不得再领、不得降级写入、不得推进通过。已领取、实际追加、结果未知分别核对。3 条宿主竞态先失败，修复后宿主 505 通过、1 忽略，平台投递 78 项通过，MCP 20 项通过。保留等待取消后最长 24 秒的独立宿主请求。
- 截图：无。发布与回读：未发布。合并后从主干另组本机原有随手记拖动补丁，安装前备份，回退用原应用及配套插件。
- 遗留：老客户端没有收信工具，无法确认原轮时仍排队。旧桌面追加通道不具备接收端轮次约束，不用它投正式回信。既有队列不会被清空或撤回。#745 保留独立跟踪。
- 本轮新坑：无。

## 免费运行机分流与容量故障恢复（#746，2026-12-16，Codex，已合并，主干自动恢复通过，常浩已验收）

- 时间：开工 `2026-12-16 01:31`。主干运行 49592772587 连续三次没分到 Mac，三次均无步骤执行。
- 主线：✅ Linux 预检和 Mac 选型、✅ 容量判定与有界恢复，✅ 全量检查与审查，✅ 主干 49662472463 经独立任务 49665342732 换机后成功。
- 改了哪些文件：`.github/workflows/ci.yml` 增加预检，保留原 Mac 检查，允许新提交取消过期的 Mac 作业，首次用标准 ARM Mac，重跑用标准 Intel Mac（macOS 15）。`ci-recovery.yml` 只运行主干的 `scripts/ci-capacity.mjs`，仅对仍有效的首次容量失败请求重跑一次。`tests/ci-runners.test.mjs` 覆盖失败边界与回读。
- 测试：`node --test tests/ci-runners.test.mjs` 原样结果 `ℹ pass 11` / `ℹ fail 0`。隔离 Chromium 的故障与相邻场景 `ℹ pass 5` / `ℹ fail 0`。全量与远端检查以本次 PR 的最终记录为准。
- 首次 PR 检查 49605898367 分到 Intel Mac 后暴露插件测试问题。补测复现上一用例的标签页残留，`chromium.test.mjs` 每例结束收起临时浏览器中本例的标签，忙页测试看到忙碌信号再发送。`package.json` 调用 `scripts/test-extension.mjs`，先独占执行 Chromium 真插件测试，其余文件再并行，文件范围、原断言、600 秒总上限均保留。对照：完全串行 534 秒通过，直接两路 297 秒有 1 项失败，分组 158 + 178 秒通过（56 + 346 项，0 跳过）。
- 复审：容量通知与实际申请的架构必须匹配，混合通知不重跑。对账失败时和当前的 PR 基线，再次核对运行及目标引用。49640288598 首次 ARM 缺机，独立任务未上主干时由本机调用当时提交的恢复逻辑，第二次完整检查获分配 Intel，用时 32 分 18 秒，六套零失败。
- 验证：本机逐项跑过预检命令，回放三次真实未分配记录，三次都命中容量判据。重跑写入与回读用替身，未对历史运行发请求。
- 托管 Intel Mac 对照里，工作线程的 500 毫秒计时器曾等了 10.5 秒。只在该环境的测试命令或页面凭证核实期间读取真实时钟，保留原计时器、核验次数和超时。离线宿主夹具在登记等待前排空旧连接，注入在途断线从 7 项中 2 项失败变为 7 项通过。前台重载断言加查提问编号。相关 Chromium 专项 16 项全过。对照工作流已移除，最终主干只保留正式检查及独立恢复。
- 真实测试故障：Intel 对照和本机全量先后报重载后 unreachable。重连同步能把旧页面填回标签清单，过早开始查找。插件 0.2.33 的 `background.js` 分开记录网页主动报到与状态查询，重载只认同一会话的新报到，已知原文档编号时还须不同。未改插件权限。两条后台复现先红，修后与 Chromium 相关共 6 项通过。最终全量数据见 PR。
- 截图：无。发布与回读：合并后看主干 Actions 的 preflight 和 check。应用采用另行确认，保留本机原组合包。回退可撤销本次合并，恢复原单 Mac 检查并移除恢复任务。
- 遗留：两种标准机型都紧张时仍会等待。没有明确容量记录、PR 已换版本或第二次仍失败均保留失败，不放行。
- 本轮新坑：无。

## 接力二期，后台回信复核与输入框恢复（#734，2026-12-15，Codex，已单独确认可信信号催网页复核，已提交代码，未发布）

- 时间：开工 `2026-12-15 10:12`。查后台一直显示生成、发送停在输入框、回传状态迟迟不更新。
- 主线：✅ 故障复现与修复，✅ 专项对照，▶ 全量与审查，待合并、组合装机、真实收发和本人验收。
- 改了哪些文件：宿主 `desk_ended.rs` 和 `watched.rs` 只在开关已开时传本轮等候的提问，`book_doer.rs` 和 `desk_lines.rs` 按原回传指纹核对实际开轮。插件 0.2.32 的 `background.js`、`content.js` 和 `page.js` 修正后台冷却、有限催收、网页核验、编辑框重建卡住、附件迟到、备用输入误发等情况。同步测试、异常全表、规范和通道说明，已登记 DECIDED.md。
- 补充：已单独确认首页回填处理并登记 DECIDED.md。插件 `home-start.js` 在新首页记住是否有人操作，`a64be54` 将收到对应回信的开场全文指纹与原有预发送缓存分开。空格不同、附件、人工动过、刷新、过期和富文本都保留。补测中曾漏报原框仍留全文且网页开始生成时的未点击，已恢复原语义，相关 4 项通过。首页与项目开场专项 `ℹ pass 6`，其余结果见 PR。
- 补测：网页一度报完成，宿主复核后退回等待。原账本错把页面报过完成当作永久停止条件。基于同轮重入的两个合成测试原先 0 通过、2 失败，修复后 2 通过，后台测试 170 通过。只有宿主再次确认仍在等时才恢复，不重置次数。
- 复审后现场补修：原标签页没有正文时，可信的完成记录也可能找不到可读的网页。用同轮只读副本核实，等本次复核再报告未显示，存储挂起有等待上限。已确认的自动接力把第四次重读提前到通常第 25 分钟。Codex 忙时超时通知暂留在接力记录里，空闲后核对是否仍需通知。浏览器及后台新增专项 11 通过，宿主专项 4 通过。补修版仍须独立复审和 CI。
- 继续返修：续送或补格式后，原页可能完整显示上一轮，重复报告旧回答掩盖了本轮缺失。宿主仅在历史相邻且编号齐全时附上一个提问和回答的编号。插件据此识别落后一轮的页面，仍须由网页核对本轮的稳定全文。即时与计划两条路径原先均失败，返修后插件专项 8 通过、宿主专项 1 通过，原有缺页专项 11 通过。
- 第一轮返修：PP734-P1-01 固定原始提问、回答和生成状态，跨尝试变化不点，未获轮次凭据不再试。PP734-P2-01 拦同线程多笔同文待投，外部队列若逐字相同仍不能排除歧义。P2-02 不把重读当首页清理许可，重读也可能误报半封。P2-03 明确未建副本保留下次机会，结果不明不重建。补充宿主同一提问撤回后的再次通知。插件专项 15 通过，宿主专项 4 通过。全量和审查见 PR。
- 测试：先复现再修复。代码 `feb50939` 的 `node --test tests/*.test.mjs` 退出 0，`pnpm run check` 退出 0。宿主 `cargo test -p agent-hud-host --lib recovery_734` 结果 `2 passed; 0 failed`。后台测试 `ℹ pass 168`，隔离浏览器专项 `ℹ pass 34`。中途全量曾有两项新测试失败，修正后全量复跑结果和最终版本 CI 见 PR。
- 验证：替身通过。使用同一套 12 项合成故障对照，`affdb312` 为 `ℹ pass 1` / `ℹ fail 11`，`feb50939` 为 `ℹ pass 12` / `ℹ fail 0`。含输入框重建后保留原文且只按一次、另一份草稿不变。隔离 Chromium 使用合成站点。真实 Chrome 只读复现过已收到答复的开场白被恢复，不能据此重发。
- 我顺手改的：上次审查 PP733-P2-03。渲染了行内代码和围栏的提问按对应代码节点核对，完整正文仍须一致，不会补点发送。
- 截图：无界面改动。
- 发布与回读：未发布。需保留随手记拖动，装机后验插件版本及新开、续送、收回。
- 范围外：不按辅助记录直接转回，不接管人工暂停，不改审核次数上限，不增权限或对外提醒。网页完全不可用、已退出登录时仍需恢复网页。未测日常故障率。
- 本轮新坑：L-61（补充空白页复核和排队通知）。
- skill 进化：无。

## 本机通道锁放手时先解锁：hooks、本机工具通道同 #740 隐患（#742，2026-12-15，Claude，#740 那轮会话派单排查其余三处通道锁；已提交、无需发布）

- 时间：开工 `2026-12-15 15:52`（取本会话第一次读文件的时间；开工时没跑 `date`，第一次跑是 16:06）。来由：#740 记下 `clients/chatgpt`、`local_tools`、`hooks` 三处通道锁同样只靠关文件放锁，未证实出过偶发。
- 排查结论：hooks 会在运行中放锁再抢（`Hooks::configure(false)` 丢掉 `server`；`configure(true)` 发现监听停了先 `take()` 再立刻 `Server::start`）；本机工具通道也会（`host/src/tools.rs` 的 `ChannelState::configure`：「允许智能体调整侧栏」「允许智能体互发消息」、ChatGPT 插件登记、产品工具全都关掉时丢掉 `Server`，任一项再打开就重新抢；只关其中一项不放锁，见同文件 `channel_wanted`、`agent_tools_on`）；ChatGPT 通道不会（只在 `host/src/lib.rs` 启动时 `app.manage` 开一次，随应用退出才放）。
- 改了哪些文件：`src/crates/platform/src/os/unix/files.rs`（新增 `HeldLock`：`take` 非阻塞加锁，`Drop` 先 `unlock()` 再关），`os/unix/mod.rs`、`os/mod.rs`（沿现有 unix 导出带出 `HeldLock`；共用的 `os/mod.rs` 里平台条件只能用来选 `mod` 或 `use`，不能直接包类型或实现，`check:platform` 拦过一次）；`hooks/unix.rs`、`local_tools/unix.rs`、`clients/chatgpt/unix.rs`（`_lock` 从 `File` 换成 `HeldLock`；外层 `Drop` 先删套接字、字段后放，原有顺序不变）；回归测试 `hooks::transport::tests::stopping_frees_the_channel_while_a_starting_child_still_has_the_lock`（在 `hooks/unix.rs` 测试模块）、`local_tools::unix::tests::stopping_frees_the_channel_while_a_starting_child_still_has_the_lock`（在 `local_tools/unix.rs` 新开的测试模块；第一版放在跨平台的 `local_tools/tests.rs`，审查指出 Windows 编不过，挪了过来，逻辑未变）；`docs/LESSONS.md` L-113「升级」一行改成现状。用共用类型而不在三个 `Drop` 里各写 unlock，是因为 `hooks/unix.rs` 非测试部分正卡在棘轮基线 487 行。
- 测试：两条回归测试先红 `test result: FAILED. 0 passed; 2 failed`（报「Another application owns the local tools channel」「… the Agent HUD hooks channel」），改后 `test result: ok. 2 passed; 0 failed`。三条全量：`pnpm run check` 退出 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 各 `test result` 合计 1535 passed、0 failed，前端 `ℹ pass 636` / `ℹ fail 0`，Chrome 插件 `ℹ pass 353` / `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 90` / `ℹ fail 0`。第一次全量 `pnpm run check` 退出 1，是 `check:platform` 拦了 `os/mod.rs` 里包类型的 `#[cfg(unix)]`，挪进 `os/unix/files.rs` 后重跑全过。按审查挪测试后重跑：`pnpm run check` 退出 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 合计 1535 passed、0 failed，前端 `ℹ pass 636` / `ℹ fail 0`，Chrome 插件 `ℹ pass 353` / `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 90` / `ℹ fail 0`。
- 验证：只到单元测试（`try_clone()` 副本代替正在起的子进程）；没有做多线程起子进程的压力复现，三处都没有证实出过偶发，属预防。证据 `~/Library/Application Support/postpane/evidence/2026-12-15-742-channel-locks/`（红测输出、全量日志）。
- 截图：无（无界面改动）。
- 发布与回读：无需发布（放锁更及时，界面和正常行为不变；下次装机自然带上）。
- 与授权不一致之处、遗留问题、范围外发现：ChatGPT 通道按派单本可只补注释，这里一并换成 `HeldLock`，同一行改动、不涨行数，PR 写明。`hooks/inbox.rs` 的 `account_lock()` 也是只靠关文件放的 `flock`（审查 P3 指出），但它是阻塞加锁，副本在时后来者只会多等一会、不会直接失败，本轮不改，记在 #744。`pnpm run check` 里 host 有 2 条旧警告（`handoff/book.rs:61` 未用的 `taken_over`、`handoff/gate/book_guard.rs:24` 未用的 `unsettled_top`），与本轮无关，未处理。
- 审查：Codex 独立只读审查（`gpt-6.3-astra`、high）。受审 `d910af7b` 出口「不通过」：P1 一条（local_tools 回归测试放在跨平台 `tests.rs`、调了只在 unix 有的 `lock_copy()`，Windows 上 `cargo test` 编不过），P3 两条（`account_lock` 阻塞锁另记、交接两处措辞）；第二个提交 `babb4064` 全部处理，复审出口「通过」，P1 0、P2 0；P3 一条（L-113「以后持 `flock` 的一律用 `HeldLock`」范围过宽），已在第三个提交只改 LESSONS 和本节文字，未复审。原文 `evidence/2026-12-15-742-channel-locks/codex-review-r1.txt`、`codex-review-r2.txt`。
- skill 进化：无。
- 本轮新坑：无（沿用 L-113）。

## 实例锁放手时先解锁，修掉 instance::tests 抢锁偶发（#740，2026-12-15，Claude，#739 那轮会话派单修这条 Rust 偶发；已提交、无需发布）

- 时间：开工 `2026-12-15 13:59`（取会话创建时间 05:59:31Z；开工时没跑 `date`，第一次跑是 14:25）。来由：12-15 修 #739 时本机全量撞见 `instance::tests::a_second_launch_hands_over_to_this_executable_and_refuses_another_build` 偶发报 `Held { executable: Some(<测试程序自己>) }`，当时没修。
- 根因：锁是 `flock`，归属于打开的文件本身，`InstanceLock` 原来只靠 drop 关文件放锁；同一测试进程里别的线程正在起的子进程在执行自己的程序前握着父进程打开文件的副本，drop 后锁被副本撑住，同进程马上再抢就被拦。报错里的名字是测试程序自己，只因锁文件留着上一任写的名字，不是记录残留。详见 L-113。
- 改了哪些文件：`src/crates/platform/src/instance/mod.rs`（`InstanceLock` 实现 `Drop`，先 `file.unlock()` 再关；字段 `_file` 改名 `file`；新增回归测试 `letting_go_frees_the_lock_while_a_starting_child_still_has_the_file`）；`docs/LESSONS.md` L-113。原有测试未改。
- 测试：回归测试先红 `test result: FAILED. 9 passed; 1 failed`，加 `Drop` 后 `test result: ok. 10 passed; 0 failed`。三条全量：`pnpm run check` 退出 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 各 `test result` 合计 1533 passed、0 failed，前端 `ℹ pass 636` / `ℹ fail 0`，Chrome 插件 `ℹ pass 353` / `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 90` / `ℹ fail 0`。第一次跑 `pnpm run check` 退出 101，是新 worktree 没跑 `scripts/setup-worktree.sh`（`resource path resources doesn't exist`，L-01），补跑后重跑全过。
- 验证：压力复现。仓库内临时测试（未提交）原测试主体循环 500 轮、旁边 4 个线程不停起 `/usr/bin/true`：修前 `failures=37`、报错与现场一致，修后 `failures=0`。独立复现程序 2 万轮：不起子进程 0；`posix_spawn` 133；走 fork 的起法 638–971；先 `unlock()` 后全部 0。单靠全量连跑复现不出：修前测试程序全量 200 次（6 并发）、600 次（16 并发）这条都没挂。证据 `~/Library/Application Support/postpane/evidence/2026-12-15-instance-lock-flaky/`。
- 截图：无（无界面改动）。
- 发布与回读：无需发布（本次复现的「放手后同进程马上重抢」发生在测试里；正式启动时钩子锁抢不到也会放掉已拿到的数据锁，改后这一步同样立即放锁，行为只会更及时）。
- 与授权不一致之处、遗留问题、范围外发现：`clients/chatgpt/unix.rs`、`local_tools/unix.rs`、`hooks/unix.rs` 三处通道锁同样只靠关文件放锁，未改、未证实出过偶发，记在 #740。修前 600 次全量压力里另挂过 1 次 `handoff::tests::driver::a_refresh_that_waits_for_the_data_thread_does_not_hold_the_reading_thread`（16 并发、高负载），与本改动无关，未查。#716 其余几条不在本轮范围。
- 审查：Codex 独立只读审查（`gpt-6.3-astra`、high）受审 `3dc89509` 出口「通过」，P1 0、P2 0；P3 一条（注释写成各平台都会继承副本，Windows 锁文件不可继承）已在第二个提交改成只说 macOS 和 Linux，对最终提交 `7d2e3f64` 复审出口「通过」，P3 两条措辞（「所有打开文件」过于绝对、「锁放手只发生在测试里」范围过宽）已在第三个提交改掉，只改文档和注释。原文 `evidence/2026-12-15-instance-lock-flaky/codex-review-r1.txt`。
- skill 进化：无。
- 本轮新坑：L-113。

## 动效测试 CI 偶发失败修掉：减少动效时只数真正持续的动画（#714、#716，2026-12-15，Claude，会话按 #716 派单修 CI 偶发；已提交、无需发布）

- 时间：开工 `2026-12-15 12:34`。来由：`motion-runtime.test.ts` 两条测试近三天在 CI 上挂了四次（run 49000731987、49077272045、49084123268 第 2 次、49105835817），每次都要重跑检查，拖慢 #722、#725、#723 的合并。
- 根因：断言都在第三次观察（从开切回关之后，原文件第 188、206 行），不是派单里写的第一次。场景通知在挂载后 400 毫秒送到，等待小签挂满 5 秒（`TAG_NARROW_MS`）收成窄条，约在挂载后 5.4 秒；减少动效时 `global.css` 把过渡压成 0.01ms、不删掉，收窄这一下起一批过渡，下一帧才结束（本机诊断在收窄那一刻列出 19 个 0.01ms 过渡；CI 那 19 个没有逐个列出，全部来自收窄是高可信推断）。第三个观察窗的末尾取样正在挂载后 5.4 秒前后，CI 慢时就落进这一帧。不是产品缺陷：0.01ms 是减少动效的既定做法（`global.css` 注释写明），现有测试只锁了循环次数为 1，没有锁 0.01ms。
- 改了哪些文件：`src/packages/hud/test/motion-runtime.test.ts`（侧栏和悬停面板两处计数只数持续超过 1 毫秒或无限循环的动画，读不出时长的也算）；`docs/LESSONS.md` L-112。产品代码、小人动效未改。
- 测试：`pnpm run check` 退出 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」（前端 `ℹ pass 636` / `ℹ fail 0`）；`node --test tests/*.test.mjs` `ℹ pass 90` / `ℹ fail 0`；`node --test src/packages/hud/test/motion-runtime.test.ts` 连跑 5 次均 `ℹ pass 4` / `ℹ fail 0`。按审查改完后重跑：`pnpm run check` 退出 0；`pnpm test` 第一次「6 套，失败 1 套」，挂的是 Rust `instance::tests::a_second_launch_hands_over_to_this_executable_and_refuses_another_build`（`host/src/instance.rs:141` 抢锁报被自己占着），和本 PR 无关，单独连跑 5 次全过，全量重跑「6 套，失败 0 套」；`node --test tests/*.test.mjs` `ℹ pass 90` / `ℹ fail 0`；正式文件连跑 3 次 `ℹ pass 4` / `ℹ fail 0`；PR 第一个提交的 GitHub 检查 `check` 通过（run 49466838645，两条测试读数 `running` 均 0，开着时 1）。
- 验证：复现脚本把第三窗取样对准收窄那一刻：修前连跑 5 次全挂（`running: 18`，断言行对应原文件 188、206）；修后同一时刻原始计数仍 18、新判定 0，连跑 3 次全过；反证在第三窗塞 4 秒动画，挂 `running: 1`。正式文件修后连跑 5 次 `ℹ pass 4` / `ℹ fail 0`。CPU 降速 6 倍复现不出（降速同时拖慢收窄和取样）。证据：`~/Library/Application Support/postpane/evidence/716-motion-runtime/zz-repro.test.ts`。
- 截图：无（只改测试）。
- 发布与回读：无需发布（只改测试和文档）。
- 与授权不一致之处、遗留问题、范围外发现：派单说失败在第一次 `watch()`，CI 日志实为第三次，已按日志纠正。#716 里另几条（Chrome 插件两条、Rust 钩子一条）不在本轮范围，#716 不关；#714 就是这一条，随本 PR 关。第一个观察窗理论上也会踩中通知到达那一刻（复现时见过 `running: 15`），同一判定已覆盖。Rust `instance::tests` 那条抢锁偶发未登记过 issue，本轮不修，作为后续。
- 审查：Codex 独立只读审查 HEAD `2ecdb2ad` 出口「通过」，无 P1；P2 一条（19 个的精确归属只算推断）、P3 三条（失败次数写错、现有测试没锁 0.01ms、`Number(...)` 读出 NaN 时会漏计），都在本 PR 第二个提交里改掉（判定改成 `!(activeDuration <= 1)`，读不出时长的也算）。
- skill 进化：无。
- 本轮新坑：L-112。

## 上游 Agent HUD 对照后的三项借鉴：审批卡与空日志（#719）、侧栏窗口深度（#720）、互发消息送达（#721）（2026-12-13 至 12-15，Claude，常浩 2026-12-13 回「2345都做，1不用管」、「悬停验收」、「砍掉补送通知」，2026-12-15 回「修完这轮就合并」；三个 PR 均已合并，已从 main `f823360a` 装机回读）

- 时间：开工 `2026-12-13 14:19`。来由：常浩要对照上游 Agent HUD（`jazzenchen/agent-hud-open`，0.7.8）最新主线找可借鉴之处；对照后报了 5 条，常浩选做第 2 到 5 条，第 1 条（Antigravity 本地服务封号风险）维持现状。
- 改了哪些文件：#722（#719）`core/src/requests.rs` 与新拆的 `requests/validate.rs`（在自己窗口里问的审批卡不再按等待时间收走）、`core/src/log_files/stamp.rs`（空 `-wal` 不计入指纹）、DeepSeek 插件提问两处加锁后复查；#725（#720）宿主 `hud/depth.rs`、`hud/depth/model.rs`、`hud/macos/web_view.rs` 与前端 `HUDCanvas.tsx`、`lib/depth-follower.ts`、`lib/use-hud-depth.ts` 等（Mac 上窗口平时只盖贴边一条，悬停和动画时长到整块画布，网页视图始终整块画布、窗口只做裁剪框）；#723（#721）`messaging/src/` 下 `held.rs`、`rejoin.rs`、`replaces.rs`、`withdraw.rs`、`passes.rs` 等与平台 `delivery/journal.rs`、`claude_plugin/mod.rs`（对方插件不在时扣着、重新报到后补送一次，先写账本再交付；结果带 `delivered` 三态；`replaces` 撤回替换）；`docs/DECIDED.md` 三行；`docs/LESSONS.md` L-110、L-111。
- 测试：三个 PR 合并前各在变基到最新 main 后重跑。#723 最终 `pnpm run check` 退出 0，`pnpm test`「全量测试汇总：6 套，失败 0 套」，`node --test tests/*.test.mjs` `ℹ pass 90` / `ℹ fail 0`，消息模块 `112 passed; 0 failed`；#725 同三条全过（Rust 1464、前端 636）；#722 同三条全过。各轮先红后绿记录在 `evidence/2026-12-13-721-message-delivery/`、`evidence/2026-12-13-720-hud-depth/`。
- 审查：Codex 独立只读复审。#722 两轮通过；#725 六轮通过（遗留 P2 记 #726）；#723 九轮，第九轮仍有 1 条 P1（以本人身份发送时同文消息歧义导致计数漏算），常浩 2026-12-15 定带已知限制合并，记 #736。期间常浩定砍掉「补送成功后通知发件方」，移到 #727。
- 验证：#725 真环境通过：第三轮包常浩实机回「有闪」，55 帧每秒录屏抓到改尺寸时空白 1 到 2 帧；第四轮改为网页固定整块画布后两次录屏 843 帧空白 0，常浩回「悬停验收」；合并后主线包复验两次 839 帧空白 0、悬停中段面板完整展开（`evidence/2026-12-13-725-main/flash/hover1-sheet.png`）。#723 只到单元测试和替身：装机后 `get_message` 返回带 `delivered` 字段、工具说明含新状态，补送与撤回的真实情形没有在两个真会话之间实测（实测要往别的会话送消息）。#722 装机后日志正常。
- 截图：`evidence/2026-12-13-725-main/flash/`；其余无界面改动。
- 发布与回读：#722 合并 `8581a241`；#725 2026-12-13 19:45 合并 `e8264400`，19:48 主线包 `b21944222a19` 装机回读；#723 2026-12-15 12:26 合并执行器按策略合并（记录 `m-20261215122622-89d70d`）→ `f823360a`，12:29 从主线打包，`install.sh 723-main --takeover`（装前是 Codex #732 分支包 `3aadea63bb8a`，#733 已合并进主线，本包已含），产物 = 已装 = `8388c8c483a8`，签名一致，冒烟侧栏在动，12:29:53 插件连上、没写「版本对不上」。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-12-15-723-main/PostPane-3aadea63bb8a.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 代你定（已在会话里逐条报告）：Claude 桌面版提问照旧按「等待回答」筛；撤掉上游的读日志 400 毫秒上限；保留 `get_message`（#586 靠它读回复）；删掉第一轮自加的「常浩换话题后扣着的消息作废」规则，回到上游做法；#723 补送改为先写账本再交付；#725 带 #726 的 P2 先合并。
- 与授权不一致之处、遗留：#723 已知限制 #736（含 R9-P2-01 普通排队消息时钟过期仍报确定未送达、R9-P2-02 跟进时长口径、R8-P2-01 正文引用旧标签误匹配等）；补送通知 #727；#725 遗留 #726（退避上限回归、静置时序、拖动异常回读）；DeepSeek 插件提问卡寿命 #724。CI 上 `motion-runtime.test.ts` 动效开关测试 12-13、12-14 在三个不同分支偶发失败，读数都是首次观察 `running: 19`，记在 #716，未修。修 #723 的子代理 12-14 14:38 前后用 `pkill -f "node src/tooling/test-all.mjs"` 停自己的测试，可能误停别的会话的全量测试，无法事后确认。
- 本轮新坑：L-110、L-111。
- skill 进化：E 待批：postpane-round「审查」一步加一句「同一模块第二轮复审仍有 P1，先补状态表与持久化顺序再修；第三轮还收不住带推荐问常浩」，以及「发起 Codex 复审后协调方自己监视任务状态文件」（来由 L-110）。

## 接力发送与回信恢复（#732，2026-12-15，Codex，获准公开脱敏修复、审查通过后合并装机，已提交代码，未发布）

- 时间：开工 `2026-12-15 01:23`。排查送审失败、长时间等回信和接力回程停滞。
- 复审：首轮发现重试过程中用户抢先发送可能再次点击，缓存写入不返回时又可能放行误关。两项均在隔离 Chromium 先复现再修复，涉及 `page.js`、`content.js` 与 `background.js`。延长新开会话不明回执的只读等地址时间至正常 60 秒。
- 第二轮复审：修复首次消息到达前用户已经动手、清理意图未写入就重启后再认领旧稿。另修补注入时错误中断进行中的发送。新用例对照旧版本 `790bb275` 均失败，修复后后台和隔离 Chromium 的接力专项 `ℹ pass 16` / `ℹ fail 0`。重启后只靠旧的续审缓存无法再清理输入框，无法确认归属时保留草稿。
- 主线：✅ 复现与回归保护，✅ 宿主与插件修复，▶ 当前版本审查及 CI，待合并装机和本人验收。
- 改了哪些文件：宿主 `handoff.rs` 及其子模块按请求核实超时边界上的确认，单独更新各封回程信，区分其他提问的进度。插件 `background.js`、`content.js`、`manifest.json` 0.2.31 处理只读查证、并发缓存、后台重读。相应测试和异常表同步。
- 测试：先复现后修复。代码 `ce73efe9` 的 `pnpm run check` 退出 0，`cargo test -p agent-hud-host --lib relay_recovery` 结果 `8 passed; 0 failed`，插件后台 `ℹ pass 154` / `ℹ fail 0`，Chromium 和页面补读专项 `ℹ pass 4` / `ℹ fail 0`。首轮 `pnpm test` 原样结果「全量测试汇总：6 套，失败 0 套」，`node --test tests/*.test.mjs` `ℹ pass 90` / `ℹ fail 0`。首轮补强后全量复跑 6 套失败 0 套，Chrome 347/347。返修 `90ef859c` 新增四项专项 `ℹ pass 4` / `ℹ fail 0`，三组各 1000 次故障重放结果不变，最终全量复跑结果见 PR。
- 验证：替身通过。隔离 Chromium 加载真实插件，站点为本地合成页面。与 `52869592` 对照，每场景重复 1000 次，可能点过时第二次携带待发正文、并发丢失草稿记录分别从 1000 次降至 0 次，明确没点后重试失败均为 0。未测线上故障率。保留原有全部测试和断言。证据在本机 `evidence/20261215-relay-stability-01a27593/`。
- 截图：无界面改动。
- 发布与回读：未发布。待通过后从 main 打包、备份安装并核对插件加载版本。
- 范围外：外部服务耗时、浏览器真正离线不能保证自动恢复，不把无进度当成写完。
- 本轮新坑：无。
- skill 进化：无。

## 新开 ChatGPT 对话时，ChatGPT 恢复出的驿窗旧送审不再被当成常浩的草稿（#728）（2026-12-14，Claude，常浩 2026-12-14 原话「帮会我修复这个bug」；PR #729 已合并 `4a04f0ed`，已从 main 装机回读；插件 0.2.30 已重新加载，真实 Chrome 自检复跑通过）

- 时间：开工 `2026-12-14 13:36`。来由：新开审核对话反复停在「ChatGPT 输入框里有你没发出的字」，常浩截图（#228 done-audit 1.0.1 送审）。
- 原因：本机 `handoffs.json` 11 次全是新开对话（`notOpened`、对话号为空），续审一次没有；12-14 自检也因此失败。13:3x 在常浩 Chrome 新开 `chatgpt.com` 只读查看：输入框自动恢复出驿窗 12:21 已开出、已审完的首轮送审 `【驿窗送审 h1a272c8962b02~0】…`（去空白 833 字）。ChatGPT 把新对话页输入框的字存成草稿、下次新开原样放回；插件开新对话只认这一次的字，把自己的旧送审当成常浩草稿停下。
- 改了哪些文件：`background.js`（新开对话记整段话的指纹 `openedPrints`，去空白 SHA-256，最近 20 条，`chrome.storage.local`，只存指纹；送字和问空白页能不能关时带上；读不到不写）；`page.js`（`print`、`leftBefore`、`still`：新对话页输入框整段与指纹一字不差才认领，动手那一刻同步核对页面上当前那个输入框，等待期间被重画两个都不动）；`content.js`（送字、`closable` 按指纹判断，`closable` 改异步）；`manifest.json` 0.2.29 → 0.2.30；`docs/chatgpt-channel.md`；`docs/LESSONS.md` L-109。
- 测试：新增 `page.test.mjs` 7 条、`content.test.mjs` 1 条、`background.test.mjs` 2 条；修前复现 `red.txt`，拿掉修复六条挂 `red-r2.txt`，各轮返修前的版本上新测试都挂（`red-r3.txt`、`red-r4.txt`）。改了原有测试 1 处（`composer()` 加可选参数 `secure`，不传时行为不变）。`pnpm run check` 退出 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 636/636，Chrome 插件 335/335）；`node --test tests/*.test.mjs` `ℹ pass 90` / `ℹ fail 0`。证据 `evidence/2026-12-14-728-open-leftover/`。
- 审查：Codex 独立只读四轮（没走 ChatGPT 接力：新开对话会撞上这个 bug）。第 1 轮（请求行正则版）返修 P1-01（补在驿窗字后的字被删）、P1-02（草稿里抄请求号被删）→ 改认指纹；第 2 轮返修 P1-03（算指纹期间补字）、P2-01（读失败覆盖）；第 3 轮返修 P1-03 余下的输入框重画路径；第 4 轮（受审 `74fafbe8`）通过，未决 P0 0、P1 0。原文 `codex-review*.txt`。
- 验证：替身通过（真 Chromium 页面替身 + 插件测试）。真实 Chrome 里的新开对话要插件重新加载到 0.2.30 后才验得了。
- 真环境复验（17:10 补）：常浩 17:06 重新加载插件（`postpane.log` 17:06:53 重连后不再写「版本对不上」）。把今天失败的自检复跑一次（`self-check/state.json` 的 `done` 清空，原状态和第一次结果备份在 `evidence/2026-12-14-728-open-leftover/self-check-*.json`）：17:08:13「结果通过：7 秒送出，11 秒收到回信（2 字）；页面认得全；插件 0.2.30 与驿窗一致」。这是真实 Chrome 里新开对话一次，不含「输入框里有驿窗上一轮送审残留」那一路：那份残留已在 15 点后清掉，带残留的真实情形要等下次新开对话自然遇上。17:12 只读看了「驿窗自检」项目的新对话页：ChatGPT 已把刚发出的「自检 2026-12-14，只回 OK」放回输入框（去空白 17 字），没动它；明天的自检要发「自检 2026-12-15…」，与残留不同，正好走「认指纹清掉旧开场」这一路，结果看 `postpane.log` 的「PostPane self-check 2026-12-15 结果…」，没过会弹「驿窗自检没通过」通知。
- 截图：无界面改动。
- 发布与回读：2026-12-14 15:22 合并执行器按策略合并（记录 `m-20261214152217-9e46c6`）→ `4a04f0ed`，主目录已拉齐。合并前守卫要求「动了原有测试」那一项另审，`change-review.mjs review` 交 Codex 审过通过。15:23 从 `4a04f0ed` 打包，`install.sh 728-open-leftover`：装前 `b21944222a19` 已备份，产物 = 已装 = `2e45348aa4f3`，签名一致，冒烟侧栏在动、小人正常。15:23:57 日志「插件 0.2.29，驿窗按 0.2.30 打包」，等常浩重新加载。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-12-14-728-open-leftover/PostPane-b21944222a19.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 代你定：清掉常浩 Chrome 新对话页里那份残留（`h1a272c8962b02~0`，驿窗 12:21 已发出、已审完的送审）｜因为：0.2.30 之前没记指纹，新版也认不出，不清下次新开照样被拦｜撤回：原文备份在 `evidence/2026-12-14-728-open-leftover/leftover-h1a272c8962b02~0.txt`，粘回新对话页即可｜证据：清前去空白 833 字与备份一致，清后另开新对话页输入框 0 字。
- 遗留：ChatGPT 为什么发出后不清新对话页草稿，驿窗管不了。
- 本轮新坑：L-109。

## 关闭 #544 接力治本：#701 修完、插件 0.2.29 已重新加载（2026-12-13，Claude，常浩 2026-12-12 回「都按推荐」：接着修 #701、修完再关 #544；只改文档，已提交 main；无需发布）

- 时间：开工 `2026-12-13 15:55`。来由：派出会话告知 PR #707、#713 已合并（main `8581a241`、插件 0.2.29），按常浩「修完再关」收尾。
- 改了哪些文件：`CURRENT.md`（本节；#701 一节「发布与回读」补记装机和插件版本）。
- 测试：未跑（只改文档）。`node --test tests/*.test.mjs` 交接格式检查见提交前结果。
- 验证：本机 `/Applications/PostPane.app` 是 12-13 15:06 在主目录打的包，主目录 HEAD `8581a241`（15:04 提交，之后无新提交，`src/` 无改动），推断就是 main 当前版本（依据打包时间和提交时间，没有逐字节比对）。更正（16:05 补）：15:54 另一会话把 #720 的测试包装了上去（`.claude/worktrees/720-hud-depth` `826ec03a`，PR #725 未合并，基于 main `0d992865`），含 #700、#704 的修复，不含 `8581a241`（#719）；本会话没有覆盖它，#720 合并后由那边从 main 装机。15:55 连上插件仍没写「版本对不上」。插件 0.2.29 已重新加载：`postpane.log` 14:36 插件断开 0 秒重连，之后 15:06、15:39、15:43 三次启动连上插件都没写「版本对不上」（`src/crates/platform/src/clients/chatgpt/version.rs` `hello`：每次连上都核对，对不上必写一行）。#701 的真实情形（两次找话同时在路上）至今没出现：`handoffs.json` 200 张接力里没有一张记过找话编号 `looked`，没验，要等真遇上。
- 截图：无界面改动。
- 发布与回读：无需发布；PR #710（插件测试固定等待改为等到回答写完）已合并 `28694df1`，只改测试、不用装机。
- 遗留：#708（较新的找话发送失败后，上一次的「不在」要多等一次重读）、#709（插件测试里其余 19 处固定等待）、#714（前端「动画」开关测试偶发失败）另行处理；#544 第 3 条里没验的几项（送进指定对话的第一段「说不清」、被顶替、标签页回收的真实情形、#701 的乱序）都要等真遇上才看得到。已清理 worktree `701-look-id`、`content-test-wait` 和本地备份分支。
- 主线：接力治本｜✅ 0–6、缺口 1–5、#665、第 44 条、#668、五条验收、#699、#701、#710｜#544 已关。
- 本轮新坑：无。

## Chrome 插件工具栏图标：连上驿窗、收到名单时彩色，否则变灰并写明原因（#712）（2026-12-13，Claude，常浩在 chatgpt-clipper 会话里提出「插件挂着正常工作时彩色、出问题变灰」，经协调会话派单；PR #713 已合并 `5671e43f`，已从 main 装机回读；插件 0.2.29 待常浩重新加载后核对真实 Chrome 工具栏）

- 时间：开工 `2026-12-13 00:33`。来由：工具栏上驿窗插件一直是灰色字块（清单里没有 `action`，插件也没有图标），看不出它有没有在工作。
- 改了哪些文件：`manifest.json` 加 `action`（默认灰色，提示「有问题：正在连接驿窗」）和插件图标，版本 0.2.28 → 0.2.29；`icons/` 8 张（驿窗应用图标「驿灯」裁边缩成 16/32/48/128，灰色版按亮度去色）；`background.js` 新增 `showState`：当前连接上收到驿窗的名单（`watch`）算正常，连接打开、收到名单、断开时重新判断，提示写插件名、版本和状态，断开时按 Chrome 的原因写（找不到转接程序、转接程序不认插件、驿窗没开）；`docs/chatgpt-channel.md` 一条说明。不加权限，点图标不做任何事。
- 测试：新增 `test/toolbar.test.mjs` 6 条（旧代码上 6 条全红）；`chromium.test.mjs` 新增 2 条真 Chromium：没有转接程序时提示「找不到驿窗的转接程序」、两套图标 Chrome 都能加载；用替身转接程序走真实 Native Messaging 通道，收到名单显示「正常：已连上驿窗，名单里 2 个会话」，替身退出后变灰写「驿窗没开」。最终版本本机插件测试 `ℹ tests 325` / `ℹ pass 325` / `ℹ fail 0`；GitHub 检查 run 49073055950（`f27afce4`）一次通过「全量测试汇总：6 套，失败 0 套」。改了原有测试 1 处（`chromium.test.mjs` 的 node:fs 导入补函数），Codex 审过通过。
- 审查：ChatGPT 审查链 `r1a26b208c4c06`：第 1 轮证据不足暂停（要当前提交的全量检查和正常连接的真实浏览器证据），补了替身转接程序测试后第 2 轮通过（受审 `a8e66ba9`，P2-01 默认提示加了「有问题：」，P2-02 失败不重试判定不用做）；之后 main 两次升插件版本，变基改 0.2.29，第 3 轮确认通过（受审 `f27afce4`）。中间一次确认送审因 ChatGPT 新会话两分钟没打开而失败，那张接力已结束。
- 验证：替身通过（真 Chromium + 真实 Native Messaging 通道 + 替身转接程序）。真实 Chrome 工具栏没验：合并前插件装不进常浩的 Chrome，另起浏览器接真驿窗会挤掉常浩正在用的连接（驿窗只认最新连接）。**未在真实环境验证**，要常浩在扩展页重新加载插件后截工具栏图核对。
- 截图：无（真实 Chrome 工具栏截图待重新加载后补）。
- 发布与回读：2026-12-13 14:03 合并执行器按策略合并（记录 `m-20261213140335-62feb1`）→ `5671e43f`，主目录已拉齐。14:04 从 `5671e43f` 打包，`install.sh 712-toolbar-icon`：装前 `c22ca584b70a` 已备份，产物 = 已装 = `7f6499391320`，签名一致；冒烟截不到侧栏（锁屏或显示器休眠），没法看小人，本次驿窗应用只多编进一个插件版本号。14:04:39 日志「插件 0.2.26，驿窗按 0.2.29 打包」，插件 5 秒内重新连上。证据 `evidence/2026-12-13-712-toolbar-icon/`。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-12-13-712-toolbar-icon/PostPane-c22ca584b70a.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 遗留与范围外：插件版本号三次被并行 PR 撞号（#704、#707、#718 先后合并），每次都要变基改号、重跑检查、重新送审；GitHub 检查两条偶发失败记在 #716（插件「没发出去的话报不在」、钩子「驿窗重启时请求转给新进程」）。
- 本轮新坑：无。

## 最小化窗口里重新加载、没画出来的 ChatGPT 页面不再记成「页面改版」（#717）；#693 第三次合盖实测通过（2026-12-13，Claude，常浩 2026-12-13 在工作台会话亲手回「插件已重新加载，现在测」「已经叫醒了」「把 #717 也修了」；PR #718 已合并 `13ff520`，已从 main 装机回读；插件 0.2.28 待常浩重新加载）

- 时间：开工 `2026-12-13 12:03`。来由：#693 第三次合盖实测，醒来后的一次重读被记成 `changed`，差一次就误停。
- #693 第三次实测（插件 0.2.26）：12:04:21 开写 300 条长回答（接力 `h1a26d92b45101`），12:04:33 `pmset sleepnow`，12:04:38 睡下，12:04:40、12:04:53 两次后台短暂唤醒（各约 10 秒），12:05:03 起深睡 220 秒，12:08:43 常浩按电源键叫醒。第一次短暂唤醒时影子读取看到这条回答 `in_progress`、317 字，证明睡下时确实写到一半。三点都过：没收半截（12:10:48 收下完整 11792 字、300 条齐全，没多发补格式）；醒来先重新加载再读（12:09:06 `reloaded: true`）；没误报「页面改版」。#693 已关单。险情：12:09:06 那次重读 `changed`（缺 `composer`、`turns`，`minimized: true`），服务端 12:08:45 已写完，收信晚约 2 分钟，开 #717。证据 `evidence/2026-12-13-693-lid-sleep-3/`。
- 原因：Chrome 窗口最小化，重新加载的页面不画；`drawnInFront` 只把标签页设成窗口当前页、不还原窗口，仍不显示；`outcomeOf` 有缺项就判 `changed`，分不出改版和没画。
- 改了什么：`content.js` 重读回答在体检有缺项、页面没显示（`document.visibilityState` 为 `hidden`）时带 `away: true`；`background.js` `outcomeOf` 在判 `changed` 前，最新一轮既没确认答完也没确认在写（`loaded: false`）又带 `away` 的报 `unloaded`（照常退避重读，不进「页面改版」连续计数），`missing` 照样带回。页面显示着仍缺，或最新一轮已答完或在写只缺别的，照旧 `changed`。插件 0.2.26 → 0.2.28（#713 占 0.2.27）。`docs/chatgpt-channel.md`（`reread` 一格、页面体检一条）、`docs/接力异常全表.md` 第 56 条、`docs/LESSONS.md` L-108。
- 审查：ChatGPT 审查链 `r1a26dbc9c6302`。第 1 轮「证据不足暂停」，只因当时 CI 没跑完；PP717-P2-01 缺「没显示 → 切前台显示出来仍缺 → `changed`」的转换测试、注释不准，已补测试改注释。第 2 轮通过（受审 `03f1e51a`，未决 P0 0、P1 0）；PP717-P2-02 文档把 `loaded: false` 写成「一条对话都没画出来」，合并前已改（`0b30dd54`）。
- 测试：新增 `background.test.mjs`「loaded again and drawing nothing in a window not shown, the page is not told as changed」（四种情形）、`content.test.mjs`「asked to read again, a page not shown says so with what it lacks」，修前两条都挂（`red.txt`）。没动原有测试。`pnpm run check` 退出 0；`pnpm test` 6 套失败 0 套（Chrome 插件 317 条通过）；第 1 轮后插件全套 614 条通过；`node --test tests/*.test.mjs` 90 条通过；CI run 49071581510 success。证据 `evidence/2026-12-13-717-minimized-undrawn/`。
- 验证：替身通过（插件测试）。真实环境要常浩把插件重新加载到 0.2.28；合盖复测要他再开口。
- 截图：无界面改动。
- 发布与回读：2026-12-13 13:38 合并执行器按策略合并（记录 `m-20261213133858-064ef1`）→ `13ff520c`，主目录已拉齐；合并前 main 上插件 0.2.26，#713 还开着（0.2.27），已通知 #713 的会话并在 #713 留言改 0.2.29。13:40 从 `13ff520c` 打包，`install.sh 717-minimized-undrawn`：装前 `40857e1c9532` 已备份，产物 = 已装 = `c22ca584b70a`，签名一致，冒烟侧栏在动，装前装后差 0.68%（落在小人和计数签上）。13:40:16 日志「插件 0.2.26，驿窗按 0.2.28 打包」，等常浩重新加载。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-12-13-717-minimized-undrawn/PostPane-40857e1c9532.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 本轮新坑：L-108。

## 「写作」块的回答只读正文，不读块头和追问建议，认不出就不读；核实送达时页面不肯重新加载也带回原因（#706、#705）（2026-12-13，Claude，常浩 2026-12-12 回「先修再测」；PR #707 已合并 `2015ae2e`，已从 main 装机回读；插件 0.2.26 待常浩重新加载）

- 时间：开工 `2026-12-12 23:16`。来由：#693 第二次合盖实测收下的回信，开头多了「写作」，末尾四行后面多了三条追问建议，驿窗因此多发了一次补格式；#703 审查 PP702-P2-02 转来的 #705 一起做，省一次插件重新加载。
- 查到的：在 Chrome 新标签页里当场看着 ChatGPT 写完一个写作块，挂监听抓到真实结构（2026-12-12 23:54）：写作块装在 `[data-client-defined-widget="writing_block"]` 组件里；追问建议在同一组件里、写作块旁边，画了两份（按钮一份、纯文字一份），插件读进正文的是纯文字那份。建议在回答写完约 3 秒后出现，刷新后没有。我第一版按截图猜建议在写作块内，猜错了，审查第 1 轮打回。
- 改了哪些文件：`page.js`：`SEL.writingWidget`、`SEL.writingText`；`blocks()` 遇到写作块或它的组件只读块的正文容器，组件里别的不读（约定组件里写作块以外都是界面）；认不出时不硬读：组件里找不到写作块、或写作块里找不到正文容器，`lastReply` 的正文为空（插件不报写完），`shape` 报缺 `writing`；`chatgpt.rs`：`writing` → 「写作块正文」；`background.js`：`find` 里页面不肯重新加载时 `found` 带 `heldBy`；`desk_finding.rs`：收到带 `heldBy` 的 `found` 写一行 `turns.jsonl`（`phase: "find"`）并记 `postpane.log`；插件 0.2.25 → 0.2.26（#704 先用了 0.2.25）。真实结构样本 `src/apps/chrome-extension/test/fixtures/writing-block.html`。`docs/chatgpt-channel.md`（写作块一段、`found` 字段、体检缺项）、`docs/接力异常全表.md` 第 55 条、`docs/LESSONS.md` L-107 补一段。
- 审查：ChatGPT 审查链 `r1a26aeeaa2503`。第 1 轮返修：PP707-P1-01 建议的真实位置没核实（已抓真实结构并按它改）、PP707-P1-02 找不到正文整块照读会把问题带回来（改为不读）、P2-01 `found` 字段表、P2-02 送达核实日志无测试（改写 `turns.jsonl` 并测）。第 2 轮返修：PP707-P1-03 组件在、块标记变了时整组件被跳过却不报读不懂（已修，补测试）；P2-03 组件规则会不会误伤组件前后正文（补测试，照读）；P2-04 交接和 PR 说明过期（本节重写）；P2-05 连续「页面改版」计数重启清零（转 #711）。 第 3 轮通过（受审 `915a7e4e`，未决 P0 0、P1 0）；P2-06 测试数口径已在 PR 说明和本节写清；P2-07 完整跨层联测转 #715。
- 测试：每轮新测试在上一版上挂（`red.txt`、`red-round2.txt`、`red-round3.txt`），修后过。统计口径（审查第 3 轮 PP707-P2-06）：本机 `node --test src/apps/chrome-extension/test/*.test.mjs` 315 条全过；CI 里 `pnpm test` 的「Chrome 插件」一套 312 条（311 过、1 条缺本机自检样本跳过）；本机 `cargo test -p agent-hud-host --lib handoff` 398 条全过（含 #704）；`pnpm run check` 退出 0；`pnpm test` 6 套失败 0 套；CI run 49001920510 success。手写写作块样本挪了一个闭合标签，交 Codex 审通过。证据 `evidence/2026-12-12-706-writing-block-text/`。
- 验证：未装机；插件要常浩再重新加载一次，然后第三次合盖实测。
- 截图：无界面改动。
- 发布与回读：2026-12-13 01:29 合并执行器按策略合并（记录 `m-20261213012934-66a57e`）→ `2015ae2e`，主目录已拉齐；合并前 main 上插件 0.2.25（#704），#713 还开着，本 PR 用 0.2.26，已告知协调会话 #713 合并前改 0.2.27。01:30 从 `2015ae2e` 打包，`install.sh 706-writing-block-text`：装前 `ff53fb2aa8cb`（主目录 00:45 装的 #704 包）已备份，产物 = 已装 = `40857e1c9532`，签名一致，冒烟侧栏在动，装前装后差 0.30%。01:30:59 日志「插件 0.2.24，驿窗按 0.2.26 打包」，等常浩重新加载插件。证据 `evidence/2026-12-13-706-writing-block-text/`。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-12-13-706-writing-block-text/PostPane-ff53fb2aa8cb.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 本轮新坑：L-107（补）。

## 接力：同一段话的两次找话乱序回来时，早派出那次的「不在」不再把已送到的一轮退回（#701）（2026-12-12，Claude，常浩 2026-12-12 回「都按推荐」：先修 #701、修完再关 #544；PR 见 #701，合并装机情况见本节「发布与回读」）

- 时间：开工 `2026-12-12 21:55`。来由：#700 第 4 轮审查 PP699-P1-04 转单。
- 原因：驿窗怀疑一段话没送进去时会请插件去对话里找（`find`），每次重读或每 2 分钟可再派一次，不等上一次回来；插件的回报（`found`）只带请求号，分不出是哪一次。早派出那次晚回来的「不在」会把已送到的一轮退回送审前，可能重发。插件的找话命令各跑各的、不排队，真会乱序。
- 改了什么：驿窗派找话时编号（`find` 带 `look`），插件 0.2.25 起回报时原样带回；「在」哪一次回来都认，「不在」只认最近派出的那一次、并且要等派出去的找话都回齐才算（记账在新文件 `sending/book_looks.rs`）。页面落后那条路的编号按接力存盘计数、派出前先存盘，驿窗重启后不重号；「不在」只认这次启动后派出的找话。两条路都改：页面落后的核对（`sending/book_vanished.rs`）和送审没确认送到的查找（`sending/book_finding.rs` `last_look`、`sending/desk_finding.rs`）。插件没带编号（还没重新加载）的照旧处理。插件 `background.js` 回报带回 `look`，版本 0.2.24 → 0.2.25（#703 先合进 main 已用了 0.2.24）。
- 行为变化：两次找话同时在路上、早派出那次先回「不在」时，原来把这一轮退回、通知会话重送；现在不算，等最近那次的结果。
- 审查：ChatGPT 第 1 轮返修。P1-01 最近那次先回「不在」、早派出那次后回「在」时仍会退回：成立，改为等派出去的找话都回齐才认「不在」；P2-01 页面落后那条路的编号重启后从 1 重数、可能和重启前派出的撞号：成立，先改为按秒起算。第 2 轮返修：P1-02 重启后旧找话的「不在」会对上存盘的最近编号、照样退回：成立，改为只认这次启动后派出的找话；P2-01 按秒编号同一秒重启仍会撞：成立，改为每张接力存盘计数、派出前先存盘。第 3 轮返修：P1-02 送审没确认那条路是先发后存编号，发出后存盘前退出仍会重号：成立，改为先预留编号存盘、存成功才发，插件收不到再退回；P2-01 页面落后那条路存盘失败照样发：成立，改为存不上就不发。第 4 轮返修：P1-03 页面落后那条路发不出去的找话留在「在路上」里，后面的「不在」永远等它：成立，改为发失败就划掉（编号不退，不会重用）。改的时候写出 `match self.lock()` 把账本锁一直占着、测试卡死（L-93 重演），已改成先取结果再判断。
- 测试：新增驿窗 3 条（`tests/finding.rs` `looks` 两条、`tests/cut_page.rs` 一条）、插件 1 条；驿窗两条反例去掉修复即红、插件那条改前即红。改了原有测试两处：`book_finding.rs` `a_look_past_a_mending_names_its_prompt` 的期望多了编号 1，`tests/driver.rs` 的替身跟着接口多一个参数（Codex 审过通过）。`pnpm run check` 通过；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 1446 条）；`node --test tests/*.test.mjs` `ℹ pass 90` / `ℹ fail 0`。为过推送前「没有测试保护不许大改结构」的检查，分支从 main 重新起头：先一个只加测试的提交（`tests/cut_page.rs` `book_vanished`、`tests/finding.rs` `desk_finding` 两组，在 main 原代码上通过），再一个提交放全部代码改动，用 `--force-with-lease` 推过两次。另：开发中单独跑插件测试时第一遍挂过 1 条、没留日志，之后连跑两遍和全量都通过。
- 验证：替身通过。真实环境要你把插件重新加载到 0.2.25，并且等两次找话真的同时在路上才看得到。
- 截图：无界面改动。
- 发布与回读：PR #704 审查 8 轮通过（审查链 `r1a26a9e366601`：P1-01～P1-03、P2-01 已修，P2-02 转 #708；第 7 轮是误送进来的 #710），合并 `6faa0217`。2026-12-13 00:45 从 main 打包装机，`install.sh` 回读「产物 ff53fb2aa8cb / 已装 ff53fb2aa8cb」，装前装后的差别是侧栏小签和计数，本次没改界面。插件仍是 0.2.24（日志「this app was built with 0.2.25」），等 PR #707（改 0.2.26）合并后常浩一次重新加载。2026-12-13 补记：PR #707、#713、#718 合并后 main 为 `8581a241`、插件 0.2.29；本机 `/Applications/PostPane.app` 是 15:06 在主目录（HEAD `8581a241`，15:04 提交，之后无新提交、`src/` 无改动）打的包。插件已重新加载到 0.2.29：`postpane.log` 14:36 插件断开 0 秒重连，之后 15:06、15:39、15:43 三次启动连上插件都没有「版本对不上」那行（`clients/chatgpt/version.rs` `hello` 每次连上都核对，对不上必写）。真实环境里两次找话同时在路上的情况至今没出现过：`handoffs.json` 里没有一张接力记过页面落后那条路的找话编号（`looked`），这一项没验，要等真遇上才看得到。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-12-13-701-look-id/PostPane-72e866339acd.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 本轮新坑：无。

## ChatGPT「写作」块被当成输入框和编辑中的提问，页面一直不肯重新加载；拒绝时把原因带回驿窗（#702）（2026-12-12，Claude，常浩 2026-12-12 经工作台会话转达「按剩下的嫌疑定位并修」「拒绝原因要带回来」；PR #703 已合并 `b9610031`，已从 main 装机回读；插件 0.2.24 待常浩重新加载）

- 时间：开工 `2026-12-12 21:45`。来由：#693 合盖实测（常浩同意并在电脑前按键叫醒）：三点里「醒来先重新加载再读」不通过，页面 5 次拒绝重新加载，接力到时限停下。
- 查到的：在同一对话的新标签页里读 DOM（Claude in Chrome，只读）：回答放在「写作」块里，块内 `.ProseMirror[contenteditable="true"]` 排在输入框前面。`SEL.composer` 先找到它，`drafting` 读到的「输入框内容」是回答正文，「正在编辑」那条规则也命中它；`press()` 往这种对话送话会填进回答。连通性探测（`reachable`）本机实测 1–3 秒为主、偶尔超 5 秒，不是这次的原因。
- 改了哪些文件：`page.js`：`SEL.writing`，`SEL.composer` 排除「写作」块，`drafting` 判「正在编辑」时跳过「写作」块；`content.js`：页面拒绝重新加载时回 `{reload: false, why}`（`in-use`/`elsewhere`/`writing`/`sending`/`draft`/`offline`/`stopped`）；`background.js`：`loadIdle` 带出原因（旧页面只回 false 记 `busy`，没回话 `silent`，加载后没报到 `not-back`），重读结果带 `heldBy`；`desk_undrawn.rs`：`heldBy` 写进 `turns.jsonl` 并记一行 `postpane.log`；插件版本 0.2.24 → 0.2.25（#703 先合进 main 已用了 0.2.24）。`docs/chatgpt-channel.md`、`docs/接力异常全表.md`（第 55 条）同步；新坑 L-107。
- 测试：修前 `page.test.mjs` 写作块三条挂两条（`drafting` 为真、送话报 `draft`，`red.txt`），读回答那条本来就过；修后插件 308 条、驿窗接力 380 条全过；`pnpm run check` 退出 0；`pnpm test` `全量测试汇总：6 套，失败 0 套`；`node --test tests/*.test.mjs` `ℹ pass 90` / `ℹ fail 0`。改了原有测试 9 处（拒绝重新加载的断言从「回 false」改成「回 false 并带原因」），交 Codex 审全部通过。证据 `evidence/2026-12-12-702-writing-block/`。
- 审查：ChatGPT 审查链 `r1a26aa3473702` 第 1 轮通过（受审 `815ca072`，未决 P0 0、P1 0），另提 4 条 P2：PP702-P2-01 `silent` 走不到（`by()` 超时给的是 `null`，原判 `undefined`）：已修并补「没回话 → silent」「同意却没报到 → not-back」两条断言；PP702-P2-03 输入框只靠排除写作块：已改成只认 `form` 里的（和发送键、停止键同一口径；没按建议认 `data-composer-markdown`，多一个属性依赖就多一处页面一改就坏），加测试「form 外另有编辑框也不认」，去掉 `form` 限定时这条挂；PP702-P2-02 送达核实那条路不带原因：转 #705；PP702-P2-04 旧后台配新页面脚本：判定不成立，插件重新加载时后台整体换新，旧页面脚本和后台断开、由新后台重新注入，两者不会同时在跑。修补后插件 310 条全过。
- 验证：未装机；插件要常浩在 Chrome 扩展页重新加载后才生效。
- 截图：无界面改动。
- 发布与回读：2026-12-12 22:56 合并执行器按策略合并（`merge_act.py auto`，记录 `m-20261212225627-a3ab7b`）→ `b9610031`，主目录已拉齐。22:58 从 `b9610031` 打包，`install.sh 702-writing-block`：装前 `73356bbd303f`（主目录 21:48 装的 #700 包）已备份，产物 = 已装 = `72e866339acd`，签名一致，冒烟侧栏在动；装前装后差异落在小人、一枚别家回复小签和两枚重启后还没回来的计数小签上。22:58:07 日志「插件 0.2.23，驿窗按 0.2.24 打包」，等常浩重新加载插件。证据 `evidence/2026-12-12-702-writing-block/`。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-12-12-702-writing-block/PostPane-73356bbd303f.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 本轮新坑：L-107。

## 接力：页面落后（最小化窗口只画到早几轮）时按「没画出回信」停下（#699）（2026-12-12，Claude，常浩 2026-12-12 回「都按推荐」：#544 先不关、查清 #699 再修；PR 见 #699，合并装机情况见本节「发布与回读」）

- 时间：开工 `2026-12-12 20:35`。来由：#544 第 3 条复核时发现 12-12 03:03 `h1a2655f290108` 第 6 轮判「对不上」4 次、等满 30 分钟才停。
- 查到的：只读看了那段 ChatGPT 对话（常浩同意）。第 6 轮只有一条送审提问，没有重复；判「对不上」的 8961 字回信是第 2 轮那封（12-11 23:33 已收，字数和内容相同）。标签页在最小化窗口里只画到早几轮，插件把画出来的最新一对提问和回信当成刚写完报上来，驿窗不收是对的。毛病在于没认出真回信没画出：等满 30 分钟，停因说成「写到一半没了动静」，也没让常浩点开标签页。送出时没记下编号是 #664 的改动在起作用（认不准就不记，没错记成旧编号）。
- 改了什么：`answers/desk_undrawn.rs` 重读时页面最新的提问是这张接力更早送的、这一轮的话已确认送进去，照「没画出回信」（#457）计数，连续两次停下；`sending/book_vanished.rs` `doubt` 返回是不是这种情况，原来的「去对话里找这段话」不变。文档：`docs/接力异常全表.md`、`docs/chatgpt-channel.md`。
- 行为变化：这种情况原来等满 30 分钟、停因说「ChatGPT 写到一半没了动静」；现在连续两次重读就停（最早约在送达 7 分钟后），停因说「ChatGPT 已答完，但标签页没画出回信……点开那个 ChatGPT 标签页就能收回」。查明话没送进去的，照旧按没送成处理。
- 审查：ChatGPT 第 1 轮返修。P1-01 页面还在等或出错停下时也会被改判成没画出：成立，改为只认 `told`；P2-01 去对话里找这段话的结果没回来时第二次重读就先停：成立，改为结果没回来不计数；P3-01 常浩接着提问不算落后：原本就不误判，补了测试。第 2 轮返修：P1-02 找的结果是「读不出来」也会放行计数：成立，改为只有找到「在」才接着算。第 3 轮返修：P1-03 两次找话同时在路上时，晚到的「不在」能推翻先到的「在」、把已送到的一轮退回去：成立（上一轮改出来的），改为找到「在」后不再被推翻。
- 测试：`tests/cut_page.rs` 新增 `behind` 七条，去掉修复时对应的五条红、加上后绿。`pnpm run check` 通过；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 1428 条）；`node --test tests/*.test.mjs` `ℹ pass 90` / `ℹ fail 0`。
- 验证：替身通过（假插件回话）。真实环境要等页面再落后一次才看得到。
- 截图：无界面改动。
- 发布与回读：PR #700 审查 5 轮通过（审查链 `r1a26a42aa5300`；P1-01～P1-03、P2-01、P3-01 已修，P1-04 是 main 原有的并行找话乱序问题，转单 #701），合并 `041eefd8`；21:48 从 main 打包装机，`install.sh` 回读「产物 73356bbd303f / 已装 73356bbd303f」，装前装后的差别是侧栏小签和计数这些数据，本次没改界面。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-12-12-699-page-behind/PostPane-5e6d977497b7.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 本轮新坑：无。

## 回信没有消息编号时按提问编号加开头认：重报不再记、半截换成完整的（#673）（2026-12-12，Claude，常浩 2026-12-12 在 #669 会话回「都修了」；PR #695 已合并 `05e84f2d`，已从 main 装机回读）

- 时间：开工 `2026-12-12 19:00`。来由：#670 审查 PP670-P2-02 转单：插件允许回信不带 `messageId`，这时驿窗靠编号的去重和「半截换完整」（#669）都用不上。
- 查到的：没有编号的同一封回信重报，现有代码靠阶段检查（收下后进 `replied`，不再收）已经挡住，我试的三条路径（连报两次、转回后再报、发送途中先到）都不会多算一轮，没找到能走通的多算路径；「半截换完整」是真缺：没有编号时完整那封根本收不进来（修前测试挂在 `tests/no_message_id.rs:46`）。
- 改了哪些文件：`answers/book_cut.rs`：`filled_out` 改成 `again`，先判这一封和最新收下的那封是什么关系。有编号照旧只按编号；没编号时，中间没发过新的送审、`promptId` 和上一封回答的提问相同：内容一样或只是它的开头算重报，不记；以它开头、更长、还没转回的换成完整的，仍算一轮；开头对不上的不收，`postpane.log` 记一行。没有 `promptId` 时内容一样的照样算重报，更长的不收；上一封之后发过补格式的不按内容认，交回原来比对提问原文的路（ChatGPT 补格式时可能原样再回一遍，第一版没考虑这点，6 条原有测试挂了才发现）。`handoff.rs` 调用处改成 `again`；`docs/接力规范.md`、`docs/chatgpt-channel.md` 同步。新测试 `tests/no_message_id.rs` 三条。
- 测试：新测试修前 3 条挂 1 条（`no_message_id.rs:46`，完整那封收不进来，`red.txt`），修后 3 条全过（`green.txt`）；改动前先单独提交 `tests/book_cut.rs` 两条，在旧代码上记录有编号时的现有行为（改动清单要求：`book_cut.rs` 原先没有测试点名）；`cargo test -p agent-hud-host --lib handoff` 371 过 0 挂；`pnpm run check` 退出 0；`pnpm test` `全量测试汇总：6 套，失败 0 套`；`node --test tests/*.test.mjs` `ℹ pass 90` / `ℹ fail 0`。原样输出在 `evidence/2026-12-12-673-reply-without-id/`。
- 验证：只改宿主的认回信规则，没有界面变化；插件不用重新加载。
- 截图：无。
- 审查：ChatGPT 审查链 `r1a26a1d673901` 第 1 轮通过（受审 `8a298c36`，未决 P0 0、P1 0），另提 3 条 P2：PP673-P2-03 没有 `promptId`、开头对不上的那种没写日志（已补，并加测试 `an_answer_with_no_prompt_id_that_begins_otherwise_is_not_taken`；这条测试改动前后都是「不收」，日志本身没有测试能断言）；PP673-P2-01 超过 64K 字的回信补不全（转 #698：要在记录里多存原长度；本机 3457 次「写完」最长 38586 字，没有一次不带编号）；PP673-P2-02 同一提问重新生成又恰好更长时当成补全（代定接受，写进文档）。
- 发布与回读：2026-12-12 20:58 合并执行器按策略合并（`merge_act.py auto`，记录 `m-20261212205848-63416d`）→ `05e84f2d`，主目录已拉齐。合并前审查链 `r1a26a1d673901` 确认轮通过（受审 `1bceadbd`），之后按确认轮建议改了一条测试的提问（`d20239b6`，CI run 48976462814 通过）。21:00 从 `05e84f2d` 打包，`install.sh 673-reply-without-id`：装前 `1b08caf7fdcf`（主目录 20:23 装的 #697 包）已备份，产物 = 已装 = `5e6d977497b7`，签名一致，冒烟侧栏在动；装前装后差异落在小人和一枚重启后消失的小签上。21:00:29 插件连上，没有版本不一致。`install.sh check`：一致，已装的是已合进 main 的包。证据 `evidence/2026-12-12-673-reply-without-id/`。回滚：`osascript -e 'quit app "PostPane"'; ditto "$HOME/Library/Application Support/postpane/evidence/2026-12-12-673-reply-without-id/PostPane-1b08caf7fdcf.app" /Applications/PostPane.app; open /Applications/PostPane.app`。
- 本轮新坑：无。

## #544 第 7 步收尾：#665、#667、#668 合并装机，五条验收真实环境逐条核对；新发现一封回信没收下（#699）（2026-12-12，Claude，常浩 2026-12-11「都按推荐」同意合并 #665、第 44 条和送审对齐；#665 合并 `e61521ef`、#667 合并 `b37cb221`、#668 合并 `1d8d038d`，2026-12-11 07:54 从 main 装机回读通过；#544 不关，关不关由常浩定）

- 时间：开工 `2026-12-12 20:21`（本节；前两节的改动 12-10、12-11 已写在下面）。来由：常浩 2026-12-11 在 Chrome 里把插件重新加载到 0.2.22 后，按协调会话的要求把 #544 五条验收逐条写结论。
- 合并与装机：#665 第一次交合并执行器后，GitHub 两次排不上 macOS 机器、检查被取消（代码没跑），第三次重跑通过后合并。#667 第 4 轮审查通过后合并。#668（只改测试）审查通过，由合并官巡视合并。2026-12-11 07:54 从 main `b37cb221` 打包装机：`install.sh` 回读「产物 9dc01a7b0357 / 已装 9dc01a7b0357」，装前装后截图 `evidence/2026-12-11-544-prompt-proof-named-unsure/`。之后别的会话又装过更新的包（现装 `2bb84b9c64c1`，#696 分支），插件也已升到 0.2.23（#670），都包含这三处改动。
- 测试：#667 合并前本机 `pnpm run check` 通过；`pnpm test`「全量测试汇总：6 套，失败 0 套」（Rust 1377 条）；`node --test tests/*.test.mjs` `ℹ pass 85` / `ℹ fail 0`；GitHub 检查第 2 次重跑通过。#668 本机全量 6 套失败 0 套（Chrome 插件 `ℹ pass 271` / `ℹ fail 0`），动了原有测试已由 Codex 审过。
- 五条验收（#544 正文，原句照抄）：
  1. 「页面一变马上发现，卡上写明认不出哪一样」：**通过**。2026-11-30 在真实 chatgpt.com 上端到端核对过（`evidence/2026-11-30-544-page-changed-e2e/`）。之后 12-11 19:38、12-12 01:07 两次「页面改版」是断线后的坏页面误报，已由 #670 修掉（先重新加载再判），修后这次核对里没再出现。
  2. 「认网页的代码收到一处」：**通过**（代码检查，不是真实环境项）。插件侧认页面的写法集中在 `page.js`，`check-rules` 和项目检查拦新写法；驿窗侧的文字比对兜底查清要留（#664）。
  3. 「送出、拿回一条不丢不重复；迟到、重启、被顶替、标签页回收有确定处理」：**部分**。（2026-12-12 补：#699 查清不是漏收回信，是最小化窗口里的页面只画到早几轮、驿窗没认出「没画出回信」，已由 #700 修好装机；并行找话乱序回来的老问题另记 #701。）真实环境：12-11 08:00 插件重新加载后到 12-12 20:21，送审 80 次，78 次记下了提问编号；没再出现「没确认送到」的误报；12-11 07:53 一次送审送到后 8 秒驿窗重启换新版，回信照样只收一次、只转回一次。没通过的：12-12 03:03 `h1a2655f290108` 第 6 轮，写完的回信（8961 字）连续 4 次判「对不上」、没收下，原因没查清，记成 #699。没验：送进指定对话的第一段「说不清」（第 44 条）真实环境里还没出现过，只有替身测试；被顶替、标签页回收的真实情形这次没核对。
  4. 「每天真浏览器自检一次，体检里看得到」：**通过**。`self-check/` 里 12-04 到 12-12 每天都由定时任务自己跑，12-09 那次失败是误报（#664 已修），12-10、12-11、12-12 通过；12-12 那份写着「插件 0.2.22 与驿窗一致」。
  5. 「接力流程写成规范，预留接别的 AI」：**通过**。`docs/接力规范.md`、`docs/接力异常全表.md`，第 44 条那格已按新规则改写。
- 截图：无界面改动。
- 与授权不一致之处：无。更正一句我 12-11 报过的话：「合并官巡视 12-01 起暂停」现在已不成立，巡视任务已恢复（12-12 20:01 跑过一轮），#668 就是它合的。
- 范围外发现：#669 那张接力当时用的是 #670 还没合并时的包、插件版本查不出，#699 能不能复现要看新版本下是否再出现。
- 主线：接力治本｜✅ 0–6、缺口 1–5、#665、第 44 条、#668、装机 ▶ #699 ❓ 关不关 #544。
- 本轮新坑：无。

## 驿窗启动时不再自动打开设置窗口（#696）（2026-12-12，Claude，常浩 2026-12-12 在 #687 会话里要求「重启的时候也不打开这个设置页面」；PR #697 已合并 `35d951c7`，主目录已拉齐，main 包已装机回读）

- 时间：开工 `2026-12-12 19:35`。来由：每次启动设置窗口都会弹出、驿窗跟着进程序坞，常浩日常用不上设置页；设置窗口开着还多一个网页进程（#687 背靠背里约 2%～3%）。
- 原因：`src/apps/desktop/src-tauri/tauri.conf.json` 的设置窗口 `main` 没写 `create: false`，Tauri 启动时按配置建出来并显示。起步时从 Agent HUD 带来，`docs/DECIDED.md` 没有登记。
- 改了哪些文件：`tauri.conf.json` 设置窗口加 `"create": false`；`src/crates/host/src/lib.rs` 加测试 `settings_is_configured_but_not_created_at_launch`（四份 tauri 配置里设置窗口都不在启动时创建），`show_settings` 注释写明启动时窗口不存在、按配置现建；`src/crates/host/src/shell/macos.rs` 顶部注释改正：⌘⌥H 是开关光效，不是打开设置（原注释写错）；`docs/安装与使用.md` 加「打开设置」一段；`docs/DECIDED.md` 登记一行。
- 行为变化：原来每次启动都弹出设置窗口、驿窗出现在程序坞；现在启动只出侧栏、不在程序坞。打开设置的入口不变：悬停面板底部「设置」、在访达或聚焦搜索里再打开一次驿窗、菜单栏图标菜单「设置…」（图标默认不显示）；设置或统计窗口开着时驿窗才在程序坞。
- 测试：新测试改前先红：`assertion failed: tauri.conf.json: Settings opens at launch`（`evidence/2026-12-12-696-no-settings-at-launch/red.txt`）。提交 dcbe227f 上本机全量：`pnpm run check` 退出码 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」；`node --test tests/*.test.mjs` `ℹ pass 90` / `ℹ fail 0`。
- 验证：装本分支包（`2bb84b9c64c1`）到 `/Applications`，19:44:20 启动后用 `CGWindowListCopyWindowInfo` 列屏上窗口：只有侧栏一个（layer 26，940×956），`lsappinfo` 类型 `UIElement`（不在程序坞）；`open /Applications/PostPane.app` 再打开一次后多出 `PostPane — Settings`（layer 0，960×720），类型变 `Foreground`；点关闭后回到只有侧栏、`UIElement`。原样输出 `after-launch-windows.txt`、`after-reopen-windows.txt`、`after-close-windows.txt`。悬停面板「设置」按钮电脑控制点不动（L-09），它和再次打开走同一个 `show_settings`，没单独点。
- 截图：无界面外观改动；装机冒烟 `evidence/2026-12-12-696-no-settings-at-launch/smoke-*.png`。
- 审查：ChatGPT 审查链 `r1a26a14439700` 3 轮。第 1 轮回信写通过，但受审版本写成审查中途合 main 后的 a67056b2，驿窗不认；按建议改两处文档（PP696-P2-01、P2-02）、收紧配置测试（P2-04，临时改坏两处都能拦下）后第 2 轮证据不足暂停（等 CI）；补 CI run 48972444070 success 后第 3 轮通过（受审 `c67b44f7`，未决 P0 0、P1 0）。P2-03（悬停面板「设置」按钮没实际点击）保留为非阻断：电脑控制点不动悬停面板（L-09），按钮经 `hud_show_main` 进同一个 `show_settings`。c67b44f7 上本机全量：`pnpm run check` 退出码 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」；`node --test tests/*.test.mjs` `ℹ pass 90` / `ℹ fail 0`。
- 发布与回读：合并执行器按策略合并 `c67b44f7` → `35d951c7`（记录 m-20261212202239-c7c638）。主目录 `git pull --ff-only` 后从 main 打包，install.sh `--takeover` 装：产物 `1b08caf7fdcf` / 已装 `1b08caf7fdcf`，20:23:26 启动；启动后屏上只有侧栏（layer 26，940×956），`lsappinfo` 类型 `UIElement`（`evidence/2026-12-12-696-merged/after-launch-windows.txt`）；动画开着。回滚 `ditto "evidence/2026-12-12-696-merged/PostPane-2bb84b9c64c1.app" /Applications/PostPane.app`。本轮 worktree 已删。
- 遗留与范围外：第一次装驿窗的人启动后也只看到侧栏，安装文档已写打开设置的入口；Windows、Linux 没有程序坞重开，入口是悬停面板和菜单栏图标，没在那两个系统上验。已登记 DECIDED.md。
- 主线：启动不开设置（#696）✅ 已合并装机。
- skill 进化：无。
- 本轮新坑：无。

## ChatGPT 第二封回信偶发不进事件历史：测试读快照时钉住时钟（#682）（2026-12-12，Claude，常浩 2026-12-12 在 #669 会话回「都修了」；PR #694 已合并 `f30686e2`，只改测试无需发布）

- 时间：开工 `2026-12-12 18:45`。来由：`tests::chatgpt::a_finished_chatgpt_turn_is_a_reply_with_its_prompt_and_whole_message` 在 CI 上偶发失败（#670、#688、#691、#683 的检查都撞过），每次要重跑。
- 查到的：不是去重的毛病。事件历史只把「结束时间不晚于现在」的回信算新消息，晚于现在的等到点再算。测试给第二封回信盖 `at + 2`，读快照用真实时钟，要真实时间先走过 2 毫秒。CI 的 HOME 是空的，快照极快：两次失败从第一封回信到报 FAILED 只隔 9、13 毫秒（CI 原始日志），本机同一段 300 到 1300 毫秒。HOME 指到空目录后本机能复现。#682 原先猜「机器慢」，说反了。
- 改了哪些文件：`src/crates/core/src/tests/chatgpt.rs`：三次读快照前把时钟钉在对应那封回信报上来的时刻（`PINNED_CLOCK`）；另加一步，第二封回信在它的时间之前读不算新消息，到点再读照算，证明晚到的回信不会丢。产品代码没改。`docs/LESSONS.md` 加 L-106。
- 测试：原测试在 HOME 为空目录时连跑 300 次失败 242 次，全是「the second round is news」；改后同条件 300 次失败 0 次；CPU 跑满（20 个空转进程）时空 HOME 50 次、真实 HOME 50 次、core 全量 10 遍，失败都是 0。全量见下面补记。
- 验证：只改测试，没有界面和行为变化。
- 截图：无。
- 发布与回读：无需发布（只改测试）。审查链 `r1a26a0ad50600` 第 1 轮通过（受审 `536fcbd5`，未决 P0 0、P1 0，无 P2）。2026-12-12 19:41 合并执行器按策略合并（记录 `m-20261212194147-5e00e4`）→ `f30686e2`，主目录已拉齐；原因已写进 #682 评论。
- 本轮新坑：L-106。

## 侧栏空闲时一直在重画：关「动画」小人真的停下，动着的小人画布单独成层，系统减弱动效实时跟随（#687）（2026-12-12，Claude，常浩 2026-12-12 回「查合成进程为什么一直在画。把这个问题彻底根因解决，一路做到底，不用再问我了」；PR #688 已合并 `85645483`，主目录已拉齐，main 包已装机）

- 时间：开工 `2026-12-12 10:04`。来由：对照实验（上一节主线）测出系统合成进程常驻约 18%，关「动画」反升到 70%～90%。
- 根因（测量台实测，同一个 WebKit）：①关「动画」只改了侧栏根节点的 `data-motion`，小人画布（BotMark）只看系统设置，照旧每秒 24 帧地动；关动画的全局样式又给每个元素加 0.01ms 过渡，小人每动一下多跑一次过渡。②动着的小人每一步改画布位移，画布没有自己的层，每次都重画它下面那片侧栏。③motion 14.3.0 的 `useReducedMotion` 只在挂载时读一次系统设置（审查 PP687-P2-01 指出），侧栏开着时改系统的减弱动态效果，侧栏本来就跟不上。
- 改了哪些文件：
  - `src/packages/hud/src/still.ts`（新）：`useStill()`，「要不要动」的唯一入口：侧栏「动画」开关（motion 设置 `always`）或系统设置（订阅 `matchMedia` 变化）。
  - `ground.tsx`：`HUDGroundProvider` 多一个 `still`，下发 motion 设置，不动 `always`、动 `never`（不用 `user`）；三个调用方 HUDScene、HUDPicture、SettingsSamples 都传。
  - `BotMark.tsx`：读 `useStill`，静止时画静止图；动着时画布 `will-change: transform`。去掉自己的系统设置监听。
  - HUDScene、HUDGlow、HoverPanel、QuotaRingCard、TokenChartSection、HermesBoard、RunningMark、BacklogMark：都改读 `useStill`。RunningMark、BacklogMark 静止时打 `data-still`，`ui/src/global.css` 按它停（侧栏外的面板、设置页示例、截图里也停）。悬停面板自己的 MotionConfig 改为 `never`/`always`。设置页小预览并入全局「动画」开关。
  - 场景预览台：`?calm`、`window.calm(on)` 切侧栏动画开关，`window.systemStill(on)` 切系统减弱动效。
- 行为变化：关「动画」后侧栏、悬停面板、设置页示例里的小人、额度环、统计图、Hermes 圆点、扫光点、停顿圈都停下（原来照动）；系统减弱动效中途改了马上跟（原来要重启）；智能体取的侧栏截图里小人是静止图（原来是动画中的一帧）。「动画」开着外观不变。
- 测试：新加 `hud/test/bot-motion-setting.test.ts`（结构，4 条）、`hud/test/motion-runtime.test.ts`（Chromium 跑预览台，4 条）。修前都先红：main 上运行时 3 条全红，第 1 轮代码上「系统设置两个方向」红，独立面板扫光点修前 `calm=45`、修后 0；结构断言拿掉对应修复时红。证据 `evidence/2026-12-12-687-idle-repaint/`（`red*.txt`、`runtime-red-*.txt`）。合并 main 前最后一次本机全量（ab85a792）：`pnpm run check` 退出码 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」；`node --test tests/*.test.mjs` `ℹ pass 85` / `ℹ fail 0`。GitHub `check` 在 ab85a792 上 success（run 48930730527）。合并 main（#692）后在 77e3a379 上本机再跑：`pnpm run check` 退出码 0；`pnpm test`「全量测试汇总：6 套，失败 0 套」；`node --test tests/*.test.mjs` `ℹ pass 90` / `ℹ fail 0`（`final-check.txt`、`final-test.txt`）；GitHub `check` 在 77e3a379 上 success。
- 验证：测量台（`evidence/2026-12-12-gpu-why/harness/webkit-harness.swift`，透明无边框 WKWebView 开预览台 mixed 场景）：动画开合成进程 14.4%～17.5% → 6.6%、7.8%；动画关 24.6% → 0.0%、0.0%。替身通过。真机（常浩本机，装本分支包 `d225f0ff5ccd`，脚本 `evidence/2026-12-12-gpu-why/measure.py` 按进程累计 CPU 时间差算 5 分钟平均）：关「动画」合成进程 89.8%、71.4% → 0.3%（13:36～13:39，侧栏网页 1.6%、1.8%，主程序 5.1%），通过；开「动画」背靠背（同一时段、都刚重启并等 90 秒、都自动开着设置窗口，18:36 旧版 `f5c483bac59a`、18:42 新版）：合成进程 17.8% → 6.8%，两个网页进程 10.6% + 2.9% → 8.4% + 2.1%，主程序 7.5% → 7.1%，四项合计 38.8% → 24.4%，通过。原样输出 `evidence/2026-12-12-687-idle-repaint/real/ab-run.txt`、`ab-old.json`、`ab-new.json`。上午、中午两次不同时段的「开动画」数字因负载不同不可比，已作废。
- 审查：ChatGPT 审查链 `r1a2681dadb406` 5 轮，第 5 轮通过（受审 ab85a792，未决 P0 0、P1 0）。PP687-P1-01（BotMark `enabled && !useStill()` 条件调用 Hook）已修；P2-01、P2-03、P2-04 已关；P2-02（`will-change` 图层的 GPU 内存）真机量过、关闭：背靠背各跑约 6.5 分钟后，合成进程 140 MB（旧）→ 129 MB、20 秒后 94 MB（新）；两个网页进程 220、212 MB（旧）→ 348、205 MB，20 秒后 233、223 MB（新），348 是瞬时值（`ab-footprint-recheck.txt`）；P2-05（正则拦不住 if/switch/循环里的 Hook）转 #689。
- 截图：无界面外观改动；测量台截图 `evidence/2026-12-12-gpu-why/harness/after-fix-full.png`。
- 发布与回读：本分支包 `d225f0ff5ccd` 已装在本机（install.sh 13:13 装，背靠背后 18:47 回读已装哈希仍是它，旧版备份 `evidence/2026-12-12-687-idle-repaint/PostPane-f5c483bac59a.app`）；合并执行器判例外（改到敏感路径 `TokenChartSection.tsx`），常浩 2026-12-12 回「合并」；`cecfeb7` 第 1 次检查挂在 #674 那条插件偶发测试（本 PR 没改 `src/apps`），重跑通过后本会话 `gh pr merge 688 --squash --match-head-commit cecfeb7f…` 合并，19:17 合上 → `85645483`。主目录 `git pull --ff-only` 后从 main 打包，install.sh `--takeover` 装：产物 `db557265af15` / 已装 `db557265af15`，19:19:07 启动，动画开着；回滚 `ditto "evidence/2026-12-12-687-merged/PostPane-d225f0ff5ccd.app" /Applications/PostPane.app`。装前装后截图差 45.7% 是装前悬停面板开着，侧栏本身一致。第一次背靠背（13:39 起）脚本等「名叫 PostPane 的进程全退出」，被 Claude 权限请求临时起的同名进程卡住、空挂到会话结束，没测出数字；驿窗 13:39～14:12 没在运行，14:12 谁重开的查不到。18:34 改为只认主程序路径、加 60 秒超时后重跑成功。
- 遗留与范围外：#682（Rust 偶发失败）、#674（Chrome 插件偶发失败）本 PR 的 CI 上各出现一次，已补到工单；开 #690 时没先搜、和 #682 重复，已关。`hud_set_preference` 每次返回整份约 1.2 MB 侧栏数据，智能体调一次就撞上下文上限，没改。
- 主线：后台与稳定性提升｜✅ 空转读盘 ✅ 接力故障归类 ✅ 断线记录 ✅ 停因说实话（#670）✅ 界面合成进程对照实验 ▶ 侧栏空闲重画（本节，待合并装机、真机重量）。
- skill 进化：无。
- 本轮新坑：L-105。

## 所有工作目录共用 Rust 编译中间产物，本仓库 crate 各工作目录各一份（#691）（2026-12-12，Claude，常浩 2026-12-12 在磁盘瘦身会话里回「共用」批准、在 #691 会话回「批 E-26」「今天合并」；PR #692 已合并 `ce3659de`，主目录已拉齐；无需发布）

- 时间：开工 `2026-12-12 12:30`。来由：磁盘瘦身清过的空间 94% 是本仓库各 worktree 的 `target/`；#686 之后每份仍约 3 GB。
- 改了哪些文件：`.cargo/config.toml` 加 `build-dir = "{cargo-cache-home}/build/postpane"` 和 `rustc-workspace-wrapper = "scripts/rustc-per-worktree.sh"`（新脚本，只 `exec "$@"`，让本仓库 crate 每个工作目录哈希不同）；`package.json` 的 `lint` 用 `CARGO_BUILD_BUILD_DIR=target`；`.github/workflows/ci.yml` 把 build-dir 放回 `target/`；`scripts/setup-worktree.sh` 不再接受共用构建目录、环境里有 `CARGO_TARGET_DIR` 就拒绝；`src/tooling/test-all.mjs` 遇到 `RUSTC_WORKSPACE_WRAPPER`、`CARGO_BUILD_RUSTC_WORKSPACE_WRAPPER` 就拒绝；`Cargo.toml` 的 `rust-version` 1.90 → 1.91；AGENTS.md「规则」和驿窗一轮 SKILL.md 第 1、5 步、steps.json：不再 `cargo clean`、不再共用 `CARGO_TARGET_DIR`（E-26 已采纳，E-25 已否）；`docs/platform-builds.md` 写 Windows 怎么关掉包装脚本，`docs/development.md` 写开发版 `--mcp` 不再支持；新测试 `tests/shared-build-dir.test.mjs`；新坑 L-104。
- 测试：本地 `node --test tests/*.test.mjs` `ℹ pass 90` / `ℹ fail 0`；`pnpm run check` 退出 0；`pnpm test` `全量测试汇总：6 套，失败 0 套`（`c04afd85` 内容）；新测试去掉包装脚本时失败 `actual: 'A'` / `expected: 'B'`（`red.txt`）。改了原有测试的 13 项交 Codex 审（agent-kit change-review）全部通过。CI：`9147d664` 的 run 48940582795 第 1 次挂在与本改动无关的计时测试 `hooks::transport::tests::a_request_open_when_postpane_restarts_is_put_to_the_new_one`，重跑第 2 次 success；`672a15cd` 的 run 48937619137 同样是计时测试 `tests::chatgpt::a_finished_chatgpt_turn…` 挂、重跑过（这条在 #683 的 run 48910981368 也挂过）。原样输出在 `evidence/2026-12-12-691-shared-build-dir/`。
- 验证：`~/Sandbox/` 下两份干净克隆（`25ccaeae`）先后 `cargo test --workspace --no-run`（rustc 1.99.1）：第 1 份冷编译 111 秒，共用目录 2.96 GB（3102892 KB）、`target/` 57 MB；第 2 份只重编本仓库 10 个 crate（49 秒），共用目录 4.52 GB（+1.56 GB）、`target/` 57 MB。对比各自独立每份 3.04 GB，每多一个工作目录约省 47%。不串：B 先放探针、A 后编，两份 `agent-hud-engine` 校验值不同、探针只在 B；只有 B 有的测试 A 跑 0 条、B 跑 1 条。正式打包 `tauri build --bundles app` 产物仍在 `target/release/bundle/macos/PostPane.app`，资源齐全。实测克隆和实测产生的共用目录已删。
- 截图：无界面改动。
- 审查：ChatGPT 审查链 `r1a26897192c0b`。第 1 轮决策升级：PP691-P1-01 旧的共用 `CARGO_TARGET_DIR` 和 `cargo clean` 流程还在（已修，E-26 常浩批）；P2-01 环境变量顶掉包装脚本（已修）；P2-02 Windows（代定：文档写明怎么关）；P2-03 最低版本和测试有效性（已修）；P2-04 开发版 `--mcp`（代定：接受并写进文档）。第 2 轮证据不足暂停（等 CI），补 CI 后通过（受审 `9147d664`，未决 P0 0、P1 0）。
- 发布与回读：无需发布（只影响开发编译）。2026-12-12 14:41 交合并执行器（`merge_act.py auto`），当天已按策略合满 30 个上限，没合、已登记交出；常浩回「今天合并」后，按《工程流程》第 5 节第 4 步由本会话 `gh pr merge 692 --squash --match-head-commit 9147d664…` 合并（CI 运行 48940582795 通过，改动清单结论「可以合并」，没加 `--admin`），14:51 合上 → `ce3659de`。执行器交出登记里这张仍挂着，合并官巡视会见到 PR 已合并。主目录 `git pull --ff-only` 后 `.cargo/config.toml` 第 4、9 行是 `build-dir` 和 `rustc-workspace-wrapper`。本轮 worktree 已 `git worktree remove`。
- 与授权不一致之处、遗留问题、范围外发现：发起会话的实测（两份共 3.1 GB）建立在本仓库 crate 也共用的前提上，那正是会串代码的部分（L-26 重演），加隔离后每多一份约 +1.62 GB。旧 worktree 里原有的 `target/` 不会自动变小。多个会话同时编译时一方要等另一方（共用目录有锁），跑测试时不占锁。`pnpm run lint` 因 `agent-hud-agents` 现有一处 `write!` 结尾换行退出 101，与本改动无关。CI 上计时类测试偶发失败（main 也有），每个 PR 常要重跑一次。共用目录的清理由磁盘瘦身那边另做。
- 本轮新坑：L-104。skill 进化：E-26 已采纳。

## 开发编译的调试信息只留行号，每个工作目录的 Rust 编译产物小约两成（#685）（2026-12-12，Claude，常浩 2026-12-12 在磁盘瘦身会话里回「改 postpane」批准；PR #686 已合并 `41ad4cd7`，主目录已拉齐；无需发布）

- 时间：开工 `2026-12-12 09:41`。来由：磁盘瘦身清过的空间 94%（280.3 GB 中 262.5 GB）是本仓库各 worktree 的 `target/`，每个实际约 11 GB。
- 改了哪些文件：`Cargo.toml` 加 `[profile.dev] debug = "line-tables-only"`，开发和测试编译只留行号；发布包（release）不变，装到 `/Applications` 的应用不受影响。
- 动手前查过：`src/tooling/`、`scripts/`、`.agents/skills/postpane-round/scripts/install.sh`、`.github/workflows/ci.yml`、`docs/LESSONS.md`、`docs/DECIDED.md` 里没有依赖完整调试信息的东西（调试器看变量、符号化、崩溃报告）；DECIDED 里没有编译配置相关的已定内容。
- 测试：`pnpm run check` 退出 0；`pnpm test` `全量测试汇总：6 套，失败 0 套`；`node --test tests/*.test.mjs` `ℹ pass 85` / `ℹ fail 0`。原样输出在 `evidence/2026-12-12-685-debug-line-tables/`。
- 验证：`~/Sandbox/2026-12-12-postpane-debug-line-tables/` 下两份 GitHub 干净克隆（同为 `d1c5967d`，一份加这段配置），各从没有 `target` 起跑一次 `cargo test --workspace --no-run`（rustc 1.99.1）：改前 `du -sk target` 4033244（3.85 GB），改后 3187996（3.04 GB），少 0.81 GB、约 21%；主要省在 `target/debug/deps`（2887276 → 2076764）。编译时间不作数（同时在跑本 worktree 的全量测试）。panic 调用栈仍带文件名和行号：同配置的小程序 `RUST_BACKTRACE=1` 打出 `panicked at src/main.rs:1:14`，各帧 `at ./src/main.rs:1:14`（`panic-probe.txt`）。
- 行为变化：开发编译出的程序在调试器里看不到局部变量和类型信息，只能看到函数名和行号；要看变量时临时用 `CARGO_PROFILE_DEV_DEBUG=full`（或 `true`）重编。
- 截图：无界面改动。
- 审查：ChatGPT 审查链 `r1a267f8f70e05`。第 1 轮「证据不足暂停」：PP685-P1-01 当时 GitHub 检查还没跑完；PP685-P2-01 「旧产物会自己变小」说法不准，已改成「不会自动回收、要另行清理」。第 2 轮补上 `d734fa9e` 的检查运行 48917623749 全部成功，两条都关闭，出口通过（受审 `d734fa9e`，未决 P0 0、P1 0）。
- 发布与回读：无需发布（只影响开发编译）。2026-12-12 10:26 合并执行器按策略合并（`merge_act.py auto`，记录 `m-20261212102624-56f183`）→ `41ad4cd7`；主目录 `git pull --ff-only` 后根 `Cargo.toml` 第 21–22 行是这段配置；合并后主干检查（运行 48919182258）通过。本轮 worktree 已 `git worktree remove`，Sandbox 里两份实测克隆已 `cargo clean`（7.0 GB → 242 MB）。
- 遗留：已有 worktree 的旧编译产物不会因为配置变更自动回收（Cargo 没有稳定的自动清理，改配置后重编只会新增产物，旧的仍留在 `target/` 里），之后的新编译才用精简调试信息，旧产物要另行清理（`cargo clean` 或磁盘瘦身）；多个 worktree 共用编译目录常浩还没定，本轮没碰。范围外发现：主干 `a6a9d511`（只改 `CURRENT.md` 一行）的检查挂了一条 Chrome 插件测试「an ended relay's tabs in the relay group are closed, and only those; taken on again, it gets one」（运行 48915898989），前后提交同样的代码都过，按偶发算，和 #674 同一类（插件测试靠固定等待），没开新单。
- 本轮新坑：无。

## ChatGPT 页面中途断线：半截回信不收、没发出去的话不记成已送、先重新加载再判「页面改版」（#669）（2026-12-11，Claude，常浩 2026-12-11 在「Personal AI OS·煤球怪」会话回「先修驿窗」，由那个会话开出本任务；2026-12-12 在本会话回「接着做到装机」；PR #670 已合并 `82c3407f`，已从 main 装机回读；插件 0.2.23 常浩已重新加载（14:12 起连上不再报版本不一致），真实合盖睡眠未测）

- 时间：开工 `2026-12-11 21:05`（约数，按会话开始算）。来由：接力 `h1a26495611404` 的审查 ChatGPT 已回信且通过，驿窗先后报「30 分钟没回信」「ChatGPT 页面改版」，两条都不对。
- 查到的（证据 `evidence/2026-12-11-relay-cut-page/`）：
  - 根因是电脑合盖睡眠（`pmset -g log` 18:32:55 到 18:59），不是网络故障。醒来后页面连接已断：停止键消失、正文停在 1205 字（完整 3534 字），插件当成写完。
  - 同一秒请 ChatGPT 补写末尾四行：页面约 0.1 秒就画出提问、给了编号，请求没出去。插件报送到没有撒谎，是页面先画后发。
  - 在「驿窗自检」项目里用真实页面复现了两种（`real-page.md`）：断线后页面自己写「连接已中断，正在等待完整答复」，网络恢复也不接上；刷新后同一条回信是完整的，服务器还在写的会接着写。
  - 送审本 PR 时又撞上一次（22:20，`h1a2655f290108`），电脑没睡：停止键闪没一下，驿窗收了 379 字的开头，接着发补格式把正在写的审查打断，页面报「出了点问题，请重试」。影子读取统计（`half-answers.txt`）：有记录可对的 31 次补格式里 20 次发出去时 ChatGPT 还没写完。所以补上「补格式前先刷新核实」和「认出 ChatGPT 出错停下」。
- 改了什么：
  - 驿窗 `answers/book_checked.rs`：末尾几行认不出时，先让插件刷新页面再读，还在写就收回半截接着等、不计轮，出错停下就立刻说清，还是这一封才补格式。
  - 插件 0.2.23：`content.js` 认断线（页面那行提示、写回答途中断网或 90 秒没动静、发过的话退回输入框），`background.js` 扣下半截、重新加载再读，重读缺东西的也先重新加载（`readAgain`、`loadIdle`），刷新前确认连得上网；输入框里是驿窗自己刚发的那段话不挡，常浩的草稿照旧不动。
  - 驿窗：`answers/book_cut.rs` 同一条回信来了更长的就换成完整的、仍算一轮；`sending/book_vanished.rs` 最新提问是更早那条时去会话里找，查明不在的按没送成处理。
  - 文档：通道说明、全表（E11、E12 各加一格，第 42 条已修，新增第 48–50 条）、规范、L-103。
- 两种做法都做了，理由：插件能认出的断线在源头挡住，半截不进账本；认不出的靠驿窗更正兜底。只做一种都会漏。
- 行为变化：重读读不到或缺东西时，原来只多问几遍，现在会刷新那个 ChatGPT 标签页一次，后台画不出来时切到前台几秒再切回；「页面改版」要刷新后仍缺、连续两次才报；没能刷新的（没网、输入框里有常浩的字）等到头时说「标签页中途断过线，没能重新加载」；补格式、续审没进会话的会说没送成，补格式自动再补一次，续审请会话重送；补格式比原来晚十几秒到半分钟发出（先刷新核实）；ChatGPT 自己出错停下时立刻停、说清，请常浩在标签页点「重试」，不再等满 30 分钟；输入框里有常浩没发出的字时，驿窗原来先清空再发自己的，现在不动它、这一段不发、说清原因。
- 和已定的对照：`docs/DECIDED.md` 2026-11-27「重读时做页面体检」的停法、措辞、次数不变，只在判定前多一次刷新（任务原文点名）；2026-11-24「切前台用保守规则」沿用同一段代码。
- 测试：新测试在旧代码上先红（第一批插件页面 5 条、后台 5 条、驿窗 5 条；第二批插件 5 条、驿窗 5 条），改后绿。`pnpm run check` 通过；`pnpm test` 6 套失败 0 套（Rust 1414 条，前端 606、MCP 11、插件 14、Chrome 插件 304、注入脚本 11）；`node --test tests/*.test.mjs` `ℹ pass 85` / `ℹ fail 0`。原有测试改了两条（`background.test.mjs`「reading again asks a tab without its history again」「a read again says whether it was told…」），因为重读现在多一次重新加载。
- 审查：ChatGPT 审查链 `r1a2655f290108` 第 1 轮被上面那次打断，驿窗转回的「P0 0，P1 0」不作数；打断前写出的两条 P1 都成立、已修：P1-01 刚送出、还没开始写时刷新会把请求一起刷掉（送的过程中和送出 30 秒内不刷新；话要离开过输入框再回来才算退回）；P1-02 驿窗的话旁边有常浩加的附件也会被当成可刷新（真实页面核过附件格子，有附件就不动）。第 2 轮（完整）返修 3 条 P1，都成立、已修：P1-01 点过发送但没看到开始的、送的途中补注入脚本的，也算在路上，不刷新；P1-03 补格式会清掉常浩输入框里的草稿（这是老行为，送审也会），改成任何时候都不删、拒发并说清（原因 `draft`）；P1-04 自动往返停着时 ChatGPT 出错停下也通知发起会话。顺带修 P2-01（记着的原话答完就删）、P2-02（核实按步号认，不靠消息编号）、P2-03（常浩一分钟内动过的页面不刷新）。第 3 轮（完整）返修 3 条：P1-01 盖在旧脚本上时的状态交接，已补（先按刚送过算）；其中「断网超过 30 秒再恢复不许刷新」提议判定不成立：真实页面实测，那时请求要么早到了要么早失败，页面不会再补发；P1-03 认驿窗的话改成要有完整请求号且是驿窗放进去过的，刷新、清空、撤回三处同一条规则；P1-04 页面因草稿不能刷新时，看得到出错提示也照报。P2-01、P2-03 的尾巴一并补上；P2-02 没有消息编号时的去重按审查意见算范围外。另外修了审查途中撞上的误报：Chrome 关着时卡上说「写到一半没了动静」，现在说插件没连上或标签页关了。第 4 轮（完整）前四条 P1 全部关闭，新提 P1-05：插件重连后拿旧状态误停接力，成立、已修；同一个病因电脑睡醒、驿窗重启也会犯，一起修（刚恢复先读再判，最多等 3 分钟）。P2-05（你正在用页面时不刷新，说明没写这个原因）顺带补上。第 5 轮（完整）关闭 P1-05，新提 P1-06：3 分钟的起点只在内存里，反复重启会重新给，成立、已修（落盘）。第 6 轮还提了 P1-07（插件回「新开的页面还没打开」时被当成已读到，宽限提前结束），我当时漏看了台账，第 7 轮指出后已修。第 8 轮关闭 P1-07，新提 P1-08：宽限到点时「页面没打开、没加载完」这个原因被丢掉，回头报成「写到一半没了动静」，成立、已修。第 9 轮关闭 P1-08，新提 P1-09：恢复前不久读到过「在写」，3 分钟到点时还会多等最多 2 分钟，成立、已修。第 10 轮关闭 P1-09、未决 P0 0 P1 0，出口「证据不足暂停」只因当时这一版 CI 还在跑；常浩 2026-12-12 回「放一轮确认」，原审查对话连续两次发送没点下去（`send-failed`，原因未查明，推断对话过长），结束接力换新对话续审同一条链，`a1e361f0` 确认通过；main 前进、`CURRENT.md` 冲突，变基到 `299c19e8` 后 `ca1e6ebe` 再确认一轮通过（PR 改动补丁指纹与受审版本相同，CI 通过）。P2-02 转 #673；P2-04 真实合盖睡眠待合并装机后实测。
- 验证：插件在真实 Chromium 加载本体跑断线三条（页面是本机假页面），替身通过；真实 chatgpt.com 上核了断线时页面的样子、刷新后的样子、连网探测可用。没测：真的合盖睡眠走完整条接力。
- 截图：无界面改动。
- 发布与回读：2026-12-12 08:49 合并执行器按策略合并（`merge_act.py auto`，记录 `m-20261212084915-ea1627`）→ `82c3407f`；主目录已拉齐。从 `82c3407f` 打包，`install.sh` 09:00 装机：装前 `b2e78306f531` 已备份到 `evidence/2026-12-12-669-relay-cut-page/`，产物与已装都是 `f5c483bac59a`，签名一致，`install.sh check` 一致；侧栏冒烟在动，装前装后差异是别家回复小签和等待数，稳定后截图（`after-settle-crop.png`）与装前一致。日志 09:00:16「插件 0.2.22，这版驿窗按 0.2.23 打包」：插件要常浩在 Chrome 扩展页重新加载（加载目录是主目录 `src/apps/chrome-extension/`，已是 0.2.23）。
- 遗留：断线后停止键一直不消失的（网络一直没恢复）仍按「在写」等，最多 2 小时；补格式「说不清送没送到」的那种仍不去找（全表 E12，原有）。
- 本轮新坑：L-103。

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
- 主线：后台与稳定性提升｜✅ 空转读盘 ✅ 接力故障归类 ✅ 断线记录（本节，三行都已在真实日志核对）✅ 停因说实话（#670 已合并 `82c3407f`、09:00 装机，见上一节）✅ 界面合成进程对照实验（2026-12-12 09:33–09:54，常浩回「做对照实验」；每段量 5 分钟或 90 秒，数据在 `evidence/2026-12-12-gpu-why/`：现状 17.8%，关设置窗口 19.6%，再关动画 89.8%，恢复动画 18.1%，再关一次 71.4%，再恢复 17.2%。光晕只在刘海模式画，常浩用的是竖排图标模式，贡献 0；设置窗口不是大头；关「动画」后合成进程反升四到五倍，两次都复现，原因未查）。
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
- 发布与回读：已合并并于 2026-12-11 07:54 从 main `b37cb221` 装机回读，见本文件「#544 第 7 步收尾」一节。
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
- 发布与回读：已合并并于 2026-12-11 07:54 从 main `b37cb221` 装机回读，见本文件「#544 第 7 步收尾」一节。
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

## 更早的交接

旧交接原样归档在 `docs/history/`，查常浩定过什么时和本文件一起搜：
- 2026-11-20 至 2026-11-30：[docs/history/CURRENT-2026-11-20至2026-11-30.md](docs/history/CURRENT-2026-11-20至2026-11-30.md)
- 2026-11-12 至 2026-11-20：[docs/history/CURRENT-2026-11-12至2026-11-20.md](docs/history/CURRENT-2026-11-12至2026-11-20.md)（开头另有原在本文件开头的「更新：2026-11-06」总述）
- 2026-11-04 至 2026-11-12：[docs/history/CURRENT-2026-11-04至2026-11-12.md](docs/history/CURRENT-2026-11-04至2026-11-12.md)
