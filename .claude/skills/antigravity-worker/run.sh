#!/bin/sh
# Runs one agy task in the current worktree and prints what to check. Usage:
#   run.sh <out-dir> <name> <brief-file> <model> '<allow-json>' [conversation-id]
# <allow-json>: '{"permissions":{"allow":["command(npx jest)","command(cat)"]}}'
# AGY_EXTRA_DIRS="dir1 dir2": more folders agy may read (e.g. a copy of the workflow skills).
set -u
[ $# -ge 5 ] || { sed -n 2,4p "$0"; exit 2; }
out=$1 name=$2 brief=$3 model=$4 allow=$5 conv=${6:-}
mkdir -p "$out"
extra=""
for d in ${AGY_EXTRA_DIRS:-}; do extra="$extra --add-dir $d"; done

if [ -n "$conv" ]; then
  agy -p "$(cat "$brief")" --conversation "$conv" --add-dir "$PWD"$extra --model "$model" --mode accept-edits --sandbox \
    --settings "$allow" --output-format json --print-timeout 25m </dev/null >"$out/$name.json" 2>"$out/$name.err"
else
  agy -p "$(cat "$brief")" --add-dir "$PWD"$extra --model "$model" --mode accept-edits --sandbox \
    --settings "$allow" --output-format json --print-timeout 25m </dev/null >"$out/$name.json" 2>"$out/$name.err"
fi
echo "agy exit $? (means nothing by itself)"

node -e '
const d = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
console.log("conversation:", d.conversation_id, "| status:", d.status, "| turns:", d.num_turns, "| seconds:", Math.round(d.duration_seconds));
console.log("tokens:", d.usage && d.usage.total_tokens);
console.log("DENIED:", JSON.stringify(d.denied_actions || []));
console.log("---- response\n" + (d.response || "(empty: it did nothing)"));
' "$out/$name.json" 2>/dev/null || echo "no JSON result"
echo "---- stderr (end)"; tail -c 600 "$out/$name.err"
echo "---- git status"; git status --short
