let lastCheckout = null;
const originalFetch = globalThis.fetch;

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url);
  if (url.origin !== "https://api.flutterwave.com") return originalFetch(input, init);

  if (url.pathname === "/v3/payments") {
    lastCheckout = JSON.parse(init.body || "{}");
    return new Response(JSON.stringify({
      status: "success",
      data: { link: "https://checkout.example.test/session" },
    }), { status: 200, headers: { "content-type": "application/json" } });
  }

  const match = url.pathname.match(/^\/v3\/transactions\/([^/]+)\/verify$/);
  if (match) {
    const id = decodeURIComponent(match[1]);
    const amount = Number(lastCheckout?.amount || 0);
    const data = {
      status: "successful",
      tx_ref: lastCheckout?.tx_ref,
      currency: "USD",
      amount: id === "tx-flw-wrong-amount" ? amount + 1 : amount,
    };
    if (id === "tx-flw-wrong-reference") data.tx_ref = "not-the-invoice-reference";
    if (id === "tx-flw-failed") data.status = "failed";
    return new Response(JSON.stringify({ status: "success", data }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }

  return new Response(JSON.stringify({ status: "error" }), {
    status: 404,
    headers: { "content-type": "application/json" },
  });
};
