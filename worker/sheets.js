import { MEMBERSHIP_TAB, membershipHeaders, membershipRow } from './membership.js';

const tokenURL = 'https://sts.mtls.googleapis.com/v1/token';
const credentialsURL = 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/';
const spreadsheetScope = 'https://www.googleapis.com/auth/spreadsheets';

export function sheetsConfigured(env) {
  return /^[a-zA-Z0-9_-]{20,120}$/.test(env.MEMBERSHIP_SPREADSHEET_ID || '')
    && typeof env.GOOGLE_WIF_CERTIFICATE?.fetch === 'function'
    && /^\/\/iam\.googleapis\.com\/projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/.test(env.GOOGLE_WIF_AUDIENCE || '')
    && /^[A-Za-z0-9+/]{100,8192}={0,2}$/.test(env.GOOGLE_WIF_LEAF_DER || '')
    && /^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(env.GOOGLE_SHEETS_SERVICE_ACCOUNT_EMAIL || '');
}

async function googleAccessToken(env, fetcher) {
  // The mTLS binding presents the certificate without exposing its private key to JS.
  const exchange = await env.GOOGLE_WIF_CERTIFICATE.fetch(tokenURL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audience: env.GOOGLE_WIF_AUDIENCE,
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      subject_token_type: 'urn:ietf:params:oauth:token-type:mtls',
      subject_token: JSON.stringify([env.GOOGLE_WIF_LEAF_DER]),
      scope: 'https://www.googleapis.com/auth/cloud-platform'
    }),
    signal: AbortSignal.timeout(7000)
  });
  if (!exchange.ok) throw new Error('Google STS HTTP ' + exchange.status);
  const { access_token: federatedToken } = await exchange.json();
  if (typeof federatedToken !== 'string' || !federatedToken) throw new Error('Google STS response missing token');

  const credentials = await fetcher(credentialsURL + env.GOOGLE_SHEETS_SERVICE_ACCOUNT_EMAIL + ':generateAccessToken', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + federatedToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ scope: [spreadsheetScope], lifetime: '900s' }),
    signal: AbortSignal.timeout(7000)
  });
  if (!credentials.ok) throw new Error('Google IAM Credentials HTTP ' + credentials.status);
  const { accessToken: token } = await credentials.json();
  if (typeof token !== 'string' || !token) throw new Error('Google IAM Credentials response missing token');
  return token;
}

export async function saveMembership(lead, env, fetcher = fetch) {
  const token = await googleAccessToken(env, fetcher);
  const headers = { Authorization: 'Bearer ' + token };
  const valuesURL = 'https://sheets.googleapis.com/v4/spreadsheets/' + env.MEMBERSHIP_SPREADSHEET_ID + '/values/';
  const range = cells => encodeURIComponent("'" + MEMBERSHIP_TAB + "'!" + cells);

  // A delivery can be retried after Sheets accepted the write but its reply was lost.
  const existing = await fetcher(valuesURL + range('A2:A'), { headers, signal: AbortSignal.timeout(7000) });
  if (!existing.ok) throw new Error('Google Sheets lookup HTTP ' + existing.status);
  const { values = [] } = await existing.json();
  if (values.some(row => row[0] === lead.id)) return;

  const lastColumn = String.fromCharCode(64 + membershipHeaders.length);
  const saved = await fetcher(valuesURL + range('A:' + lastColumn) + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ majorDimension: 'ROWS', values: [membershipRow(lead)] }),
    signal: AbortSignal.timeout(7000)
  });
  if (!saved.ok) throw new Error('Google Sheets append HTTP ' + saved.status);
  const { updates } = await saved.json();
  if (updates?.updatedRows !== 1) throw new Error('Google Sheets did not confirm the new row');
}
