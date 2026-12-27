// Usage: npm run local, then: node apps/api/scripts/load.mjs http://localhost:4000
import autocannon from "autocannon";
const url = (process.argv[2] ?? "http://localhost:4000") + "/api/v1/public/schools";
const r = await autocannon({ url, connections: 100, duration: 20 }); // start the API with RATE_LIMIT_FACTOR=100000
console.log(
  `requests ${r.requests.total}, errors ${r.errors}, non-2xx ${r.non2xx}, p50 ${r.latency.p50} ms, p99 ${r.latency.p99} ms`,
);
