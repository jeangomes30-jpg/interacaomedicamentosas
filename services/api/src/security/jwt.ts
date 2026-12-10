import { createHmac, timingSafeEqual } from 'node:crypto';

export interface JwtPayload {
  sub: string;
  email: string;
  iat: number;
  exp: number;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

export function signJwt(
  claims: { sub: string; email: string },
  secret: string,
  expiresInSeconds: number,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): string {
  if (secret.length < 16) {
    throw new Error('JWT_SECRET deve ter pelo menos 16 caracteres.');
  }

  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadObj: JwtPayload = {
    sub: claims.sub,
    email: claims.email,
    iat: nowSeconds,
    exp: nowSeconds + expiresInSeconds,
  };
  const payload = base64UrlEncode(JSON.stringify(payloadObj));
  const data = `${header}.${payload}`;
  const signature = base64UrlEncode(
    createHmac('sha256', secret).update(data).digest(),
  );

  return `${data}.${signature}`;
}

export function verifyJwt(
  token: string,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): JwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }

  const [header, payload, sig] = parts;
  const data = `${header}.${payload}`;
  const expectedSig = base64UrlEncode(
    createHmac('sha256', secret).update(data).digest(),
  );

  const actualBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (
    actualBuf.length !== expectedBuf.length ||
    !timingSafeEqual(actualBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsedHeader = JSON.parse(base64UrlDecode(header).toString('utf8')) as {
      alg?: string;
    };
    if (parsedHeader.alg !== 'HS256') {
      return null;
    }

    const parsedPayload = JSON.parse(
      base64UrlDecode(payload).toString('utf8'),
    ) as Partial<JwtPayload>;

    if (
      typeof parsedPayload.sub !== 'string' ||
      typeof parsedPayload.email !== 'string' ||
      typeof parsedPayload.iat !== 'number' ||
      typeof parsedPayload.exp !== 'number'
    ) {
      return null;
    }

    if (parsedPayload.exp <= nowSeconds) {
      return null;
    }

    return parsedPayload as JwtPayload;
  } catch {
    return null;
  }
}
