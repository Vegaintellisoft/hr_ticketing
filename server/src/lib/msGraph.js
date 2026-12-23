import { PublicClientApplication, ConfidentialClientApplication } from '@azure/msal-node';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_CACHE_PATH = resolve(__dirname, '../../.msal-token-cache.json');

const DELEGATED_SCOPES = ['User.Read', 'Mail.ReadWrite', 'Mail.Send', 'offline_access'];
const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';

function getCachePath() {
  return process.env.AZURE_TOKEN_CACHE_PATH || DEFAULT_CACHE_PATH;
}

function getCachePlugin() {
  const cachePath = getCachePath();
  return {
    beforeCacheAccess: async (cacheContext) => {
      if (existsSync(cachePath)) {
        cacheContext.tokenCache.deserialize(readFileSync(cachePath, 'utf8'));
      }
    },
    afterCacheAccess: async (cacheContext) => {
      if (cacheContext.cacheHasChanged) {
        mkdirSync(dirname(cachePath), { recursive: true });
        writeFileSync(cachePath, cacheContext.tokenCache.serialize(), 'utf8');
      }
    },
  };
}

function getAzureConfig() {
  const tenantId = process.env.AZURE_TENANT_ID;
  const clientId = process.env.AZURE_CLIENT_ID;
  const clientSecret = process.env.AZURE_CLIENT_SECRET;

  if (!tenantId || !clientId) {
    throw new Error('AZURE_TENANT_ID and AZURE_CLIENT_ID must be set');
  }

  return {
    tenantId,
    clientId,
    clientSecret,
    authority: `https://login.microsoftonline.com/${tenantId}`,
  };
}

function createPublicApp() {
  const { clientId, authority } = getAzureConfig();
  return new PublicClientApplication({
    auth: { clientId, authority },
    cache: { cachePlugin: getCachePlugin() },
  });
}

/**
 * Interactive one-time Device Code Flow sign-in for Delegated Microsoft Graph access.
 */
export async function loginWithDeviceCode(onCode) {
  const pca = createPublicApp();
  const result = await pca.acquireTokenByDeviceCode({
    scopes: DELEGATED_SCOPES,
    deviceCodeCallback: (response) => {
      if (onCode) onCode(response);
    },
  });
  return result;
}

/**
 * Return whether we are using App-only client credentials or Delegated user token.
 */
export function isAppOnlyMode() {
  return Boolean(process.env.AZURE_CLIENT_SECRET);
}

/**
 * Resolve the Microsoft Graph base user path (`/me` for delegated, `/users/<mail>` for app-only).
 */
export function getGraphUserPrefix() {
  if (isAppOnlyMode()) {
    const mailbox = process.env.EMAIL_FROM || process.env.IMAP_USER;
    if (!mailbox) {
      throw new Error('EMAIL_FROM or IMAP_USER must be set when using AZURE_CLIENT_SECRET');
    }
    return `${GRAPH_BASE}/users/${encodeURIComponent(mailbox)}`;
  }
  return `${GRAPH_BASE}/me`;
}

/**
 * Acquire a valid Microsoft Graph access token silently (either app-only or cached delegated account).
 */
export async function getGraphAccessToken() {
  const cfg = getAzureConfig();

  if (cfg.clientSecret) {
    const cca = new ConfidentialClientApplication({
      auth: {
        clientId: cfg.clientId,
        authority: cfg.authority,
        clientSecret: cfg.clientSecret,
      },
    });
    const res = await cca.acquireTokenByClientCredential({
      scopes: ['https://graph.microsoft.com/.default'],
    });
    if (!res?.accessToken) throw new Error('Failed to acquire app-only Graph token');
    return res.accessToken;
  }

  const pca = createPublicApp();
  const accounts = await pca.getTokenCache().getAllAccounts();
  if (!accounts.length) {
    throw new Error(
      'No cached Outlook OAuth2 session found. Run "npm run auth:outlook" in server/ first.'
    );
  }

  const res = await pca.acquireTokenSilent({
    account: accounts[0],
    scopes: DELEGATED_SCOPES,
  });
  if (!res?.accessToken) throw new Error('Failed to refresh delegated Graph token');
  return res.accessToken;
}

/**
 * Call Microsoft Graph REST API with JSON handling.
 */
export async function graphFetch(url, options = {}) {
  const token = await getGraphAccessToken();
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  if (res.status === 202 || res.status === 204) {
    return null;
  }

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!res.ok) {
    const msg = data?.error?.message || text || `HTTP ${res.status}`;
    throw new Error(`Microsoft Graph error ${res.status}: ${msg}`);
  }
  return data;
}
