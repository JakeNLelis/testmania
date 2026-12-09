import { useEffect, useState } from "react";

type Status = "checking" | "online" | "offline";

export function App() {
  const [status, setStatus] = useState<Status>("checking");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/health", { signal: controller.signal })
      .then((response) => { if (!response.ok) throw new Error("API unavailable"); return response.json(); })
      .then((data: unknown) => {
        if (!data || typeof data !== "object" || !("status" in data) || data.status !== "ok") throw new Error("Unexpected response");
        setStatus("online");
      })
      .catch(() => { if (!controller.signal.aborted) setStatus("offline"); });
    return () => controller.abort();
  }, []);

  return (
    <>
      <header><span className="brand">testmania<span className="brand-dot">.</span></span><span className="version">Starter workspace</span></header>
      <main>
        <p className="eyebrow">LOCAL WORKSPACE</p>
        <h1>See what your tests see.</h1>
        <p className="intro">Testmania is being built for reviewing browser journeys, screen by screen. This starter connects the dashboard and API; test execution is not available yet.</p>
        <section aria-labelledby="workspace-heading" className="panel">
          <div><h2 id="workspace-heading">Workspace status</h2><p>API connection</p></div>
          <p className="status" role="status"><span className={`indicator ${status}`} aria-hidden="true" />{status === "checking" ? "Checking" : status === "online" ? "Connected" : "Unavailable"}</p>
        </section>
        <section className="next" aria-labelledby="next-heading"><h2 id="next-heading">What comes next</h2><p>Browser execution, screen maps, and test accounts will be added in future changes.</p><a href="https://github.com/JakeNLelis/testmania">Read the project documentation <span aria-hidden="true">↗</span></a></section>
      </main>
      <footer>Testmania · early development</footer>
    </>
  );
}
