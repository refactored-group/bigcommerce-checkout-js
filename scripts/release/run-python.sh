#!/bin/sh
set -eu

# The stable Cloud SDK image bundles Python outside PATH.
python="$(gcloud info --format='value(basic.python_location)')"
# Its OpenSSL default is /etc/ssl/cert.pem, but Debian ships this CA bundle.
export SSL_CERT_FILE="${SSL_CERT_FILE:-/etc/ssl/certs/ca-certificates.crt}"
exec "$python" "$@"
