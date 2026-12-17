#!/bin/sh
set -eu

# The stable Cloud SDK image bundles Python outside PATH.
python="$(gcloud info --format='value(basic.python_location)')"
exec "$python" "$@"
