import assert from "node:assert/strict";
import { test } from "node:test";
import { createExampleApp } from "./app.js";

test("example app enforces auth, roles, CRUD, and session expiry", async () => {
  const app = createExampleApp();
  try {
    const health = await app.inject({ method: "GET", url: "/api/health" });
    assert.equal(health.statusCode, 200);

    const unauth = await app.inject({ method: "GET", url: "/api/tasks" });
    assert.equal(unauth.statusCode, 401);

    const badLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "admin@demo.test", password: "wrong" },
    });
    assert.equal(badLogin.statusCode, 401);

    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "admin@demo.test", password: "AdminPass!2026" },
    });
    assert.equal(login.statusCode, 200);
    const cookie = login.headers["set-cookie"];
    assert.ok(typeof cookie === "string" && cookie.includes("pb_session="));

    const created = await app.inject({
      method: "POST",
      url: "/api/tasks",
      headers: { cookie },
      payload: { title: "Check visual diff", priority: "high" },
    });
    assert.equal(created.statusCode, 201);

    // Expire session and confirm subsequent requests return 401
    await app.inject({ method: "POST", url: "/api/auth/expire", headers: { cookie } });
    const afterExpire = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
    assert.equal(afterExpire.statusCode, 401);

    // Viewer role is read-only
    const viewerLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "viewer@demo.test", password: "ViewerPass!2026" },
    });
    const viewerCookie = String(viewerLogin.headers["set-cookie"]);
    const viewerCreate = await app.inject({
      method: "POST",
      url: "/api/tasks",
      headers: { cookie: viewerCookie },
      payload: { title: "Should be forbidden" },
    });
    assert.equal(viewerCreate.statusCode, 403);
  } finally {
    await app.close();
  }
});
