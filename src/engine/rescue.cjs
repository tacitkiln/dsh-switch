"use strict";
process.noAsar = true;
const { official } = require("./build/adopt.cjs");
function rescue(ctx,options) { return official(ctx,options); }
module.exports = { rescue };
if (require.main === module) require("./cli.cjs").main(["rescue",...process.argv.slice(2)]);

