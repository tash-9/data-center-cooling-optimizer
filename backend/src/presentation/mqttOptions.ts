import { IClientOptions } from "mqtt";

export function mqttConnectOptions(
  clientId: string,
  username: string,
  password: string,
  clean: boolean,
): IClientOptions {
  const options: IClientOptions = {
    clientId,
    clean,
    reconnectPeriod: 2000,
  };
  if (username) options.username = username;
  if (password) options.password = password;
  return options;
}
