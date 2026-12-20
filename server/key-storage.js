import { execFile } from "node:child_process";
import { join } from "node:path";

// On Windows, protect only the provider credential using the signed-in user's
// DPAPI context. No secret is passed as an argument or logged on failure.
async function dpapi(bytes, operation) {
  const exe = join(
    process.env.SystemRoot,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  const code = [
    "$ErrorActionPreference='Stop'",
    "Add-Type -AssemblyName System.Security",
    "$inputBytes=[Convert]::FromBase64String([Console]::In.ReadToEnd())",
    "$result=[Security.Cryptography.ProtectedData]::" +
      operation +
      "($inputBytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)",
    "[Console]::Out.Write([Convert]::ToBase64String($result))",
  ].join(";");
  return new Promise((resolve, reject) => {
    const fail = () =>
      reject(
        new Error(
          "Windows key storage unavailable. Use the original Windows account or configure GEMINI_API_KEY.",
        ),
      );
    const child = execFile(
      exe,
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", code],
      { windowsHide: true, timeout: 15000 },
      (err, out) => {
        if (err || !out) return fail();
        resolve(Buffer.from(out, "base64"));
      },
    );
    child.stdin.on("error", fail);
    child.stdin.end(bytes.toString("base64"));
  });
}
export function keyStorage() {
  let cached;
  return {
    async encode(record) {
      if (!record.key || process.platform !== "win32") return record;
      if (cached?.key !== record.key)
        cached = {
          key: record.key,
          sealed: (await dpapi(Buffer.from(record.key), "Protect")).toString(
            "base64",
          ),
        };
      return { ...record, key: "", windowsKey: cached.sealed };
    },
    async decode(record) {
      if (!record?.windowsKey) return record;
      if (process.platform !== "win32")
        throw Error("This key belongs to a Windows account.");
      const { windowsKey, ...data } = record;
      data.key = (
        await dpapi(Buffer.from(windowsKey, "base64"), "Unprotect")
      ).toString();
      cached = { key: data.key, sealed: windowsKey };
      return data;
    },
    clear() {
      cached = undefined;
    },
  };
}
