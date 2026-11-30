import { MEMBERSHIP_TAB, membershipHeaders, membershipRow } from './membership.js';

const tokenURL = 'https://oauth2.googleapis.com/token';
const spreadsheetScope = 'https://www.googleapis.com/auth/spreadsheets';
const encode = new TextEncoder();

function serviceAccount(env) {
  try {
    const account = JSON.parse(env.GOOGLE_SHEETS_SERVICE_ACCOUNT);
    if (typeof account.client_email === 'string' && account.client_email.endsWith('.gserviceaccount.com')
      && typeof account.private_key === 'string' && account.private_key.includes('-----BEGIN PRIVATE KEY-----')) {
      return account;
    }
  } catch {}
  return null;
}

export function sheetsConfigured(env) {
  return /^[a-zA-Z0-9_-]{20,120}$/.test(env.MEMBERSHIP_SPREADSHEET_ID || '') && Boolean(serviceAccount(env));
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

async function googleAccessToken(account, fetcher) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(encode.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claims = base64url(encode.encode(JSON.stringify({
    iss: account.client_email,
    scope: spreadsheetScope,
    aud: tokenURL,
    iat: now,
    exp: now + 300
  })));
  const unsigned = header + '.' + claims;
  const pem = account.private_key.replace(/-----[^-]+-----|\s+/g, '');
  const key = await crypto.subtle.importKey(
    'pkcs8',
    Uint8Array.from(atob(pem), char => char.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encode.encode(unsigned));
  const response = await fetcher(tokenURL, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: unsigned + '.' + base64url(new Uint8Array(signature))
    }),
    signal: AbortSignal.timeout(7000)
  });
  if (!response.ok) throw new Error('Google OAuth HTTP ' + response.status);
  const { access_token: token } = await response.json();
  if (typeof token !== 'string' || !token) throw new Error('Google OAuth response missing token');
  return token;
}

export async function saveMembership(lead, env, fetcher = fetch) {
  const token = await googleAccessToken(serviceAccount(env), fetcher);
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
