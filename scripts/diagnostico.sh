#!/bin/sh
# Diagnóstico de red para la instalación de Biliscout.
# Uso:  sh scripts/diagnostico.sh
#
# Comprueba lo que suele romper una instalación desde un LXC doméstico:
# Docker, DNS, y la velocidad real contra PyPI / npm / GitHub.
set -u

ok()   { printf '  \033[32m✓\033[0m %s\n' "$1"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$1"; }
bad()  { printf '  \033[31m✗\033[0m %s\n' "$1"; }

echo "=== Biliscout · diagnóstico de instalación ==="
echo

echo "1) Docker"
if command -v docker >/dev/null 2>&1; then
    ok "docker $(docker --version 2>/dev/null | cut -d' ' -f3 | tr -d ,)"
else
    bad "docker no está instalado (curl -fsSL https://get.docker.com | sh)"
fi
if docker compose version >/dev/null 2>&1; then
    ok "docker compose $(docker compose version --short 2>/dev/null)"
else
    bad "falta el plugin 'docker compose'"
fi
if docker info >/dev/null 2>&1; then
    ok "el daemon responde"
else
    bad "el daemon no responde (systemctl status docker)"
fi
echo

echo "2) DNS"
for host in pypi.org files.pythonhosted.org registry.npmjs.org github.com; do
    if getent hosts "$host" >/dev/null 2>&1; then
        ok "$host"
    else
        bad "$host no resuelve → revisa /etc/resolv.conf"
    fi
done
echo

echo "3) Conectividad y velocidad (descarga de 1 MB)"
for url in \
    "https://files.pythonhosted.org/  PyPI" \
    "https://registry.npmjs.org/     npm" \
    "https://github.com/             GitHub"
do
    set -- $url
    target="$1"; name="$2"
    start=$(date +%s%N 2>/dev/null || date +%s)
    if curl -fsS --max-time 25 -o /dev/null "$target" 2>/dev/null; then
        end=$(date +%s%N 2>/dev/null || date +%s)
        ms=$(( (end - start) / 1000000 ))
        if [ "$ms" -gt 5000 ]; then
            warn "$name responde pero lento (${ms} ms)"
        else
            ok "$name (${ms} ms)"
        fi
    else
        bad "$name no responde en 25 s"
    fi
done
echo

echo "4) Proxy / mirror"
env | grep -iE '^(http_proxy|https_proxy|no_proxy|PIP_INDEX_URL|NPM_REGISTRY)=' \
    && echo "  ↑ variables de proxy/mirror detectadas" \
    || ok "sin proxy configurado (conexión directa)"
echo

echo "5) Estado del proyecto"
if [ -f docker-compose.yml ]; then ok "docker-compose.yml presente"; else bad "ejecútalo desde /opt/biliscout"; fi
if [ -f .env ]; then
    grep -q '^POSTGRES_PASSWORD=.\+' .env \
        && ok ".env con POSTGRES_PASSWORD definido" \
        || bad ".env sin POSTGRES_PASSWORD útil"
else
    bad ".env ausente (cp .env.example .env)"
fi

echo
echo "Si PyPI o npm fallan, reintenta con más paciencia:"
echo "  docker compose build --progress=plain backend"
echo
echo "O usa un mirror si tu red lo necesita, en .env:"
echo "  PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple"
echo "  NPM_REGISTRY=https://registry.npmmirror.com"
