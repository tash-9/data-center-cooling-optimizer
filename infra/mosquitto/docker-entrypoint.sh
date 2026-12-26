#!/bin/sh
set -eu

PASSFILE=/mosquitto/config/passwords
rm -f "$PASSFILE"
mosquitto_passwd -b -c "$PASSFILE" edge "${MQTT_EDGE_PASSWORD}"
mosquitto_passwd -b "$PASSFILE" backend "${MQTT_BACKEND_PASSWORD}"
mosquitto_passwd -b "$PASSFILE" notification "${MQTT_NOTIFICATION_PASSWORD}"
chmod 0700 "$PASSFILE"
chown mosquitto:mosquitto "$PASSFILE"
exec /usr/sbin/mosquitto -c /mosquitto/config/mosquitto.conf
