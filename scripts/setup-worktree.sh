#!/bin/bash
# 新 worktree 备环境，顺序写死：先装依赖，再生成打包资源（L-01、E-13）。
#
#   bash scripts/setup-worktree.sh
#
# 编译中间产物由 .cargo/config.toml 自动放进各工作目录共用的 ~/.cargo/build/postpane（#691），
# 最终程序留在本 worktree 自己的 target/。不再共用整个构建目录：CARGO_TARGET_DIR 一共用，
# 几个 worktree 的最终程序就写在同一处，打包资源可能拷到别的分支编的程序（L-26、L-104）。
set -euo pipefail

ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"
if [ $# -gt 0 ]; then
  echo "不再接受共用构建目录参数：中间产物已自动共用（#691），最终程序各留各的 target/（L-104）。" >&2
  exit 2
fi
if [ -n "${CARGO_TARGET_DIR:-}" ]; then
  echo "环境里设了 CARGO_TARGET_DIR=${CARGO_TARGET_DIR}：几个 worktree 会共用最终程序（L-104）。先 unset CARGO_TARGET_DIR 再跑。" >&2
  exit 2
fi
if [ -f "$HOME/.cargo/env" ]; then source "$HOME/.cargo/env"; fi
export PATH="$HOME/.bun/bin:$PATH"

echo "最终程序：$ROOT/target；编译中间产物：共用（见 .cargo/config.toml）"
pnpm install --frozen-lockfile
node src/tooling/package-resources.mjs   # L-01：不生成资源目录，cargo test 一项都跑不起来
echo "环境备好了。"
