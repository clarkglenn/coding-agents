"""Extract the Excalidraw scene embedded in a <name>.excalidraw.svg.

Usage: python3 -I "$SKILL"/scripts/extract-scene.py flow.excalidraw.svg > flow.excalidraw
"""
import base64, json, re, sys, zlib

svg = open(sys.argv[1], encoding="utf-8").read()
m = re.search(r"payload-start -->\s*(.*?)\s*<!-- payload-end", svg, re.S)
if not m:
    sys.exit(f"{sys.argv[1]}: no embedded scene (rendered without exportEmbedScene)")
wrapper = json.loads(base64.b64decode(m.group(1)).decode("latin1"))
data = wrapper["encoded"].encode("latin1")
if wrapper.get("compressed"):
    data = zlib.decompress(data)
json.dump(json.loads(data.decode("utf-8")), sys.stdout, indent=1)
