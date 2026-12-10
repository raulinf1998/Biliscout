#!/bin/sh
# Diagnóstico de red para la instalación de Biliscout.
# Uso:  sh scripts/diagnostico.sh
#
# Comprueba lo que suele romper una instalación desde un LXC doméstico:
# Docker, DNS, conectividad y —lo más frecuente— IPv6 sin ruta real y MTU
# reducida, que hacen que PyPI "cuelgue" mientras GitHub y npm van bien.
set -u

ok()   { printf '  \033[32m✓\033[0m %s\n' "$1"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$1"; }
bad()  { printf '  \033[31m✗\033[0m %s\n' "$1"; }
have() { command -v "$1" >/dev/null 2>&1; }

# Descarga real (HTTP 200) midiendo milisegundos. Sin -f: un 404 también
# demuestra que hay conectividad; solo cuenta el fallo de red.
probe() {
    # $1=url $2=nombre
    out=$(curl -s -o /dev/null --max-time 25 \
        -w '%{http_code} %{time_total}' "$1" 2>/dev/null) || out="000 0"
    code=$(echo "$out" | cut -d' ' -f1)
    secs=$(echo "$out" | cut -d' ' -f2)
    ms=$(awk -v s="$secs" 'BEGIN{printf "%d", s*1000}' 2>/dev/null || echo 0)
    case "$code" in
        2*|3*|404)
            if [ "$ms" -gt 8000 ]; then
                warn "$2 responde pero lento (${ms} ms)"
            else
                ok "$2 (${ms} ms)"
            fi
            return 0
            ;;
        000)
            bad "$2 sin respuesta (timeout de 25 s)"
            return 1
            ;;
        *)
            warn "$2 HTTP $code (${ms} ms)"
            return 0
            ;;
    esac
}

echo "=== Biliscout · diagnóstico de instalación ==="
echo

echo "1) Docker"
if have docker; then
    ok "docker $(docker --version 2>/dev/null | cut -d' ' -f3 | tr -d ,)"
    if docker compose version >/dev/null 2>&1; then
        ok "docker compose $(docker compose version --short 2>/dev/null)"
    else
        bad "falta el plugin 'docker compose'"
    fi
    docker info >/dev/null 2>&1 && ok "el daemon responde" || bad "el daemon no responde"
else
    bad "docker no está instalado (curl -fsSL https://get.docker.com | sh)"
fi
echo

echo "2) DNS"
for host in pypi.org files.pythonhosted.org registry.npmjs.org github.com \
            api.gbif.org es.wikipedia.org; do
    if getent hosts "$host" >/dev/null 2>&1; then
        ok "$host"
    else
        bad "$host no resuelve → revisa /etc/resolv.conf"
    fi
done
echo

echo "3) Conectividad real (no solo el puerto)"
pypi_ok=1
probe "https://pypi.org/simple/fastapi/" "PyPI (índice simple)" || pypi_ok=0
probe "https://files.pythonhosted.org/" "files.pythonhosted.org" || true
probe "https://registry.npmjs.org/react" "npm registry" || true
probe "https://github.com/" "GitHub" || true
echo

echo "3 bis) Fuentes científicas (de aquí salen los datos de las especies)"
# Sin esto la app funciona, pero las fichas se rellenan a mano.
probe "https://api.gbif.org/v1/species/suggest?q=picus&limit=1" "GBIF (taxonomía)" || true
probe "https://es.wikipedia.org/w/api.php?action=query&format=json&titles=Pito%20real&prop=extracts&exintro=1&explaintext=1" \
    "Wikipedia en español (descripciones)" || true
echo

echo "4) IPv6 (causa habitual de que solo PyPI falle)"
if have ip && ip -6 addr show scope global 2>/dev/null | grep -q inet6; then
    warn "hay dirección IPv6 global configurada"
    if curl -s -6 -o /dev/null --max-time 8 https://pypi.org/simple/ 2>/dev/null; then
        ok "IPv6 funciona hacia PyPI"
    else
        bad "IPv6 NO funciona hacia PyPI  ← probable causa del fallo"
        echo "     pip intenta IPv6 primero y se queda esperando."
        echo "     Solución: construir solo con IPv4 (ver abajo)."
    fi
else
    ok "sin IPv6 global (no puede ser la causa)"
fi
echo

echo "5) MTU (segunda causa habitual en LXC)"
if have ip; then
    for iface in eth0 ens18 ens19 vmbr0; do
        if ip link show "$iface" >/dev/null 2>&1; then
            mtu=$(ip link show "$iface" | awk '{for(i=1;i<=NF;i++) if($i=="mtu") print $(i+1)}')
            ok "interfaz $iface · MTU $mtu"
            break
        fi
    done
fi
if ping -c1 -M do -s 1400 -W3 pypi.org >/dev/null 2>&1; then
    ok "paquetes de 1400 bytes pasan (MTU correcta)"
else
    warn "fallan paquetes de 1400 bytes → MTU reducida probablemente"
    echo "     Síntoma: conexiones que se cuelgan a media descarga."
fi
echo

echo "6) Proxy / mirrors"
env | grep -iE '^(http_proxy|https_proxy|no_proxy|PIP_INDEX_URL|NPM_REGISTRY)=' \
    && echo "  ↑ variables detectadas" \
    || ok "conexión directa, sin proxy"
if [ -f .env ]; then
    grep -qE '^PIP_INDEX_URL=' .env && ok "mirror de PyPI configurado en .env" \
        || echo "  (sin mirror de PyPI en .env)"
fi
echo

echo "7) Estado del proyecto"
if [ -f docker-compose.yml ]; then ok "docker-compose.yml presente"; else bad "no estás en /opt/biliscout"; fi
if [ -f .env ]; then
    grep -q '^POSTGRES_PASSWORD=.\+' .env && ok ".env con POSTGRES_PASSWORD" || bad ".env sin POSTGRES_PASSWORD"
else
    bad ".env ausente (cp .env.example .env)"
fi
echo

echo "=== Recomendación ==="
if [ "$pypi_ok" = "1" ]; then
    echo "PyPI responde. Relanza la build SIN --no-cache:"
    echo "  docker compose build --progress=plain backend"
else
    echo "PyPI no responde. Prueba en este orden:"
    echo
    echo "  A) Forzar IPv4 en la build:"
    echo "       echo 'PIP_INDEX_URL=https://pypi.org/simple' >> .env"
    echo "       docker compose build --progress=plain backend"
    echo
    echo "  B) Usar un mirror (lo más rápido si tu ruta a PyPI está limitada):"
    echo "       echo 'PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple' >> .env"
    echo "       docker compose build --progress=plain backend"
    echo
    echo "  C) Si sospechas MTU, baja la interfaz del LXC (en el LXC):"
    echo "       ip link set eth0 mtu 1400"
    echo "     y vuelve a intentar la build."
fi
echo
