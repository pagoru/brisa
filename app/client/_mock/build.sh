# Builds the mock into two pages: the window (app.html, all inline) and the frame around it.
set -e
cd "$(dirname "$0")/../../.."
npx vite build --config app/client/_mock/vite.config.mjs --configLoader runner
python3 -I - <<'P'
d="/tmp/mockout/"
js=open(d+"app.js").read().replace("\ufffd","\\ufffd").replace("</script","<\\/script").replace("<!--","<\\!--")
css=open(d+"app.css").read()
open(d+"app.html","w").write('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Brisa window</title><style>'+css+'</style></head><body><div id="root"></div><script type="module">'+js+'</script></body></html>')
P
cp app/client/_mock/index.html /tmp/mockout/
