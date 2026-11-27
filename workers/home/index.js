// usebats.xyz + www are reserved for mainnet. Until the mainnet site takes them over (MAINNET.md step 7),
// send every request to the same path on the devnet site. 302, never cached, so mainnet can take over cleanly.
export default {
  fetch(req) {
    const u = new URL(req.url);
    return new Response(null, {
      status: 302,
      headers: { location: `https://devnet.usebats.xyz${u.pathname}${u.search}`, "cache-control": "no-store" },
    });
  },
};
