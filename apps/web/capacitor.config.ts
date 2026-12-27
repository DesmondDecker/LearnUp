import type { CapacitorConfig } from "@capacitor/cli";
const config: CapacitorConfig = {
  appId: "sl.summit.learnup",
  appName: "LearnUp",
  webDir: "dist",
  android: { allowMixedContent: process.env.CAP_DEV === "1" }, // dev only: lets the app call a local http API
};
export default config;
