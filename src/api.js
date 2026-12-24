import { validateBootstrap } from './schema.js';

export class ApiError extends Error {
  constructor(message, code, retryable = false) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}

export function createApi(config, fetcher = globalThis.fetch) {
  // Only share work while a matching request is in flight on this connection.
  const reads=new Map(),writes=new Map();
  const queries=new Set(['getBootstrapData','getDrawerImage','teamList','teamVersion','adminOverview',
    'previewStaticMail','listNotificationRules','resolveNotificationRule','contactDetail','itemCatalog','contactCatalog']);
  async function call(action,payload={},requestId){
    const read=queries.has(action);
    if(!read)reads.clear();
    if(!read&&!requestId)return send(action,payload,requestId);
    const map=read?reads:writes;
    const key=JSON.stringify([action,requestId,payload,config.profile?.revision]);
    if(map.has(key))return map.get(key);
    const pending=send(action,payload,requestId);
    map.set(key,pending);
    try{return await pending;}
    finally{
      if(map.get(key)===pending)map.delete(key);
      if(!read)reads.clear();
    }
  }
  async function send(action, payload, requestId) {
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
        signal: AbortSignal.timeout(action==='previewStaticMail'?60000:25000),
        credentials: 'omit',
        cache: 'no-store'
      });
      if (response.ok) result = await response.json();
    } catch (error) {
      if(action==='previewStaticMail'){
        if(error.name==='TimeoutError')throw new ApiError('预览请求超时，请稍后重试','TIMEOUT',true);
        if(error.name==='SyntaxError')throw new ApiError('预览响应不完整或格式异常，请检查 GAS 部署和访问权限','BAD_JSON',true);
      }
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
    async bootstrap(options) { const result=await call('getBootstrapData',options);
      const value=validateBootstrap(result);
      if(typeof result.syncVersion==='string')value.syncVersion=result.syncVersion;
      if(options?.review&&result.fieldAuthors)value.fieldAuthors=result.fieldAuthors;
      if(result.scope)value.scope=result.scope;
      return value; }
  };
}

