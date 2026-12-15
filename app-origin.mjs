const gateway = 'https://vistoria-instrumentacao.douglasgarciaa25.workers.dev';

export function nativeOrigin(env = process.env) {
  return env.VISTORIA_PUBLIC_ORIGIN || 'https://vistoria-instrumentacao.vercel.app';
}

export function gatewayOrigin(env = process.env) {
  return env.VISTORIA_CANONICAL_ORIGIN === gateway ? gateway : null;
}

export function allowedOrigin(origin, env = process.env) {
  return typeof origin === 'string' &&
    (origin === nativeOrigin(env) || origin === gatewayOrigin(env));
}
