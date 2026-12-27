#!/bin/sh
set -eu

PASSFILE=/mosquitto/config/passwords
CERTDIR=/mosquitto/certs
rm -f "$PASSFILE"
mosquitto_passwd -b -c "$PASSFILE" edge "${MQTT_EDGE_PASSWORD}"
mosquitto_passwd -b "$PASSFILE" backend "${MQTT_BACKEND_PASSWORD}"
mosquitto_passwd -b "$PASSFILE" notification "${MQTT_NOTIFICATION_PASSWORD}"
chmod 0700 "$PASSFILE"
chown mosquitto:mosquitto "$PASSFILE"

mkdir -p "$CERTDIR"
if [ ! -f "$CERTDIR/ca.crt" ] || [ ! -f "$CERTDIR/server.crt" ] || [ ! -f "$CERTDIR/server.key" ]; then
  openssl req -x509 -newkey rsa:2048 -days 3650 -nodes \
    -keyout "$CERTDIR/ca.key" -out "$CERTDIR/ca.crt" \
    -subj "/CN=cooling-mqtt-ca"
  openssl req -newkey rsa:2048 -nodes \
    -keyout "$CERTDIR/server.key" -out "$CERTDIR/server.csr" \
    -subj "/CN=mosquitto"
  cat > /tmp/mosquitto-san.cnf <<'EOF'
subjectAltName = DNS:mosquitto,DNS:localhost,IP:127.0.0.1
EOF
  openssl x509 -req -in "$CERTDIR/server.csr" \
    -CA "$CERTDIR/ca.crt" -CAkey "$CERTDIR/ca.key" -CAcreateserial \
    -out "$CERTDIR/server.crt" -days 3650 -extfile /tmp/mosquitto-san.cnf
  rm -f "$CERTDIR/server.csr" /tmp/mosquitto-san.cnf
fi
chmod 0644 "$CERTDIR/ca.crt" "$CERTDIR/server.crt"
chmod 0600 "$CERTDIR/ca.key" "$CERTDIR/server.key"
chown -R mosquitto:mosquitto "$CERTDIR"

exec /usr/sbin/mosquitto -c /mosquitto/config/mosquitto.conf
