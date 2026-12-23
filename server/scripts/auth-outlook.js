import '../src/env.js';
import { loginWithDeviceCode, graphFetch, getGraphUserPrefix } from '../src/lib/msGraph.js';

async function main() {
  console.log('Starting Outlook OAuth2 Device Code sign-in...');
  console.log('Tenant ID:', process.env.AZURE_TENANT_ID);
  console.log('Client ID:', process.env.AZURE_CLIENT_ID);
  console.log('');

  const authResult = await loginWithDeviceCode((res) => {
    console.log(res.message);
  });

  console.log('');
  console.log('Authenticated as:', authResult?.account?.username);

  const me = await graphFetch(`${getGraphUserPrefix()}?$select=displayName,mail,userPrincipalName`);
  console.log('Verified Graph mailbox access:', me?.mail || me?.userPrincipalName);
  console.log('Token cached successfully! You can now run: npm run start:inbox and npm run outbox');
}

main().catch((err) => {
  console.error('Outlook OAuth2 sign-in failed:', err.message);
  process.exit(1);
});
