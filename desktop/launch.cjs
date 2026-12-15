const { spawn } = require("node:child_process");
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.ELECTRON_NO_ATTACH_CONSOLE;
const child = spawn(require("electron"), [__dirname], {
  stdio: "inherit",
  env,
});
child.on("close", (code) => process.exit(code ?? 0));
