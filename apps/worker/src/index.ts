console.log("Testmania worker started. Test execution is not implemented yet.");
const keepAlive = setInterval(() => {}, 60_000);
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => { clearInterval(keepAlive); });
}
