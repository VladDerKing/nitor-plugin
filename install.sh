#!/usr/bin/env bash
# NitroSniper installer (Linux, macOS, Git Bash)
#
#   ./install.sh                      clone Equicord next to this folder, build, inject
#   ./install.sh --client-path ~/Equicord   use an existing Vencord/Equicord checkout
#   ./install.sh --skip-inject        build only, do not patch Discord
#
#   --client Vencord                  clone Vencord instead of Equicord
#   --skip-build                      copy only

set -euo pipefail

PLUGIN_NAME="NitroSniper"
PLUGIN_FILES=(index.tsx settings.tsx giftActions.ts giftCode.ts diagnostics.ts webhook.ts native.ts types.ts LICENSE)

CLIENT="Equicord"
CLIENT_PATH=""
SKIP_BUILD=0
SKIP_INJECT=0

step() { printf '\n==> %s\n' "$1"; }
warn() { printf '!!  %s\n' "$1" >&2; }
die() { printf 'error: %s\n' "$1" >&2; exit 1; }

need() {
    command -v "$1" >/dev/null 2>&1 || die "$1 not found on PATH. $2"
    printf '    %s -> %s\n' "$1" "$(command -v "$1")"
}

repo_url() {
    case "$1" in
        Equicord) echo "https://github.com/Equicord/Equicord.git" ;;
        Vencord) echo "https://github.com/Vendicated/Vencord.git" ;;
        *) die "unknown client '$1', expected Equicord or Vencord" ;;
    esac
}

is_client_repo() {
    local manifest="$1/package.json"
    [ -f "$manifest" ] || return 1
    node -e '
      const n = require(process.argv[1]).name;
      process.exit(n === "vencord" || n === "equicord" ? 0 : 1);
    ' "$manifest" >/dev/null 2>&1
}

while [ $# -gt 0 ]; do
    case "$1" in
        --client) CLIENT="${2:?--client needs a value}"; shift 2 ;;
        --client-path) CLIENT_PATH="${2:?--client-path needs a value}"; shift 2 ;;
        --skip-build) SKIP_BUILD=1; shift ;;
        --skip-inject) SKIP_INJECT=1; shift ;;
        -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
        *) die "unknown option '$1'" ;;
    esac
done

SOURCE_DIR="$(cd "$(dirname "$0")" && pwd)"

step "Checking tools"
need git "Install it from https://git-scm.com/downloads"
need node "Install Node.js 22 or newer from https://nodejs.org"
need pnpm "Install it with: npm i -g pnpm"

for f in "${PLUGIN_FILES[@]}"; do
    [ -f "$SOURCE_DIR/$f" ] || die "missing plugin file '$f' in $SOURCE_DIR"
done

if [ -n "$CLIENT_PATH" ]; then
    CLIENT_PATH="$(cd "$CLIENT_PATH" 2>/dev/null && pwd)" || die "no such directory: $CLIENT_PATH"
    is_client_repo "$CLIENT_PATH" || die "$CLIENT_PATH is not a Vencord or Equicord checkout"
    step "Using existing checkout at $CLIENT_PATH"
else
    CLIENT_PATH="$(dirname "$SOURCE_DIR")/$CLIENT"
    if is_client_repo "$CLIENT_PATH"; then
        step "Reusing $CLIENT checkout at $CLIENT_PATH"
    elif [ -e "$CLIENT_PATH" ]; then
        die "$CLIENT_PATH exists but is not a $CLIENT checkout. Move it, or pass --client-path."
    else
        step "Cloning $CLIENT into $CLIENT_PATH"
        git clone --depth 1 "$(repo_url "$CLIENT")" "$CLIENT_PATH"
    fi
fi

step "Installing client dependencies (pnpm install)"
(cd "$CLIENT_PATH" && pnpm install --frozen-lockfile)

TARGET="$CLIENT_PATH/src/userplugins/$PLUGIN_NAME"
step "Copying plugin to $TARGET"
rm -rf "$TARGET"
mkdir -p "$TARGET"
for f in "${PLUGIN_FILES[@]}"; do
    cp "$SOURCE_DIR/$f" "$TARGET/$f"
    printf '    %s\n' "$f"
done

if [ "$SKIP_BUILD" -eq 1 ]; then
    warn "Skipping build because --skip-build was passed."
else
    step "Building (pnpm build)"
    (cd "$CLIENT_PATH" && pnpm build)
fi

if [ "$SKIP_INJECT" -eq 1 ] || [ "$SKIP_BUILD" -eq 1 ]; then
    step "Not patching Discord. Finish by running this yourself:"
    printf '    cd "%s"\n' "$CLIENT_PATH"
    if [ "$SKIP_BUILD" -eq 1 ]; then
        printf '    pnpm build\n'
    fi
    printf '    pnpm inject\n'
else
    step "Patching Discord (pnpm inject)"
    warn "This modifies your Discord install and asks you which one to patch. Close Discord first."
    printf "Run 'pnpm inject' now? [y/N] "
    read -r answer
    case "$answer" in
        y|Y|yes|YES) (cd "$CLIENT_PATH" && pnpm inject) ;;
        *) printf "    Skipped. Run 'pnpm inject' in %s when ready.\n" "$CLIENT_PATH" ;;
    esac
fi

step "Next steps"
printf '    1. Restart Discord completely.\n'
printf "    2. Settings -> Plugins -> search '%s' -> enable.\n" "$PLUGIN_NAME"
printf '    3. Settings -> Plugins -> %s cog -> set the filters and webhook.\n\n' "$PLUGIN_NAME"
printf '    Rebuild after editing the plugin:\n'
printf '    ./install.sh --client-path "%s" --skip-inject\n\n' "$CLIENT_PATH"
