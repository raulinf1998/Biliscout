#!/bin/sh
# Instalación limpia de Biliscout.
# Uso:  sudo sh scripts/instalar.sh
#
# Idempotente y seguro: comprueba requisitos, genera .env si falta, avisa de
# conflictos de puerto y NO borra datos existentes salvo que se pida.
set -eu

PORT_DEFAULT=8080
FAIL=0

ok()   { printf '  \033[32m✓\033[0m %s\n' "$1"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$1"; }
bad()  { printf '  \033[31m✗\033[0m %s\n' "$1"; FAIL=1; }
step() { printf '\n\033[1m%s\033[0m\n' "$1"; }

step "1. Comprobando requisitos"
command -v docker >/dev/null 2>&1 && ok "docker" || bad "docker no instalado: curl -fsSL https://get.docker.com | sh"
docker compose version >/dev/null 2>&1 && ok "docker compose" || bad "falta el plugin docker compose"
docker info >/dev/null 2>&1 && ok "daemon de Docker" || bad "el daemon de Docker no responde"
[ -f docker-compose.yml ] && ok "estás en el directorio del proyecto" || bad "ejecuta desde la raíz del proyecto"
command -v openssl >/dev/null 2>&1 && ok "openssl" || warn "openssl no disponible; escribe una contraseña a mano"

[ "$FAIL" = "1" ] && { echo; echo "Corrige lo anterior y vuelve a ejecutar."; exit 1; }

step "2. Configuración (.env)"
if [ -f .env ]; then
    ok ".env ya existe (no se toca)"
    # Detectar la contraseña de ejemplo sin cambiar.
    if grep -q '^POSTGRES_PASSWORD=cambia-esta-contrasena' .env; then
        bad "POSTGRES_PASSWORD sigue con el valor de ejemplo"
        echo "     Edita .env y pon una contraseña real:  openssl rand -hex 24"
        exit 1
    fi
else
    cp .env.example .env
    PASS=$(openssl rand -hex 24 2>/dev/null || date +%s%N)
    # sed portable: se sustituye solo la línea de la contraseña.
    awk -v p="$PASS" '
        /^POSTGRES_PASSWORD=/ { print "POSTGRES_PASSWORD=" p; next }
        { print }
    ' .env > .env.tmp && mv .env.tmp .env
    chmod 600 .env
    ok ".env creado con contraseña aleatoria (permisos 600)"
fi

APP_PORT=$(grep -E '^APP_PORT=' .env | cut -d= -f2 | tr -d ' ' || true)
APP_PORT=${APP_PORT:-$PORT_DEFAULT}
ok "puerto de la aplicación: $APP_PORT"

step "3. Comprobando el puerto $APP_PORT"
if command -v ss >/dev/null 2>&1 && ss -tln 2>/dev/null | grep -qE "[:.]${APP_PORT}[[:space:]]"; then
    bad "el puerto $APP_PORT ya está en uso"
    echo "     Ocupado por:"
    ss -tlnp 2>/dev/null | grep -E "[:.]${APP_PORT}[[:space:]]" | sed 's/^/       /'
    echo "     Cambia APP_PORT en .env (por ejemplo a 8090) y repite."
    exit 1
else
    ok "puerto $APP_PORT libre"
fi

step "4. Preparando directorios persistentes"
mkdir -p data/media data/backups backups
chmod 755 data data/media data/backups backups
ok "data/ y backups/ listos"

step "5. Detectando problemas de red hacia PyPI"
# Justificado: en muchos LXC solo PyPI falla (IPv6 sin ruta), y el error de pip
# ("no matching distribution") despista.
if curl -4 -s -o /dev/null --max-time 12 https://pypi.org/simple/fastapi/ 2>/dev/null; then
    ok "PyPI responde por IPv4"
else
    warn "PyPI no responde por IPv4"
    echo "     Si la build falla, prueba:  PIP_INDEX_URL=<mirror> en .env"
    echo "     Detalles: sh scripts/diagnostico.sh"
fi
if curl -6 -s -o /dev/null --max-time 6 https://pypi.org/simple/ 2>/dev/null; then
    ok "IPv6 funciona hacia PyPI"
else
    if ip -6 addr show scope global 2>/dev/null | grep -q inet6; then
        warn "hay IPv6 pero no llega a PyPI  ← posible causa de cuelgues"
        echo "     Solución: sysctl -w net.ipv6.conf.all.disable_ipv6=1"
    else
        ok "sin IPv6 global"
    fi
fi

step "6. Construyendo imágenes (puede tardar varios minutos)"
echo "     Si se corta por timeout de red, vuelve a ejecutar 'docker compose build'"
echo "     SIN --no-cache: la caché hace que cada intento avance."
if docker compose build --progress=plain; then
    ok "imágenes construidas"
else
    bad "la construcción falló"
    echo
    echo "     Diagnóstico de red: sh scripts/diagnostico.sh"
    echo "     Si el error es 'Read timed out' o 'Could not find a version',"
    echo "     añade a .env:  PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple"
    exit 1
fi

step "7. Arrancando servicios"
docker compose up -d

printf '\n     Esperando a que la base de datos y el backend estén sanos'
i=0
while [ "$i" -lt 60 ]; do
    status=$(docker compose ps --format '{{.Service}} {{.Health}}' 2>/dev/null || true)
    if echo "$status" | grep -q '^backend healthy' && echo "$status" | grep -q '^frontend healthy'; then
        printf '\n'
        ok "backend y frontend sanos"
        break
    fi
    printf '.'
    sleep 3
    i=$((i + 1))
done
[ "$i" -ge 60 ] && { printf '\n'; bad "los servicios no llegaron a 'healthy' en 3 minutos"; }

step "8. Verificación"
if curl -fsS --max-time 10 "http://127.0.0.1:${APP_PORT}/api/health"; then
    printf '\n'
    ok "API responde correctamente"
    IP=$(hostname -I 2>/dev/null | awk '{print $1}')
    echo
    echo "════════════════════════════════════════════════════════"
    echo "  Biliscout está funcionando"
    echo
    echo "  Abre:  http://${IP:-localhost}:${APP_PORT}"
    if command -v tailscale >/dev/null 2>&1; then
        TS=$(tailscale ip -4 2>/dev/null | head -1 || true)
        [ -n "${TS:-}" ] && echo "  Tailscale: http://${TS}:${APP_PORT}"
    fi
    echo
    echo "  Logs:      docker compose logs -f backend"
    echo "  Parar:     docker compose down"
    echo "  Copia:     docker compose exec -T db pg_dump -U biliscout -Fc biliscout > backups/bd.dump"
    echo "════════════════════════════════════════════════════════"
else
    bad "la API no responde en el puerto $APP_PORT"
    echo "     Revisa:  docker compose ps"
    echo "              docker compose logs backend"
    exit 1
fi
