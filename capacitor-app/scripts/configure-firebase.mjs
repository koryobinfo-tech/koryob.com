import { readFile, writeFile } from "node:fs/promises";

try {
  const { appId } = JSON.parse(await readFile("capacitor.config.json", "utf8"));
  const config = JSON.parse(process.env.TFS_FIREBASE_ANDROID_CONFIG || "");
  const registered = config.client?.some(client => client.client_info?.android_client_info?.package_name === appId);
  if (!registered || config.type === "service_account" || config.private_key || !config.project_info?.project_id) {
    throw Error("invalid");
  }
  await writeFile("android/app/google-services.json", JSON.stringify(config), { mode: 0o600 });
  console.log("Firebase Android client configuration applied.");
} catch {
  console.error("Use a Firebase Android client configuration for this appId after generating android/.");
  process.exitCode = 1;
}
