#!/usr/bin/env bash
# §7 UI 收敛验收门 —— 一条命令跑完，退出码 0 = 全过，1 = 有 FAIL
#
# 用法：
#   scripts/check-ui-gates.sh [仓库路径]
#
# 五条门，编号与规格 §7（2026-11-26 裁定后的版本）一一对应：
#   门 1 / U1  字号      text-(xs|sm|base|lg|xl|2xl)（排除 preview）      目标 0
#   门 2 / U2  圆角      rounded-(sm|md|xl|2xl|3xl|4xl|[)（排除 preview
#                        与玻璃 token --rf-glass-radius-(pill|box|panel)） 目标 0
#   门 3 / U3  裸色      (text|bg|border)-(neutral|slate|zinc|gray)-N     目标 0（基线 45）
#   门 4 / U4  读本层    已定义 token 必须被引用（清单现读 theme.css）   目标 ≥1
#   门 5 / U5  外部请求  WXT_WEBSITE_URL                                  目标 0
#
# 豁免只从 scripts/ui-gate-exemptions.txt 读，脚本不内嵌规则；门的目标值也写在那里，
# 脚本不写死当前数字（颜色落地、裸色归零之后，门会自然变绿）。
#
# 兼容 macOS 自带的 bash 3.2：不用关联数组。

set -u

REPO="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
cd "${REPO}" || { echo "进不去仓库：${REPO}"; exit 1; }

EXEMPTIONS="scripts/ui-gate-exemptions.txt"

PASS=0; FAIL=0; INCONC=0
declare -a ROWS=()
declare -a EXEMPT_ROWS=()   # 门<TAB>种类<TAB>模式<TAB>理由
declare -a GATE_ROWS=()     # 门<TAB>状态<TAB>目标值<TAB>理由
declare -a SCOPE_ROWS=()    # 门<TAB>项<TAB>理由

row() { # row <状态> <门> <说明>
  ROWS+=("$1|$2|$3")
  case "$1" in
    PASS) PASS=$((PASS+1)) ;;
    FAIL) FAIL=$((FAIL+1)) ;;
    *)    INCONC=$((INCONC+1)) ;;
  esac
}

if [ ! -f "${EXEMPTIONS}" ]; then
  echo "缺少豁免清单：${EXEMPTIONS} —— 没有它就没法判圆角那条"
  exit 1
fi

# ------------------------------------------------------------------ 读豁免清单
while IFS=$'\t' read -r kind gate a b c _rest; do
  case "${kind}" in
    EXEMPT)
      if [ -n "${gate}" ] && [ -n "${a}" ] && [ -n "${b}" ]; then
        if [ "${a}" != "class" ]; then
          echo "豁免清单里的 ${gate} 条目用了 '${a}'：只允许 class（token）豁免 —— 按文件排除会把同文件里的真违规一起放过"
          exit 1
        fi
        EXEMPT_ROWS+=("${gate}"$'\t'"${a}"$'\t'"${b}"$'\t'"${c}")
      fi
      ;;
    GATE)
      if [ -n "${gate}" ] && [ -n "${a}" ]; then
        GATE_ROWS+=("${gate}"$'\t'"${a}"$'\t'"${b}"$'\t'"${c}")
      fi
      ;;
    SCOPE)
      if [ -n "${gate}" ] && [ -n "${a}" ]; then
        SCOPE_ROWS+=("${gate}"$'\t'"${a}"$'\t'"${c}")
      fi
      ;;
  esac
done < "${EXEMPTIONS}"

# 取某个门在 GATE 行里的字段：gate_field <门> <字段号 2|3|4>
gate_field() {
  local want="$1" idx="$2" row g
  for row in ${GATE_ROWS[@]+"${GATE_ROWS[@]}"}; do
    g="$(printf '%s' "${row}" | cut -f1)"
    [ "${g}" = "${want}" ] || continue
    printf '%s' "${row}" | cut -f"${idx}"
    return 0
  done
  return 1
}

# 某个门的 SCOPE 行里的项（空格分隔）
scope_items() {
  local want="$1" row g
  for row in ${SCOPE_ROWS[@]+"${SCOPE_ROWS[@]}"}; do
    g="$(printf '%s' "${row}" | cut -f1)"
    [ "${g}" = "${want}" ] || continue
    printf '%s' "${row}" | cut -f2
    return 0
  done
  return 1
}

# 某个门的 class 豁免模式（每行一个）
gate_patterns() {
  local want="$1" row g
  for row in ${EXEMPT_ROWS[@]+"${EXEMPT_ROWS[@]}"}; do
    g="$(printf '%s' "${row}" | cut -f1)"
    [ "${g}" = "${want}" ] || continue
    printf '%s\n' "${row}" | cut -f3
  done
}

# ------------------------------------------------------------------ 过滤命中
# 只按 class 豁免：命中行的类名内容匹配任一模式就算豁免。
# 用法：filter_hits <门> <命中文件> <剩余文件> <豁免文件>
filter_hits() {
  local gate="$1" hits="$2" keep="$3" dropped="$4"
  : > "${keep}"; : > "${dropped}"
  local line content pat hit
  while IFS= read -r line; do
    [ -z "${line}" ] && continue
    content="${line#*:}"; content="${content#*:}"
    hit=""
    while IFS= read -r pat; do
      [ -z "${pat}" ] && continue
      if [[ "${content}" =~ ${pat} ]]; then hit="${pat}"; break; fi
    done <<< "$(gate_patterns "${gate}")"
    if [ -n "${hit}" ]; then
      printf '%s\n' "${line}" >> "${dropped}"
    else
      printf '%s\n' "${line}" >> "${keep}"
    fi
  done < "${hits}"
}

# 判定一条门：judge <门> <剩余文件> <豁免文件> <原始命中数> <说明>
judge() {
  local gate="$1" keep="$2" dropped="$3" raw="$4" label="$5"
  local target state kept exempt reason
  target="$(gate_field "${gate}" 3)"; target="${target:-0}"
  state="$(gate_field "${gate}" 2)"; state="${state:-pass}"
  reason="$(gate_field "${gate}" 4)"
  kept="$(wc -l < "${keep}" | tr -d ' ')"
  exempt="$(wc -l < "${dropped}" | tr -d ' ')"

  if [ "${kept}" -le "${target}" ]; then
    row PASS "${gate}" "${label} · 原始 ${raw} → 豁免 ${exempt} → 剩余 ${kept}（目标 ≤${target}）"
    return
  fi

  if [ "${state}" = "known-outstanding" ]; then
    row INCONC "${gate}" "${label} · 剩余 ${kept}（目标 ≤${target}）—— 已知待裁定，不报 FAIL"
    return
  fi

  row FAIL "${gate}" "${label} · 剩余 ${kept}（目标 ≤${target}）—— ${reason}"
}

TMP="$(mktemp -d)"
trap 'rm -rf "${TMP}"' EXIT

echo "=== 仓库：${REPO}"
echo "=== 分支：$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo '?')  HEAD:$(git rev-parse --short HEAD 2>/dev/null || echo '?')"
echo "=== 豁免清单：${EXEMPTIONS}"
echo

# ------------------------------------------------------------------ 门 1 / U1 字号
echo "--- 门 1 / U1 字号（§7：应为 0）---"
HITS="${TMP}/u1"; KEEP="${TMP}/u1.keep"; DROP="${TMP}/u1.drop"
grep -rnE 'text-(xs|sm|base|lg|xl|2xl)\b' src --include='*.tsx' --exclude='*preview*' 2>/dev/null > "${HITS}" || true
RAW="$(wc -l < "${HITS}" | tr -d ' ')"
filter_hits U1 "${HITS}" "${KEEP}" "${DROP}"
judge U1 "${KEEP}" "${DROP}" "${RAW}" "字号收敛"
[ -s "${DROP}" ] && sed 's/^/    豁免 /' "${DROP}"
[ -s "${KEEP}" ] && sed 's/^/    残留 /' "${KEEP}"

# ------------------------------------------------------------------ 门 2 / U2 圆角
echo "--- 门 2 / U2 圆角（§7：应为 0；排除 preview 与玻璃 token --rf-glass-radius-(pill|box|panel)）---"
# 规格原命令：preview 的排除落在 grep 的文件选择上（不经过输出管道）；玻璃半径按 token
# 精确匹配（pill / box / panel 三个），不按文件排除 —— token 留在行内容上，-h 也不会失效。
# 第一条 grep 不加 `--`：之后的 --include / --exclude 会被当成文件名操作数而静默失效。
U2_RAW="$(grep -rnE 'rounded-(sm|md|xl|2xl|3xl|4xl|\[)' src --include='*.tsx' --exclude='*preview*' 2>/dev/null | wc -l | tr -d ' ')"
SPEC_U2="$(grep -rnE 'rounded-(sm|md|xl|2xl|3xl|4xl|\[)' src --include='*.tsx' --exclude='*preview*' 2>/dev/null \
  | grep -vE -- '--rf-glass-radius-(pill|box|panel)' | wc -l | tr -d ' ')"
HITS="${TMP}/u2"; KEEP="${TMP}/u2.keep"; DROP="${TMP}/u2.drop"
grep -rnE 'rounded-(sm|md|xl|2xl|3xl|4xl|\[)' src --include='*.tsx' --exclude='*preview*' 2>/dev/null \
  | grep -vE -- '--rf-glass-radius-(pill|box|panel)' > "${HITS}" || true
RAW="$(wc -l < "${HITS}" | tr -d ' ')"
filter_hits U2 "${HITS}" "${KEEP}" "${DROP}"
judge U2 "${KEEP}" "${DROP}" "${RAW}" "圆角收敛"
KEPT="$(wc -l < "${KEEP}" | tr -d ' ')"
EXEMPTED="$(wc -l < "${DROP}" | tr -d ' ')"
GLASS_EXCLUDED=$((U2_RAW - RAW))
echo "    规格原命令（玻璃 token 精确排除 --rf-glass-radius-(pill|box|panel)）：${SPEC_U2}"
echo "    本门口径：原始 ${U2_RAW} → 玻璃 token 排除 ${GLASS_EXCLUDED} → 豁免 ${EXEMPTED} → 剩余 ${KEPT}"
if [ "${SPEC_U2}" = "${KEPT}" ]; then
  echo "    两个口径的计数一致 ✓"
else
  echo "    两个口径不一致 ✗ —— 规格命令 ${SPEC_U2}，本门 ${KEPT}，检查豁免清单"
fi
[ -s "${DROP}" ] && sed 's/^/    豁免 /' "${DROP}"
[ -s "${KEEP}" ] && sed 's/^/    残留 /' "${KEEP}"

# ------------------------------------------------------------------ 门 3 / U3 裸色
echo "--- 门 3 / U3 裸色（§7：应为 0；M1 树基线 51 → 六步分支 45）---"
BARE="$(grep -rhoE '\b(text|bg|border)-(neutral|slate|zinc|gray)-[0-9]+' src --include='*.tsx' 2>/dev/null | wc -l | tr -d ' ')"
TARGET="$(gate_field U3 3)"; TARGET="${TARGET:-0}"
if [ "${BARE}" -le "${TARGET}" ]; then
  row PASS U3 "裸色 ${BARE} 处（目标 ≤${TARGET}）"
else
  row FAIL U3 "裸色 ${BARE} 处（目标 ≤${TARGET}）—— $(gate_field U3 4)"
  echo "    命中样例（最多 10 条）："
  grep -rnE '\b(text|bg|border)-(neutral|slate|zinc|gray)-[0-9]+' src --include='*.tsx' 2>/dev/null | head -10 | sed 's/^/      /'
fi

# ------------------------------------------------------------------ 门 4 / U4 读本层 token
echo "--- 门 4 / U4 读本层（§7：已定义的 token 必须被引用；清单现读 theme.css）---"
# 清单从 theme.css 现读：只认「名字后紧跟冒号」的定义行。@theme inline 里的
# `--color-reader-paper: var(--rf-reader-paper);` 是引用，不会被算成定义。
READER_DEFINED="$(grep -ohE -- "--rf-reader-[a-z-]+[[:space:]]*:" src/assets/styles/theme.css \
  | sed 's/[[:space:]]*:$//' | sort -u)"
READER_DEFINED_COUNT="$(printf '%s\n' "${READER_DEFINED}" | sed '/^$/d' | wc -l | tr -d ' ')"
TARGET="$(gate_field U4 3)"; TARGET="${TARGET:-1}"
READER_MISSING=""
READER_TOTAL=0
echo "    已定义 ${READER_DEFINED_COUNT} 个：${READER_DEFINED//$'\n'/ }"
for tok in ${READER_DEFINED}; do
  TOKEN_NAME="${tok#--rf-reader-}"
  N="$(grep -rhoE "var\(${tok}\)|(bg|text|border|fill|stroke)-reader-${TOKEN_NAME}" \
    src --include="*.tsx" --include="*.ts" 2>/dev/null | wc -l | tr -d ' ')"
  READER_TOTAL=$((READER_TOTAL + N))
  printf '    %-26s %s 个引用（var() 或映射类名）\n' "${tok}" "${N}"
  [ "${N}" -lt "${TARGET}" ] && READER_MISSING="${READER_MISSING} ${tok}"
done
echo "    合计 ${READER_TOTAL} 个引用（只扫 ts/tsx，不扫 css；每个 token 目标 ≥${TARGET}）"
if [ "${READER_DEFINED_COUNT}" -lt 1 ]; then
  row FAIL U4 "读本层没有任何已定义的 --rf-reader-* token（清单现读 theme.css）—— $(gate_field U4 4)"
elif [ -z "${READER_MISSING}" ]; then
  row PASS U4 "读本 token 已全部接线（已定义 ${READER_DEFINED_COUNT} 个 / 各 ≥${TARGET} 引用 / 缺：无）"
else
  row FAIL U4 "读本 token 缺引用（已定义 ${READER_DEFINED_COUNT} 个 / 缺：${READER_MISSING}）—— $(gate_field U4 4)"
fi

# ------------------------------------------------------------------ 门 5 / U5 外部请求
echo "--- 门 5 / U5 外部请求（§7：应为 0）---"
NET="$(grep -rn 'WXT_WEBSITE_URL' src --include='*.ts' --include='*.tsx' 2>/dev/null | wc -l | tr -d ' ')"
if [ "${NET}" -eq 0 ]; then
  row PASS U5 "WXT_WEBSITE_URL ${NET} 处"
else
  row FAIL U5 "WXT_WEBSITE_URL ${NET} 处"
  grep -rn 'WXT_WEBSITE_URL' src --include='*.ts' --include='*.tsx' 2>/dev/null | head -10 | sed 's/^/      /'
fi

# ------------------------------------------------------------------ 汇总
echo
echo "================ 关卡结果 ================"
for r in "${ROWS[@]}"; do
  IFS='|' read -r st gate msg <<<"${r}"
  case "${st}" in
    PASS)  printf '  \033[32mPASS\033[0m  %-4s %s\n'  "${gate}" "${msg}" ;;
    FAIL)  printf '  \033[31mFAIL\033[0m  %-4s %s\n'  "${gate}" "${msg}" ;;
    *)     printf '  \033[33mKNOWN\033[0m %-4s %s\n' "${gate}" "${msg}" ;;
  esac
done
echo "==========================================="
printf 'PASS=%d  FAIL=%d  INCONCLUSIVE=%d\n' "${PASS}" "${FAIL}" "${INCONC}"
echo
echo "白名单与理由在 scripts/ui-gate-exemptions.txt（豁免只允许 class/token 级别）；"
echo "oxlint 没有「禁用某些类名」的规则，.oxlintrc.json 不表达这层豁免。"
[ "${FAIL}" -eq 0 ] || exit 1
