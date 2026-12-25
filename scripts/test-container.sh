#!/usr/bin/env bash
# Builds the packaged app and runs it like Home Assistant does: isolated network, /data volume,
# and only the ingress address (172.30.32.2) allowed in. Uses only pricedeck-test-* resources.
# With --offline the network has no internet, so sources must fail without breaking the app.
set -euo pipefail
NET_OPTIONS=""; FOUND=true
if [ "${1:-}" = --offline ]; then NET_OPTIONS="--internal"; FOUND=false; fi
cd "$(dirname "$0")/../release/pricedeck"
NET=pricedeck-test-net; APP=pricedeck-test-app; VOL=pricedeck-test-data; IMG=pricedeck-test-image
cleanup() { docker rm -f $APP >/dev/null 2>&1 || true; docker network rm $NET >/dev/null 2>&1 || true; docker volume rm $VOL >/dev/null 2>&1 || true; }
trap cleanup EXIT; cleanup

docker build -q --build-arg BUILD_VERSION=test -t $IMG . >/dev/null
docker network create $NET_OPTIONS --subnet 172.30.32.0/23 $NET >/dev/null
start() { docker run -d --init --name $APP --network $NET --ip 172.30.33.10 -v $VOL:/data --cap-drop ALL --memory 256m $IMG >/dev/null; }
as() { local ip=$1; shift; docker run --rm --network $NET --ip "$ip" --entrypoint node $IMG -e "$@"; }
URL=http://172.30.33.10:8099
wait_up() { as 172.30.32.2 "(async()=>{for(let i=0;i<50;i++){try{await fetch('$URL/api/me');return}catch{await new Promise(r=>setTimeout(r,200))}}process.exit(1)})()"; }
check() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "FAIL $1: expected '$3', got '$2'"; docker logs $APP; exit 1; fi; }

start; wait_up
check "ingress address is accepted" "$(as 172.30.32.2 "fetch('$URL/api/me').then(r=>console.log(r.status))")" 200
check "other containers are refused" "$(as 172.30.33.20 "fetch('$URL/').then(r=>console.log(r.status))")" 403
check "page is served" "$(as 172.30.32.2 "fetch('$URL/').then(r=>r.text()).then(t=>console.log(t.includes('id=\"root\"')))")" true
check "page is never kept by the browser" "$(as 172.30.32.2 "fetch('$URL/').then(r=>console.log(r.headers.get('cache-control')))")" no-store
check "lookup answers (found: $FOUND)" "$(as 172.30.32.2 "fetch('$URL/api/diagnostics',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({barcode:'5449000000996',method:'typed'})}).then(r=>r.json()).then(j=>console.log(j.complete))")" $FOUND
STORE="$(as 172.30.32.2 "fetch('$URL/api/stores').then(r=>r.json()).then(j=>console.log(j[0].id))")"
SAVE="{opId:crypto.randomUUID(),productId:crypto.randomUUID(),observedAt:new Date().toISOString(),groupName:'Test',product:{name:'Test',brand:null,imageUrl:null,baseUnit:'g',packageQty:500,packCount:1,soldByWeight:false,tags:[],barcodes:[],editedFields:[]},price:{storeId:'$STORE',regular:100,requiresLoyalty:false,deposit:0}}"
check "product and price are saved" "$(as 172.30.32.2 "fetch('$URL/api/save',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify($SAVE)}).then(r=>r.json()).then(j=>console.log(j.groupPrices?.[0]?.ppsu))")" 0.2
CODE="$(as 172.30.32.2 "fetch('$URL/api/friends').then(r=>r.json()).then(j=>console.log(j.code))")"
check "sharing has a code" "${CODE:0:4}" pd1-
docker stop -t 10 $APP >/dev/null
check "stops cleanly" "$(docker inspect -f '{{.State.ExitCode}}' $APP)" 0
docker rm $APP >/dev/null; start; wait_up
check "data survives an update" "$(as 172.30.32.2 "fetch('$URL/api/diagnostics').then(r=>r.json()).then(j=>console.log(j.length))")" 1
check "sharing keys survive an update" "$(as 172.30.32.2 "fetch('$URL/api/friends').then(r=>r.json()).then(j=>console.log(j.code))")" "$CODE"
check "product survives an update" "$(as 172.30.32.2 "fetch('$URL/api/products?q=test').then(r=>r.json()).then(j=>console.log(j.length))")" 1
echo "memory: $(docker stats --no-stream --format '{{.MemUsage}}' $APP) | image: $(docker image inspect -f '{{.Size}}' $IMG | awk '{printf "%.0f MB", $1/1e6}')"
