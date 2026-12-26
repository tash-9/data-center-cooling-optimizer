import crypto from "node:crypto";

export function parseToken(token: string, secret: string): { sub: string; role: string; exp: number } {
  const [raw, signature] = token.split(".");
  if (!raw || !signature) throw new Error("invalid token");
  const expected = crypto.createHmac("sha256", secret).update(raw).digest("hex");
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) {
    throw new Error("invalid token");
  }
  const payload = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as {
    sub: string;
    role: string;
    exp: number;
  };
  if (payload.exp < Math.floor(Date.now() / 1000)) throw new Error("token expired");
  return payload;
}
