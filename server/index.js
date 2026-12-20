import { readFile } from "node:fs/promises";
import { createServer } from "node:https";
import { Repository } from "./repository.js";
import { appFor } from "./app.js";
import { hardware } from "./devices.js";
const repo = await new Repository("data").open();
const {
  PORT = 4310,
  COCO_DEVICE_HOST: host,
  COCO_DEVICE_PORT: port = 8443,
  COCO_TLS_CERT,
  COCO_TLS_KEY,
} = process.env;
let devices;
if (host)
  try {
    const tls = {
      cert: await readFile(COCO_TLS_CERT),
      key: await readFile(COCO_TLS_KEY),
      minVersion: "TLSv1.2",
    };
    devices = hardware(repo);
    createServer(tls, devices.api)
      .on("error", () => {
        devices.unavailable = true;
        console.error(
          "Device listener unavailable. Check the configured host and port.",
        );
      })
      .listen(Number(port), host, () =>
        console.log("Device listener enabled on port " + port),
      );
  } catch {
    devices = undefined;
    console.error(
      "Device integration disabled. Check TLS files and host settings.",
    );
  }
appFor(repo, { hardware: devices }).listen(Number(PORT), "127.0.0.1", () =>
  console.log("COCO at http://127.0.0.1:" + PORT),
);
