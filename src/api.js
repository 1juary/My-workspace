import { validateBootstrap } from './schema.js';

export class ApiError extends Error {
  constructor(message, code, retryable = false) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}

export function createApi(config, fetcher = globalThis.fetch) {
  async function call(action, payload = {}, requestId) {
    const { url, token, spreadsheetId, driveRootId } = config;
    const body = { action, payload, token, spreadsheetId, driveRootId };
    if(config.profile)body.memberRevision=config.profile.revision||0;
    if (requestId) { body.client_request_id = requestId; body.delta = true; }
    let response;
    let result;
    try {
      response = await fetcher(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(25000),
        credentials: 'omit',
        cache: 'no-store'
      });
      if (response.ok) result = await response.json();
    } catch {
      throw new ApiError('无法读取 GAS 响应，请检查网络、部署权限或地址', 'NETWORK', true);
    }
    if (!response.ok) {
      throw new ApiError('GAS 返回 HTTP ' + response.status, 'HTTP', response.status >= 500 || response.status === 429);
    }
    if (result?.ok !== true) {
      throw new ApiError(result?.error || 'GAS 返回了无效响应', result?.code || 'INVALID_RESPONSE',
        ['BUSY', 'SERVICE_ERROR'].includes(result?.code));
    }
    return result;
  }

  return {
    call,
    async bootstrap() { const result=await call('getBootstrapData');
      const value=validateBootstrap(result);
      if(typeof result.syncVersion==='string')value.syncVersion=result.syncVersion;
      if(result.scope)value.scope=result.scope;
      return value; }
  };
}

