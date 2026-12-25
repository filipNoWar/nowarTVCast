#!/usr/bin/env bash
# install.sh — Instala NowarttCast como servicio permanente en Linux (Raspberry Pi, PC vieja, etc.)
# Uso:  sudo ./install.sh
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/filipNoWar/nowarTVCast.git}"
INSTALL_DIR="${INSTALL_DIR:-/opt/nowarttcast}"
SERVICE_USER="${SERVICE_USER:-nowartt}"

echo "==> NowarttCast — instalación como servicio systemd"

# 1) dependencias
if ! command -v node >/dev/null 2>&1; then
  echo "==> Instalando Node.js…"
  if command -v apt >/dev/null 2>&1; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
    sudo apt install -y nodejs
  elif command -v dnf >/dev/null 2>&1; then
    sudo dnf install -y nodejs
  else
    echo "⚠️ Instala Node.js manualmente (https://nodejs.org) y vuelve a correr." >&2
    exit 1
  fi
fi
echo "    node: $(node -v)"

# 2) código
if [ ! -d "$INSTALL_DIR/.git" ]; then
  echo "==> Clonando repo en $INSTALL_DIR…"
  sudo git clone "$REPO_URL" "$INSTALL_DIR"
fi
cd "$INSTALL_DIR"
sudo git pull --ff-only || true
echo "==> npm install…"
sudo npm install --omit=dev --no-fund --no-audit

# 3) usuario de servicio sin privilegios
if ! id "$SERVICE_USER" >/dev/null 2>&1; then
  echo "==> Creando usuario de servicio '$SERVICE_USER'…"
  sudo useradd --system --no-create-home --shell /usr/sbin/nologin "$SERVICE_USER"
fi
sudo chown -R "$SERVICE_USER":"$SERVICE_USER" "$INSTALL_DIR"

# 4) token del TV (si existe en este directorio, lo copia al servicio)
if [ -f ./phase0/tv-token.txt ]; then
  echo "==> Token del TV encontrado ✓"
else
  echo "⚠️  Falta phase0/tv-token.txt — copia el token desde tu Mac o ejecuta el pairing:"
  echo "    scp tu-mac:~/Documents/filipnowar/tv-project/phase0/tv-token.txt $INSTALL_DIR/phase0/"
  echo "    (o más tarde: POST /api/pair y acepta el popup en el TV)"
fi
sudo mkdir -p phase0 && sudo touch phase0/tv-token.txt && sudo chown "$SERVICE_USER" phase0/tv-token.txt

# 5) servicio systemd
echo "==> Instalando unidad systemd…"
sudo tee /etc/systemd/system/nowarttcast.service >/dev/null <<EOF
[Unit]
Description=NowarttCast — hub de control para TV Samsung
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$SERVICE_USER
WorkingDirectory=$INSTALL_DIR
ExecStart=$(command -v node) server/index.js
Restart=always
RestartSec=3
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now nowarttcast.service
sleep 2
systemctl status nowarttcast.service --no-pager | head -8 || true

IP=$(hostname -I 2>/dev/null | awk '{print $1}')
echo ""
echo "✅ Listo. UI disponible en:  http://${IP:-<ip-del-equipo>}:3001"
echo "   Logs:        journalctl -u nowarttcast -f"
echo "   El servicio arranca solo al prender el equipo y se reinicia si se cae."
