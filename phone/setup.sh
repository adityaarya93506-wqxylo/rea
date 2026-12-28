#!/data/data/com.termux/files/usr/bin/bash
set -e
pkg update -y
pkg install -y nodejs-lts openjdk-21 cloudflared curl unzip termux-api
D="$HOME/rea"
mkdir -p "$D" "$HOME/.shortcuts"
cd "$D"
npm install --prefix "$D" rea-agents@6.8.0 supergateway@3.4.3
curl -fsSL -o jadx.jar https://github.com/1013503897/jadx-headless-mcp/releases/download/v0.7.1/jadx-headless-mcp-0.7.1-all.jar
echo '6e5eacf500b64292bfb73c49797c1958f6ee44646e43e868039ae7feb573ff75  jadx.jar' | sha256sum -c -
curl -fsSL -o apktool.jar https://github.com/iBotPeaches/Apktool/releases/download/v3.0.3/apktool_3.0.3.jar
printf '#!/bin/sh\nexec java -jar "%s/apktool.jar" "$@"\n' "$D" > apktool
chmod +x apktool
[ -f secret ] || head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n' > secret
curl -fsSL -o start.sh https://raw.githubusercontent.com/adityaarya93506-wqxylo/rea/main/phone/start.sh
chmod +x start.sh
printf '#!/data/data/com.termux/files/usr/bin/bash\nexec "$HOME/rea/start.sh"\n' > "$HOME/.shortcuts/REA-Start"
printf '#!/data/data/com.termux/files/usr/bin/bash\npkill -f supergateway; pkill -x cloudflared; echo "REA band ho gaya"\n' > "$HOME/.shortcuts/REA-Stop"
chmod +x "$HOME/.shortcuts/REA-Start" "$HOME/.shortcuts/REA-Stop"
echo
echo "Setup ho gaya. Ab Termux mein ye chalayein:  ~/rea/start.sh"
