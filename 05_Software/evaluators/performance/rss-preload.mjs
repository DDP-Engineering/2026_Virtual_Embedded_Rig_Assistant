process.on("exit", () => {
  process.stderr.write(`\nVERA_EVAL_MAXRSS_KB=${process.resourceUsage().maxRSS}\n`);
});
