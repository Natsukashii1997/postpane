#!/bin/bash
# 驿窗每日自检的 launchd 任务（#544 第 6 步，常浩 2026-11-30 定）：每 5 分钟跑一次
# `PostPane --self-check`，由它判断今天该不该请驿窗自检。输出写进
# <数据目录>/logs/self-check.log，自动化体检看得到。
#   bash scripts/self-check-agent.sh install    装上（或按当前写法重装）
#   bash scripts/self-check-agent.sh uninstall  卸掉
#   bash scripts/self-check-agent.sh status     看装没装、最近几行输出
set -euo pipefail

label="app.postpane.self-check"
# POSTPANE_INSTALL_APP 仅供测试，和 install.sh 的是同一个：把安装位换成临时目录
app="${POSTPANE_INSTALL_APP:-/Applications/PostPane.app}/Contents/MacOS/PostPane"
plist="${HOME}/Library/LaunchAgents/${label}.plist"
log="${HOME}/Library/Application Support/app.postpane.mac/logs/self-check.log"
domain="gui/$(id -u)"

case "${1:-}" in
  install)
    [ -x "${app}" ] || { echo "没找到 ${app}：先装驿窗"; exit 1; }
    mkdir -p "$(dirname "${plist}")" "$(dirname "${log}")"
    # 由系统自带的 env 起驿窗，launchd 不直接起（L-129）：launchd 给它起的程序记一条启动规则，自签的驿窗只能按
    # 哈希记，每换一次包就对不上，第一次启动被系统结束，屏幕上弹「PostPane 意外退出」。env 按签名身份记，不受换包影响。
    cat > "${plist}" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key>
  <array><string>/usr/bin/env</string><string>${app}</string><string>--self-check</string></array>
  <key>StartInterval</key><integer>300</integer>
  <key>RunAtLoad</key><false/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>${log}</string>
  <key>StandardErrorPath</key><string>${log}</string>
</dict>
</plist>
PLIST
    launchctl bootout "${domain}/${label}" 2>/dev/null || true
    # 卸完才装回去：bootout 返回时可能还没卸完（G-18）
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      launchctl print "${domain}/${label}" >/dev/null 2>&1 || break
      sleep 0.5
    done
    launchctl bootstrap "${domain}" "${plist}"
    echo "已装：${label}，每 5 分钟看一次；输出在 ${log}"
    ;;
  uninstall)
    launchctl bootout "${domain}/${label}" 2>/dev/null || true
    rm -f "${plist}"
    echo "已卸掉：${label}"
    ;;
  status)
    if launchctl print "${domain}/${label}" >/dev/null 2>&1; then
      echo "在跑：${label}"
    else
      echo "没装：${label}"
    fi
    [ -f "${log}" ] && tail -n 5 "${log}" || true
    ;;
  *)
    echo "用法：bash scripts/self-check-agent.sh install|uninstall|status"
    exit 1
    ;;
esac
