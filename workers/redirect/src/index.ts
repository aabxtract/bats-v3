// usebats.xyz + www -> devnet.usebats.xyz until mainnet launch. At launch, delete this worker's routes
// and attach usebats.xyz / www to bats-web-mainnet instead (see MAINNET.md).
export default {
  fetch(req: Request): Response {
    const url = new URL(req.url);
    return Response.redirect(`https://devnet.usebats.xyz${url.pathname}${url.search}`, 302);
  },
};
