#!/usr/bin/env bash
# Sets up (or updates) the AppBlips Android build server on Ubuntu Server.
# Safe to run again: every step checks what's already there.
#
#   sudo ./setup.sh
#
# Settings (environment variables, all optional):
#   LAN_SUBNET   home network allowed to SSH in (default: detected, e.g. 192.168.1.0/24)
#   WORK_SIZE    size of the job work volume (default 40G)
#   DATA_DIR     default /srv/appblips-build
#   SKIP_FIREWALL=1  leave ufw alone (not recommended)
#
# What it does: installs Docker, makes a fixed-size volume for job folders,
# writes .env (making the API secret), builds the images, locks down the
# firewall (SSH from the home network only; job containers can't reach this
# machine), checks sshd and fail2ban, and starts everything.
set -euo pipefail

cd "$(dirname "$0")"
HERE="$(pwd)"
DATA_DIR="${DATA_DIR:-/srv/appblips-build}"
SECRETS_DIR="/run/appblips-build"
WORK_SIZE="${WORK_SIZE:-40G}"
WORK_IMG="${DATA_DIR}-work.img"
SANDBOX_BRIDGE="ab-sandbox0"

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
warn() { printf '\033[33mWARNING: %s\033[0m\n' "$*"; }
die() { printf '\033[31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "Run as root: sudo ./setup.sh"
grep -qi ubuntu /etc/os-release || warn "This script is written for Ubuntu Server; continuing anyway."

# ---------------------------------------------------------------- Docker
say "Docker"
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  apt-get update
  apt-get install -y ca-certificates curl
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  . /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker
docker --version

# ---------------------------------------------------------- folders + volume
say "Folders"
mkdir -p "$DATA_DIR/jobs" "$DATA_DIR/work"
chmod 0711 "$DATA_DIR"
# Job folders live on a fixed-size volume, so a runaway build can fill only
# that, never the system disk.
if ! mountpoint -q "$DATA_DIR/work"; then
  if [ ! -f "$WORK_IMG" ]; then
    echo "Creating a ${WORK_SIZE} work volume at $WORK_IMG"
    fallocate -l "$WORK_SIZE" "$WORK_IMG"
    mkfs.ext4 -q -F "$WORK_IMG"
  fi
  grep -q "^$WORK_IMG " /etc/fstab || echo "$WORK_IMG $DATA_DIR/work ext4 loop,nodev,nosuid 0 2" >> /etc/fstab
  mount "$DATA_DIR/work"
fi
df -h "$DATA_DIR/work" | tail -1
# Keystores waiting for their build live on a tmpfs (/run): gone on reboot.
echo "d $SECRETS_DIR 0700 root root -" > /etc/tmpfiles.d/appblips-build.conf
systemd-tmpfiles --create /etc/tmpfiles.d/appblips-build.conf

# -------------------------------------------------------------------- .env
say "Settings (.env)"
if [ ! -f .env ]; then
  cp .env.example .env
  chmod 600 .env
fi
env_val() { grep -E "^${1}=" .env | head -1 | cut -d= -f2-; }
set_env() {
  if grep -q "^${1}=" .env; then
    sed -i "s|^${1}=.*|${1}=${2}|" .env
  else
    echo "${1}=${2}" >> .env
  fi
}
if [ -z "$(env_val BUILD_API_SECRET)" ]; then
  secret="$(openssl rand -base64 48 | tr -d '\n/+=' | cut -c1-48)"
  set_env BUILD_API_SECRET "$secret"
  echo "Made a new BUILD_API_SECRET. Put the same value in the Worker:"
  echo "  npx wrangler secret put ANDROID_BUILD_SECRET"
fi
if [ -z "$(env_val TUNNEL_TOKEN)" ]; then
  read -r -p "Cloudflare Tunnel token (leave empty to fill in later): " v
  [ -n "$v" ] && set_env TUNNEL_TOKEN "$v"
fi
if [ -z "$(env_val R2_ACCOUNT_ID)" ]; then
  read -r -p "R2 account ID: " v && [ -n "$v" ] && set_env R2_ACCOUNT_ID "$v"
fi
if [ -z "$(env_val R2_ACCESS_KEY_ID)" ]; then
  read -r -p "R2 access key ID: " v && [ -n "$v" ] && set_env R2_ACCESS_KEY_ID "$v"
fi
if [ -z "$(env_val R2_SECRET_ACCESS_KEY)" ]; then
  read -r -s -p "R2 secret access key: " v && echo && [ -n "$v" ] && set_env R2_SECRET_ACCESS_KEY "$v"
fi
chmod 600 .env
grep -q '^TUNNEL_TOKEN=.\+' .env || warn "TUNNEL_TOKEN is empty in .env: the tunnel won't start until you add it."

# ------------------------------------------------------------------ images
say "Images (the builder image takes ~10 minutes the first time)"
version="$(git -C "$HERE" rev-parse --short HEAD 2>/dev/null || date +%Y%m%d)"
docker build --build-arg "BUILDER_VERSION=${version}" -t appblips-android-builder:latest image
docker compose build api

# ---------------------------------------------------------------- firewall
if [ "${SKIP_FIREWALL:-0}" != 1 ]; then
  say "Firewall (ufw)"
  if [ -z "${LAN_SUBNET:-}" ]; then
    iface="$(ip -4 route show default | awk '{print $5; exit}')"
    LAN_SUBNET="$(ip -4 -o addr show dev "$iface" | awk '{print $4; exit}')"
    # 192.168.1.23/24 -> 192.168.1.0/24
    LAN_SUBNET="$(python3 -c "import ipaddress,sys;print(ipaddress.ip_interface(sys.argv[1]).network)" "$LAN_SUBNET")"
  fi
  echo "SSH will be allowed only from: $LAN_SUBNET"
  # Don't lock out the person running this over SSH.
  if [ -n "${SSH_CLIENT:-}" ]; then
    client="${SSH_CLIENT%% *}"
    python3 -c "import ipaddress,sys;sys.exit(0 if ipaddress.ip_address(sys.argv[1]) in ipaddress.ip_network(sys.argv[2]) else 1)" "$client" "$LAN_SUBNET" \
      || die "You're connected from $client, which is outside $LAN_SUBNET. Set LAN_SUBNET (or SKIP_FIREWALL=1) and run again."
  fi
  apt-get install -y ufw >/dev/null
  ufw default deny incoming >/dev/null
  ufw default allow outgoing >/dev/null
  ufw allow from "$LAN_SUBNET" to any port 22 proto tcp comment 'SSH from the home network' >/dev/null
  # Job containers must not reach anything on this machine (sshd listens on
  # every interface, including the sandbox network's bridge).
  for f in /etc/ufw/before.rules /etc/ufw/before6.rules; do
    if ! grep -q "$SANDBOX_BRIDGE" "$f"; then
      chain="ufw-before-input"; [ "$f" = /etc/ufw/before6.rules ] && chain="ufw6-before-input"
      # Insert right after the *filter chain declarations.
      sed -i "0,/^# End required lines/s//# End required lines\n\n# AppBlips build sandbox: no traffic to this host\n-A ${chain} -i ${SANDBOX_BRIDGE} -j DROP/" "$f"
    fi
  done
  ufw --force enable >/dev/null
  ufw reload >/dev/null
  ufw status verbose | sed -n '1,20p'
fi

# --------------------------------------------------------- sshd + fail2ban
say "SSH checks"
sshd_conf="$(sshd -T 2>/dev/null || true)"
echo "$sshd_conf" | grep -q '^passwordauthentication no' || warn "sshd allows passwords. Set 'PasswordAuthentication no' (keys only)."
echo "$sshd_conf" | grep -q '^kbdinteractiveauthentication no' || warn "sshd allows keyboard-interactive login. Set 'KbdInteractiveAuthentication no'."
echo "$sshd_conf" | grep -Eq '^permitrootlogin (no|prohibit-password)' || warn "sshd allows root password login. Set 'PermitRootLogin no'."
if command -v fail2ban-client >/dev/null; then
  lan="${LAN_SUBNET:-}"
  if [ -n "$lan" ]; then
    printf '[DEFAULT]\n# Never ban the home network (AppBlips build server setup).\nignoreip = 127.0.0.1/8 ::1 %s\n' "$lan" > /etc/fail2ban/jail.d/appblips-lan.conf
    systemctl restart fail2ban
    echo "fail2ban: $lan added to ignoreip."
  fi
fi

# ------------------------------------------------------------------- start
say "Starting"
docker compose up -d
sleep 5
secret="$(grep '^BUILD_API_SECRET=' .env | cut -d= -f2-)"
if docker compose exec -T api wget -qO- --header "authorization: Bearer ${secret}" http://127.0.0.1:8787/v1/health; then
  echo
  echo "Build API is up."
else
  warn "The API didn't answer yet: docker compose logs api"
fi

cat <<'EOF'

Next steps (once):
  1. Cloudflare Zero Trust → Networks → Tunnels: route build.appblips.com to http://api:8787.
  2. Zero Trust → Access → Applications: protect build.appblips.com with a
     Service Auth policy and a service token (the Worker sends its headers).
  3. R2: create the bucket and its 7-day expiry rule:
       npx wrangler r2 bucket create appblips-android-builds
       npx wrangler r2 bucket lifecycle add appblips-android-builds expire-builds builds/ --expire-days 7 --abort-multipart-days 1
  4. Test from any machine: see README.md, "Testing".
EOF
