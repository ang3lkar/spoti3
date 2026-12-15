import fs from "fs";
import os from "os";
import path from "path";
import dotenv from "dotenv";

const APP_DIR = "spoti3";
export const LOCAL_CONFIG_NAME = ".spoti3.env";

export function getGlobalConfigPath(env = process.env, home = os.homedir()) {
  const base = env.XDG_CONFIG_HOME || path.join(home, ".config");
  return path.join(base, APP_DIR, "config.env");
}

export function getCacheDir(env = process.env, home = os.homedir()) {
  const base = env.XDG_CACHE_HOME || path.join(home, ".cache");
  return path.join(base, APP_DIR);
}

export function findLocalConfig(startDir = process.cwd()) {
  let dir = path.resolve(startDir);
  while (true) {
    const candidate = path.join(dir, LOCAL_CONFIG_NAME);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function missingCredentialsHint(env = process.env) {
  return `Add them to ${getGlobalConfigPath(env)} or to a ${LOCAL_CONFIG_NAME} file in the current folder or a parent folder.`;
}

export const globalConfigPath = getGlobalConfigPath();
export const localConfigPath = findLocalConfig();

// Local first: dotenv never overrides already-set keys, so shell > local > global.
for (const configPath of [localConfigPath, globalConfigPath]) {
  if (configPath && fs.existsSync(configPath)) {
    dotenv.config({ path: configPath });
  }
}
