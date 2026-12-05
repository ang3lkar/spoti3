import chalk from "chalk";
import { createConsola } from "consola";
import { app } from "../config/index.js";

const { LEVELS } = app.LOGGING;

const LEVEL = process.env.LOG_LEVEL || "info";

const promptConsola = createConsola({ fancy: true });

let level = LEVELS[LEVEL] ?? LEVELS.info;

const enabled = (name) => level >= LEVELS[name];

class Logger {
  newLine() {
    if (enabled("info")) console.log();
  }

  start(message) {
    if (enabled("info")) console.log(`◐ ${message}`);
  }

  success(message) {
    if (enabled("info")) console.log(`${chalk.green("✔")} ${message}`);
  }

  prompt(message, options) {
    return promptConsola.prompt(message, options);
  }

  debug(message) {
    if (enabled("debug")) console.log(chalk.dim(message));
  }

  warn(message) {
    if (enabled("warn")) console.warn(chalk.yellow(message));
  }

  info(message) {
    if (enabled("info")) console.log(message);
  }

  error(message) {
    if (enabled("error")) console.error(chalk.red(message));
  }

  setVerbose() {
    level = LEVELS.debug;
  }

  isVerbose() {
    return level >= LEVELS.debug;
  }
}

const regularLogger = new Logger();

/**
 * No-op logger that does nothing - useful for tests
 */
class NoOpLogger {
  newLine() {}
  start() {}
  success() {}
  setVerbose() {}
  isVerbose() {
    return false;
  }
  prompt() {}
  debug() {}
  warn() {}
  info() {}
  error() {}
  progress() {}
}

const noOpLogger = new NoOpLogger();

/**
 * Use NoOpLogger in test environment, regular logger otherwise
 */
const logger = process.env.NODE_ENV === "test" ? noOpLogger : regularLogger;

/**
 * Call a function silently
 *
 * @param {*} fn
 * @param  {...any} args
 * @returns
 */
function callSilently(fn, ...args) {
  const originalLog = console.log;
  console.log = () => {}; // Mute logs
  try {
    return fn(...args);
  } finally {
    console.log = originalLog; // Restore logs
  }
}

/**
 * In raw mode the terminal never raises SIGINT, so Ctrl+C during a prompt is
 * resolved by consola/clack as a cancel symbol rather than throwing or exiting.
 */
function isPromptCancelled(result) {
  return typeof result === "symbol";
}

export { logger, noOpLogger, callSilently, isPromptCancelled };
