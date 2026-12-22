#!/bin/bash
# new-studio.sh <dir> <Name> <one line> <mark svg inner, 26x26>: page shells and a copy of the kit
set -e; K=$(dirname "$(realpath "$0")"); mkdir -p "$1/film" "$1/data"; rm -rf "$1/kit"; cp -r "$K" "$1/kit"
I=$(node -p 'encodeURIComponent(process.argv[1])' "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 26 26'>$4</svg>")
cat > "$1/index.html" <<H
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>$2</title><meta name="description" content="$3">
<link rel="icon" href="data:image/svg+xml,$I"><link rel="stylesheet" href="kit/kit.css"></head>
<body><div id="app"></div><script type="module">import { mount } from './kit/tool.js'; import { tool } from './tool.js'; mount(tool);</script></body></html>
H
cat > "$1/film.html" <<H
<!doctype html><html lang="en"><head><meta charset="utf-8"><title>$2, the film</title><link rel="stylesheet" href="kit/kit.css"><link rel="stylesheet" href="kit/film.css"></head><body><div id="film"></div><script type="module" src="film.js"></script></body></html>
H
echo '{"type":"module"}' > "$1/package.json"; echo '*.wav' > "$1/film/.gitignore"
