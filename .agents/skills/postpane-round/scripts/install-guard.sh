# 装机锁与归属记录，由 install.sh source（L-05：并行会话前后脚装机，后装的覆盖先装的，装的人不知道）。
# 用到 install.sh 里的 APP、BIN、ROOT、STATE、TAKEOVER 和 hash12。
#
#   $STATE/lock/           装机锁：mkdir 成功即拿到（原子），lock/owner 记谁拿的；装完或脚本退出时删掉
#   $STATE/takeover/       接管死锁时的小锁，保证同一时刻只有一个会话在接管
#   $STATE/installed.txt   上次装成功的包来自哪个 worktree、分支、提交
#
# 死锁：持锁进程已经不在，或锁超过 30 分钟（一次装机连冒烟不到 2 分钟，超时多半是进程号被复用）。

LOCK="$STATE/lock"
RECORD="$STATE/installed.txt"
LOCK_STALE=1800
SOURCE_FILE=Contents/Resources/postpane-build.txt

field() { sed -n "s/^$2=//p" "$1" 2>/dev/null | head -1; }

install_worktree() {
  echo "worktree=$ROOT"
  echo "branch=$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)"
}

who_am_i() {
  install_worktree
  echo "commit=$(git -C "$ROOT" rev-parse HEAD)"
  # 只看已跟踪文件：主目录常有没提交的设计稿，算进来 main 的包就都成了「不是 main 构建的」
  if git -C "$ROOT" diff --quiet HEAD --; then echo "dirty=no"; else echo "dirty=yes"; fi
}

source_fields() {
  local file="$1" executable="${2:-}" commit dirty inputs_dirty fingerprint
  [ -f "$file" ] && [ ! -L "$file" ] || return 1
  commit=$(field "$file" commit)
  dirty=$(field "$file" dirty)
  inputs_dirty=$(field "$file" inputs_dirty)
  fingerprint=$(field "$file" inputs_sha256)
  [[ "$commit" =~ ^([0-9a-f]{40}|[0-9a-f]{64})$ && "$fingerprint" =~ ^[0-9a-f]{64}$ ]] || return 1
  [[ "$dirty" =~ ^(yes|no)$ && "$inputs_dirty" =~ ^(yes|no)$ ]] || return 1
  if [ -n "$executable" ]; then
    LC_ALL=C grep -aFq "postpane-build-v1:$commit:$dirty:$inputs_dirty:$fingerprint" "$executable" || return 1
  fi
  printf 'commit=%s\ndirty=%s\ninputs_dirty=%s\ninputs_sha256=%s\n' "$commit" "$dirty" "$inputs_dirty" "$fingerprint"
}

bundle_source() { source_fields "$1/$SOURCE_FILE" "$1/$BIN"; }

take_lock() {
  mkdir "$LOCK" 2>/dev/null || return 1
  { who_am_i; echo "pid=$$"; echo "time=$(date '+%F %T')"; } > "$LOCK/owner"
}

lock_is_stale() {
  [ -d "$LOCK" ] || return 0 # 刚被放掉：当成可以拿
  local pid age
  pid=$(field "$LOCK/owner" pid)
  age=$(( $(date +%s) - $(stat -f %m "$LOCK") ))
  [ "$age" -ge "$LOCK_STALE" ] && return 0
  # 还没写 owner：可能是别的会话刚 mkdir、正在写，给它一分钟
  [ -z "$pid" ] && { [ "$age" -ge 60 ]; return; }
  ! kill -0 "$pid" 2>/dev/null
}

lock_busy() {
  echo "另一个会话正在装机，停在这里，没有装（L-05）：" >&2
  sed 's/^/  /' "$LOCK/owner" >&2 2>/dev/null || echo "  （它刚拿锁，还没写下是谁）" >&2
  echo "等它装完，看它装的是什么（bash install.sh check）再决定要不要装；一般它装完你会被归属检查拦下，按那条提示办。" >&2
  exit 4
}

acquire_lock() {
  mkdir -p "$STATE"
  take_lock && return 0
  lock_is_stale || lock_busy
  # 接管死锁：takeover 小锁让同一时刻只有一个会话接管；拿到后再看一次，确认还是死锁才删
  local t="$STATE/takeover"
  if [ -d "$t" ] && [ $(( $(date +%s) - $(stat -f %m "$t") )) -ge 60 ]; then rmdir "$t" 2>/dev/null || true; fi
  mkdir "$t" 2>/dev/null || lock_busy
  if lock_is_stale; then
    if [ -d "$LOCK" ]; then
      echo "接管上次装机异常退出留下的锁（持锁进程已不在或超过 30 分钟）："
      sed 's/^/  /' "$LOCK/owner" 2>/dev/null || echo "  （锁里没有记录）"
      rm -rf "${LOCK:?}"
    fi
    take_lock && { rmdir "$t"; return 0; }
  fi
  rmdir "$t"
  lock_busy
}

release_lock() {
  [ "$(field "$LOCK/owner" pid)" = "$$" ] && rm -rf "${LOCK:?}"
  return 0
}

# 包内已核对的来源是不是 main 构建的：从没改动的工作区打的，而且提交已经在 origin/main 里，
# 或者它的分支已经 squash 合进 main（整支改动在 main 里有一模一样的补丁）。后一条让「分支装机验收 → 合并 →
# 从 main 重装」（SKILL.md 第 5 步）不用每次都 --takeover。
from_main() {
  local recorded source c base squashed
  [ "$(field "$RECORD" dirty)" = no ] || return 1
  [ "$(field "$RECORD" inputs_dirty)" = no ] || return 1
  recorded=$(source_fields "$RECORD") || return 1
  source=$(bundle_source "$APP") || return 1
  [ "$source" = "$recorded" ] || return 1
  c=$(field "$RECORD" commit)
  git -C "$ROOT" merge-base --is-ancestor "$c" origin/main 2>/dev/null && return 0
  base=$(git -C "$ROOT" merge-base origin/main "$c" 2>/dev/null) || return 1
  squashed=$(git -C "$ROOT" commit-tree "$c^{tree}" -p "$base" -m squash-check) || return 1
  [ "$(git -C "$ROOT" cherry origin/main "$squashed" | cut -c1)" = "-" ]
}

describe_record() {
  echo "$(field "$RECORD" worktree)（分支 $(field "$RECORD" branch)，提交 $(field "$RECORD" commit | cut -c1-12)$( [ "$(field "$RECORD" dirty)" = yes ] && echo "，带没提交的改动")）$(field "$RECORD" time) 装的 $(field "$RECORD" hash)"
}

# 装前：现在装着的包如果既不是 main 构建的、也不是本 worktree 上次装的，就拒装（exit 5），--takeover 才装
check_owner() {
  [ -x "$APP/$BIN" ] || return 0
  if [ ! -f "$RECORD" ]; then
    echo "还没有归属记录（第一次用带记录的 install.sh），照装。"
    return 0
  fi
  local installed reason
  installed=$(hash12 "$APP")
  if [ "$installed" = "$(field "$RECORD" hash)" ]; then
    [ "$(field "$RECORD" worktree)" = "$ROOT" ] && return 0
    from_main && return 0
    reason="现在装着的是 $(describe_record)，无法确认是 main 构建的，也不是本 worktree 装的。"
  else
    reason="现在装着的 $installed 不在归属记录里（记录里最后一次是 $(describe_record)）：可能是用旧版 install.sh 的会话装的，或有人手动 ditto、回滚过。"
  fi
  if [ "$TAKEOVER" = 1 ]; then
    echo "接管（--takeover）：$reason"
    return 0
  fi
  echo "$reason 停在这里，没有装（L-05）。" >&2
  echo "要继续：先确认对方的包不再需要（它的 PR 已合并或关闭、交接里写了已验完，或问过常浩），再加 --takeover 重跑。装前的包照常备份，脚本会打印回滚命令。" >&2
  exit 5
}

# 本目录是不是主目录（不是 git worktree add 出来的那些）
main_worktree() {
  [ "$(cd "$ROOT" && cd "$(git rev-parse --git-common-dir)" && pwd -P)" = "$(cd "$(git -C "$ROOT" rev-parse --absolute-git-dir)" && pwd -P)" ]
}

# install.sh check 不给产物路径（E-15、E-20）：按归属记录比，不拿当前目录下的产物比。合并后删了 worktree、
# 在主目录跑时，当前目录下是主目录很早以前打的旧包，拿它比会把本轮装的包误报成「被别的会话覆盖」。
# 功能 worktree 只认自己装的；主目录还认已合进 main 的（装它的 worktree 可能已经删了）。
check_record() {
  local installed
  installed=$(hash12 "$APP")
  if [ ! -f "$RECORD" ]; then
    echo "还没有归属记录，比不了：带上产物路径再跑，install.sh check <产物 .app>。" >&2
    exit 1
  fi
  echo "已装 ${installed}；已装的是 $(describe_record)"
  if [ "$installed" != "$(field "$RECORD" hash)" ]; then
    echo "不一致：已装的 $installed 不在归属记录里（用旧版 install.sh 的会话装的，或有人手动 ditto、回滚过）。先重装再请常浩看（L-05）。" >&2
    exit 1
  fi
  if [ "$(field "$RECORD" worktree)" = "$ROOT" ]; then
    if [ -x "$NEW/$BIN" ] && [ "$(hash12 "$NEW")" != "$installed" ]; then
      echo "不一致：本目录的产物 $(hash12 "$NEW") 是装完以后又打的，还没装上。" >&2
      exit 1
    fi
    echo "一致：已装的是本目录装的"
    exit 0
  fi
  if main_worktree && from_main; then
    echo "一致：已装的是已合进 main 的包"
    exit 0
  fi
  echo "不一致：已装的是别的会话装的，不是本目录装的（L-05）。先重装再请常浩看。" >&2
  exit 1
}

record_owner() {
  {
    install_worktree
    if [ -n "$1" ]; then
      printf '%s\n' "$1"
    else
      printf 'commit=unknown\ndirty=unknown\n'
    fi
    echo "hash=$(hash12 "$APP")"
    echo "artifact=$NEW"
    echo "time=$(date '+%F %T')"
    echo "evidence=$E"
  } > "$RECORD.tmp"
  mv "$RECORD.tmp" "$RECORD"
}
