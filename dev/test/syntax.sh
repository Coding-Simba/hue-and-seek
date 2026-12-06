#!/usr/bin/env bash
# Syntax-check ES module files: bash dev/test/syntax.sh file1.js ...  (defaults to every .js changed vs main)
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
TMP=$(mktemp -d)
cd "$REPO" || exit 1
FILES="$@"
if [ -z "$FILES" ]; then FILES=$( (git diff --name-only main; git ls-files --others --exclude-standard) | grep '\.js$' | grep -v '^dev/' | sort -u ); fi
fail=0
for f in $FILES; do
  [ -f "$f" ] || continue
  cp "$f" "$TMP/check.mjs"
  if ! node --check "$TMP/check.mjs" 2>"$TMP/err"; then echo "SYNTAX FAIL: $f"; sed -n 1,6p "$TMP/err"; fail=1; else echo "ok: $f"; fi
done
rm -rf "$TMP"
exit $fail
