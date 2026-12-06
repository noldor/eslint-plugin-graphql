#!/usr/bin/env bash
set -euo pipefail

export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ATTR_NOSYSTEM=1
base=$(git rev-parse --verify --end-of-options "${SCAN_BASE:-HEAD^1}^{commit}")
head=$(git rev-parse --verify 'HEAD^{commit}')
if [[ $base == "$head" || $(git rev-parse --is-shallow-repository) != false ]] ||
    ! git merge-base --is-ancestor "$base" "$head"; then
  echo 'Secret scan requires a nonempty publication range with its base available.' >&2
  exit 1
fi

for ignore in .betterleaksignore .gitleaksignore; do
  if [[ -e $ignore || -L $ignore ]]; then
    echo 'Secret scan found an unreviewed ignore file.' >&2
    exit 1
  fi
done

log_options=(--full-history --no-renames --no-ext-diff --no-textconv --diff-merges=first-parent)
empty_tree=$(git hash-object -t tree --stdin </dev/null)
if ! git -c core.attributesFile=/dev/null --attr-source="$empty_tree" log \
    --format= --numstat "${log_options[@]}" "$base..$head" -- |
    awk -F '\t' '$1 == "-" && $2 == "-" { binary = 1 } END { exit binary }'; then
  echo 'Secret scan requires a complete text-only publication range.' >&2
  exit 1
fi

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
curl --fail --silent --show-error --location --proto '=https' \
  https://github.com/betterleaks/betterleaks/releases/download/v1.10.0/betterleaks_1.10.0_linux_x64.tar.gz \
  --output "$scratch/betterleaks.tar.gz"
printf '%s  %s\n' 9d9ad503cd5d80d18a939352266c3fcca52f10da9b83cd5cfe646989b13940fe \
  "$scratch/betterleaks.tar.gz" | sha256sum --check --status
tar -xOzf "$scratch/betterleaks.tar.gz" betterleaks > "$scratch/betterleaks"
chmod +x "$scratch/betterleaks"
test "$("$scratch/betterleaks" version)" = 1.10.0

cat > "$scratch/config.toml" <<'CONFIG'
prefilter = "false"
[extend]
useDefault = true
CONFIG
touch "$scratch/empty.ignore"
status=0
env -i PATH=/usr/bin:/bin GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null \
  "$scratch/betterleaks" git . --config="$scratch/config.toml" \
  --log-opts="$base..$head ${log_options[*]}" \
  --gitleaks-ignore-path="$scratch/empty.ignore" --validation=false --ignore-gitleaks-allow \
  --redact=100 --no-banner --no-color --log-level=warn --exit-code=9 \
  --report-format=json --report-path="$scratch/report.json" > "$scratch/scan.log" 2>&1 || status=$?
if [[ $status == 9 ]]; then
  jq -c '.[] | {RuleID, File, StartLine, Commit}' "$scratch/report.json"
  exit "$status"
fi
if [[ $status != 0 || -s $scratch/scan.log ]]; then
  echo 'Secret scan could not verify the full publication range.' >&2
  exit 1
fi
printf 'Betterleaks scanned %s commits in %s..%s.\n' "$(git rev-list --count "$base..$head")" "$base" "$head"
