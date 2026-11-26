#!/usr/bin/env bash
# 本地化翻译插件 —— 评审关卡的机器可判定部分
#
# 用法：
#   scripts/check-fork-gates.sh [仓库路径]
#
# 对应 docs/review/pr-gates.md 里那些"能自动查"的门。语义类的门（运行时消费者证据、
# id 对齐、SW 存活等）脚本查不了，仍需人工看 diff。
#
# 退出码：0 = 没有 FAIL（可能有 INCONCLUSIVE），1 = 有 FAIL

set -u

REPO="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
cd "${REPO}" || { echo "进不去仓库：${REPO}"; exit 1; }

PASS=0; FAIL=0; INCONC=0
declare -a ROWS=()

row() { # row <状态> <关卡> <说明>
  ROWS+=("$1|$2|$3")
  case "$1" in
    PASS) PASS=$((PASS+1)) ;;
    FAIL) FAIL=$((FAIL+1)) ;;
    *) INCONC=$((INCONC+1)) ;;
  esac
}

have() { command -v "$1" >/dev/null 2>&1; }

echo "=== 仓库：${REPO}"
echo "=== 分支：$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo '?')  HEAD:$(git rev-parse --short HEAD 2>/dev/null || echo '?')"
echo

# ---------------------------------------------------------------- G0 基础
echo "--- G0 基础：type-check / 测试基线 ---"

if have pnpm; then
  if pnpm type-check >/tmp/gates-typecheck.log 2>&1; then
    row PASS G0.2 "pnpm type-check 通过"
  else
    row FAIL G0.2 "pnpm type-check 失败（见 /tmp/gates-typecheck.log）"
  fi

  if SKIP_FREE_API=true pnpm test >/tmp/gates-test.log 2>&1; then
    T="$(grep -a -E '^ *Tests ' /tmp/gates-test.log | tail -1 | tr -s ' ')"
    row PASS G0.7 "测试通过 · ${T}"
    echo "    基线参考：5878 passed / 1 failed(.DS_Store) / 10 skipped；删入口点会连带删测试，下降需在 PR 里逐项列出"
  else
    T="$(grep -a -E '^ *Tests ' /tmp/gates-test.log | tail -1 | tr -s ' ')"
    row FAIL G0.7 "测试失败 · ${T}（见 /tmp/gates-test.log）"
  fi
else
  row INCONC G0.2 "找不到 pnpm，跳过 type-check 与测试"
fi

if [ -e "src/entrypoints/.DS_Store" ]; then
  row INCONC G0.7 "存在 src/entrypoints/.DS_Store —— 上游 entrypoint-setup.test.ts 会把它当成入口点读成乱码（1 failed 的已知成因）"
fi

# ---------------------------------------------------------------- G2 provider / API
echo "--- G2 provider 与 API 层 ---"

if [ -f src/utils/providers/provider-ref.ts ]; then
  BODY="$(awk '/export function getProviderCacheIdentity/,/^}/' src/utils/providers/provider-ref.ts)"
  # 关键：apiKey 并不出现在这个函数体里——它是 ref.config 的一个字段，被 JSON.stringify
  # 整体序列化。所以"函数体里没有 apiKey 字样"不能证明已剔除，必须看有没有剔除动作。
  if printf '%s' "${BODY}" | grep -qE 'omit|delete |apiKey'; then
    row PASS G2.1 "getProviderCacheIdentity 里有剔除处理（仍需人工确认只剔了密钥、保留了影响请求的字段）"
  elif printf '%s' "${BODY}" | grep -q 'JSON.stringify(ref.config)'; then
    row FAIL G2.1 "getProviderCacheIdentity 仍是 JSON.stringify(ref.config) —— 整个 provider config（含 apiKey）都进了缓存 key，换 key 即全量重译"
  else
    row INCONC G2.1 "getProviderCacheIdentity 的实现形态变了，需人工判定是否剔除了 apiKey"
  fi
else
  row INCONC G2.1 "找不到 src/utils/providers/provider-ref.ts"
fi

if [ -f src/utils/constants/config.ts ]; then
  HITS="$(grep -nE 'DEFAULT_BUILT_IN_AI_PROVIDER_ID|BUILT_IN_AI_PROVIDER_ID|read-frog-ai' src/utils/constants/config.ts || true)"
  if [ -n "${HITS}" ]; then
    row FAIL G2.6 "默认配置仍引用 hosted provider："
    printf '        %s\n' "${HITS}" | head -12
  else
    row PASS G2.6 "默认配置未引用 hosted provider（仍需那条 safeParse 断言作证）"
  fi
else
  row INCONC G2.6 "找不到 src/utils/constants/config.ts"
fi

# ---------------------------------------------------------------- G4 纯本地化
echo "--- G4 纯本地化 ---"

ENVFILES=""
for f in .env .env.production .env.local .env.development; do
  [ -f "${f}" ] && ENVFILES="${ENVFILES} ${f}"
done

if have pnpm; then
  if [ -n "${ENVFILES}" ]; then
    row INCONC G4.1 "存在 env 文件（${ENVFILES}）—— 无 .env 可构建这条无法由本次构建证明"
  fi
  if env -u WXT_SKIP_ENV_VALIDATION -u WXT_GOOGLE_CLIENT_ID -u WXT_POSTHOG_HOST -u WXT_POSTHOG_API_KEY \
       pnpm build >/tmp/gates-build.log 2>&1; then
    row PASS G4.1 "清空托管 env 后 pnpm build 成功（$(grep -m1 -oE 'Finished in [0-9.]+m?s' /tmp/gates-build.log || echo ''))"
  else
    row FAIL G4.1 "清空托管 env 后 pnpm build 失败（见 /tmp/gates-build.log）"
  fi
else
  row INCONC G4.1 "找不到 pnpm，跳过构建"
fi

MANIFEST=".output/chrome-mv3/manifest.json"
if [ -f "${MANIFEST}" ]; then
  PERMS="$(node -e 'const m=require("./'"${MANIFEST}"'");console.log((m.permissions||[]).join(" "))' 2>/dev/null || echo "")"
  BAD=""
  for p in cookies identity; do
    case " ${PERMS} " in *" ${p} "*) BAD="${BAD} ${p}" ;; esac
  done
  if [ -n "${BAD}" ]; then
    row FAIL G4.3 "产物 permissions 仍含：${BAD}"
  else
    row PASS G4.3 "产物 permissions 已无 cookies/identity · ${PERMS}"
  fi

  STRICT="$(grep -rlE 'api\.readfrog\.app|rules\.readfrog\.app|feedback\.readfrog\.app|us\.i\.posthog\.com' .output/chrome-mv3/ 2>/dev/null | head -5)"
  if [ -n "${STRICT}" ]; then
    row FAIL G4.2 "产物里仍出现托管域名："
    printf '        %s\n' "${STRICT}"
  else
    row PASS G4.2 "产物里没有 api/rules/feedback.readfrog.app 与 posthog"
  fi

  LOOSE="$(grep -rlE 'readfrog\.app|posthog' .output/chrome-mv3/ 2>/dev/null | head -5)"
  if [ -n "${LOOSE}" ]; then
    row INCONC G4.2 "产物里还有 readfrog.app / posthog 字样，需人工判定是否只是文档链接："
    printf '        %s\n' "${LOOSE}"
  else
    row PASS G4.2 "产物里没有任何 readfrog.app / posthog 字样"
  fi
else
  row INCONC G4.2 "没有产物 manifest（先构建）：${MANIFEST}"
  row INCONC G4.3 "没有产物 manifest（先构建）：${MANIFEST}"
fi

echo "--- G4.4 源码里仍在的外联点 ---"
check_ep() { # check_ep <标签> <文件或目录> <正则>
  local label="$1" path="$2" re="$3"
  if [ ! -e "${path}" ]; then
    row PASS G4.4 "${label} 已移除（${path} 不存在）"
    return
  fi
  local hits
  hits="$(grep -rnE "${re}" "${path}" 2>/dev/null | grep -v '__tests__' | head -3)"
  if [ -n "${hits}" ]; then
    row FAIL G4.4 "${label} 仍在："
    printf '        %s\n' "${hits}"
  else
    # 路径还在就是没删掉——哪怕正则没命中（它可能通过常量/间接引用触达托管服务）。
    # 这里绝不能给 PASS，否则评审会被误导成"已清理"。
    row INCONC G4.4 "${label} 路径仍存在（${path}），正则未直接命中 —— 需人工确认它是否经常量/间接引用触达托管服务"
  fi
}
check_ep "托管 API 根地址" src/env/shared.ts 'api\.readfrog\.app'
check_ep "托管 AI 通路" src/utils/hosted-ai 'readfrog|hosted'
check_ep "orpc 客户端" src/utils/orpc 'readfrog|WXT_API_URL'
check_ep "账号体系" src/utils/auth 'readfrog|better-auth'
check_ep "Google Drive" src/utils/google-drive 'google|identity'
check_ep "postHog 遥测" src/entrypoints/background/analytics.ts 'posthog'
check_ep "远程 site-rules" src/entrypoints/background/site-rules-update.ts 'readfrog|REMOTE_SITE_RULES_URL'
check_ep "博客拉取" src/utils/blog.ts 'readfrog\.app/api'
check_ep "FeatureBase 反馈" src/utils/featurebase.ts 'feedback\.readfrog\.app'
check_ep "官方站点内容脚本" src/entrypoints/guide.content 'readfrog'
check_ep "电子书阅读器内容脚本" src/entrypoints/ebook-section.content.ts 'readfrog'
check_ep "合作方桥接" src/entrypoints/partner-bridge.content 'ifapi|jalapeno'

if [ -e src/utils/config/sync.ts ]; then
  row FAIL G4.4 "src/utils/config/sync.ts 仍在 —— 它是唯一会抛 ConfigVersionTooNewError 的调用点，随 google-drive 一起删"
else
  row PASS G4.4 "src/utils/config/sync.ts 已删（too-new 分支不再需要处理）"
fi

# ---------------------------------------------------------------- G4.6 迁移链
echo "--- G4.6 迁移链 ---"
if [ -f src/utils/constants/config.ts ]; then
  V="$(grep -oE 'CONFIG_SCHEMA_VERSION *= *[0-9]+' src/utils/constants/config.ts | grep -oE '[0-9]+$' | head -1)"
  if [ -z "${V}" ]; then
    row INCONC G4.6 "找不到 CONFIG_SCHEMA_VERSION"
  else
    PREV=$((V-1))
    if [ -f "src/utils/config/migration-scripts/v$(printf '%03d' "${PREV}")-to-v$(printf '%03d' "${V}").ts" ] \
       || ls src/utils/config/migration-scripts/ 2>/dev/null | grep -q "v$(printf '%03d' "${PREV}")-to-v$(printf '%03d' "${V}")"; then
      row PASS G4.6 "CONFIG_SCHEMA_VERSION=${V}，链尾迁移脚本存在"
    else
      row FAIL G4.6 "CONFIG_SCHEMA_VERSION=${V}，但找不到 v$(printf '%03d' "${PREV}")-to-v$(printf '%03d' "${V}").ts —— 链尾与版本号不一致，registry 会在模块顶层抛错（扩展一启动就崩，构建却能过）"
    fi
    N="$(ls src/utils/config/migration-scripts/*.ts 2>/dev/null | wc -l | tr -d ' ')"
    if [ "${N}" -eq 0 ]; then
      row FAIL G4.6 "migration-scripts 目录为空 —— import.meta.glob 返回 {}，扩展一启动就崩"
    else
      row PASS G4.6 "迁移脚本 ${N} 个（非空，registry 合法）"
    fi
  fi
else
  row INCONC G4.6 "找不到 src/utils/constants/config.ts"
fi

# ---------------------------------------------------------------- 核心资产仍在
echo "--- 核心资产仍在 ---"
for p in src/entrypoints/interceptor.content src/entrypoints/subtitles.content \
         src/entrypoints/subtitles-loader.content.ts src/utils/subtitles/fetchers/youtube \
         src/utils/subtitles/fetchers/netflix src/utils/subtitles/fetchers/bilibili \
         src/utils/subtitles/fetchers/text-track src/utils/subtitles/fetchers/udemy \
         src/utils/subtitles/fetchers/edx src/entrypoints/loader.content.ts; do
  if [ -e "${p}" ]; then
    row PASS G1.5 "保留：${p}"
  else
    row FAIL G1.5 "核心资产缺失：${p}"
  fi
done

# ---------------------------------------------------------------- 汇总
echo
echo "================ 关卡结果 ================"
for r in "${ROWS[@]}"; do
  IFS='|' read -r st gate msg <<<"${r}"
  case "${st}" in
    PASS) printf '  \033[32mPASS\033[0m  %-8s %s\n' "${gate}" "${msg}" ;;
    FAIL) printf '  \033[31mFAIL\033[0m  %-8s %s\n' "${gate}" "${msg}" ;;
    *)    printf '  \033[33m????\033[0m  %-8s %s\n' "${gate}" "${msg}" ;;
  esac
done
echo "==========================================="
printf 'PASS=%d  FAIL=%d  INCONCLUSIVE=%d\n' "${PASS}" "${FAIL}" "${INCONC}"
echo
echo "语义类关卡仍需人工过 diff：G0.1/G0.6/G1.1/G1.4/G1.6/G2.2/G2.3/G2.4/G2.5/G3.1~G3.8/G5.1~G5.4"
[ "${FAIL}" -eq 0 ] || exit 1
