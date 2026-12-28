#!/data/data/com.termux/files/usr/bin/bash
# REA MCP ko is device par chalata hai aur Claude ke liye public HTTPS link banata hai.
D="${REA_HOME:-$HOME/rea}"
cd "$D" || exit 1
SECRET=$(cat secret)
pkill -f "$D/node_modules/.bin/supergateway" 2>/dev/null
pkill -x cloudflared 2>/dev/null
trap 'kill $SG $CF 2>/dev/null; termux-wake-unlock 2>/dev/null' EXIT INT TERM
termux-wake-lock 2>/dev/null
export REA_JADX_MCP_JAR="$D/jadx.jar" REA_APKTOOL_COMMAND="$D/apktool"
"$D/node_modules/.bin/supergateway" --stdio "$D/node_modules/.bin/rea mcp" \
  --outputTransport streamableHttp --stateful --sessionTimeout 600000 \
  --port 8001 --streamableHttpPath "/$SECRET/mcp" --healthEndpoint /healthz > sg.log 2>&1 &
SG=$!
cloudflared tunnel --no-autoupdate --url http://127.0.0.1:8001 > cf.log 2>&1 &
CF=$!
URL=""
for i in $(seq 1 60); do
  URL=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' cf.log | head -1)
  [ -n "$URL" ] && break
  sleep 1
done
if [ -z "$URL" ]; then echo "Tunnel nahi bana. cf.log ka aakhri hissa:"; tail -5 cf.log; exit 1; fi
LINK="$URL/$SECRET/mcp"
echo
echo "REA chalu hai. Claude connector ka link:"
echo "$LINK"
timeout 3 termux-clipboard-set "$LINK" 2>/dev/null && echo "(link copy ho gaya)"
echo
echo "Band karne ke liye ye window band karein ya Ctrl+C dabayein."
wait $SG
