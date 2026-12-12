#!/bin/sh
# 只为让每个工作目录的本仓库 crate 有自己的编译哈希（见 .cargo/config.toml、L-104），原样转交给 rustc。
exec "$@"
