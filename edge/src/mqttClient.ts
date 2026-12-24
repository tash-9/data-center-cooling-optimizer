export interface Publisher {
  publish(topic: string, payload: Record<string, unknown>): Promise<boolean>;
  connect?(host: string, port: number, clientId?: string): boolean | Promise<boolean>;
}

export interface MqttClientPort {
  connect(host: string, port: number, clientId: string): boolean | Promise<boolean>;
  publish(topic: string, message: string): boolean | Promise<boolean>;
}

export class FakePublisher implements Publisher {
  online = true;
  published: Array<[string, Record<string, unknown>]> = [];

  connect(): boolean {
    return this.online;
  }

  async publish(topic: string, payload: Record<string, unknown>): Promise<boolean> {
    if (!this.online) return false;
    this.published.push([topic, payload]);
    return true;
  }
}

export class MqttConnectionManager {
  private static instance: MqttConnectionManager | null = null;
  private readonly client: import("./mqttJsClient").MqttJsClient;

  private constructor() {
    const { MqttJsClient } = require("./mqttJsClient") as typeof import("./mqttJsClient");
    this.client = new MqttJsClient();
  }

  static getInstance(): MqttConnectionManager {
    if (!MqttConnectionManager.instance) {
      MqttConnectionManager.instance = new MqttConnectionManager();
    }
    return MqttConnectionManager.instance;
  }

  static resetForTesting(): void {
    MqttConnectionManager.instance = null;
  }

  connect(host: string, port: number, clientId = "edge-node-1"): Promise<boolean> {
    return this.client.connect(host, port, clientId);
  }

  publish(topic: string, payload: Record<string, unknown>): Promise<boolean> {
    return this.client.publish(topic, JSON.stringify(payload));
  }
}
