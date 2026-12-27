#!/usr/bin/env bash
set -euo pipefail

versions() {
  local metadata
  metadata=$(helm show chart "$1")
  awk '/^version: / {v=$2} /^appVersion: / {a=$2} END {print v,a}' <<<"$metadata"
}

plan() {
  local version=$1 app=$2 old_version=${3:-} old_app=${4:-}
  local semver='(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)'
  if ! [[ $version =~ ^$semver$ && $app =~ ^$semver(-r[1-9][0-9]*)?$ ]]; then
    echo 'Expected version X.Y.Z and appVersion X.Y.Z[-rN]' >&2
    return 1
  fi
  if [[ $version == "$old_version" && $app == "$old_app" ]]; then
    echo "app=$app"
    echo 'publish=none'
    return
  fi
  if [[ -n $old_version ]] && ! printf '%s\n' "$old_version" "$version" | sort -V -Cu; then
    echo 'Increase Chart version when changing appVersion or releasing a chart' >&2
    return 1
  fi
  if [[ $app != "$old_app" ]]; then
    # Treat the base release as revision zero, not a SemVer prerelease.
    if [[ -n $old_app ]] && ! printf '%s\n' "${old_app/-r/.}" "${app/-r/.}" | sort -V -Cu; then
      echo 'appVersion cannot go backwards; roll back the deployment instead' >&2
      return 1
    fi
    echo 'publish=both'
  else
    echo 'publish=chart'
  fi
  echo "app=$app"
  echo "version=$version"
}

# Only an explicit missing manifest allows publication. Fail closed on auth/network errors.
check_tag() {
  local ref=$1 error
  if error=$(docker buildx imagetools inspect "$ref" 2>&1 >/dev/null); then
    echo "Refusing to overwrite $ref" >&2
    return 1
  fi
  case "$error" in
    "ERROR: $ref: not found"|*"MANIFEST_UNKNOWN:"*) return 0 ;;
    *) echo "Cannot confirm absence of $ref" >&2; return 1 ;;
  esac
}

if [[ ${1:-} == --check-tag ]]; then
  check_tag "${2:?expected image reference}"
  exit 0
fi

if [[ ${1:-} == --test ]]; then
  [[ $(plan 0.1.0 1.11.0) == publish=both* ]]
  [[ $(plan 0.1.1 1.11.0-r1 0.1.0 1.11.0) == publish=both* ]]
  [[ $(plan 0.2.0 1.12.0 0.1.1 1.11.0-r1) == publish=both* ]]
  [[ $(plan 0.1.10 1.11.0 0.1.9 1.11.0) == publish=chart* ]]
  [[ $(plan 0.1.0 1.11.0 0.1.0 1.11.0) == *publish=none ]]
  if plan 0.1.0 1.12.0 0.1.0 1.11.0 2>/dev/null; then exit 1; fi
  if plan 0.1.0 1.11.0 0.2.0 1.11.0 2>/dev/null; then exit 1; fi
  [[ $(plan 0.1.2 1.11.0-r10 0.1.1 1.11.0-r9) == publish=both* ]]
  for previous in 1.11.0-r1 1.12.0; do
    if plan 0.1.2 1.11.0 0.1.1 "$previous" 2>/dev/null; then exit 1; fi
  done
  if plan 0.1.2 1.11.0-r9 0.1.1 1.11.0-r10 2>/dev/null; then exit 1; fi
  docker() { return 0; }
  if check_tag example:1 2>/dev/null; then exit 1; fi
  docker() { echo 'ERROR: unauthorized' >&2; return 1; }
  if check_tag example:1 2>/dev/null; then exit 1; fi
  docker() { echo 'ERROR: example:1: not found' >&2; return 1; }
  check_tag example:1
  echo 'Release matrix passed'
  exit 0
fi

before=${1:?expected previous push SHA}
old=$(mktemp -d)
trap 'rm -rf "$old"' EXIT
old_version='' old_app=''
if [[ ! $before =~ ^0+$ ]]; then
  git cat-file -e "$before^{commit}"
  if git cat-file -e "$before:charts/roam/Chart.yaml" 2>/dev/null; then
    git show "$before:charts/roam/Chart.yaml" >"$old/Chart.yaml"
    read -r old_version old_app <<<"$(versions "$old")"
    [[ -n $old_version && -n $old_app ]]
  fi
fi
read -r version app <<<"$(versions charts/roam)"
plan "$version" "$app" "$old_version" "$old_app"
