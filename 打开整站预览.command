#!/bin/zsh
set -eu
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:$HOME/.local/bin:/usr/local/bin:$PATH"
url='http://127.0.0.1:48637/'
ready() {
  curl -fsS --noproxy '*' --max-time 2 "$url" 2>/dev/null | grep -q 'name="wf-local" content="preview"'
}
if ready; then
  open "$url"
  exit 0
fi
if ! command -v node >/dev/null || [[ ! -d node_modules/better-sqlite3 ]]; then
  print '需要 Node.js 和项目依赖。请在本目录安装依赖后重新打开。'
  exit 1
fi
node scripts/comma-preview.js 48637 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for i in {1..45}; do
  kill -0 "$pid" 2>/dev/null || { wait "$pid"; exit 1; }
  if ready; then
    print '仅在本机运行。可按 Control+C 停止预览。'
    open "$url"
    wait "$pid"
    exit 0
  fi
  sleep 0.25
done
print '预览启动超时，请检查上方提示。'
exit 1
