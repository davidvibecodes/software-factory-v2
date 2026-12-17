#!/usr/bin/env bash
# Sets up the software factory on a WSL2 laptop: git, Node (from .nvmrc), GitHub CLI, Claude Code, this repo's
# dependencies and a `factory` command in ~/.local/bin. Safe to run again.
# It does not sign you in to GitHub or Claude. It prints the sign-in steps at the end.
# It can also set up the Windows launcher for the monitor (scripts/windows), asking first unless told how.
# Usage: bash scripts/install-wsl.sh [--launcher signin|shortcut|manual|skip] [--target ~/targets/my-project]
set -eo pipefail

root="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && pwd)"
GIT_MIN="2.53.0"
GH_MIN="2.46.0"
CLAUDE_MIN="2.1.336"
NVM_VERSION="v0.40.1"

say()  { printf '\n== %s\n' "$*"; }
ok()   { printf '   ok: %s\n' "$*"; }
warn() { printf '   !! %s\n' "$*"; }
die()  { printf '\n!! %s\n' "$*" >&2; exit 1; }

# The first version number in a tool's --version output.
ver_of() { "$@" 2>/dev/null | grep -oE '[0-9]+(\.[0-9]+)+' | head -n1 || true; }
# True when version $1 is $2 or newer.
version_ge() { [[ -n "$1" && "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n1)" == "$2" ]]; }

LAUNCHER=""
TARGET=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --launcher) LAUNCHER="${2:-}"; shift 2 ;;
    --target) TARGET="${2:-}"; shift 2 ;;
    -h|--help) sed -n '2,6p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) die "Unknown option: $1" ;;
  esac
done

say "Checking this is WSL2, run as your everyday user"
grep -qi microsoft /proc/version 2>/dev/null || die "This is not WSL. The factory runs only inside WSL2."
[[ "$(id -u)" -ne 0 ]] || die "Run this as your everyday user, not root."
ok "WSL2, user $(whoami)"

say "System packages"
sudo apt-get update -y
sudo apt-get install -y git curl ca-certificates wget gpg
if version_ge "$(ver_of git --version)" "$GIT_MIN"; then ok "git $(ver_of git --version)"; else warn "git is older than $GIT_MIN: the factory needs $GIT_MIN or newer"; fi

say "Node, from .nvmrc, through nvm"
NODE_VERSION="$(cat "$root/.nvmrc")"
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [[ ! -s "$NVM_DIR/nvm.sh" ]]; then
  curl -fsSL "https://raw.githubusercontent.com/nvm-sh/nvm/$NVM_VERSION/install.sh" | bash
fi
# nvm's own scripts read unset variables, so they are sourced without `set -u`.
. "$NVM_DIR/nvm.sh"
nvm install "$NODE_VERSION" >/dev/null
nvm alias default "$NODE_VERSION" >/dev/null
nvm use "$NODE_VERSION" >/dev/null
ok "node $(node --version)"

say "GitHub CLI, $GH_MIN or newer"
if command -v gh >/dev/null && version_ge "$(ver_of gh --version)" "$GH_MIN"; then
  ok "gh $(ver_of gh --version)"
else
  sudo mkdir -p -m 755 /etc/apt/keyrings
  wget -qO- https://cli.github.com/packages/githubcli-archive-keyring.gpg | sudo tee /etc/apt/keyrings/githubcli-archive-keyring.gpg >/dev/null
  sudo chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
    | sudo tee /etc/apt/sources.list.d/github-cli.list >/dev/null
  sudo apt-get update -y
  sudo apt-get install -y gh
  ok "gh $(ver_of gh --version)"
fi

say "Claude Code, $CLAUDE_MIN or newer"
if command -v claude >/dev/null && version_ge "$(ver_of claude --version)" "$CLAUDE_MIN"; then
  ok "claude $(ver_of claude --version)"
else
  npm install -g @anthropic-ai/claude-code
  ok "claude $(ver_of claude --version)"
fi

say "Git name and email"
for key in user.name user.email; do
  if git config --global "$key" >/dev/null; then
    ok "git $key is $(git config --global "$key")"
  elif [[ -t 0 ]]; then
    read -r -p "   Your git $key: " value
    [[ -z "$value" ]] || git config --global "$key" "$value"
  else
    warn "git $key is not set: run git config --global $key \"...\""
  fi
done

say "This repo's dependencies"
if [[ -n "$(git -C "$root" status --porcelain)" ]]; then
  warn "this folder has local changes. The factory needs it clean: commit or stash them before a run."
fi
(cd "$root" && npm ci)
ok "npm ci finished"

say "The factory command"
chmod +x "$root/bin/factory"
mkdir -p "$HOME/.local/bin"
ln -sfn "$root/bin/factory" "$HOME/.local/bin/factory"
ok "$HOME/.local/bin/factory"
case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) warn "add ~/.local/bin to your PATH: echo 'export PATH=\"\$HOME/.local/bin:\$PATH\"' >> ~/.bashrc, then open a new terminal" ;;
esac

say "Factory state folder"
mkdir -p "$HOME/.software-factory"
chmod 700 "$HOME/.software-factory"
ok "$HOME/.software-factory (private to you)"

say "Windows launcher for the monitor (optional)"
launcher_mode=""
case "$LAUNCHER" in
  "") ;;
  signin) launcher_mode=SignIn ;;
  shortcut) launcher_mode=Shortcut ;;
  manual) launcher_mode=Manual ;;
  skip) launcher_mode=skip ;;
  *) die "--launcher must be signin, shortcut, manual or skip" ;;
esac
if [[ -z "$launcher_mode" && -t 0 ]]; then
  cat <<'ASK'
   How should the monitor start from Windows?
     1) at each sign-in, in the background (Task Scheduler)
     2) only from the Start menu or taskbar shortcuts
     3) by hand: adds the shortcuts and prints the commands to run
     4) skip for now
ASK
  read -r -p "   Choose 1-4 [4]: " choice
  case "$choice" in
    1) launcher_mode=SignIn ;;
    2) launcher_mode=Shortcut ;;
    3) launcher_mode=Manual ;;
    *) launcher_mode=skip ;;
  esac
fi
if [[ -z "$launcher_mode" || "$launcher_mode" == skip ]]; then
  ok "skipped. Set it up later: see README.md, Run the monitor from Windows"
elif ! command -v powershell.exe >/dev/null 2>&1; then
  warn "powershell.exe is not reachable from WSL. Run scripts/windows/install-launcher.ps1 from Windows instead (see README.md)."
else
  if [[ -z "$TARGET" && -t 0 ]]; then
    read -r -p "   Target repo clone in WSL, for example ~/targets/my-project (blank to skip): " TARGET
  fi
  path_re='^[~/A-Za-z0-9._-]+$'
  if [[ -z "$TARGET" ]]; then
    warn "no target given, so the launcher was not set up. Run the install again with --target <path>."
  elif [[ ! "$TARGET" =~ $path_re ]]; then
    die "--target must be a WSL path with plain characters only, for example ~/targets/my-project"
  else
    win_script="$(wslpath -w "$root/scripts/windows/install-launcher.ps1")"
    launcher_args=(-NoProfile -ExecutionPolicy Bypass -File "$win_script" -Mode "$launcher_mode" -Target "$TARGET")
    [[ -z "${WSL_DISTRO_NAME:-}" ]] || launcher_args+=(-Distro "$WSL_DISTRO_NAME")
    if powershell.exe "${launcher_args[@]}"; then
      ok "Windows launcher set up in mode $launcher_mode for $TARGET"
    else
      warn "the Windows launcher did not finish. Run scripts/windows/install-launcher.ps1 from Windows by hand (see README.md)."
    fi
  fi
fi

say "Checks"
[[ -z "${ANTHROPIC_API_KEY:-}" ]] || warn "ANTHROPIC_API_KEY is set. Remove it from your shell profile: the factory uses your Claude Pro sign-in."
if gh auth status >/dev/null 2>&1; then ok "gh is signed in"; else warn "gh is not signed in yet (step 1 below)"; fi

cat <<MSG

Installed. Three sign-in steps are left, and only you can do them:

  1. gh auth login             sign in as your GitHub account
  2. claude                    sign in with your own Claude Pro account, then exit.
                               Do not set ANTHROPIC_API_KEY.
  3. factory onboard           shows any change to your Claude settings before it is
                               written. Type yes only if you accept it.

Then see README.md, "Set up a target repo", and open a new terminal first if factory is not found.
MSG
