import fs from "node:fs";
import { IClientOptions } from "mqtt";

export interface MqttTlsOptions {
  enabled: boolean;
  caFile: string;
}

export function mqttBrokerUrl(host: string, port: number, tls: boolean): string {
  return `${tls ? "mqtts" : "mqtt"}://${host}:${port}`;
}

export function mqttConnectOptions(
  clientId: string,
  username: string,
  password: string,
  clean: boolean,
  tls: MqttTlsOptions = { enabled: false, caFile: "" },
): IClientOptions {
  const options: IClientOptions = {
    clientId,
    clean,
    reconnectPeriod: 2000,
  };
  if (username) options.username = username;
  if (password) options.password = password;
  if (tls.enabled) {
    if (!tls.caFile) throw new Error("MQTT_CA_FILE is required when MQTT TLS is enabled");
    options.ca = fs.readFileSync(tls.caFile);
    options.rejectUnauthorized = true;
  }
  return options;
}
