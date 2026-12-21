// Forward only the signed sync request. The web service verifies GitHub OIDC and the owner role.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/api/ai/translate" || url.search) {
      return new Response(null, {status: 404});
    }
    const authorization = request.headers.get("authorization");
    if (!authorization?.startsWith("Bearer ") || authorization.length > 16384) {
      return new Response(null, {status: 401});
    }
    if (request.headers.get("content-type") !== "application/json" ||
        Number(request.headers.get("content-length")) > 160000) {
      return new Response(null, {status: 400});
    }
    return env.WEB.fetch("https://skillbrew.slothprogrammer.cloud/api/ai/translate", {
      method: "POST", redirect: "manual", body: request.body,
      headers: {authorization, "content-type": "application/json"}
    });
  }
};
