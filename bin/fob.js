#!/usr/bin/env node

const { main } = require("../src/cli");

main(process.argv).catch((error) => {
  console.error(`Fob error: ${error.message}`);
  if (process.env.FOB_DEBUG) {
    console.error(error.stack);
  }
  process.exitCode = 1;
});
