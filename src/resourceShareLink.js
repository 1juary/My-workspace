const RESOURCE_ENDPOINTS = {
  r1: 'https://script.google.com/macros/s/AKfycbzM_ypYM8wguytFfRWCorUx5EANuaG9IOAb6t5uIP65n7DPDbFMsbwABbqrR3s8c7SznQ/exec'
};
const RESOURCE_FILE_ID = /^[\w-]{10,150}$/;
const RESOURCE_SECRET = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

function encodeResourceSecret(secret) {
  const bytes = secret.replace(/-/g, '').match(/../g);
  return btoa(bytes.map(byte => String.fromCharCode(parseInt(byte, 16))).join(''))
    .replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

export function resourceShareHash(endpoint, { fileId, secret }) {
  if (endpoint === RESOURCE_ENDPOINTS.r1 && RESOURCE_FILE_ID.test(fileId) && RESOURCE_SECRET.test(secret)) {
    return ['r1', fileId, encodeResourceSecret(secret)].join('.');
  }
  return ['resources', encodeURIComponent(endpoint), fileId, secret].join('.');
}

export function parseResourceShareHash(hash) {
  const short = /^#(r1)\.([\w-]{10,150})\.([\w-]{22})$/.exec(hash);
  if (short) {
    const [, version, fileId, code] = short;
    const binary = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const hex = Array.from(binary, byte => byte.charCodeAt(0).toString(16).padStart(2, '0')).join('');
    const secret = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
    if (RESOURCE_SECRET.test(secret) && encodeResourceSecret(secret) === code) {
      return { endpoint: RESOURCE_ENDPOINTS[version], fileId, secret };
    }
  }
  const long = /^#resources\.(.+)\.([\w-]{10,150})\.([a-f0-9-]{36})$/.exec(hash);
  if (long) {
    const [, encoded, fileId, secret] = long;
    const endpoint = decodeURIComponent(encoded);
    if (/^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/.test(endpoint)) {
      return { endpoint, fileId, secret };
    }
  }
  throw new Error('资源分享链接无效');
}
