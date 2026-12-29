#!/bin/sh
# One private launcher per consenting agent and task. No changes to the project.
set -eu
umask 077
if [ "$#" -ne 4 ]; then
  echo 'Usage: sh scripts/pilot.sh PROJECT_ALIAS TASK_ALIAS AGENT_ALIAS low|medium|high' >&2
  exit 2
fi
node -e 'if (process.versions.node.split(".")[0] !== "24") throw Error("Use Node 24")'
root=$(CDPATH='' cd "$(dirname "$0")/.." && pwd -P)
dir=$(mktemp -d "${TMPDIR:-/tmp}/cork-pilot.XXXXXXXX")
export CORK_FEEDBACK_HOME="$dir/events"
unset CORK_FEEDBACK_SESSION
ln -s "$root/lang/cork" "$dir/cli"
if [ "${CORK_PILOT_SYNTHETIC:-}" = 1 ]; then set -- "$@" 30 --synthetic; else set -- "$@" 30; fi
node "$dir/cli" feedback start "$@" --json > "$dir/session.json"
cat > "$dir/cork" <<'RUN'
#!/bin/sh
set -eu
umask 077
dir=$(CDPATH='' cd "$(dirname "$0")" && pwd -P)
export CORK_FEEDBACK_HOME="$dir/events"
CORK_FEEDBACK_SESSION=$(node -p 'require(process.argv[1]).session' "$dir/session.json")
export CORK_FEEDBACK_SESSION
exec node "$dir/cli" "$@"
RUN
chmod 700 "$dir/cork"
printf '%s\n' "$dir/cork"
