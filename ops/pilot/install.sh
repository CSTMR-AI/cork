#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
[[ $EUID == 0 && $(hostname -s) == hermes-vps && ${CORK_NO_COST:-} == confirmed &&
   ${CORK_NONPROD_PRIVATE:-} == confirmed && $# == 5 ]] || { echo "Check host and prerequisites"; exit 1; }
[[ $(/usr/bin/node -p 'process.versions.node.split(".")[0]') == 24 ]]
test -x /usr/sbin/nginx
test -x /usr/bin/openssl
id www-data >/dev/null
test -r "$4" && test -r "$5"
openssl x509 -in "$4" -noout -checkhost "$2" | grep -q 'does match'
openssl x509 -in "$4" -noout -checkend 604800 >/dev/null
tmp=$(mktemp -d)
trap 'rm -f "$tmp/tls"; rmdir "$tmp"' EXIT
python3 - "$@" > "$tmp/tls" <<'PY'
import sys,ipaddress,socket,re
ip,dns,vpn,cert,key=sys.argv[1:]
def private(n):
    return any(n.subnet_of(ipaddress.ip_network(c)) for c in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16'))
if '/' in ip or not private(ipaddress.IPv4Network(ip)) or not private(ipaddress.IPv4Network(vpn)):
    sys.exit('Use approved private IPv4 addresses')
if not re.fullmatch('[a-z0-9.-]+',dns) or set(socket.gethostbyname_ex(dns)[2])!={ip}:
    sys.exit('Confirm internal DNS')
if not all(re.fullmatch('/[a-zA-Z0-9_./-]+',v) for v in (cert,key)):
    sys.exit('Check certificate paths')
s=open('ops/pilot/nginx.conf.in').read()
for k,v in zip(('IP','DNS','VPN','CERT','KEY'),sys.argv[1:]): s=s.replace('@'+k+'@',v)
print(s)
PY
# A dedicated installation. Never replace unrelated or drifted files.
copy_once(){
  if [[ -e "$2" || -L "$2" ]]; then
    [[ -f "$2" && ! -L "$2" ]] && cmp -s "$1" "$2" || { echo "Unexpected existing file"; exit 1; }
  else
    install -D -m "$3" "$1" "$2"
  fi
}
if ! id cork-pilot >/dev/null 2>&1; then
  useradd --system --user-group --home-dir /var/lib/cork-pilot --no-create-home --shell /usr/sbin/nologin cork-pilot
fi
[[ $(id -gn cork-pilot) == cork-pilot && $(getent passwd cork-pilot | cut -d: -f6-7) == /var/lib/cork-pilot:/usr/sbin/nologin ]]
root=/opt/cork-pilot
state=/var/lib/cork-pilot
if [[ ! -e $state ]]; then install -d -o cork-pilot -g cork-pilot -m700 "$state"; fi
[[ $(stat -c '%U:%a:%F' "$state") == 'cork-pilot:700:directory' ]]
umask 022
while read -r path; do
  copy_once "$path" "$root/$path" 644
done < ops/pilot/runtime.list
copy_once "$tmp/tls" /etc/cork-pilot.conf 600
for unit in cork-pilot cork-pilot-tls; do
  copy_once "ops/pilot/$unit.service" "/etc/systemd/system/$unit.service" 644
done
systemctl daemon-reload
runuser -u cork-pilot -- /usr/bin/node "$root/ops/pilot/service.mjs" setup "$state"
systemctl enable --now cork-pilot.service cork-pilot-tls.service
systemctl is-active cork-pilot.service cork-pilot-tls.service
