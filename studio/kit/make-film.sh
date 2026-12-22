#!/bin/bash
# make-film.sh <studio dir> <film url> <python with kokoro-onnx> : picture, sound, mux
set -e; cd "$1"; K=$(dirname "$(realpath "$0")"); node "$K/render-film.cjs" "$2" film/picture.mp4 "${W:-4}"; mv film/picture.mp4.sounds.json film/sounds.json
"$3" "$K/voice.py" film/script.json film --mix
ffmpeg -v error -y -i film/voice.wav -c:a aac -b:a 160k film/film.m4a
ffmpeg -v error -y -i film/picture.mp4 -i film/film.m4a -c copy -shortest -movflags +faststart film/film.mp4
rm -f film/picture.mp4 film/voice.wav film/dry.wav film/music.wav film/fx.wav; ls -la film/film.mp4
