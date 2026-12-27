const major = Number(process.versions.node.split('.')[0]);
if (major < 24) {
  console.error(`LoomBook ERP needs Node.js 24 or newer. This is ${process.version}.`);
  process.exit(1);
}

// Imported after the version check so older Node shows a clear message.
const { loadConfig } = await import('./server/config/index.js');
const { createApp } = await import('./server/app.js');

const config = loadConfig();
const app = createApp(config);

app.server.listen(config.port, config.host, () => {
  console.log(`LoomBook ERP running at http://${config.host}:${config.port}`);
  if (app.auth.needsSetup()) console.log(`First-time setup code: ${app.auth.setupToken()}`);
  if (!['127.0.0.1', 'localhost', '::1'].includes(config.host) && !config.secureCookies) {
    console.warn('WARNING: network access without HTTPS. Read docs/DEPLOYMENT.md before real use.');
  }
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await app.close();
    process.exit(0);
  });
}
