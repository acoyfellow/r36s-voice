#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
docker run --rm --platform linux/arm64 -v "$PWD:/work" -w /work alpine:3.21 \
  sh -c "apk add --no-cache gcc musl-dev >/dev/null && gcc -O3 -static snt_tiny.c snt_tiny_cli.c -lm -o snt_tiny_aarch64 && strip snt_tiny_aarch64 && ls -lh snt_tiny_aarch64"
