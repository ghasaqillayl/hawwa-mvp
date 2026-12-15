#!/usr/bin/env sh
# Local preview: ./serve.sh  → http://localhost:8080
cd "$(dirname "$0")/public" && python3 -m http.server 8080
