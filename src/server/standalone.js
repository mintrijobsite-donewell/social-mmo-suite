const { createApp } = require('./createApp');

async function main() {
  const port = parseInt(process.env.PORT || '4780', 10);
  const instance = createApp();
  const info = await instance.startServer(port, '127.0.0.1');
  console.log(`[Social MMO Suite] Server running at ${info.url}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
