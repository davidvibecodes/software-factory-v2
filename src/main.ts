import { runCli } from "./cli.js";
import { realWorld } from "./real/world.js";

runCli(process.argv.slice(2), realWorld()).then(
  (code) => process.exit(code),
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
